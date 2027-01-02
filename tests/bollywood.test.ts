import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bollywood } from '../server/src/bollywood.js'
import {
  approvedDaily,
  completeEditions,
  dailyDeck,
  dailyMatchIds,
  deck,
  factCard,
  recentLimit,
  releasedFilms,
} from '../server/src/questions.js'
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
    assert.ok(cards.every((card) => !card.expert))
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

test('The Big Ten uses only fresh questions, reserving the final slot for an expert', () => {
  const used = new Set<string>()
  const stems = new Set(bollywood.map((q) => q.stem))
  const editions = completeEditions(approvedDaily)
  assert.ok(editions >= 28)
  for (let day = 0; day < editions; day++) {
    const cards = dailyDeck(used)
    assert.ok(cards)
    assert.equal(cards.length, dailyCount)
    assert.equal(cards.map((card) => (card.expert ? 'X' : card.level)).join(''), 'EEEMMMMHHX')
    assert.deepEqual(
      dailyMatchIds(cards),
      cards.map((c) => c.id),
    )
    for (const card of cards) {
      assert.ok(!ids.has(card.id) && !used.has(card.id), card.id)
      assert.ok(!stems.has(card.en.stem), card.en.stem)
      assert.ok(card.en.topic && card.en.explanation)
      assert.equal(new Set(card.en.options).size, 4)
      used.add(card.id)
      stems.add(card.en.stem)
    }
  }
  assert.equal(dailyDeck(used), undefined)
})

test('A short tier holds the edition for more stock, even with a full match bank', () => {
  assert.equal(dailyDeck(new Set(), []), undefined)
  for (const level of ['E', 'M', 'H', 'X']) {
    assert.equal(completeEditions(approvedDaily.filter((f) => f.level !== level)), 0)
    const used = new Set(approvedDaily.filter((f) => f.level === level).map((f) => f.id))
    assert.equal(dailyDeck(used), undefined)
  }
})

test('Closed editions expand matches, respect both histories and keep expert cards on the bot scale', () => {
  const cards = dailyDeck(new Set())!
  const closed = new Set(cards.map((c) => c.id))
  assert.deepEqual(releasedFilms(new Set()), bollywood)
  const films = releasedFilms(closed)
  assert.equal(films.length, bollywood.length + dailyCount)
  assert.equal(films.find((q) => q.id === cards[9].id)?.level, 'H')
  const fresh = deck([...ids], [], 'bollywood', films)
  assert.ok(fresh.every((card) => closed.has(card.id) && !card.expert))
  for (const [a, b] of [
    [[], [...closed]],
    [[...closed], []],
  ]) {
    assert.ok(deck(a, b, 'bollywood', films).every((card) => ids.has(card.id)))
  }
  assert.ok(deck([], [], 'gk', films).every((card) => !closed.has(card.id)))
})
