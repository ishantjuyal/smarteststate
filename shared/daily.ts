import type { Question } from './game.js'

export const dailyCount = 10
export type DailyStanding = {
  rank: number
  name: string
  score: number
  answerMs: number
  mine?: true
}
export type DailyBoard = { day: string; total: number; rows: DailyStanding[]; rank?: number }
export type DailyPosition = { rank: number; total: number }

export function dailyTime(ms: number, lang: 'en' | 'hi') {
  const seconds = ms / 1000
  return seconds + (lang === 'hi' ? ' सेकंड' : seconds === 1 ? ' second' : ' seconds')
}

export type DailyAction =
  | { type: 'status' }
  | { type: 'board'; previous: boolean }
  | { type: 'start'; day: string; timed?: boolean }
  | { type: 'visible'; day: string; openedAt: number }
  | { type: 'pause'; day: string; openedAt: number }
  | { type: 'answer'; day: string; index: number; choice: number }

export type DailySummary = {
  day: string
  quiz?: 'gk' | 'bollywood'
  streak: number
  results: boolean[]
  phase: 'new' | 'playing' | 'done'
  answerMs?: number
}

export type DailyView = DailySummary & {
  unavailable?: true
  question?: Question
  difficulty?: 'easy' | 'moderate' | 'difficult' | 'expert'
  openedAt?: number
  standing?: DailyPosition
  yesterday?: DailyPosition
  board?: DailyBoard
  reveal?: { choice: number; answer: number; explanation: string }
  // Transition flags only appear on the request that committed the change.
  started?: boolean
  completed?: boolean
  duration?: number
}

export function editionDate(day: string, lang: 'en' | 'hi') {
  return new Date(day + 'T00:00:00Z').toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

export function dailyStreak(days: number, lang: 'en' | 'hi') {
  return lang === 'hi' ? days + ' दिन की स्ट्रीक' : days + '-day streak'
}

export function dailyTitle(correct: number, lang: 'en' | 'hi') {
  const titles =
    lang === 'hi'
      ? ['वॉर्म अप', 'तेज़ दिमाग़', 'बिग हेड', 'सुपर बिग हेड', 'परफ़ेक्ट टेन']
      : ['Warming up', 'Quick thinker', 'Big Head', 'Certified Big Head', 'Perfect Ten']
  return titles[correct === 10 ? 4 : correct >= 8 ? 3 : correct >= 6 ? 2 : correct >= 4 ? 1 : 0]
}
