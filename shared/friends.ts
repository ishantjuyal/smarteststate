import type { ActiveQuiz, Lang } from './game.js'

export type FriendAction =
  | { type: 'create'; quiz: ActiveQuiz; lang: Lang }
  | { type: 'accept'; token: string; lang: Lang }
  | { type: 'status' | 'cancel' | 'leave'; token: string }
  | { type: 'start'; token: string; revision: number }

export type FriendView = {
  token: string
  role: 'host' | 'guest' | 'visitor'
  phase: 'waiting' | 'ready' | 'started'
  quiz: ActiveQuiz
  host: string
  guest?: string
  hostOnline: boolean
  guestOnline: boolean
  expiresAt: number
  revision: number
}

export type FriendResponse = {
  friend?: FriendView
  error?: 'closed' | 'busy' | 'full' | 'forbidden' | 'cooldown' | 'offline' | 'stale' | 'session'
}
