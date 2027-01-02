export type Lang = 'en' | 'hi'
export type Mode = 'live' | 'practice' | 'recorded' | 'bot'
export type Category = 'maths' | 'gk' | 'logic'
export const quizzes = ['gk', 'bollywood', 'maths', 'sprint'] as const
export type ActiveQuiz = (typeof quizzes)[number]
export const defaultQuiz = 'bollywood'
// Stored games created before the individual competition can still be resumed.
export type Quiz = ActiveQuiz | 'mixed'
export const isQuiz = (v: unknown): v is ActiveQuiz => quizzes.some((q) => q === v)
export type Opening = { quiz: ActiveQuiz; waiting: number }
export const offerDelayMs = 4000
export const botFallbackMs = 15_000
// Overall is a rankings filter only. It must never create a fifth matchmaking queue.
export const rankingScopes = ['overall', ...quizzes] as const
export type RankingScope = (typeof rankingScopes)[number]
export const isRankingScope = (v: unknown): v is RankingScope => v === 'overall' || isQuiz(v)
export const durations: Record<Category, number> = { maths: 25_000, gk: 20_000, logic: 30_000 }
export const sprintMs = 60_000
export const wrongPauseMs = 3000
export const basePoints = 100
export function speedBonus(ms: number) {
  return ms <= 5000 ? 10 : ms <= 10_000 ? 5 : 0
}
// Older, already saved matches have no bonus or attempts field.
export type Score = { correct: number; ms: number; bonus?: number; attempts?: number }
export const points = (score: Score) => score.correct * basePoints + (score.bonus ?? 0)
export type Question = { stem: string; options: string[]; topic?: string }
export type Reason = 'ranked' | 'practice' | 'recorded' | 'bot' | 'daily' | 'pair' | 'incomplete' | 'void'
export type Lobby = {
  phase: 'home' | 'queue'
  profile: Profile
  season: string
  since?: number
  quiz?: Quiz
}
export type MatchView = {
  phase: 'paired' | 'round' | 'reveal' | 'done' | 'aborted'
  id: string
  mode: Mode
  friend?: boolean
  rematch?: { until: number; status: 'open' | 'waiting' | 'offered' }
  quiz: Quiz
  season: string
  lang: Lang
  players: string[]
  earnedPoints?: number
  profile?: Profile
  scores: Score[]
  round: number
  starts: number
  due: number
  choice: number | null
  category: Category
  duration: number
  sprint?: { paused: boolean; lastPoints?: number }
  question?: Question
  solution?: { option: number; explanation: string; choices: (number | null)[]; earned?: number }
  reason?: Reason
  verdict?: 'win' | 'draw' | 'loss'
  elapsed: number
}
export type View = Lobby | MatchView
export const dailyRankedLimits = { perPlayer: 25, perPair: 5 } as const
export const matchAwards = {
  live: { win: 30, draw: 15, loss: 5 },
  bot: { win: 15, draw: 8, loss: 3 },
} as const
export const onlineWindowSeconds = 35
export type Profile = {
  account: 'guest' | 'legacy' | 'google'
  migration?: { lastLoginDay?: string }
  imported?: { played: number; totalPoints: number }
  username?: string
  name: string
  played: number
  totalPoints: number
  wins: number
  draws: number
  losses: number
}
export type Standing = Pick<Profile, 'name' | 'played' | 'totalPoints' | 'wins' | 'draws' | 'losses'> & {
  rank: number
}
export type Board = {
  membersOnly?: boolean
  nextSeasonInMs?: number
  quiz: RankingScope
  season: string
  previous: string
  rows: Standing[]
  me?: Standing
}
export type Action =
  | { type: 'join'; mode: Mode; lang: Lang; quiz?: Quiz }
  | { type: 'joinOpen'; lang: Lang; quiz: Quiz; from?: { quiz: Quiz; since: number } }
  | { type: 'cancel' }
  | { type: 'sync' }
  | { type: 'pulse' }
  | { type: 'rematch' | 'cancelRematch'; id: string }
  | { type: 'ready' | 'leave'; id: string }
  | { type: 'answer'; id: string; round: number; choice: number }
export type Message = { now: number; view?: View; error?: string }
