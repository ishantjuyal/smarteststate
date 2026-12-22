import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocket } from 'ws'
import { isQuiz, qualification, rankingScopes, teams, type Board } from '../shared/game.js'

// Read an anonymous home view without joining a queue, creating a player or changing standings.
export async function checkDeployment(site: string) {
  const base = new URL(site)
  const local = ['127.0.0.1', 'localhost'].includes(base.hostname) && base.protocol === 'http:'
  if ((!local && base.protocol !== 'https:') || base.href !== base.origin + '/')
    throw Error('Provide the HTTPS site origin without a path')
  async function api(path: string, cookie?: string) {
    const res = await fetch(base.origin + '/api/' + path, {
      method: cookie ? 'POST' : 'GET',
      headers: cookie ? { origin: base.origin, cookie } : {},
      signal: AbortSignal.timeout(12000),
      redirect: 'error',
    })
    if (!res.headers.get('content-type')?.includes('application/json'))
      throw Error('/api/' + path + ' did not return JSON. Check the Vercel root and function routes.')
    const data = await res.json()
    if (!res.ok) {
      const hint =
        data?.error === 'unconfigured'
          ? 'Check the Vercel production variables.'
          : data?.error === 'gateway'
            ? 'Compare GATEWAY_SECRET on both services.'
            : path === 'ticket'
              ? 'Check APP_ORIGIN and the guest cookie.'
              : 'Check Railway health and logs.'
      throw Error('/api/' + path + ' returned HTTP ' + res.status + '. ' + hint)
    }
    return { data, headers: res.headers }
  }
  const {
    data: { suggestion },
  } = await api('geo')
  if (suggestion !== null && (typeof suggestion !== 'string' || !Object.hasOwn(teams, suggestion)))
    throw Error('Unexpected /api/geo response')
  if (!(await api('health')).data.ready) throw Error('Railway is not ready')
  for (const quiz of rankingScopes) {
    const board: Board = (await api('rankings?quiz=' + quiz)).data
    if (
      board.quiz !== quiz ||
      !Array.isArray(board.rows) ||
      board.qualification?.players !== qualification.players ||
      board.qualification.matches !== qualification.matches
    )
      throw Error('Unexpected standings or qualification rules for ' + quiz)
    for (const [i, r] of board.rows.entries()) {
      if (
        r.rank !== i + 1 ||
        r.played < 1 ||
        !Number.isSafeInteger(r.totalPoints) ||
        r.totalPoints < 0 ||
        r.wins + r.losses + r.draws !== r.played ||
        r.winPercentage !== (100 * r.wins) / r.played ||
        Object.values(r.accuracy).some((n) => n < 0 || n > 100) ||
        r.qualified !== (r.players >= qualification.players && r.played >= qualification.matches)
      )
        throw Error('Invalid record for ' + r.team)
    }
  }
  const { headers } = await api('session')
  const cookie = headers.get('set-cookie')?.split(';')[0]
  if (!cookie?.startsWith('state_guest=')) throw Error('Missing guest cookie')
  const openings = await api('open?team=KA', cookie)
  const { open } = openings.data
  if (
    !openings.headers.get('cache-control')?.includes('no-store') ||
    !Array.isArray(open) ||
    open.some(
      (o) =>
        !isQuiz(o?.quiz) || !Number.isSafeInteger(o.waiting) || o.waiting <= 0 || Object.keys(o).length !== 2,
    ) ||
    new Set(open.map((o) => o.quiz)).size !== open.length
  )
    throw Error('Unexpected open matches response')
  const fallback = await fetch(base.origin + '/api/action', {
    method: 'POST',
    headers: { origin: base.origin, cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'sync' }),
    redirect: 'error',
    signal: AbortSignal.timeout(9000),
  })
  if (!fallback.ok || (await fallback.json()).view?.phase !== 'home') throw Error('Backup connection failed')
  const {
    data: { ticket },
    headers: result,
  } = await api('ticket', cookie)
  const url = result.get('x-game-socket') || (local ? 'ws://' + base.host + '/api/play' : '')
  const socket = new URL(url)
  if (socket.pathname !== '/api/play' || socket.search || (!local && socket.protocol !== 'wss:') || !ticket)
    throw Error('Invalid socket address or ticket')
  await new Promise<void>((done, fail) => {
    const ws = new WebSocket(socket, ['smartest-state-v1', 'ticket.' + ticket], {
      origin: base.origin,
      handshakeTimeout: 8000,
    })
    const timeout = setTimeout(() => {
      fail(Error('Game server did not return the home view'))
      ws.terminate()
    }, 10000)
    ws.once('error', () => fail(Error('WebSocket failed. Check the Railway domain and APP_ORIGIN.')))
    ws.once('close', () => {
      clearTimeout(timeout)
      fail(Error('Socket closed before sync'))
    })
    ws.once('open', () => ws.send(JSON.stringify({ type: 'sync' })))
    ws.once('message', (raw) => {
      try {
        if (ws.protocol !== 'smartest-state-v1' || JSON.parse(raw.toString()).view?.phase !== 'home')
          throw Error('Unexpected sync response')
        done()
      } catch (err) {
        fail(err)
      } finally {
        clearTimeout(timeout)
        ws.close()
      }
    })
  })
  return suggestion as string | null
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const suggestion = await checkDeployment(process.argv[2] || 'https://smartest-state-navy.vercel.app')
    console.log(
      'Health, Overall, all four quiz boards, open matches, guest session, HTTPS fallback and live socket sync passed.',
    )
    console.log(
      suggestion
        ? 'Region hint received for ' + suggestion
        : 'No region for this IP. The picker is available.',
    )
  } catch (e) {
    console.error(e instanceof Error ? e.message : 'Deployment check failed')
    process.exitCode = 1
  }
}
