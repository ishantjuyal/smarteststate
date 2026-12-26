import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  createGame,
  ready,
  advance,
  deck,
  answer,
  view,
  verdict,
  nextDeadline,
  type Player,
} from '../server/src/engine.js'
import { problemCard } from '../server/src/questions.js'
import { sprintPatterns } from '../server/src/sprint.js'
import { points, speedBonus } from '../shared/game.js'

const players: Player[] = [
  { id: '1', name: 'SwiftFox', lang: 'en' },
  { id: '2', name: 'CleverPanda', lang: 'hi' },
]

test('Sprint templates have unique prompts, exact answers and four distinct options', () => {
  const prompts = new Map<string, number>()
  for (const pattern of sprintPatterns) {
    for (let n = 0; n < pattern.size; n++) {
      const card = problemCard(pattern, n)
      const { stem, options } = card.en
      const [a, b, c] = stem.match(/\d+/g)!.map(Number)
      const expected = stem.includes('x')
        ? (c - b) / a
        : stem.startsWith('(')
          ? (a + b) * c
          : stem.includes('÷')
            ? a / b + c
            : stem.includes('×')
              ? a * b + (stem.includes('−') ? -c : c)
              : a + b - c
      assert.equal(options.length, 4)
      assert.equal(new Set(options).size, 4)
      assert.equal(Number(options[card.answer]), expected, stem)
      assert(!prompts.has(stem), stem)
      prompts.set(stem, expected)
    }
  }
  assert.equal(prompts.get('43 × 7 + 2 = ?'), 303)
  assert.equal(prompts.get('4 × 6 + 5 = ?'), 29)
  assert.equal(prompts.get('2x + 7 = 32. Find x.'), 12.5)
  assert(prompts.size > 70000)
})

test('Correct answers earn a speed bonus at 5s and 10s, accuracy still comes first', () => {
  assert.deepEqual([0, 5000, 5001, 10000, 10001].map(speedBonus), [10, 10, 5, 5, 0])
  assert.equal(verdict({ correct: 3, ms: 15990, bonus: 25 }, { correct: 3, ms: 15200, bonus: 15 }), 'win')
  assert.equal(verdict({ correct: 3, ms: 900, bonus: 30 }, { correct: 4, ms: 48000, bonus: 0 }), 'loss')
  const game = createGame(players, 'live', '2026-12-21', 0, 'gk')
  const cards = deck([], [], 'gk')
  ready(game, cards, 0, 100)
  ready(game, cards, 1, 110)
  answer(game, cards, 1, 0, (cards[0].answer + 1) % 4, game.starts + 50)
  assert.equal(points(view(game, cards, 0).scores[1]), 0)
  answer(game, cards, 0, 0, cards[0].answer, game.starts + 5200)
  assert.equal(view(game, cards, 0).solution?.earned, 105)
  assert.equal(view(game, cards, 1).solution?.earned, 0)
  assert.equal(points(game.scores[0]), 105)
  assert.equal(points(game.scores[1]), 0)
})

test('One shared minute, independent progress, no duplicate or late picks, no opponent solutions', () => {
  const game = createGame(players, 'live', '2026-12-21', 0, 'sprint')
  const cards = deck([], [], 'sprint')
  ready(game, cards, 0, 100)
  ready(game, cards, 1, 900)
  const end = game.due
  assert.equal(end - game.begin, 60000)
  const first = view(game, cards, 1).question
  assert.deepEqual(first, view(game, cards, 0).question)
  assert.equal(view(game, cards, 1).duration, 60000)
  for (let n = 0; n < 35; n++) {
    const v = view(game, cards, 0)
    assert.equal(v.round, n)
    assert.equal(v.due, end)
    assert.equal(v.choice, null)
    assert.equal(v.solution, undefined)
    assert(!answer(game, cards, 0, n, cards[n].answer, v.starts - 1))
    assert(answer(game, cards, 0, n, cards[n].answer, v.starts + 900))
    assert(!answer(game, cards, 0, n, cards[n].answer, v.starts + 950))
    assert.equal(view(game, cards, 0).sprint?.lastPoints, 110)
    const other = view(game, cards, 1)
    assert.equal(other.round, 0)
    assert.deepEqual(other.question, first)
    assert.equal(other.solution, undefined)
    assert.equal(other.choice, null)
  }
  assert.equal(new Set(cards.map((c) => c.id)).size, cards.length)
  assert.equal(points(game.scores[0]), 3850)
  const miss = (cards[0].answer + 1) % 4
  answer(game, cards, 1, 0, miss, end - 5000)
  const paused = view(game, cards, 1)
  assert.deepEqual(paused.solution?.choices, [miss])
  assert.equal(paused.sprint?.lastPoints, 0)
  assert.equal(nextDeadline(game), end - 2000)
  assert(!answer(game, cards, 1, 1, cards[1].answer, end - 2001))
  advance(game, cards, end - 2000)
  assert.deepEqual(view(game, cards, 1).question, { stem: cards[1].en.stem, options: cards[1].en.options })
  assert(answer(game, cards, 1, 1, cards[1].answer, end - 1))
  assert(!answer(game, cards, 0, 35, 0, end))
  advance(game, cards, end + 700)
  assert.equal(view(game, cards, 1).elapsed, 60000)
  assert.equal(view(game, cards, 1).scores[0].attempts, 2)
  assert.equal(view(game, cards, 0).verdict, 'win')
  assert.equal(view(game, cards, 1).verdict, 'loss')
})

test('Solo, recorded and bot Sprint opponents run on the same server clock', () => {
  for (const mode of ['practice', 'bot', 'recorded'] as const) {
    const cards = deck([], [], 'sprint')
    const game = createGame(
      mode === 'practice' ? [players[0]] : [players[0], { ...players[1], id: '' }],
      mode,
      '2026-12-21',
      0,
      'sprint',
    )
    if (mode === 'recorded') {
      game.ready[1] = true
      game.replay = [
        { option: cards[0].answer, ms: 1500 },
        { option: cards[1].answer, ms: 8000 },
      ]
    }
    ready(game, cards, 0, 0)
    assert.equal(game.due - game.starts, 60000)
    assert(!('botPick' in view(game, cards, 0)))
    if (mode !== 'practice') {
      advance(game, cards, nextDeadline(game))
      assert.equal(view(game, cards, 0).scores[1].attempts, 1)
      assert.equal(view(game, cards, 0).round, 0)
      assert.equal(view(game, cards, 0).solution, undefined)
    }
    advance(game, cards, game.due + 200)
    assert.equal(game.phase, 'done')
    if (mode === 'recorded') assert.equal(points(game.scores[1]), 215)
    if (mode === 'bot') assert(game.sprint![1].round >= 5)
  }
})
