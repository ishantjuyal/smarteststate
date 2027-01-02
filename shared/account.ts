// Keep identity claims, email addresses and private player IDs off the game wire.
export type AccountOptions = {
  googleClientId?: string
  registration: boolean
  legacyLogin: boolean
  alias: string
}
export type Progress = {
  streak: number
  today: 'new' | 'playing' | 'done'
  played: number
  totalPoints: number
}
export type GooglePreview = {
  operation: string
  kind: 'new' | 'link' | 'return' | 'delete'
  googleName?: string
  username?: string
  name: string
  player: Progress
  guest?: Progress
  merged?: Progress
}
export type GoogleChoice = 'save' | 'fresh' | 'separate' | 'import' | 'delete'

export function validUsername(s: unknown): s is string {
  return typeof s === 'string' && /^[A-Za-z][A-Za-z0-9_]{1,17}$/.test(s)
}

export function validDisplayName(s: unknown): s is string {
  return (
    typeof s === 'string' &&
    s === s.trim() &&
    s.length <= 36 &&
    /^[\p{L}\p{M}\p{N} .’'_-]+$/u.test(s) &&
    /\p{L}/u.test(s)
  )
}

export const googleBodyLimit = 8192
export function allowedAccountBody(body: string, bytes: number) {
  if (body.length <= 2048 && bytes <= 4096) return true
  if (bytes > googleBodyLimit) return false
  try {
    return JSON.parse(body)?.type === 'verify'
  } catch {
    return false
  }
}
