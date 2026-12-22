import { randomInt, randomUUID } from 'node:crypto'
import type { Card } from './questions.js'
export { deck, type Card } from './questions.js'
import {
  durations,
  type Lang,
  type MatchView,
  type Mode,
  type Quiz,
  type Reason,
  type Score,
} from '../../shared/game.js'

export { durations }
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
  quiz: Quiz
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
  botPick?: Picked
}
export function createGame(
  players: Player[],
  mode: Mode,
  season: string,
  time: number,
  quiz: Quiz = 'mixed',
): Game {
  return {
    id: randomUUID(),
    season,
    mode,
    quiz,
    players,
    phase: 'paired',
    round: 0,
    ready: players.map((_, i) => mode === 'bot' && i === 1),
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
  if (g.mode === 'bot') {
    // Decide once before any human answer. Persist the decision for reconnects
    // and server restarts, and keep it out of both players' public views.
    const { level, answer } = cards[g.round]
    const accuracy = { E: 70, M: 50, H: 30 }[level]
    const option = randomInt(100) < accuracy ? answer : (answer + randomInt(1, 4)) % 4
    const ms = { E: 2000, M: 3000, H: 4000 }[level] + randomInt(4001)
    g.botPick = { option, ms }
  }
}
// A bot's turn wakes the same worker as any other deadline. Never shorten
// the human player's answer window or expose the scheduled time to clients.
export function nextDeadline(g: Game) {
  if (g.phase === 'round' && g.botPick && !g.picks[g.round][1]) return g.starts + g.botPick.ms
  return g.due
}
function lockBot(g: Game, time: number) {
  if (g.botPick && time >= g.starts + g.botPick.ms) g.picks[g.round][1] = g.botPick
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
  delete g.botPick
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
  lockBot(g, time)
  if (g.replay || g.picks[round].every(Boolean)) reveal(g, cards, time)
  return true
}
export function advance(g: Game, cards: Card[], time: number) {
  if (g.phase === 'round' && g.botPick) {
    lockBot(g, time)
    if (g.picks[g.round].every(Boolean)) return reveal(g, cards, time)
  }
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
    quiz: g.quiz ?? 'mixed',
    round,
    starts,
    due,
    reason,
    category: card.category,
    duration: phase === 'round' ? due - starts : durations[card.category],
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
