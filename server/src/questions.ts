import { randomInt } from 'node:crypto'
import bank from '../content/questions.json' with { type: 'json' }
import type { Category, Question } from '../../shared/game.js'
import { facts, type Fact } from './india.js'
import { families, type Family, type Level } from './problems.js'

export type Card = {
  id: string
  version: number
  category: Category
  level: Level
  en: Question & { explanation: string }
  answer: number
  source?: string
}

// Both players' histories count. Each completed match contributes exactly five IDs.
export const recentLimit = 100 * 5
const originals = bank as Card[]
const knowledge = [
  ...facts,
  ...originals
    .filter((c) => c.category === 'gk')
    .map((c) => ({
      id: c.id,
      topic: 'starter',
      level: c.level,
      stem: c.en.stem,
      correct: c.en.options[c.answer],
      alternatives: c.en.options.filter((_, i) => i !== c.answer),
      explanation: c.en.explanation,
      source: c.source!,
    })),
]
const topicById = new Map(knowledge.map((f) => [f.id, f.topic]))
function pick<T>(list: T[]) {
  return list[randomInt(list.length)]
}
function shuffled<T>(input: T[]) {
  const out = input.slice()
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}
function mix(card: Card): Card {
  const options = shuffled(card.en.options)
  return { ...card, answer: options.indexOf(card.en.options[card.answer]), en: { ...card.en, options } }
}

export function factCard(f: Fact): Card {
  return mix({
    id: f.id,
    category: 'gk',
    level: f.level,
    source: f.source,
    version: 1,
    answer: 0,
    en: {
      stem: f.stem,
      explanation: f.explanation,
      options: [f.correct, ...shuffled(f.alternatives).slice(0, 3)],
    },
  })
}

export function problemCard(f: Family, index: number): Card {
  const [stem, answer, working, step = 1, maximum = Infinity] = f.render(index)
  // Vary the answer's position even when options are sorted by value.
  const below = Math.min(3, Math.floor((answer - 1) / step))
  const above = Math.min(3, Math.floor((maximum - answer) / step))
  const first = answer - step * randomInt(3 - above, below + 1)
  const options = Array.from({ length: 4 }, (_, i) => String(first + i * step))
  return mix({
    id: f.key + '.' + index,
    version: 1,
    category: f.category,
    level: f.level,
    answer: options.indexOf(String(answer)),
    en: { stem, options, explanation: `${working} = ${answer}.` },
  })
}

export function deck(recent: string[], rival: string[] = []): Card[] {
  const seen = new Set([...recent, ...rival])
  const last = [...recent.slice(0, 10), ...rival.slice(0, 10)]
  const topics = new Set(last.map((id) => topicById.get(id) ?? id.split('.')[0]))
  const levels = shuffled<Level>(['E', 'M', 'M', 'M', 'H'])
  const available = knowledge.filter((f) => !seen.has(f.id))
  const cards: Card[] = []
  for (let i = 0; i < 2; i++) {
    // Swap slots if a difficulty is exhausted. Never sacrifice freshness for difficulty.
    const slot = levels.findIndex((level) => available.some((f) => f.level === level))
    const [level] = levels.splice(slot < 0 ? 0 : slot, 1)
    const tier = available.filter((f) => f.level === level)
    const pool = tier.length ? tier : available
    const fresh = pool.filter((f) => !topics.has(f.topic))
    const f = pick(fresh.length ? fresh : pool)
    cards.push(factCard(f))
    topics.add(f.topic)
    available.splice(available.indexOf(f), 1)
  }
  const used = new Set<string>()
  for (const category of ['maths', 'maths', 'logic'] as const) {
    const level = levels.pop()!
    const starter = originals.filter((q) => q.category === category && q.level === level && !seen.has(q.id))
    if (starter.length && randomInt(5) === 0) {
      const item = pick(starter)
      seen.add(item.id)
      cards.push(mix(item))
      continue
    }
    const pool = families.filter((f) => f.category === category && f.level === level && !used.has(f.key))
    const fresh = pool.filter((f) => !topics.has(f.key))
    // Random starting point, bounded scan. No need to generate the entire bank.
    for (const f of [...shuffled(fresh), ...shuffled(pool.filter((f) => topics.has(f.key)))]) {
      const start = randomInt(f.size)
      let offset = 0
      while (offset < f.size && seen.has(f.key + '.' + ((start + offset) % f.size))) offset++
      if (offset === f.size) continue
      cards.push(problemCard(f, (start + offset) % f.size))
      used.add(f.key)
      break
    }
  }
  return shuffled(cards)
}
