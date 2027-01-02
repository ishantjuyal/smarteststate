import { isIP } from 'node:net'
import { isRankingScope } from '../shared/game.js'
import { allowedAccountBody, googleBodyLimit } from '../shared/account.js'

type Endpoint =
  | 'session'
  | 'ticket'
  | 'health'
  | 'rankings'
  | 'report'
  | 'event'
  | 'action'
  | 'online'
  | 'open'
  | 'daily'
  | 'friend'
  | 'account'
const privateHeaders = { 'Cache-Control': 'private, no-store' }

function failure(status: number, error: string) {
  return Response.json({ error }, { status, headers: privateHeaders })
}

function configuredOrigin() {
  try {
    const url = new URL(process.env.GAME_SERVER_URL || '')
    const localTest = process.env.NODE_ENV === 'test' && ['127.0.0.1', 'localhost'].includes(url.hostname)
    if (url.protocol !== 'https:' && !(localTest && url.protocol === 'http:')) return
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) return
    return url.origin
  } catch {
    return undefined
  }
}

// Only the fixed routes in api/ can call this gateway. Do not proxy arbitrary paths,
// browser authorization headers, unrelated cookies or upstream redirects.
export async function forward(request: Request, endpoint: Endpoint) {
  const origin = configuredOrigin()
  const key = process.env.GATEWAY_SECRET
  if (!origin || !key || key.length < 32) return failure(503, 'unconfigured')

  const url = new URL(request.url)
  const target = new URL('/api/' + endpoint, origin)
  if (endpoint === 'rankings' && url.searchParams.get('season') === 'previous')
    target.searchParams.set('season', 'previous')
  const quiz = url.searchParams.get('quiz')
  if (endpoint === 'rankings' && isRankingScope(quiz)) target.searchParams.set('quiz', quiz)
  if (endpoint === 'event') {
    for (const name of ['kind', 'lang', 'mode']) {
      const value = url.searchParams.get(name)
      if (value) target.searchParams.set(name, value.slice(0, 40))
    }
  }
  const headers = new Headers({ 'x-game-gateway': key })
  const ip =
    request.headers.get('x-vercel-forwarded-for')?.split(',')[0].trim() || request.headers.get('x-real-ip')
  if (ip && isIP(ip)) headers.set('x-game-client', ip)
  if (request.method !== 'GET') {
    const clientOrigin = request.headers.get('origin')
    if (!clientOrigin || clientOrigin !== url.origin) return failure(403, 'origin')
    headers.set('origin', clientOrigin)
  }
  const cookies = request.headers.get('cookie')
  const cookie = cookies?.match(/(?:^|;\s*)(state_guest=[^;]+)/)?.[1]
  const switching = endpoint === 'session' || endpoint === 'account'
  const backup = switching && cookies?.match(/(?:^|;\s*)(state_return=[^;]+)/)?.[1]
  if ((cookie || backup) && endpoint !== 'health')
    headers.set('cookie', [cookie, backup].filter(Boolean).join('; '))

  try {
    let body: string | undefined
    if (
      endpoint === 'report' ||
      endpoint === 'action' ||
      endpoint === 'daily' ||
      endpoint === 'account' ||
      endpoint === 'friend'
    ) {
      const max = endpoint === 'account' ? googleBodyLimit : 4096
      if (Number(request.headers.get('content-length')) > max) return failure(413, 'invalid')
      body = await request.text()
      const bytes = Math.max(Buffer.byteLength(body), Number(request.headers.get('content-length')) || 0)
      if (bytes > max || (endpoint === 'account' ? !allowedAccountBody(body, bytes) : body.length > 2048))
        return failure(413, 'invalid')
      headers.set('content-type', 'application/json')
    }
    const result = await fetch(target, {
      method: request.method,
      headers,
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    })
    if (!result.headers.get('content-type')?.includes('application/json')) return failure(502, 'upstream')
    const outgoing = new Headers({ ...privateHeaders, 'Content-Type': 'application/json; charset=utf-8' })
    if (endpoint === 'session' || endpoint === 'daily' || endpoint === 'account') {
      for (const value of result.headers.getSetCookie()) {
        if (value.startsWith('state_guest=') || (switching && value.startsWith('state_return=')))
          outgoing.append('set-cookie', value)
      }
    }
    if (endpoint === 'ticket' && result.ok) {
      const socket = new URL('/api/play', origin)
      socket.protocol = socket.protocol === 'https:' ? 'wss:' : 'ws:'
      outgoing.set('x-game-socket', socket.href)
    }
    return new Response(result.body, { status: result.status, headers: outgoing })
  } catch {
    return failure(502, 'upstream')
  }
}
