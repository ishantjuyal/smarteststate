import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { processBatch, validateQuestions } from '../scripts/bollywood-review.js'
import { bollywood, type DailyFact } from '../server/src/bollywood.js'
import approved from '../server/content/daily-bollywood.json' with { type: 'json' }

function sample(): DailyFact[] {
  return Array.from({ length: 70 }, (_, i) => ({
    id: 'bollywood.film-' + i,
    stem: 'Which actor appears in film ' + i + '?',
    correct: 'Actor ' + i,
    alternatives: ['Other A', 'Other B', 'Other C'],
    topic: 'cast',
    level: i < 21 ? 'E' : i < 49 ? 'M' : i < 63 ? 'H' : 'X',
    explanation: 'This actor plays the hero.',
    source: 'https://example.org/film/' + i,
  }))
}

test('The daily bank and weekly drafts have distinct valid questions', () => {
  validateQuestions(approved as DailyFact[], bollywood, false)
  const batch = sample()
  validateQuestions(batch, [])
  assert.throws(() =>
    validateQuestions(
      batch.map((q) => (q.level === 'X' ? { ...q, level: 'H' } : q)),
      [],
    ),
  )
  assert.throws(() => validateQuestions(batch.slice(1), []), /70/)
  assert.throws(() => validateQuestions(batch, [batch[0]]), /duplicate ID/)
  for (const change of [
    { source: 'http://unsafe.example/film' },
    { source: batch[1].source + '#cast', correct: batch[1].correct + '’s' },
    { stem: batch[1].stem.toUpperCase() },
    { alternatives: ['Actor 0', 'b', 'c'] },
    { level: 'M' as const },
    { topic: 'other' },
    { id: 'gk.test' },
  ]) {
    assert.throws(() => validateQuestions([{ ...batch[0], ...change }, ...batch.slice(1)], []))
  }
})

test('Review is private, rejects stale decisions, and imports only checked questions once', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'quiz-review-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const folder = join(root, '.local/bollywood-review')
  const day = '2027-01-04'
  const draft = join(folder, day + '.json')
  const bank = join(root, 'server/content/daily-bollywood.json')
  mkdirSync(folder, { recursive: true })
  mkdirSync(join(root, 'server/content'), { recursive: true })
  writeFileSync(bank, '[]')
  const batch = sample()
  writeFileSync(draft, JSON.stringify(batch))
  const approve = () => processBatch('approve', day, root)
  assert.throws(approve, /missing/)
  const file = processBatch('review', day, root)
  const markdown = readFileSync(file, 'utf8')
  assert.equal(markdown.match(/^- \[ \]/gm)?.length, 70)
  assert.equal(markdown.match(/· Difficult ·/g)?.length, 14)
  assert.equal(markdown.match(/· Bollywood expert ·/g)?.length, 7)
  assert.throws(approve, /No questions checked/)
  writeFileSync(file, markdown.replace('- [ ]', '- [x]'))
  writeFileSync(draft, JSON.stringify([{ ...batch[0], correct: 'Changed' }, ...batch.slice(1)]))
  assert.throws(approve, /differs/)
  assert.equal(readFileSync(bank, 'utf8'), '[]')
  writeFileSync(draft, JSON.stringify(batch))
  processBatch('review', day, root)
  assert.match(approve(), /Added 1 /)
  assert.match(approve(), /Added 0 /)
  assert.deepEqual(JSON.parse(readFileSync(bank, 'utf8')), [batch[0]])
  writeFileSync(join(folder, '2027-01-11.json'), JSON.stringify(batch))
  assert.throws(() => processBatch('review', '2027-01-11', root), /duplicate ID/)
})
