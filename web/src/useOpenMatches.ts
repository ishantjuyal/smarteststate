import { useEffect, useState } from 'react'
import { isQuiz, type Opening } from '../../shared/game'

// Availability is optional. Never connect, cancel a search or update a guest
// heartbeat just to display counts. Invalidate old responses on every change
// of team, search, visibility or connection.
export function useOpenMatches(team: string, since: number, missed: boolean) {
  const [snapshot, setSnapshot] = useState<{ scope: string; open: Opening[] }>()
  const scope = [team, since, missed].join('/')
  useEffect(() => {
    setSnapshot(undefined)
    if (!team) return
    let timer = 0
    let request: AbortController | undefined
    async function refresh() {
      clearTimeout(timer)
      request?.abort()
      if (document.hidden || !navigator.onLine) {
        setSnapshot(undefined)
        return
      }
      const active = (request = new AbortController())
      timer = window.setTimeout(refresh, 3300 + Math.random() * 350)
      try {
        const response = await fetch('/api/open?team=' + encodeURIComponent(team), {
          method: 'POST',
          cache: 'no-store',
          signal: AbortSignal.any([active.signal, AbortSignal.timeout(3100)]),
        })
        const values = response.ok && (await response.json()).open
        if (active.signal.aborted) return
        const open = Array.isArray(values)
          ? values.filter(
              (item) => isQuiz(item?.quiz) && Number.isSafeInteger(item.waiting) && item.waiting > 0,
            )
          : []
        setSnapshot({ scope, open })
      } catch {
        if (!active.signal.aborted) setSnapshot(undefined)
      }
    }
    void refresh()
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('online', refresh)
    window.addEventListener('offline', refresh)
    return () => {
      request?.abort()
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('online', refresh)
      window.removeEventListener('offline', refresh)
    }
  }, [team, scope, since])
  return snapshot?.scope === scope ? snapshot.open : []
}
