import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bollywood } from '../server/src/bollywood.js'
import { dailyDeck, deck, factCard, recentLimit } from '../server/src/questions.js'
import { durations, isQuiz } from '../shared/game.js'

const ids = new Set(bollywood.map((q) => q.id))

test('Bollywood questions have unique prompts, source pages and four distinct choices', () => {
  assert.ok(isQuiz('bollywood'))
  assert.ok(bollywood.length >= 100)
  assert.equal(ids.size, bollywood.length)
  assert.equal(new Set(bollywood.map((q) => q.stem)).size, bollywood.length)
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

test('A new player can complete 22 Bollywood matches before seeing a question twice', () => {
  const recent: string[] = []
  for (let game = 0; game < 22; game++) {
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
  const india = [...deck([], [], 'gk'), ...dailyDeck([])]
  assert.ok(india.every((card) => card.category === 'gk' && !ids.has(card.id)))
})
