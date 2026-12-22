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
  nextDeadline,
  verdict,
} from '../server/src/engine.js'
import { validId } from '../server/src/auth.js'
import { parseAction } from '../server/src/service.js'
import { indianTeam, locationHint } from '../shared/location.js'
import { rank, adjusted } from '../server/src/rankings.js'
import { teams, type TeamRecord } from '../shared/game.js'
import { facts } from '../server/src/india.js'
import { families } from '../server/src/problems.js'
import { factCard, problemCard, recentLimit, type Card } from '../server/src/questions.js'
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
    { type: 'join', mode: 'live', lang: 'en', team: 'KL', quiz: 'other' },
    { type: 'join', mode: 'live', lang: 'en', team: 'KL', quiz: 'overall' },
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
test('English bank has unique prompts and IDs, four distinct choices and a valid key', () => {
  const ids = new Set<string>()
  const stems = new Set<string>()
  function check(card: Card, correct: string) {
    assert(!ids.has(card.id), card.id)
    ids.add(card.id)
    const { stem, options, explanation } = card.en
    assert(!stems.has(stem), stem)
    stems.add(stem)
    assert(stem && explanation)
    assert.doesNotMatch(JSON.stringify(card.en), /[ऀ-ॿ]/)
    assert.equal(options.length, 4)
    assert.equal(new Set(options).size, 4)
    assert.equal(options[card.answer], correct, card.id)
    if (card.category === 'gk') assert.match(card.source!, /^https:/)
  }
  for (const c of bank as Card[]) check(c, c.en.options[c.answer])
  for (const f of facts) check(factCard(f), f.correct)
  for (const family of families)
    for (let i = 0; i < family.size; i++) {
      const [, correct] = family.render(i)
      assert(Number.isSafeInteger(correct))
      check(problemCard(family, i), String(correct))
    }
  assert(stems.size > 17000)
  const gk = [...facts, ...bank.filter((q) => q.category === 'gk')]
  // Even two disjoint 100-match histories leave a candidate for each GK slot.
  assert(gk.filter((q) => q.level === 'E').length > (2 * recentLimit) / 5)
  assert(gk.filter((q) => q.level !== 'E').length > (2 * recentLimit) / 5)
})
test('Live and solo draws avoid the last 100 completed games per player', () => {
  const history: string[][] = [[], [], [], [], []]
  assert.equal(recentLimit, 500)
  for (let i = 0; i < 1000; i++) {
    const left = i % history.length,
      right = (i * 3 + 1) % history.length
    const one = history[left],
      two = right === left ? [] : history[right]
    const qs = deck(one, two)
    assert.deepEqual(qs.map((q) => q.category).sort(), ['gk', 'gk', 'logic', 'maths', 'maths'])
    assert.deepEqual(qs.map((q) => q.level).sort(), ['E', 'E', 'H', 'M', 'M'])
    const [challenge, easy] = qs.filter((q) => q.category === 'gk')
    assert(['M', 'H'].includes(challenge.level))
    assert.equal(easy.level, 'E')
    assert(qs.indexOf(easy) - qs.indexOf(challenge) >= 2)
    const ids = qs.map((q) => q.id)
    assert.equal(new Set(ids).size, 5)
    for (const q of qs) {
      assert(!one.includes(q.id) && !two.includes(q.id), q.id)
      const original = bank.find((b) => b.id === q.id)
      if (original) assert.equal(q.en.options[q.answer], original.en.options[original.answer])
    }
    history[left] = [...ids, ...one].slice(0, recentLimit)
    if (left !== right) history[right] = [...ids, ...two].slice(0, recentLimit)
  }
})
test('Players get the same extended window for every category, with server-enforced cutoffs', () => {
  assert.deepEqual(durations, { gk: 20000, maths: 25000, logic: 30000 })
  const cards = deck([])
  const game = createGame(
    [
      { id: 'a', team: 'KA', lang: 'en' },
      { id: 'b', team: 'DL', lang: 'hi' },
    ],
    'live',
    '2026-12-14',
    0,
  )
  ready(game, cards, 0, 10)
  ready(game, cards, 1, 20)
  for (const [round, card] of cards.entries()) {
    const due = game.starts + durations[card.category]
    assert.equal(game.due, due)
    for (const side of [0, 1]) {
      const current = view(game, cards, side)
      assert.equal(current.duration, durations[card.category])
      assert.equal(current.choice, null)
    }
    assert.ok(answer(game, cards, 0, round, card.answer, due - 1))
    assert.equal(view(game, cards, 1).choice, null)
    assert.ok(!answer(game, cards, 1, round, card.answer, due))
    advance(game, cards, due)
    advance(game, cards, game.due)
  }
  assert.equal(game.phase, 'done')
})
test('Five questions stay in the chosen subject even when two histories exhaust the GK bank', () => {
  for (const quiz of ['gk', 'maths'] as const) {
    const players: string[][] = [[], [], [], []]
    for (let n = 0; n < 600; n++) {
      const a = n % 4,
        b = (a + 1 + (Math.floor(n / 4) % 3)) % 4
      const cards = deck(players[a], players[b], quiz)
      assert.equal(cards.length, 5)
      assert(cards.every((q) => q.category === quiz))
      assert.equal(cards.filter((q) => q.level === 'E').length, quiz === 'gk' ? 3 : 2)
      assert(cards.filter((q) => q.level === 'H').length <= 1)
      const ids = cards.map((q) => q.id)
      assert.equal(new Set(ids).size, 5)
      for (const i of [a, b]) {
        const recent = players[i].slice(0, quiz === 'gk' ? 5 * 29 : recentLimit)
        assert(ids.every((id) => !recent.includes(id)))
        players[i] = ids.concat(players[i]).slice(0, recentLimit)
      }
    }
  }
})
test('Both picks at five seconds immediately reveal the answer, including on the 30s logic question', () => {
  const cards = deck([])
  const g = createGame(
    [
      { id: 'one', team: 'KL', lang: 'en' },
      { id: 'two', team: 'TN', lang: 'hi' },
    ],
    'live',
    '2026-12-14',
    0,
  )
  ready(g, cards, 0, 0)
  ready(g, cards, 1, 0)
  for (const [i, card] of cards.entries()) {
    const time = g.starts + 5000
    assert(time < g.due)
    assert(answer(g, cards, 0, i, card.answer, time))
    assert.equal(view(g, cards, 1).solution, undefined)
    assert(answer(g, cards, 1, i, 0, time))
    for (const side of [0, 1]) {
      const v = view(g, cards, side)
      assert.equal(v.phase, 'reveal')
      assert.equal(v.solution?.option, card.answer)
    }
    assert.equal(g.due, time + 2000)
    advance(g, cards, g.due)
  }
  assert.equal(g.phase, 'done')
})
test('Solo hides the bot pick until the player answers or times out, without waiting for the bot', () => {
  const cards = deck([], [], 'maths')
  const game = createGame(
    [
      { id: 'human', team: 'MP', lang: 'en' },
      { id: '', team: 'KA', lang: 'en' },
    ],
    'bot',
    '2026-12-14',
    0,
    'maths',
  )
  assert(ready(game, cards, 0, 100))
  for (const i of [0, 1, 2, 3, 4]) {
    const { option, ms } = game.botPick!
    assert(option >= 0 && option <= 3 && ms >= 2000 && ms <= 8000)
    const expiry = game.due
    assert.equal(nextDeadline(game), expiry)
    assert(!('botPick' in view(game, cards, 0)))
    assert.equal(view(game, cards, 0).solution, undefined)
    if (i === 1) {
      advance(game, cards, expiry - 1)
      assert.equal(view(game, cards, 0).phase, 'round')
      advance(game, cards, expiry)
      assert.equal(view(game, cards, 0).solution?.choices[0], null)
    } else {
      const at = game.starts + (i === 0 ? 500 : ms + 100)
      assert(answer(game, cards, 0, i, 1, at))
      assert.equal(game.due, at + 2000)
    }
    assert.equal(view(game, cards, 0).phase, 'reveal')
    assert.equal(view(game, cards, 0).solution?.choices[1], option)
    assert.equal(game.picks[i][1]?.ms, ms)
    advance(game, cards, game.due)
  }
  assert.equal(game.phase, 'done')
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
    { correct: 1, ms: 100, bonus: 10 },
    { correct: 0, ms: 0, bonus: 0 },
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
const record = (team: string, players: number, played: number, wins: number, draws = 0): TeamRecord => ({
  team,
  players,
  played,
  totalPoints: 0,
  wins,
  draws,
  accuracy: { maths: 0, gk: 0, logic: 0 },
})
test('A first counted match gives both teams a number and keeps inactive teams off the board', () => {
  const table = rank([record('KL', 1, 1, 0), record('KA', 1, 1, 1), record('GA', 0, 0, 0)])
  assert.deepEqual(
    table.map((r) => [r.team, r.rank, r.qualified, r.losses, r.winPercentage, r.score.toFixed(1)]),
    [
      ['KA', 1, false, 0, 100, '52.4'],
      ['KL', 2, false, 1, 0, '47.6'],
    ],
  )
  const [draw] = rank([record('KL', 1, 1, 0, 1)])
  assert.deepEqual([draw.wins, draw.losses, draw.draws, draw.winPercentage, draw.score], [0, 0, 1, 0, 50])
})
test('Five players AND ten matches qualify a team. Each group sorts by adjusted score, players, then name', () => {
  assert.equal(adjusted(60, 10, 100), 62.5)
  const table = rank([
    record('KL', 5, 10, 5),
    record('BR', 4, 10, 9),
    record('GA', 5, 9, 7),
    record('TN', 6, 10, 5),
    record('KA', 5, 10, 5),
    record('AP', 5, 10, 5, 2),
  ])
  assert.deepEqual(
    table.map((r) => [r.team, r.rank, r.qualified]),
    [
      ['AP', 1, true],
      ['TN', 2, true],
      ['KA', 3, true],
      ['KL', 4, true],
      ['BR', 5, false],
      ['GA', 6, false],
    ],
  )
  const leader = table[0]
  assert.deepEqual([leader.wins, leader.losses, leader.draws, leader.winPercentage], [5, 3, 2, 50])
  assert.equal(leader.score.toFixed(1), '53.3')
})

test('More accumulated points do not outrank better combined results', () => {
  const rows = rank([
    { ...record('MP', 8, 20, 10), totalPoints: 15000 },
    { ...record('KA', 5, 10, 6, 1), totalPoints: 4150 },
  ])
  assert.deepEqual(
    rows.map((r) => [r.team, r.score]),
    [
      ['KA', 55],
      ['MP', 50],
    ],
  )
})

test('Rank up to 5 matches per pair and 25 per player each IST day', async () => {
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
  const rematches = Array.from({ length: 5 }, () => pair)
  const previous = Array.from({ length: 25 }, (_, i) => ({ ...pair, opponent: 'other' + i }))
  assert.equal(eligibility(game, rematches.slice(0, 4)), 'ranked')
  assert.equal(eligibility(game, rematches), 'pair')
  assert.equal(eligibility(game, previous.slice(0, 24)), 'ranked')
  assert.equal(eligibility(game, previous), 'daily')
  game.players.reverse()
  assert.equal(eligibility(game, rematches), 'pair')
  assert.equal(eligibility(game, previous), 'daily')
  game.begin = Date.parse('2026-12-20T18:30:00Z')
  assert.equal(eligibility(game, rematches), 'ranked')
  assert.equal(eligibility(game, previous), 'ranked')
  game.mode = 'recorded'
  assert.equal(eligibility(game, []), 'recorded')
})
