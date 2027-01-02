import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { bollywood, dailyLevels, type DailyFact } from '../server/src/bollywood.js'
import { bollywoodQuestions } from '../web/src/practiceTrivia.js'

const topics = new Set([
  'cast',
  'character',
  'plot',
  'title',
  'location',
  'director',
  'credits',
  'sport',
  'adaptation',
  'music',
])
const date = /^\d{4}-\d\d-\d\d$/
const normalize = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '')
// A rewritten clue can still ask for the very same credit on the same film.
const sourceAnswer = (q: DailyFact) => {
  const url = new URL(q.source)
  return url.origin + url.pathname.replace(/\/$/, '') + '#' + normalize(q.correct.replace(/[’']s$/i, ''))
}
const read = (path: string): DailyFact[] => JSON.parse(readFileSync(path, 'utf8'))
const fields = 'alternatives,correct,explanation,id,level,source,stem,topic'
const labels = { E: 'Easy', M: 'Moderate', H: 'Difficult', X: 'Bollywood expert' }
const split = '70 drafts · 21 easy · 28 moderate · 14 difficult · 7 Bollywood expert.'
const oldSplit = '70 drafts · 42 easy · 28 medium.'

export function validateQuestions(batch: DailyFact[], previous: DailyFact[], weekly = true, legacy = false) {
  assert(Array.isArray(batch) && (!weekly || batch.length === 70), 'Expected exactly 70 questions')
  const ids = new Set(previous.map((q) => q.id))
  const facts = new Set(previous.map(sourceAnswer))
  const stems = new Set([
    ...previous.map((q) => normalize(q.stem)),
    ...bollywoodQuestions.map(([s]) => normalize(s)),
  ])
  for (const [i, q] of batch.entries()) {
    const where = 'Question ' + (i + 1)
    assert(q && Object.keys(q).sort().join(',') === fields, where + ' has missing or extra fields')
    assert(Array.isArray(q.alternatives) && q.alternatives.length === 3, where + ' needs three alternatives')
    for (const value of [q.id, q.stem, q.correct, ...q.alternatives, q.source, q.explanation]) {
      assert(
        typeof value === 'string' && value.trim() === value && normalize(value) && !/[\r\n<>]/.test(value),
        where + ' contains empty or invalid text',
      )
    }
    assert(
      /^bollywood\.[a-z0-9]+(?:-[a-z0-9]+)*$/.test(q.id) && !ids.has(q.id),
      where + ' has an invalid or duplicate ID',
    )
    assert(!stems.has(normalize(q.stem)), where + ' repeats a question')
    assert(
      topics.has(q.topic) && dailyLevels.includes(q.level),
      where + ' has an unknown topic or difficulty',
    )
    assert(
      new Set([q.correct, ...q.alternatives].map(normalize)).size === 4,
      where + ' has duplicate answers',
    )
    const url = new URL(q.source)
    assert(
      url.protocol === 'https:' && !url.username && !url.password && url.pathname !== '/',
      where + ' needs a direct HTTPS source',
    )
    assert(!facts.has(sourceAnswer(q)), where + ' repeats the same source and answer')
    facts.add(sourceAnswer(q))
    ids.add(q.id)
    stems.add(normalize(q.stem))
  }
  if (!weekly) return
  for (const level of new Set(dailyLevels)) {
    const expected = legacy
      ? { E: 42, M: 28, H: 0, X: 0 }[level]
      : dailyLevels.filter((l) => l === level).length * 7
    assert.equal(batch.filter((q) => q.level === level).length, expected, legacy ? oldSplit : split)
  }
}

// Show every field to the reviewer. Only a change to a checkbox is an approval.
function sheet(day: string, batch: DailyFact[], legacy: boolean) {
  const escape = (s: string) => s.replace(/[\\*_\[\]`]/g, '\\$&')
  const lines = [
    '# The Big Ten · Bollywood · ' + day,
    (legacy ? oldSplit : split) +
      ' Tick the questions to accept by changing [ ] to [x] on their approval lines. Leave the rest blank. Save, then run `npm run questions:approve -- ' +
      day +
      '` to add only those questions to the local server bank.',
  ]
  for (const [i, q] of batch.entries()) {
    if (i % 10 === 0) lines.push('## Questions ' + (i + 1) + '–' + (i + 10))
    lines.push(
      '- [ ] **' + (i + 1) + '. ' + escape(q.stem) + '**',
      '  **' + escape(q.correct) + '** · Other choices — ' + q.alternatives.map(escape).join(' / '),
      '  ' + escape(q.explanation),
      '  [Check source](<' +
        q.source +
        '>) · ' +
        (legacy && q.level === 'M' ? 'Medium' : labels[q.level]) +
        ' · ' +
        q.topic +
        ' · `' +
        q.id +
        '`',
    )
  }
  return lines.join('\n\n') + '\n'
}

export function processBatch(mode: string, day: string, root = process.cwd()) {
  assert(mode === 'review' || mode === 'approve', 'Use review or approve')
  assert(
    date.test(day) && new Date(day).toISOString().slice(0, 10) === day,
    'Supply the batch date YYYY-MM-DD',
  )
  const folder = join(root, '.local/bollywood-review')
  const review = join(folder, day + '.md')
  const bank = join(root, 'server/content/daily-bollywood.json')
  const batch = read(join(folder, day + '.json'))
  const approved = read(bank)
  validateQuestions(approved, bollywood, false)
  const previous = readdirSync(folder)
    .filter((name) => name.endsWith('.json') && date.test(name.slice(0, -5)) && name < day)
    .flatMap((name) => read(join(folder, name)))
  const existing = new Map(approved.map((q) => [q.id, q]))
  // Allow an unchanged, partially accepted batch to be completed later.
  const others = approved.filter((q) => !batch.some((draft) => isDeepStrictEqual(q, draft)))
  const saved = existsSync(review) ? readFileSync(review, 'utf8').replace(/\r\n/g, '\n') : ''
  // An outstanding review must still match its original sheet byte for byte.
  const legacy = saved.includes(oldSplit)
  validateQuestions(batch, [...bollywood, ...others, ...previous], true, legacy)
  const expected = sheet(day, batch, legacy)
  const selected = new Set<number>()
  const plain = saved.replace(/^- \[[xX]\] \*\*(\d+)\./gm, (_, number) => {
    selected.add(Number(number))
    return '- [ ] **' + number + '.'
  })
  if (mode === 'review') {
    if (plain !== expected) {
      assert(!selected.size, 'Save your decisions and clear checked boxes before refreshing a changed draft')
      writeFileSync(review, expected)
    }
    return review
  }
  assert(
    plain === expected,
    'Review is missing or differs from the draft. Regenerate and review before approving.',
  )
  assert(selected.size, 'No questions checked for approval')
  const additions = batch.filter((q, i) => selected.has(i + 1) && !existing.has(q.id))
  if (additions.length) {
    const temp = bank + '.' + process.pid + '.tmp'
    writeFileSync(temp, JSON.stringify([...approved, ...additions], null, 2) + '\n', { flag: 'wx' })
    renameSync(temp, bank)
  }
  return 'Added ' + additions.length + ' questions to the local daily bank. Nothing was deployed.'
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(processBatch(process.argv[2], process.argv[3]))
}
