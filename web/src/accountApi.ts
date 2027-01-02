import type { Lang, Profile } from '../../shared/game'

export type AccountProps = {
  lang: Lang
  profile: Profile
  onClose: () => void
  onChanged: () => void
  onDeleted: () => void
}

export type Failure =
  | 'invalid'
  | 'taken'
  | 'credentials'
  | 'active'
  | 'slow'
  | 'session'
  | 'retry'
  | 'google'
  | 'linked'
  | 'name'
  | 'stale'
  | 'disabled'

export async function accountRequest<T = object>(
  action: object,
): Promise<({ ok: true } & T) | { error: Failure }> {
  try {
    const response = await fetch('/api/account', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(action),
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    })
    const result = await response.json()
    if (result.error) return { error: result.error }
    if (response.ok && result.ok) return result
  } catch {
    // Credentials and verification responses must never be logged.
  }
  return { error: 'retry' }
}
