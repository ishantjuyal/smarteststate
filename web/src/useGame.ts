import { useEffect, useRef, useState } from 'react'
import { teams, type Action, type Message, type View } from '../../shared/game'
import { gameAnalytics } from './gameAnalytics'

export function track(kind: string, lang: string, team = '', mode = '') {
  const params = new URLSearchParams({ kind, lang, team, mode })
  void fetch('/api/event?' + params, { method: 'POST', keepalive: true }).catch(() => {})
}
export function useGame() {
  const [view, setView] = useState<View>()
  const [suggestion, suggest] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [offline, setOffline] = useState(false)
  const [unconfigured, setUnconfigured] = useState(false)
  const sendRef = useRef<(a: Action) => void>(() => {})
  const offset = useRef(0)
  useEffect(() => {
    let socket: WebSocket | undefined, current: View | undefined
    let active = true,
      fallback = false,
      opening = false
    let retry = 0,
      timer = 0,
      watchdog = 0,
      request = 0
    let lastSignal = 0,
      lastPulse = 0,
      readyId = ''
    let sprintAnswer: number | undefined
    const running = () => !!current && !['home', 'done', 'aborted'].includes(current.phase)

    function disconnect() {
      sprintAnswer = undefined
      clearTimeout(watchdog)
      watchdog = 0
      const old = socket
      socket = undefined
      old?.close(1000)
    }
    function reconnect() {
      if (!active) return
      disconnect()
      fallback = false
      setOffline(true)
      setPending(false)
      clearTimeout(timer)
      // Spread reconnects after an outage. A successful handshake alone does
      // not mean the game is healthy. Wait for an actual view to reset retries.
      const delay = Math.min(12000, 800 * 2 ** retry++)
      timer = window.setTimeout(session, delay * (0.75 + Math.random() * 0.5))
    }
    function receive({ now, view: v, error }: Message) {
      gameAnalytics?.receive({ view: v, now, error })
      if (error) {
        setError(error)
        if (error === 'locked') {
          // Another tab may have locked this guest's state since the picker
          // opened. Restore the authoritative team instead of retrying the same join.
          disconnect()
          fallback = false
          setPending(true)
          void session()
          return
        }
        setPending(false)
      }
      if (!v) return
      offset.current = now - performance.now()
      retry = 0
      setOffline(false)
      current = v
      setView(v)
      setPending(false)
      if (!running()) {
        disconnect()
        fallback = false
        return
      }
      if (v.phase === 'paired' && readyId !== v.id) {
        readyId = v.id
        dispatch({ type: 'ready', id: v.id })
      } else if (fallback) {
        // Only poll while the other player or a deadline can change the screen.
        // An unanswered question needs only an occasional presence update.
        const remaining = 'due' in v ? (v.sprint?.paused ? Math.min(v.due, v.starts) : v.due) - now : Infinity
        const interval =
          v.phase === 'round' && v.choice === null
            ? 6000
            : v.phase === 'reveal'
              ? 2200
              : v.phase === 'paired'
                ? 550
                : 900
        const delay = Math.max(350, Math.min(remaining + 80, interval))
        timer = window.setTimeout(() => http({ type: 'sync' }), delay + Math.random() * 140)
      }
    }
    // Only use HTTPS for a broken or blocked direct connection. A user action
    // supersedes a pending poll, so an older snapshot cannot undo a locked pick.
    async function http(action: Action) {
      clearTimeout(timer)
      const token = ++request
      try {
        const r = await fetch('/api/action', {
          method: 'POST',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(action),
          signal: AbortSignal.timeout(6000),
        })
        if (!r.ok) throw Error('Action unavailable')
        const message: Message = await r.json()
        if (!active || token !== request) return
        if (message.error && !message.view) {
          receive(message)
          if (fallback && running()) timer = window.setTimeout(() => http({ type: 'sync' }), 1200)
          else fallback = false
          return
        }
        receive(message)
      } catch {
        if (!active || token !== request) return
        if (action.type !== 'sync') setError('connection')
        reconnect()
      }
    }
    function useHttp(action: Action) {
      disconnect()
      fallback = true
      readyId = ''
      void http(action)
    }
    function transmit(ws: WebSocket, action: Action) {
      if (action.type === 'answer' && current && 'sprint' in current && current.sprint)
        sprintAnswer = action.round
      ws.send(JSON.stringify(action))
      // The message may already have committed. Read it back, never repeat an
      // unacknowledged join or answer. The first ready player waits for a rival.
      clearTimeout(watchdog)
      watchdog = window.setTimeout(
        () => {
          if (socket === ws) useHttp({ type: 'sync' })
        },
        action.type === 'ready' ? 7000 : 4000,
      )
    }
    async function connect(first: Action) {
      opening = true
      const token = ++request
      try {
        const r = await fetch('/api/ticket', {
          method: 'POST',
          cache: 'no-store',
          signal: AbortSignal.timeout(5000),
        })
        if (!r.ok) throw Error('Unable to start game')
        const { ticket } = await r.json()
        if (!active || token !== request) return
        const endpoint =
          r.headers.get('x-game-socket') ||
          (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/api/play'
        const ws = new WebSocket(endpoint, ['smartest-state-v1', 'ticket.' + ticket])
        socket = ws
        let opened = false
        watchdog = window.setTimeout(() => {
          if (socket === ws) useHttp(first)
        }, 4000)
        ws.onopen = () => {
          if (socket !== ws) return
          opened = true
          lastSignal = lastPulse = performance.now()
          transmit(ws, first)
        }
        ws.onmessage = (e) => {
          if (socket !== ws) return
          lastSignal = performance.now()
          const message: Message = JSON.parse(e.data)
          if (!message.view && !message.error) return // heartbeat
          // A rival answering in Sprint also pushes the scoreboard. Keep the
          // pending pick locked until the server acknowledges our own turn.
          const update = message.view
          if (
            !message.error &&
            sprintAnswer !== undefined &&
            update?.phase === 'round' &&
            update.sprint &&
            update.round === sprintAnswer &&
            update.choice === null
          )
            return
          sprintAnswer = undefined
          clearTimeout(watchdog)
          watchdog = 0
          receive(message)
        }
        ws.onclose = () => {
          if (socket === ws) useHttp(opened ? { type: 'sync' } : first)
        }
      } catch {
        if (active && token === request) useHttp(first)
      } finally {
        opening = false
      }
    }
    function dispatch(action: Action) {
      if (fallback) void http(action)
      else if (socket?.readyState === WebSocket.OPEN) transmit(socket, action)
      else if (!opening && socket?.readyState !== WebSocket.CONNECTING) void connect(action)
    }
    async function detectRegion() {
      try {
        const response = await fetch('/api/geo', { cache: 'no-store', signal: AbortSignal.timeout(4000) })
        if (!response.ok) return
        const { suggestion } = await response.json()
        if (active && typeof suggestion === 'string' && Object.hasOwn(teams, suggestion)) suggest(suggestion)
      } catch {
        // The picker remains available on slow or unknown networks.
      }
    }
    async function session() {
      timer = 0
      const token = ++request
      try {
        const r = await fetch('/api/session', { cache: 'no-store', signal: AbortSignal.timeout(9000) })
        const message = await r.json().catch(() => null)
        if (!active || token !== request) return
        if (!r.ok || !message?.view) {
          if (r.status === 404 || message?.error === 'unconfigured' || message?.error === 'gateway') {
            setUnconfigured(true)
            setPending(false)
            setOffline(true)
            return
          }
          throw Error('Session unavailable')
        }
        if (message.suggestion) suggest(message.suggestion)
        readyId = ''
        if (['queue', 'paired', 'round', 'reveal'].includes(message.view.phase)) {
          void connect({ type: 'sync' })
        } else receive(message)
      } catch {
        if (active && token === request) reconnect()
      }
    }
    sendRef.current = (a) => {
      if (
        opening ||
        socket?.readyState === WebSocket.CONNECTING ||
        (a.type === 'answer' && sprintAnswer !== undefined)
      )
        return
      gameAnalytics?.sent(a, current)
      if (a.type === 'join') {
        if (a.mode === 'live') track('queue_started', a.lang, a.team, a.mode)
        if (current?.phase === 'done') track('replay_started', a.lang, a.team, a.mode)
      }
      if (a.type === 'joinOpen' && !a.from) track('queue_started', a.lang, a.team, 'live')
      setError('')
      setPending(true)
      dispatch(a)
    }
    void detectRegion()
    void session()
    const pulse = setInterval(() => {
      if (socket?.readyState !== WebSocket.OPEN || !current || !running()) return
      const now = performance.now()
      if (now - lastSignal > 14000) return useHttp({ type: 'sync' })
      if (now - lastPulse >= 5500) {
        socket.send(JSON.stringify({ type: 'pulse' }))
        lastPulse = now
      }
      if (
        !watchdog &&
        'due' in current &&
        now + offset.current > current.due + 1200 &&
        now - lastSignal > 800
      )
        transmit(socket, { type: 'sync' })
    }, 1000)
    function resume() {
      if (document.hidden || opening || watchdog) return
      if (socket?.readyState === WebSocket.OPEN) transmit(socket, { type: 'sync' })
      else if (timer && !fallback) {
        clearTimeout(timer)
        void session()
      }
    }
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('online', resume)
    return () => {
      active = false
      clearTimeout(timer)
      clearInterval(pulse)
      disconnect()
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('online', resume)
    }
  }, [])
  useEffect(() => {
    if (error) {
      const t = setTimeout(() => setError(''), 5000)
      return () => clearTimeout(t)
    }
  }, [error])
  return {
    view,
    suggestion,
    send: (a: Action) => sendRef.current(a),
    error,
    pending,
    offline,
    unconfigured,
    time: () => performance.now() + offset.current,
  }
}
