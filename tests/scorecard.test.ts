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

test('A share name appears only in the chosen caption and preview, never in the link', () => {
  const result = { quiz: 'bollywood', label: 'Bollywood', lang: 'en', correct: 4 } as const
  const daily = { day: '2027-01-01', phase: 'done', results: Array(10).fill(true), streak: 3 } as const
  for (const game of [result, { ...result, correct: 10, daily }, { ...result, quiz: 'sprint' as const }]) {
    const origin = 'https://quiz.test'
    const before = scorecard(game, origin)
    const named = scorecard({ ...game, name: 'Asha Rao' }, origin)
    assert.equal(named.name, 'Asha Rao')
    assert.match(named.summary, /Asha Rao · /)
    assert.match(named.text, /Asha Rao · /)
    assert.equal(named.url, before.url)
    assert.doesNotMatch(named.url, /Asha/)
    assert.deepEqual(scorecard(game, origin), before)
    assert.doesNotMatch(before.text + before.summary, /Asha/)
  }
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
    /Big Head Quiz · The Big Ten · 26 Dec 2026 · 8\/10 · Certified Big Head · 7-day streak/,
  )
  assert.equal(card.text, "Today's Big Head Quiz Challenge\n8/10\n🟩🟩⬜🟩🟩\n🟩🟩🟩🟩⬜")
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
      lang === 'hi' ? 'आज का Big Head Quiz चैलेंज · बॉलीवुड' : "Today's Big Head Quiz Challenge · Bollywood"
    assert.equal(card.text, challenge + '\n8/10\n🟩🟩⬜🟩🟩\n🟩🟩🟩🟩⬜')
    assert.equal(card.url, 'https://quiz.test/?ref=match&quiz=bollywood&daily=2026-12-31')
  }
})

test('Timed daily shares use answering time on the card and invite friends to beat it', () => {
  const result = {
    quiz: 'bollywood',
    label: 'The Big Ten · Bollywood',
    correct: 10,
    daily: {
      day: '2027-01-02',
      streak: 3,
      phase: 'done',
      results: Array(10).fill(true),
      answerMs: 41000,
    },
  } as const
  const en = scorecard({ ...result, lang: 'en' }, 'https://quiz.test')
  assert.equal(
    en.text,
    "🎬 Daily Bollywood Quiz\n🟩🟩🟩🟩🟩\n🟩🟩🟩🟩🟩\n10/10 in 41 seconds.\nThink you're faster?",
  )
  assert.equal(en.time, '41 seconds')
  assert.match(en.summary, /10\/10 in 41 seconds · Perfect Ten · 3-day streak/)
  assert.equal(en.url, 'https://quiz.test/?ref=match&quiz=bollywood&daily=2027-01-02')

  const hi = scorecard(
    {
      ...result,
      label: 'द बिग टेन · बॉलीवुड',
      lang: 'hi',
      name: 'अनु',
      correct: 9,
      daily: { ...result.daily, results: [...Array(9).fill(true), false], answerMs: 41235 },
    },
    'https://quiz.test',
  )
  assert.equal(
    hi.text,
    '🎬 डेली बॉलीवुड क्विज़\n🟩🟩🟩🟩🟩\n🟩🟩🟩🟩⬜\nअनु · 41.235 सेकंड में 9/10।\nक्या आप और तेज़ हैं?',
  )
  assert.equal(hi.time, '41.235 सेकंड')
  assert.match(hi.summary, /अनु · 41\.235 सेकंड में 9\/10/)
  assert.equal(hi.url, en.url)
})
