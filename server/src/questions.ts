import { randomInt } from 'node:crypto'
import bank from '../content/questions.json' with { type: 'json' }
import dailyBollywood from '../content/daily-bollywood.json' with { type: 'json' }
import matchIds from '../content/bollywood-match-ids.json' with { type: 'json' }
import type { Category, Question, Quiz } from '../../shared/game.js'
import { facts, type Fact } from './india.js'
import { bollywood, dailyLevels, type DailyFact } from './bollywood.js'
import { sprintPatterns } from './sprint.js'
import { families, type Family, type Level } from './problems.js'

export type Card = {
  id: string
  version: number
  category: Category
  level: Level
  expert?: true
  en: Question & { explanation: string }
  answer: number
  source?: string
}

// Avoid recently seen prompts from both players. Keep a bounded history per guest.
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
// The ID is shared between the daily and later matches. The bot has three
// difficulty levels, so the daily expert question joins the hard pool.
function matchFact(f: DailyFact): Fact {
  return { ...f, level: f.level === 'X' ? 'H' : f.level }
}

// Pin this one-time release by ID. Reordering the bank, appending approved
// drafts or restarting a server must never put a match question in a daily.
const immediate = new Set(matchIds)
const approved = dailyBollywood as DailyFact[]
export const approvedDaily = approved.filter((f) => !immediate.has(f.id))
export const initialFilms = [...bollywood, ...approved.filter((f) => immediate.has(f.id)).map(matchFact)]
const topicById = new Map([...knowledge, ...bollywood, ...approved].map((f) => [f.id, f.topic]))

export function releasedFilms(
  closed: ReadonlySet<string>,
  reserved: ReadonlySet<string> = new Set(),
): Fact[] {
  return [
    ...initialFilms.filter((f) => !reserved.has(f.id)),
    ...approvedDaily.filter((f) => closed.has(f.id) && !reserved.has(f.id)).map(matchFact),
  ]
}

export function dailyMatchIds(cards: Card[]) {
  return cards.map((card) => card.id).filter((id) => topicById.has(id))
}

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

const topicLabels: Record<string, string> = {
  starter: 'India Trivia',
  capital: 'Capitals',
  city: 'Geography',
  metro: 'Geography',
  dance: 'Dance',
  reserve: 'Wildlife',
  food: 'Food',
  craft: 'Crafts',
  launch: 'Space',
  heritage: 'Heritage',
  unesco: 'History',
  president: 'History',
  event: 'Sports',
  edition: 'Sports',
  airport: 'Airports',
  river: 'Rivers',
  stadium: 'Cricket',
  border: 'Borders',
  cast: 'Cast',
  character: 'Characters',
  plot: 'Plot',
  title: 'Name the film',
  location: 'Settings',
  director: 'Directors',
  credits: 'Behind the scenes',
  sport: 'Sports films',
  adaptation: 'Adaptations',
  music: 'Film music',
}

export function factCard(f: DailyFact): Card {
  return mix({
    id: f.id,
    category: 'gk',
    level: f.level === 'X' ? 'H' : f.level,
    ...(f.level === 'X' && { expert: true }),
    source: f.source,
    version: 1,
    answer: 0,
    en: {
      stem: f.stem,
      topic: topicLabels[f.topic],
      explanation: f.explanation,
      options: [f.correct, ...shuffled(f.alternatives).slice(0, 3)],
    },
  })
}

export function completeEditions(stock: DailyFact[]) {
  return Math.min(
    ...[...new Set(dailyLevels)].map((level) =>
      Math.floor(
        stock.filter((q) => q.level === level).length / dailyLevels.filter((l) => l === level).length,
      ),
    ),
  )
}

// Do not fill a missing difficulty with an old daily or a match question.
// Leave partial sets in stock until another approved batch arrives.
export function dailyDeck(used: ReadonlySet<string>, approved = approvedDaily): Card[] | undefined {
  const stock = approved.filter((f) => !used.has(f.id))
  const days = completeEditions(stock)
  if (!days) return
  // Sampling every topic equally uses up the rare ones in the first week.
  // Spread bigger topics over the remaining days and aim for at most two
  // questions per topic in each edition, subject to the difficulty mix.
  const left = new Map<string, number>()
  for (const { topic } of stock) left.set(topic, (left.get(topic) ?? 0) + 1)
  const chosen: DailyFact[] = []
  const count = (f: DailyFact) => chosen.filter((c) => c.topic === f.topic).length
  for (const level of dailyLevels) {
    const pool = stock.filter((f) => f.level === level && !chosen.includes(f))
    const distinct = pool.filter((f) => !chosen.some((c) => c.correct === f.correct))
    const candidates = distinct.length ? distinct : pool
    const varied = candidates.filter((f) => count(f) < 2)
    const options = varied.length ? varied : candidates
    const urgent = options.filter((f) => left.get(f.topic)! > 2 * (days - 1))
    const common = options.filter((f) => count(f) === 0 && left.get(f.topic)! >= days)
    const next = pick(urgent.length ? urgent : common.length ? common : options)
    chosen.push(next)
    left.set(next.topic, left.get(next.topic)! - 1)
  }
  return chosen.map(factCard)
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

export function deck(
  recent: string[],
  rival: string[] = [],
  quiz: Quiz = 'mixed',
  films: Fact[] = initialFilms,
): Card[] {
  if (quiz === 'sprint') {
    const cards: Card[] = []
    extendSprint(cards, [...recent.slice(0, recentLimit), ...rival.slice(0, recentLimit)])
    return cards
  }
  // Keep the more recent occurrence across both histories. A GK-only player can
  // exhaust a tier within 100 games, so recycle the least recent facts first.
  const age = new Map<string, number>()
  for (const history of [recent, rival]) {
    history.forEach((id, i) => age.set(id, Math.min(i, age.get(id) ?? Infinity)))
  }
  const seen = new Set(age.keys())
  const last = [...recent.slice(0, 10), ...rival.slice(0, 10)]
  const topics = new Set(last.map((id) => topicById.get(id) ?? id.split('.')[0]))
  const trivia = quiz === 'bollywood' ? films : knowledge
  const picked: Fact[] = []
  function knowledgePick(level: Level) {
    let pool = trivia.filter((f) => f.level === level && !picked.includes(f))
    // The daily mix has fewer easy questions per game than the match mix.
    // Try an unseen question from another tier before repeating one.
    if (quiz === 'bollywood' && pool.every((f) => seen.has(f.id))) {
      const unseen = trivia.filter((f) => !seen.has(f.id) && !picked.includes(f))
      if (unseen.length) pool = unseen
    }
    const oldest = Math.max(...pool.map((f) => age.get(f.id) ?? Infinity))
    const available = pool.filter((f) => (age.get(f.id) ?? Infinity) === oldest)
    const distinct = available.filter((f) => !picked.some((p) => p.correct === f.correct))
    const choices = distinct.length ? distinct : available
    const varied = choices.filter((f) => !picked.some((p) => p.topic === f.topic))
    const options = varied.length ? varied : choices
    const fresh = options.filter((f) => !topics.has(f.topic))
    const candidates = fresh.length ? fresh : options
    // Give small topics a turn even when the bank contains many more cities or reserves.
    const topic = pick([...new Set(candidates.map((f) => f.topic))])
    const f = pick(candidates.filter((item) => item.topic === topic))
    picked.push(f)
    return f
  }
  let challenge: Level = randomInt(4) === 0 ? 'H' : 'M'
  if (quiz === 'bollywood') {
    // Every game needs a medium in round two. Save enough mediums to pair
    // with the remaining hard questions before recycling any of this smaller bank.
    const fresh = trivia.filter((f) => !seen.has(f.id))
    const hard = fresh.filter((f) => f.level === 'H').length
    const medium = fresh.filter((f) => f.level === 'M').length
    if (hard && medium <= hard + 1) challenge = 'H'
    else if (!hard && medium) challenge = 'M'
  } else if (!trivia.some((f) => f.level === challenge && !seen.has(f.id))) {
    challenge = challenge === 'M' ? 'H' : 'M'
  }
  if (quiz === 'gk' || quiz === 'bollywood') {
    const levels: Level[] = ['E', 'M', 'E', challenge, 'E']
    return levels.map((level) => factCard(knowledgePick(level)))
  }
  const levels: Level[] =
    quiz === 'maths' ? ['E', 'E', 'M', 'M', 'H'] : shuffled<Level>(['E', 'M', challenge === 'H' ? 'M' : 'H'])
  const cards: Card[] = []
  const used = new Set<string>()
  for (const [i, level] of levels.entries()) {
    const category = quiz === 'mixed' && i === 2 ? 'logic' : 'maths'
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
  if (quiz === 'maths') return cards
  // Leave at least one maths or logic round between the two GK questions.
  const rounds = shuffled(cards)
  const first = randomInt(3)
  rounds.splice(first, 0, factCard(knowledgePick(challenge)))
  rounds.splice(randomInt(first + 2, 5), 0, factCard(knowledgePick('E')))
  return rounds
}

// One shared sequence, extended in small blocks only as players reach it.
// Persisting the cards keeps the order and shuffled choices stable across
// reconnects, recordings and deployments. No fixed question count ends play.
export function extendSprint(cards: Card[], recent: string[] = []) {
  const seen = new Set([...recent, ...cards.map((c) => c.id)])
  const cycle: Level[] = ['E', 'M', 'M', 'H', 'E', 'M', 'H', 'M']
  for (let n = 0; n < 12; n++) {
    const index = cards.length
    const tier = index < 2 ? 'E' : cycle[(index - 1) % cycle.length]
    const choices = sprintPatterns.filter((f) => f.level === tier && f.key !== cards.at(-1)?.id.split('.')[0])
    // Give every player a short multiplication first and algebra by question four.
    const pattern =
      index === 0
        ? sprintPatterns[0]
        : index === 3 && cards[2].id.split('.')[0] !== 'sprint-integer'
          ? sprintPatterns[4]
          : choices[randomInt(choices.length)]
    let i = randomInt(pattern.size)
    const start = i
    while (seen.has(pattern.key + '.' + i)) {
      i = (i + 1) % pattern.size
      if (i === start) throw new Error('Sprint question family exhausted')
    }
    const card = problemCard(pattern, i)
    seen.add(card.id)
    cards.push(card)
  }
}
