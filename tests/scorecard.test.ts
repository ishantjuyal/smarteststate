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
