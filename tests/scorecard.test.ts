import test from 'node:test'
import assert from 'node:assert/strict'
import { scorecard } from '../web/src/scorecard.js'

test('Five-question shares describe the personal total and offer a tie on a perfect score', () => {
  const result = { quiz: 'maths', label: 'Maths', lang: 'en' } as const
  const origin = 'https://quiz.test'
  const zero = scorecard({ ...result, correct: 0 }, origin)
  assert.match(zero.text, /0\/5\n⬜⬜⬜⬜⬜/)
  assert.equal(zero.url, origin + '/?ref=match&quiz=maths')
  const perfect = scorecard({ ...result, correct: 5 }, origin)
  assert.match(perfect.text, /5\/5\n🟩🟩🟩🟩🟩\n\nCan you match it\?/)
})

test('Sprint shares use a one-minute total without a five-question limit', () => {
  const en = scorecard(
    { quiz: 'sprint', label: 'Maths Sprint', lang: 'en', correct: 14 },
    'https://quiz.test',
  )
  const hi = scorecard(
    { quiz: 'sprint', label: 'गणित स्प्रिंट', lang: 'hi', correct: 14 },
    'https://quiz.test',
  )
  assert.match(en.text, /14 correct in 60 seconds/)
  assert.match(hi.text, /60 सेकंड में सही जवाब · 14/)
  assert.doesNotMatch(en.text + hi.text, /🟩|⬜|\/5/)
  assert.equal(hi.url, 'https://quiz.test/?ref=match&quiz=sprint')
})

test('The Big Ten keeps pre-switch India results shareable as India trivia', () => {
  const card = scorecard(
    {
      quiz: 'gk',
      label: 'The Big Ten',
      lang: 'en',
      correct: 8,
      daily: {
        quiz: 'gk',
        day: '2026-12-26',
        streak: 7,
        phase: 'done',
        results: [true, true, false, true, true, true, true, true, true, false],
      },
    },
    'https://quiz.test',
  )
  assert.match(
    card.summary,
    /Big Head Club · The Big Ten · 26 Dec 2026 · 8\/10 · Certified Big Head · 7-day streak/,
  )
  assert.equal(card.text, "Today's Big Head Club Challenge\n8/10\n🟩🟩⬜🟩🟩\n🟩🟩🟩🟩⬜")
  assert.equal(card.url, 'https://quiz.test/?ref=match&quiz=gk&daily=2026-12-26')
})

test('Bollywood daily shares identify the quiz in both languages without giving away answers', () => {
  for (const lang of ['en', 'hi'] as const) {
    const card = scorecard(
      {
        quiz: 'bollywood',
        label: lang === 'hi' ? 'द बिग टेन · बॉलीवुड' : 'The Big Ten · Bollywood',
        lang,
        correct: 8,
        daily: {
          quiz: 'bollywood',
          day: '2026-12-31',
          streak: 2,
          phase: 'done',
          results: [true, true, false, true, true, true, true, true, true, false],
        },
      },
      'https://quiz.test',
    )
    const challenge =
      lang === 'hi' ? 'आज का Big Head Club चैलेंज · बॉलीवुड' : "Today's Big Head Club Challenge · Bollywood"
    assert.equal(card.text, challenge + '\n8/10\n🟩🟩⬜🟩🟩\n🟩🟩🟩🟩⬜')
    assert.equal(card.url, 'https://quiz.test/?ref=match&quiz=bollywood&daily=2026-12-31')
  }
})
