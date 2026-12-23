export const teams: Record<string, [string, string]> = {
  AN: ['Andaman and Nicobar Islands', 'अंडमान और निकोबार द्वीपसमूह'],
  AP: ['Andhra Pradesh', 'आंध्र प्रदेश'],
  AR: ['Arunachal Pradesh', 'अरुणाचल प्रदेश'],
  AS: ['Assam', 'असम'],
  BR: ['Bihar', 'बिहार'],
  CH: ['Chandigarh', 'चंडीगढ़'],
  CG: ['Chhattisgarh', 'छत्तीसगढ़'],
  DN: ['Dadra and Nagar Haveli and Daman and Diu', 'दादरा और नगर हवेली और दमन और दीव'],
  DL: ['Delhi', 'दिल्ली'],
  GA: ['Goa', 'गोवा'],
  GJ: ['Gujarat', 'गुजरात'],
  HR: ['Haryana', 'हरियाणा'],
  HP: ['Himachal Pradesh', 'हिमाचल प्रदेश'],
  JK: ['Jammu and Kashmir', 'जम्मू और कश्मीर'],
  JH: ['Jharkhand', 'झारखंड'],
  KA: ['Karnataka', 'कर्नाटक'],
  KL: ['Kerala', 'केरल'],
  LA: ['Ladakh', 'लद्दाख'],
  LD: ['Lakshadweep', 'लक्षद्वीप'],
  MP: ['Madhya Pradesh', 'मध्य प्रदेश'],
  MH: ['Maharashtra', 'महाराष्ट्र'],
  MN: ['Manipur', 'मणिपुर'],
  ML: ['Meghalaya', 'मेघालय'],
  MZ: ['Mizoram', 'मिज़ोरम'],
  NL: ['Nagaland', 'नागालैंड'],
  OD: ['Odisha', 'ओडिशा'],
  PY: ['Puducherry', 'पुदुचेरी'],
  PB: ['Punjab', 'पंजाब'],
  RJ: ['Rajasthan', 'राजस्थान'],
  SK: ['Sikkim', 'सिक्किम'],
  TN: ['Tamil Nadu', 'तमिलनाडु'],
  TS: ['Telangana', 'तेलंगाना'],
  TR: ['Tripura', 'त्रिपुरा'],
  UP: ['Uttar Pradesh', 'उत्तर प्रदेश'],
  UK: ['Uttarakhand', 'उत्तराखंड'],
  WB: ['West Bengal', 'पश्चिम बंगाल'],
}
export type Lang = 'en' | 'hi'
export type Mode = 'live' | 'practice' | 'recorded' | 'bot'
export type Category = 'maths' | 'gk' | 'logic'
export const quizzes = ['maths', 'sprint', 'gk', 'mixed'] as const
export type Quiz = (typeof quizzes)[number]
export const isQuiz = (v: unknown): v is Quiz => quizzes.some((q) => q === v)
export type Opening = { quiz: Quiz; waiting: number }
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
  team: string | null
  canSwitch?: boolean
  season: string
  since?: number
  quiz?: Quiz
}
export type MatchView = {
  phase: 'paired' | 'round' | 'reveal' | 'done' | 'aborted'
  id: string
  mode: Mode
  quiz: Quiz
  season: string
  lang: Lang
  teams: string[]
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
export const qualification = { players: 5, matches: 10 }
export const onlineWindowSeconds = 35
export type TeamRecord = {
  team: string
  players: number
  played: number
  totalPoints: number
  wins: number
  draws: number
  accuracy: Record<Category, number>
}
export type Standing = TeamRecord & {
  rank: number
  qualified: boolean
  losses: number
  winPercentage: number
  score: number
}
export type Board = {
  quiz: RankingScope
  season: string
  previous: string
  qualification: typeof qualification
  rows: Standing[]
}
export type Action =
  | { type: 'join'; mode: Mode; lang: Lang; team: string; quiz?: Quiz }
  | { type: 'joinOpen'; lang: Lang; team: string; quiz: Quiz; from?: { quiz: Quiz; since: number } }
  | { type: 'switchTeam'; from: string; team: string; season: string }
  | { type: 'cancel' }
  | { type: 'sync' }
  | { type: 'pulse' }
  | { type: 'ready' | 'leave'; id: string }
  | { type: 'answer'; id: string; round: number; choice: number }
export type Message = { now: number; view?: View; error?: string; suggestion?: string }
