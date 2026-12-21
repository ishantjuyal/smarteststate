import { useEffect, useRef, useState } from 'react'
import { teams, type Action, type Message, type View } from '../../shared/game'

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
    let socket: WebSocket | undefined,
      active = true,
      retry = 0,
      timer = 0,
      current: View | undefined
    function receive({ now, view: v, error }: Message) {
      offset.current = now - performance.now()
      if (error) {
        setError(error)
        setPending(false)
      }
      if (!v) return
      current = v
      setView(v)
      setPending(false)
      if (v.phase === 'paired') socket?.send(JSON.stringify({ type: 'ready', id: v.id }))
      if (['home', 'done', 'aborted'].includes(v.phase)) socket?.close(1000)
    }
    function reconnect() {
      if (!active) return
      setOffline(true)
      setPending(false)
      clearTimeout(timer)
      timer = window.setTimeout(session, Math.min(8000, 700 * 2 ** retry++) + Math.random() * 300)
    }
    let opening = false
    async function connect(first: Action) {
      if (socket?.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(first))
        return
      }
      if (opening || socket?.readyState === WebSocket.CONNECTING) return
      opening = true
      try {
        // The cookie is first-party on Vercel. Only a short-lived socket credential
        // is sent to the game host, even when the two domains are unrelated.
        const r = await fetch('/api/ticket', {
          method: 'POST',
          cache: 'no-store',
          signal: AbortSignal.timeout(10000),
        })
        if (!r.ok) throw Error('Unable to start game')
        const { ticket } = await r.json()
        if (!active) return
        const endpoint =
          r.headers.get('x-game-socket') ||
          (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/api/play'
        const ws = new WebSocket(endpoint, ['smartest-state-v1', 'ticket.' + ticket])
        socket = ws
        ws.onopen = () => {
          retry = 0
          setOffline(false)
          ws.send(JSON.stringify(first))
        }
        ws.onmessage = (e) => {
          if (socket === ws) receive(JSON.parse(e.data))
        }
        ws.onclose = (e) => {
          if (socket !== ws) return
          socket = undefined
          if (e.code !== 1000) {
            if (current?.phase === 'home') setError('connection')
            reconnect()
          }
        }
      } catch {
        setError('connection')
        reconnect()
      } finally {
        opening = false
      }
    }
    async function detectRegion() {
      try {
        const response = await fetch('/api/geo', { cache: 'no-store', signal: AbortSignal.timeout(4000) })
        if (!response.ok) return
        const { suggestion } = await response.json()
        if (
          active &&
          typeof suggestion === 'string' &&
          Object.prototype.hasOwnProperty.call(teams, suggestion)
        )
          suggest(suggestion)
      } catch {
        // Suggestions are optional. The picker stays available on slow or unknown networks.
      }
    }
    async function session() {
      try {
        const r = await fetch('/api/session', { cache: 'no-store', signal: AbortSignal.timeout(10000) })
        if (!r.ok) {
          const detail = await r.json().catch(() => null)
          if (r.status === 404 || detail?.error === 'unconfigured' || detail?.error === 'gateway') {
            setUnconfigured(true)
            setPending(false)
            setOffline(true)
            return
          }
          throw Error('Session unavailable')
        }
        const message: Message = await r.json()
        if (!active) return
        if (message.suggestion) suggest(message.suggestion)
        if (message.view?.phase !== 'home') connect({ type: 'sync' })
        else {
          receive(message)
          setOffline(false)
          retry = 0
        }
      } catch {
        reconnect()
      }
    }
    sendRef.current = (a) => {
      if (a.type === 'join') {
        if (a.mode === 'live') track('queue_started', a.lang, a.team, a.mode)
        if (current?.phase === 'done') track('replay_started', a.lang, a.team, a.mode)
      }
      setError('')
      setPending(true)
      connect(a)
    }
    void detectRegion()
    void session()
    const pulse = setInterval(() => {
      if (
        socket?.readyState === WebSocket.OPEN &&
        current &&
        !['home', 'done', 'aborted'].includes(current.phase)
      )
        socket.send(JSON.stringify({ type: 'pulse' }))
    }, 6000)
    function onVisible() {
      if (!document.hidden && socket?.readyState === WebSocket.OPEN)
        socket.send(JSON.stringify({ type: 'sync' }))
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      active = false
      clearTimeout(timer)
      clearInterval(pulse)
      socket?.close(1000)
      document.removeEventListener('visibilitychange', onVisible)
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
