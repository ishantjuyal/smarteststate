import { randomUUID } from 'node:crypto'
import type { Card } from './questions.js'
export { deck, type Card } from './questions.js'
import type { Category, Lang, MatchView, Mode, Reason, Score } from '../../shared/game.js'

export const durations: Record<Category, number> = { maths: 18000, gk: 12000, logic: 20000 }
export const now = () => Math.floor(performance.timeOrigin + performance.now())
const dayMs = 86400000
export function calendar(ms: number) {
  const date = new Date(ms + 19800000) // IST
  const day = date.toISOString().slice(0, 10)
  const monday = +date - ((date.getUTCDay() + 6) % 7) * dayMs
  return {
    day,
    season: new Date(monday).toISOString().slice(0, 10),
    previous: new Date(monday - 7 * dayMs).toISOString().slice(0, 10),
  }
}
export type Player = { id: string; team: string; lang: Lang }
export type Picked = { option: number; ms: number }
export type Game = {
  id: string
  mode: Mode
  season: string
  players: Player[]
  phase: MatchView['phase']
  round: number
  ready: boolean[]
  starts: number
  due: number
  begin: number
  end: number
  picks: (Picked | null)[][]
  scores: Score[]
  reason?: Reason
  replay?: (Picked | null)[]
}
export function createGame(players: Player[], mode: Mode, season: string, time: number): Game {
  return {
    id: randomUUID(),
    season,
    mode,
    players,
    phase: 'paired',
    round: 0,
    ready: players.map(() => false),
    starts: 0,
    due: time + 12000,
    begin: 0,
    end: 0,
    picks: [],
    scores: players.map(() => ({ correct: 0, ms: 0 })),
  }
}
export function verdict(a: Score, b: Score) {
  if (a.correct !== b.correct) return a.correct > b.correct ? 'win' : 'loss'
  if (!a.correct || Math.abs(a.ms - b.ms) <= 500) return 'draw'
  return a.ms < b.ms ? 'win' : 'loss'
}
function open(g: Game, cards: Card[], time: number) {
  g.phase = 'round'
  g.starts = time + 400
  if (!g.begin) g.begin = g.starts
  g.due = g.starts + durations[cards[g.round].category]
  g.picks.push(g.players.map(() => null))
}
function reveal(g: Game, cards: Card[], time: number) {
  const picks = g.picks[g.round]
  if (g.replay) picks[1] = g.replay[g.round]
  picks.forEach((pick, i) => {
    if (pick && pick.option === cards[g.round].answer) {
      g.scores[i].correct++
      g.scores[i].ms += pick.ms
    }
  })
  g.phase = 'reveal'
  g.due = time + 2000
  g.end = time
}
export function ready(g: Game, cards: Card[], side: number, time: number) {
  if (g.phase !== 'paired' || time >= g.due || g.ready[side]) return false
  g.ready[side] = true
  if (g.ready.every(Boolean)) open(g, cards, time)
  return true
}
export function answer(g: Game, cards: Card[], side: number, round: number, option: number, time: number) {
  if (
    g.phase !== 'round' ||
    g.round !== round ||
    time < g.starts ||
    time >= g.due ||
    !Number.isInteger(option) ||
    option < 0 ||
    option > 3 ||
    g.picks[round][side]
  )
    return false
  g.picks[round][side] = { option, ms: time - g.starts }
  if (g.replay || g.picks[round].every(Boolean)) reveal(g, cards, time)
  return true
}
export function advance(g: Game, cards: Card[], time: number) {
  if (time < g.due) return
  if (g.phase === 'paired') g.phase = 'aborted'
  else if (g.phase === 'round') reveal(g, cards, time)
  else if (g.phase === 'reveal') {
    if (g.round + 1 === cards.length) g.phase = 'done'
    else {
      g.round++
      open(g, cards, time)
    }
  }
}
// Explicit allowlist. No future questions, guest IDs, opponent picks or key before reveal.
export function view(g: Game, cards: Card[], side: number): MatchView {
  const { phase, round, id, mode, season, starts, due, reason } = g
  const order = g.players.length === 1 ? [0] : [side, 1 - side]
  const lang = g.players[side].lang
  const card = cards[round]
  const { stem, options, explanation } = card.en
  const result: MatchView = {
    id,
    mode,
    season,
    phase,
    lang,
    round,
    starts,
    due,
    reason,
    category: card.category,
    duration: durations[card.category],
    scores: order.map((i) => g.scores[i]),
    teams: order.map((i) => g.players[i].team),
    choice: g.picks[round]?.[side]?.option ?? null,
    elapsed: Math.max(0, g.end - g.begin),
  }
  if (phase === 'round' || phase === 'reveal') result.question = { stem, options }
  if (phase === 'reveal')
    result.solution = {
      option: card.answer,
      explanation,
      choices: order.map((i) => g.picks[round][i]?.option ?? null),
    }
  if (phase === 'done' && result.scores.length === 2)
    result.verdict = verdict(result.scores[0], result.scores[1])
  return result
}
