import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocket } from 'ws'
import { isQuiz, rankingScopes, type Board } from '../shared/game.js'

// Create a temporary browser profile without playing a match or changing standings.
export async function checkDeployment(site: string) {
  const base = new URL(site)
  const local = ['127.0.0.1', 'localhost'].includes(base.hostname) && base.protocol === 'http:'
  if ((!local && base.protocol !== 'https:') || base.href !== base.origin + '/')
    throw Error('Provide the HTTPS site origin without a path')
  async function api(path: string, cookie?: string, body?: string) {
    const res = await fetch(base.origin + '/api/' + path, {
      method: cookie ? 'POST' : 'GET',
      headers: cookie
        ? { origin: base.origin, cookie, ...(body && { 'content-type': 'application/json' }) }
        : {},
      body,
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
  const health = (await api('health')).data
  if (!health.ready) throw Error('Railway is not ready')
  if (health.origin !== base.origin) throw Error('Railway browser origin does not match the site')
  for (const quiz of rankingScopes) {
    const board: Board = (await api('rankings?quiz=' + quiz)).data
    if (board.quiz !== quiz || !Array.isArray(board.rows) || board.me || board.rows.length > 100)
      throw Error('Unexpected public leaderboard for ' + quiz)
    for (const [i, r] of board.rows.entries()) {
      if (
        r.rank !== i + 1 ||
        !r.name ||
        r.played < 1 ||
        !Number.isSafeInteger(r.totalPoints) ||
        r.totalPoints < 0 ||
        (i > 0 && board.rows[i - 1].totalPoints < r.totalPoints) ||
        r.wins + r.losses + r.draws !== r.played
      )
        throw Error('Invalid record for ' + r.name)
    }
  }
  const { headers, data } = await api('session')
  const cookie = headers.get('set-cookie')?.split(';')[0]
  if (!cookie?.startsWith('state_guest=')) throw Error('Missing guest cookie')
  try {
    if (!data.view?.profile?.name || data.view.profile.played !== 0)
      throw Error('Missing fresh player profile')
    const { daily } = (await api('daily', cookie, JSON.stringify({ type: 'status' }))).data
    if (daily?.phase !== 'new' || !/^\d{4}-\d{2}-\d{2}$/.test(daily.day) || daily.streak !== 0)
      throw Error('Unexpected daily quiz status')
    const openings = await api('open', cookie)
    const { open } = openings.data
    if (
      !openings.headers.get('cache-control')?.includes('no-store') ||
      !Array.isArray(open) ||
      open.some(
        (o) =>
          !isQuiz(o?.quiz) ||
          !Number.isSafeInteger(o.waiting) ||
          o.waiting <= 0 ||
          Object.keys(o).length !== 2,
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
    if (!fallback.ok || (await fallback.json()).view?.phase !== 'home')
      throw Error('Backup connection failed')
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
  } finally {
    const deleted = await fetch(base.origin + '/api/session', {
      method: 'DELETE',
      headers: { origin: base.origin, cookie },
      signal: AbortSignal.timeout(9000),
      redirect: 'error',
    })
    if (!deleted.ok) throw Error('Could not remove temporary guest')
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const site = process.argv[2] || process.env.APP_ORIGIN
    if (!site) throw Error('Pass a site origin after npm run check:deployment --')
    await checkDeployment(site)
    console.log(
      'Health, Overall, all four quiz boards, daily status, open matches, guest session, HTTPS fallback and live socket sync passed.',
    )
  } catch (e) {
    console.error(e instanceof Error ? e.message : 'Deployment check failed')
    process.exitCode = 1
  }
}
