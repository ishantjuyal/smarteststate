import type { DailyAction, DailyView } from '../../shared/daily'

export async function requestDaily(action: DailyAction, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(10000)
  const res = await fetch('/api/daily', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(action),
    cache: 'no-store',
    keepalive: action.type === 'pause',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  })
  if (!res.ok) throw Error('Daily unavailable')
  const { daily, now }: { daily: DailyView; now: number } = await res.json()
  const midnight = Date.parse(daily.day + 'T00:00:00+05:30') + 86400000
  return { daily, untilMidnight: Math.max(0, midnight - now) }
}
