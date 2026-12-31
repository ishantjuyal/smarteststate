import type { Question } from './game.js'

export const dailyCount = 10
export type DailyAction =
  | { type: 'status' }
  | { type: 'start'; day: string }
  | { type: 'answer'; day: string; index: number; choice: number }

export type DailySummary = {
  day: string
  quiz?: 'gk' | 'bollywood'
  streak: number
  results: boolean[]
  phase: 'new' | 'playing' | 'done'
}

export type DailyView = DailySummary & {
  question?: Question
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
