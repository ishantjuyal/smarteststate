import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  deck,
  calendar,
  createGame,
  ready,
  view,
  advance,
  answer,
  durations,
  verdict,
} from '../server/src/engine.js'
import { validId } from '../server/src/auth.js'
import { parseAction } from '../server/src/service.js'
import { indianTeam, locationHint } from '../shared/location.js'
import { rank, adjusted } from '../server/src/rankings.js'
import { teams, type Standing } from '../shared/game.js'
import bank from '../server/content/questions.json' with { type: 'json' }

test('All 36 teams map to an Indian IP hint, including legacy codes', () => {
  assert.equal(Object.keys(teams).length, 36)
  for (const key of Object.keys(teams)) {
    assert.equal(indianTeam('IN', key), key)
    assert.equal(indianTeam('in', 'IN-' + key), key)
    assert.equal(indianTeam('IN', null, teams[key][0]), key)
    assert.equal(indianTeam('US', key), undefined)
  }
  for (const [region, team] of Object.entries({
    TG: 'TS',
    UT: 'UK',
    CT: 'CG',
    OR: 'OD',
    DH: 'DN',
    DD: 'DN',
  })) {
    assert.equal(locationHint({ 'cf-ipcountry': 'IN', 'cf-region-code': region }, 'cloudflare'), team)
  }
  assert.equal(
    locationHint({ 'x-vercel-ip-country': 'IN', 'x-vercel-ip-country-region': 'IN-KA' }, 'vercel'),
    'KA',
  )
  assert.equal(locationHint({ 'cf-ipcountry': 'IN', 'cf-region-code': 'KA' }, 'off'), undefined)
  assert.equal(indianTeam('IN', 'XX'), undefined)
  assert.equal(indianTeam('IN', 'constructor'), undefined)
  assert.equal(indianTeam(undefined, 'KA'), undefined)
  assert.equal(indianTeam('IN', ['KA', 'TN']), undefined)
})
test('Sessions and messages accept only valid guest IDs, teams and answers', () => {
  for (let i = 0; i < 100; i++) assert.ok(validId(randomUUID()))
  for (const a of [
    null,
    42,
    {},
    { type: 'answer', id: randomUUID(), round: 0, choice: -1 },
    { type: 'join', mode: 'live', lang: 'en', team: '__proto__' },
    { type: 'answer', id: 'invalid', round: 0, choice: 0 },
  ]) {
    assert.throws(() => parseAction(JSON.stringify(a)))
  }
})
test('Indian season starts at midnight Monday IST and days roll over at 18:30 UTC', () => {
  assert.equal(calendar(Date.parse('2026-12-20T18:29:59.999Z')).season, '2026-12-14')
  assert.deepEqual(calendar(Date.parse('2026-12-20T18:30:00Z')), {
    day: '2026-12-21',
    season: '2026-12-21',
    previous: '2026-12-14',
  })
})
test('Starter bank has one key per card, four distinct options and aligned locale shuffles', () => {
  assert.equal(bank.length, 60)
  assert.equal(new Set(bank.map((q) => q.id)).size, 60)
  for (const q of bank) {
    assert.ok(q.answer >= 0 && q.answer < 4)
    if (q.category === 'gk') assert.match(q.source!, /^https:/)
    if (!q.practiceOnly) assert.ok(q.hi)
    for (const locale of [q.en, q.hi]) {
      if (!locale) continue
      assert.equal(locale.options.length, 4)
      assert.equal(new Set(locale.options).size, 4)
      assert.ok(locale.explanation && locale.stem)
    }
  }
  for (let i = 0; i < 500; i++) {
    const qs = deck([])
    assert.deepEqual(qs.map((q) => q.category).sort(), ['gk', 'gk', 'logic', 'maths', 'maths'])
    assert.equal(new Set(qs.map((q) => q.id)).size, 5)
    assert.deepEqual(qs.map((q) => bank.find((b) => b.id === q.id)!.level).sort(), ['E', 'H', 'M', 'M', 'M'])
    for (const q of qs) {
      assert.notEqual(q.id, 'L02')
      const original = bank.find((b) => b.id === q.id)!
      assert.equal(q.en.options[q.answer], original.en.options[original.answer])
      assert.equal(q.hi.options[q.answer], original.hi!.options[original.answer])
    }
  }
})
test('Both clients must be ready, stale picks are rejected, timeout reveals once', () => {
  const cards = deck([])
  const game = createGame(
    [
      { id: 'A', team: 'KA', lang: 'hi' },
      { id: 'B', team: 'TN', lang: 'en' },
    ],
    'live',
    '2026-12-14',
    0,
  )
  ready(game, cards, 0, 10)
  assert.equal(view(game, cards, 0).question, undefined)
  ready(game, cards, 1, 30)
  assert.equal(game.due - game.starts, durations[cards[0].category])
  const key = cards[0].answer
  assert.ok(!answer(game, cards, 0, 0, key, game.starts - 1))
  assert.ok(!answer(game, cards, 0, 1, key, game.starts + 1))
  assert.ok(answer(game, cards, 0, 0, key, game.starts + 100))
  assert.ok(!answer(game, cards, 0, 0, key, game.starts + 101))
  const opponent = view(game, cards, 1)
  assert.equal(opponent.choice, null)
  assert.equal(opponent.scores[1].correct, 0)
  assert.ok(!opponent.solution)
  assert.ok(!answer(game, cards, 1, 0, key, game.due))
  const end = game.due
  advance(game, cards, end)
  assert.deepEqual(game.scores, [
    { correct: 1, ms: 100 },
    { correct: 0, ms: 0 },
  ])
  assert.deepEqual(view(game, cards, 1).solution?.choices, [null, key])
  advance(game, cards, end + 1999)
  assert.equal(game.phase, 'reveal')
  advance(game, cards, end + 2000)
  assert.equal(game.round, 1)
  assert.ok(!answer(game, cards, 0, 0, key, game.starts + 101))
})
test('Higher accuracy wins first. Zero or a 500ms gap is a draw', () => {
  const score = (correct: number, ms: number) => ({ correct, ms })
  assert.equal(verdict(score(4, 30000), score(3, 12000)), 'win')
  assert.equal(verdict(score(4, 30500), score(4, 30000)), 'draw')
  assert.equal(verdict(score(4, 30501), score(4, 30000)), 'loss')
  assert.equal(verdict(score(0, 1000), score(0, 0)), 'draw')
})
test('Smoothed ratings, publication threshold and alphabetical ties', () => {
  assert.equal(adjusted(60, 10, 100), 62.5)
  const team = (team: string, players: number, played: number, score: number): Standing => ({
    team,
    players,
    played,
    score,
    rank: null,
    draws: 0,
    wins: 0,
    accuracy: { maths: 0, gk: 0, logic: 0 },
  })
  const table = rank([
    team('KL', 30, 100, 61),
    team('BR', 29, 150, 72),
    team('GA', 35, 99, 72),
    team('TN', 31, 100, 61),
    team('KA', 30, 100, 61),
    team('AP', 30, 100, 63),
  ])
  assert.deepEqual(
    table.map((r) => [r.team, r.rank]),
    [
      ['AP', 1],
      ['TN', 2],
      ['KA', 3],
      ['KL', 4],
      ['GA', null],
      ['BR', null],
    ],
  )
})

test('Either guest reaching the daily or pair limit disqualifies both sides', async () => {
  const { eligibility } = await import('../server/src/rankings.js')
  const game = createGame(
    [
      { id: 'first', team: 'KA', lang: 'en' },
      { id: 'second', team: 'UP', lang: 'hi' },
    ],
    'live',
    '2026-12-14',
    0,
  )
  game.begin = Date.parse('2026-12-20T15:00:00Z')
  const pair = { player: 'second', opponent: 'first', day: '2026-12-20' }
  const pick = { option: 2, ms: 4000 }
  game.picks = [[null, pick]]
  assert.equal(eligibility(game, []), 'incomplete')
  game.picks = [[pick, pick]]
  assert.equal(eligibility(game, [pair]), 'ranked')
  assert.equal(eligibility(game, [pair, pair]), 'pair')
  const previous = Array.from({ length: 10 }, (_, i) => ({ ...pair, opponent: 'other' + i }))
  assert.equal(eligibility(game, previous), 'daily')
  game.begin = Date.parse('2026-12-20T18:30:00Z')
  assert.equal(eligibility(game, previous), 'ranked')
  game.mode = 'recorded'
  assert.equal(eligibility(game, []), 'recorded')
})
