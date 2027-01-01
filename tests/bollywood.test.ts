import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bollywood } from '../server/src/bollywood.js'
import { dailyDeck, dailyMatchIds, deck, factCard, recentLimit } from '../server/src/questions.js'
import { dailyCount } from '../shared/daily.js'
import { durations, isQuiz } from '../shared/game.js'

const ids = new Set(bollywood.map((q) => q.id))

test('Bollywood questions have unique prompts, source pages and four distinct choices', () => {
  assert.ok(isQuiz('bollywood'))
  assert.ok(bollywood.length >= 120)
  assert.equal(ids.size, bollywood.length)
  const prompts = bollywood.map((q) => q.stem.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''))
  assert.equal(new Set(prompts).size, bollywood.length)
  assert.equal(new Set(bollywood.map((q) => q.source)).size, bollywood.length)
  for (const fact of bollywood) {
    const card = factCard(fact)
    assert.equal(card.category, 'gk')
    assert.equal(durations[card.category], 20_000)
    assert.ok(card.en.stem && card.en.explanation && card.en.topic, fact.id)
    assert.equal(new URL(card.source!).protocol, 'https:')
    assert.equal(card.en.options.length, 4)
    assert.equal(new Set(card.en.options).size, 4)
    assert.equal(card.en.options[card.answer], fact.correct)
  }
})

test('A new player can complete 24 Bollywood matches before seeing a question twice', () => {
  const recent: string[] = []
  for (let game = 0; game < 24; game++) {
    const cards = deck(recent, [], 'bollywood')
    assert.match(cards.map((card) => card.level).join(''), /^EME[MH]E$/)
    for (const { id } of cards) {
      assert.ok(ids.has(id))
      assert.ok(!recent.includes(id), id)
      recent.unshift(id)
    }
  }
})

test('Bollywood considers both histories and recycles old questions within their own quiz', () => {
  const histories = [[], [], [], []] as string[][]
  for (let n = 0; n < 300; n++) {
    const first = n % histories.length
    const second = (first + 1 + (Math.floor(n / histories.length) % 3)) % histories.length
    const cards = deck(histories[first], histories[second], 'bollywood')
    const selected = cards.map((c) => c.id)
    assert.equal(new Set(selected).size, 5)
    for (const i of [first, second]) {
      assert.ok(selected.every((id) => ids.has(id) && !histories[i].slice(0, 15).includes(id)))
      histories[i] = [...selected, ...histories[i]].slice(0, recentLimit)
    }
  }
  const india = deck([], [], 'gk')
  assert.ok(india.every((card) => card.category === 'gk' && !ids.has(card.id)))
})

test('The Big Ten can run on Bollywood alone, with a week between repeats even after the bank runs out', () => {
  let history: string[] = []
  for (let day = 0; day < 30; day++) {
    const cards = dailyDeck(history, [])
    const selected = cards.map((card) => card.id)
    assert.equal(new Set(selected).size, dailyCount)
    assert.equal(cards.filter((card) => card.level === 'E').length, 6)
    assert.equal(cards.filter((card) => card.level === 'M').length, 4)
    assert.ok(selected.every((id) => ids.has(id) && !history.slice(0, 7 * dailyCount).includes(id)))
    if (day < 10) assert.ok(selected.every((id) => !history.includes(id)))
    if (day === 0) assert.ok(new Set(cards.map((card) => card.en.topic)).size >= 6)
    history = [...new Set([...selected, ...history])]
  }
})

test('A reviewed batch supplies seven whole editions before falling back to unused match questions', () => {
  const approved = [
    ...bollywood.filter((f) => f.level === 'E').slice(0, 42),
    ...bollywood.filter((f) => f.level === 'M').slice(0, 28),
  ].map((f) => ({ ...f, id: 'bollywood.reviewed.' + f.id }))
  const pending = new Set(approved.map((f) => f.id))
  let history: string[] = []
  for (let day = 0; day < 7; day++) {
    const cards = dailyDeck(history, approved)
    assert.equal(cards.length, dailyCount)
    for (const card of cards) assert.ok(pending.delete(card.id))
    history = [...cards.map((card) => card.id), ...history]
  }
  assert.equal(pending.size, 0)
  assert.ok(dailyDeck(history, approved).every((card) => ids.has(card.id)))
  const partial = dailyDeck([], approved.slice(0, 2))
  assert.equal(partial.filter((card) => ids.has(card.id)).length, 8)
  assert.deepEqual(
    dailyMatchIds(partial),
    partial.filter((card) => ids.has(card.id)).map((card) => card.id),
  )
})
