import { randomInt, randomUUID } from 'node:crypto'
import { extendSprint, type Card } from './questions.js'
export { deck, type Card } from './questions.js'
import {
  defaultQuiz,
  durations,
  basePoints,
  speedBonus,
  sprintMs,
  wrongPauseMs,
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
export type Player = { id: string; name: string; lang: Lang }
export type Picked = { option: number; ms: number }
export type Game = {
  id: string
  mode: Mode
  friend?: boolean
  rematch?: { until: number; by?: number }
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
  earnedPoints?: (number | null)[]
  replay?: (Picked | null)[]
  botPick?: Picked
  sprint?: { round: number; starts: number; paused: boolean }[]
}
export function createGame(
  players: Player[],
  mode: Mode,
  season: string,
  time: number,
  quiz: Quiz = defaultQuiz,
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
    scores: players.map(() => ({ correct: 0, ms: 0, bonus: 0 })),
    sprint: quiz === 'sprint' ? players.map(() => ({ round: 0, starts: 0, paused: false })) : undefined,
  }
}
export function verdict(a: Score, b: Score) {
  if (a.correct !== b.correct) return a.correct > b.correct ? 'win' : 'loss'
  if ((a.bonus ?? 0) !== (b.bonus ?? 0)) return (a.bonus ?? 0) > (b.bonus ?? 0) ? 'win' : 'loss'
  if (!a.correct || Math.abs(a.ms - b.ms) <= 500) return 'draw'
  return a.ms < b.ms ? 'win' : 'loss'
}
function award(score: Score, pick: Picked) {
  score.correct++
  score.ms += pick.ms
  if (score.bonus !== undefined) score.bonus += speedBonus(pick.ms)
}
function planBot(card: Card) {
  const { level, answer } = card
  const accuracy = { E: 70, M: 50, H: 30 }[level]
  const option = randomInt(100) < accuracy ? answer : (answer + randomInt(1, 4)) % 4
  const ms = { E: 2000, M: 3000, H: 4000 }[level] + randomInt(4001)
  return { option, ms }
}
function open(g: Game, cards: Card[], time: number) {
  g.phase = 'round'
  g.starts = time + 400
  if (!g.begin) g.begin = g.starts
  if (g.sprint) {
    g.due = g.starts + sprintMs
    for (const cursor of g.sprint) cursor.starts = g.starts
  } else {
    g.due = g.starts + durations[cards[g.round].category]
    g.picks.push(g.players.map(() => null))
  }
  if (g.mode === 'bot') {
    // Decide once before any human answer. Persist the decision for reconnects
    // and server restarts, and keep it out of both players' public views.
    g.botPick = planBot(cards[g.round])
  }
}
// Sprint has a single fixed deadline. Each side consumes the same sequence
// independently. The server withholds the next card during a wrong-answer pause.
function sprintPick(g: Game, cards: Card[], side: number, pick: Picked) {
  const cursor = g.sprint![side]
  const round = cursor.round++
  const correct = pick.option === cards[round].answer
  g.picks[round] ??= g.players.map(() => null)
  g.picks[round][side] = pick
  if (correct) award(g.scores[side], pick)
  // A brief guard on correct taps also keeps held keys from racing through a game.
  cursor.starts += pick.ms + (correct ? 500 : wrongPauseMs)
  cursor.paused = !correct && !!g.players[side].id
  if (cursor.round === cards.length) extendSprint(cards)
  if (side === 1 && g.mode === 'bot') g.botPick = planBot(cards[cursor.round])
}
function automatedPick(g: Game) {
  return g.botPick ?? g.replay?.[g.sprint![1].round]
}
function advanceSprint(g: Game, cards: Card[], time: number) {
  const cursors = g.sprint!
  for (const c of cursors) if (c.paused && time >= c.starts) c.paused = false
  // Reproduce recorded pacing even if a worker resumes after a delay.
  let pick = automatedPick(g)
  while (pick && cursors[1].starts + pick.ms <= time && cursors[1].starts + pick.ms < g.due) {
    sprintPick(g, cards, 1, pick)
    pick = automatedPick(g)
  }
  if (time >= g.due) {
    g.phase = 'done'
    g.end = g.due
    delete g.botPick
  }
}
// Only Sprint needs to wake up for the bot's independent progress.
export function nextDeadline(g: Game) {
  if (g.phase === 'round' && g.sprint) {
    const pick = automatedPick(g)
    const next = pick ? g.sprint[1].starts + pick.ms : Infinity
    return Math.min(g.due, next, ...g.sprint.map((c) => (c.paused ? c.starts : Infinity)))
  }
  return g.due
}
function reveal(g: Game, cards: Card[], time: number) {
  const picks = g.picks[g.round]
  // Solo rounds run at the player's pace. The bot's preselected time is
  // used for scoring only, so answering quickly never incurs a wait.
  if (g.botPick) picks[1] = g.botPick
  if (g.replay) picks[1] = g.replay[g.round]
  picks.forEach((pick, i) => {
    if (pick && pick.option === cards[g.round].answer) award(g.scores[i], pick)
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
  const cursor = g.sprint?.[side]
  const start = cursor?.starts ?? g.starts
  if (
    g.phase !== 'round' ||
    (cursor?.round ?? g.round) !== round ||
    time < start ||
    time >= g.due ||
    !Number.isInteger(option) ||
    option < 0 ||
    option > 3 ||
    g.picks[round]?.[side]
  )
    return false
  const pick = { option, ms: time - start }
  if (cursor) {
    if (cursor.paused || !g.players[side].id) return false
    sprintPick(g, cards, side, pick)
    return true
  }
  g.picks[round][side] = pick
  if (g.botPick || g.replay || g.picks[round].every(Boolean)) reveal(g, cards, time)
  return true
}
export function advance(g: Game, cards: Card[], time: number) {
  if (g.phase === 'round' && g.sprint) return advanceSprint(g, cards, time)
  // A pre-update game may already have a human answer waiting for the bot.
  if (g.phase === 'round' && g.botPick && g.picks[g.round][0]) return reveal(g, cards, time)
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
  const { phase, id, mode, season, due, reason } = g
  const cursor = g.sprint?.[side]
  const round = cursor ? cursor.round - Number(cursor.paused) : g.round
  const starts = cursor?.starts ?? g.starts
  const order = g.players.length === 1 ? [0] : [side, 1 - side]
  const lang = g.players[side].lang
  const card = cards[round]
  const { stem, options, explanation } = card.en
  const result: MatchView = {
    id,
    mode,
    ...(g.friend && { friend: true }),
    season,
    phase,
    lang,
    quiz: g.quiz ?? 'mixed',
    round,
    starts,
    due,
    reason,
    category: card.category,
    duration: cursor ? sprintMs : phase === 'round' ? due - starts : durations[card.category],
    scores: order.map((i) => (g.sprint ? { ...g.scores[i], attempts: g.sprint[i].round } : g.scores[i])),
    // Pre-pivot matches have a team code but no public alias.
    players: order.map((i) => g.players[i].name ?? (g.players[i].id ? 'Player' : 'Chip')),
    choice: g.picks[round]?.[side]?.option ?? null,
    elapsed: Math.max(0, g.end - g.begin),
  }
  if (g.rematch && g.rematch.until > now()) {
    const { until, by } = g.rematch
    result.rematch = { until, status: by === undefined ? 'open' : by === side ? 'waiting' : 'offered' }
  }
  if (cursor) {
    const last = g.picks[cursor.round - 1]?.[side]
    result.sprint = {
      paused: cursor.paused,
      lastPoints: last
        ? last.option === cards[cursor.round - 1].answer
          ? basePoints + speedBonus(last.ms)
          : 0
        : undefined,
    }
  }
  if (phase === 'round' || phase === 'reveal')
    result.question = { stem, options, ...(card.en.topic && { topic: card.en.topic }) }
  if (phase === 'reveal' || (phase === 'round' && cursor?.paused)) {
    const own = g.picks[round][side]
    result.solution = {
      option: card.answer,
      explanation,
      choices: (cursor ? [side] : order).map((i) => g.picks[round][i]?.option ?? null),
      earned:
        g.scores[side].bonus === undefined
          ? undefined
          : own && own.option === card.answer
            ? basePoints + speedBonus(own.ms)
            : 0,
    }
  }
  if (phase === 'done') result.earnedPoints = g.earnedPoints?.[side] ?? 0
  if (phase === 'done' && result.scores.length === 2)
    result.verdict = verdict(result.scores[0], result.scores[1])
  return result
}
