import { useEffect, useState } from 'react'
import { onlineWindowSeconds, type Lang } from '../../shared/game'

// The counter has its own lifecycle. An unavailable count must never disable
// Play, start a game socket, or trigger the game's reconnect flow.
export function SiteActivity({ lang }: { lang: Lang }) {
  const [stats, setStats] = useState<{ online?: number; gamesPlayed?: number }>()
  useEffect(() => {
    let timer = 0
    let request = 0
    async function refresh() {
      clearTimeout(timer)
      const token = ++request
      if (document.hidden || !navigator.onLine) {
        setStats(undefined)
        return
      }
      timer = window.setTimeout(refresh, 15000)
      try {
        const res = await fetch('/api/online', {
          method: 'POST',
          cache: 'no-store',
          signal: AbortSignal.timeout(5000),
        })
        const data = res.ok ? await res.json() : undefined
        if (token === request) setStats(data)
      } catch {
        if (token === request) setStats(undefined)
      }
    }
    void refresh()
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('online', refresh)
    window.addEventListener('offline', refresh)
    return () => {
      request++
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('online', refresh)
      window.removeEventListener('offline', refresh)
    }
  }, [])

  const { online, gamesPlayed } = stats ?? {}
  const hasOnline = online != null && Number.isSafeInteger(online) && online > 0
  const hasTotal = gamesPlayed != null && Number.isSafeInteger(gamesPlayed) && gamesPlayed >= 0
  if (!hasOnline && !hasTotal) return null
  const locale = lang === 'hi' ? 'hi-IN' : 'en-IN'
  const hint =
    lang === 'hi'
      ? `पिछले ${onlineWindowSeconds} सेकंड में पूरी साइट पर सक्रिय ब्राउज़र, आपका भी।`
      : `Browsers active across the site in the last ${onlineWindowSeconds} seconds, including yours.`
  return (
    <div className="site-activity" data-nosnippet="">
      {hasOnline && (
        <span className="online-count" title={hint}>
          <b>{online.toLocaleString(locale)}</b> {lang === 'hi' ? 'ऑनलाइन' : 'online'}
        </span>
      )}
      {hasTotal && (
        <span
          className="games-played"
          title={
            lang === 'hi'
              ? 'अब तक पूरे हुए सभी डेली, लाइव और बॉट मैच'
              : 'All completed daily, live and bot games since launch'
          }
        >
          <b>{gamesPlayed.toLocaleString(locale)}</b>{' '}
          {lang === 'hi' ? 'गेम पूरे' : gamesPlayed === 1 ? 'game completed' : 'games completed'}
        </span>
      )}
    </div>
  )
}
