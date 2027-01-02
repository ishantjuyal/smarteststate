import { createServer, type IncomingMessage } from 'node:http'
import { randomUUID } from 'node:crypto'
import { browserOrigin, equalSecret, sessionAuth } from './auth.js'
import { WebSocket, WebSocketServer } from 'ws'
import pg from 'pg'
import { isRankingScope, type Message, type View } from '../../shared/game.js'
import { prod, pool, config, tx } from './db.js'
import { now } from './engine.js'
import { account, parseAccount } from './accounts.js'
import { playerFor, deleteGuest } from './accountStore.js'
import { allowedAccountBody, googleBodyLimit } from '../../shared/account.js'
import { googleClientId } from './google.js'
import { parseFriend, playFriend } from './friends.js'
import { parseDaily, playDaily } from './daily.js'
import { runDailyJob } from './dailySchedule.js'
import { board } from './rankings.js'
import { OnlinePlayers } from './online.js'
import { openMatches } from './matchmaking.js'
import {
  command,
  createGuest,
  tick,
  sweep,
  expireQueue,
  flushPresence,
  parseAction,
  GameError,
  snapshot,
} from './service.js'

const secret =
  process.env.SESSION_SECRET || (prod ? '' : 'local-development-secret-do-not-use-outside-localhost')
const origin = browserOrigin(process.env.APP_ORIGIN, prod)
if (secret.length < 32 || (prod && !origin.startsWith('https://')))
  throw Error('Provide SESSION_SECRET (32+ characters) and HTTPS APP_ORIGIN')
const allowed = (o?: string) => o === origin || (!prod && o === 'http://localhost:5173')
const auth = sessionAuth(secret)
const online = new OnlinePlayers()
let gamesPlayed: number | undefined
let gamesChanged = true
const gatewayKey = process.env.GATEWAY_SECRET
if (
  (process.env.RAILWAY_ENVIRONMENT_ID || gatewayKey) &&
  (!gatewayKey || gatewayKey.length < 32 || gatewayKey === secret)
)
  throw Error('Set a distinct GATEWAY_SECRET (32+ characters) on Railway and Vercel')
if (prod && new URL(origin).origin !== origin)
  throw Error('APP_ORIGIN must be an HTTPS origin with no trailing slash')
if (process.env.GOOGLE_CLIENT_ID && !googleClientId()) throw Error('Invalid GOOGLE_CLIENT_ID')
const legacyDeadline = process.env.LEGACY_LOGIN_UNTIL
if (
  legacyDeadline &&
  (!/^\d{4}-\d{2}-\d{2}$/.test(legacyDeadline) ||
    !Number.isFinite(Date.parse(legacyDeadline)) ||
    new Date(legacyDeadline).toISOString().slice(0, 10) !== legacyDeadline)
)
  throw Error('Use YYYY-MM-DD for LEGACY_LOGIN_UNTIL')
const cookie = (value: string, age: number, name = 'state_guest') =>
  `${name}=${value}; Max-Age=${age}; HttpOnly; SameSite=Lax; Path=/api${prod ? '; Secure' : ''}`
const month = 60 * 60 * 24 * 30
let listening = false,
  stopping = false
const sessionLimit = Number(process.env.SESSION_LIMIT || 120)
if (!Number.isInteger(sessionLimit) || sessionLimit <= 0)
  throw Error('SESSION_LIMIT must be a positive integer')
const windows = new Map<string, { until: number; n: number }>()
function limited(key: string, cap: number, ttl = 10000) {
  const t = now()
  let w = windows.get(key)
  if (!w || w.until < t) {
    w = { until: t + ttl, n: 0 }
    windows.set(key, w)
  }
  return ++w.n > cap
}
function address(r: IncomingMessage) {
  if (gatewayKey) return String(r.headers['x-game-client'] || r.socket.remoteAddress)
  const forwarded =
    process.env.TRUST_PROXY === 'cloudflare'
      ? r.headers['cf-connecting-ip']
      : process.env.TRUST_PROXY === '1' && r.headers['x-real-ip']
  return String(forwarded || r.socket.remoteAddress)
}
async function actionFailure(id: string, key: string, error: GameError) {
  if (error.message === 'rematchClosed') return { error: error.message, view: await snapshot(id, key) }
  if (error.message !== 'filled') return { error: error.message }
  const view = await snapshot(id, key)
  return 'id' in view ? { view } : { error: error.message, view }
}
const server = createServer(async (req, res) => {
  const received = now()
  const send = (status: number, value: unknown) => {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
    })
    res.end(JSON.stringify(value))
  }
  res.setHeader('Cache-Control', 'no-store')
  try {
    const url = new URL(req.url || '/', 'http://localhost')
    const get = req.method === 'GET'
    if (get && url.pathname === '/api/health')
      return send(listening ? 200 : 503, { ready: listening, origin })
    if (gatewayKey && !equalSecret(req.headers['x-game-gateway'], gatewayKey))
      return send(403, { error: 'gateway' })
    const sessionKey = auth.fromCookie(req.headers.cookie)
    const id = sessionKey ? await playerFor(sessionKey) : undefined
    if (get && url.pathname === '/api/rankings') {
      if (limited('rankings' + (id ?? address(req)), 30)) return send(429, { error: 'slow' })
      const quiz = url.searchParams.get('quiz')
      if (quiz !== null && !isRankingScope(quiz)) return send(400, { error: 'invalid' })
      // The authenticated player's own row can fall outside the public top 100.
      return send(200, await board(url.searchParams.get('season') === 'previous', quiz ?? 'overall', id))
    }
    if (get && url.pathname === '/api/session') {
      if (limited('session' + address(req), sessionLimit)) return send(429, { error: 'slow' })
      // A deleted profile cannot be recreated with an old cookie or open tab.
      let view: View | undefined
      const backup = auth.returningGuest(req.headers.cookie)
      const restore = !id && backup && (await playerFor(backup)) === backup ? backup : undefined
      const player = id ?? restore
      if (player) {
        try {
          view = await snapshot(player, restore ?? sessionKey!)
        } catch (e) {
          if (!(e instanceof GameError && e.message === 'session')) throw e
        }
      }
      const key = player && view ? (restore ?? sessionKey!) : randomUUID()
      view ??= await createGuest(key)
      const sessionCookie = cookie(auth.signedCookie(key), month)
      res.setHeader(
        'Set-Cookie',
        !id && backup ? [sessionCookie, cookie('', 0, 'state_return')] : sessionCookie,
      )
      return send(200, { view, now: now() })
    }
    if (!sessionKey || !allowed(req.headers.origin)) return send(403, { error: 'session' })
    if (!id) {
      // An open tab may have a correctly signed but revoked session. Let the
      // game client refresh it without running the requested action.
      if (req.method === 'POST' && url.pathname === '/api/action')
        return send(200, { error: 'session', now: now() })
      return send(403, { error: 'session' })
    }
    if (req.method === 'POST' && (url.pathname === '/api/account' || url.pathname === '/api/friend')) {
      const isAccount = url.pathname === '/api/account'
      if (limited((isAccount ? 'account' : 'friend') + id, isAccount ? 30 : 24))
        return send(429, { error: 'slow' })
      let body = ''
      req.setEncoding('utf8')
      for await (const chunk of req) {
        body += chunk
        if (body.length > (isAccount ? googleBodyLimit : 2048)) return send(413, { error: 'invalid' })
      }
      if (!isAccount) {
        const a = parseFriend(body)
        if (!a) return send(400, { error: 'invalid' })
        if (a.type === 'create' && limited('friend-create' + id, 6)) return send(429, { error: 'slow' })
        return send(200, { ...(await playFriend(id, a, sessionKey)), now: now() })
      }
      if (!allowedAccountBody(body, Buffer.byteLength(body))) return send(413, { error: 'invalid' })
      const a = parseAccount(body)
      if (!a) return send(400, { error: 'invalid' })
      if (
        !['logout', 'options', 'confirm', 'rename'].includes(a.type) &&
        (limited('account-ip' + address(req), 20, 60000) ||
          ('username' in a && a.username && limited('account-user' + a.username.toLowerCase(), 10, 60000)))
      )
        return send(429, { error: 'slow' })
      const result = await account(id, sessionKey, a)
      if ('error' in result) return send(400, { error: result.error })
      if ('data' in result) return send(200, { ok: true, ...result.data })
      const cookies = [result.session ? cookie(auth.signedCookie(result.session), month) : cookie('', 0)]
      // Keep an independent browser guest across a switch. It cannot authorize a member.
      if (result.keepGuest) cookies.push(cookie(auth.returnCookie(id), month, 'state_return'))
      else if (id === sessionKey && auth.returningGuest(req.headers.cookie))
        cookies.push(cookie('', 0, 'state_return'))
      res.setHeader('Set-Cookie', cookies)
      return send(200, { ok: true, code: result.code })
    }
    if (req.method === 'POST' && url.pathname === '/api/open') {
      if (!listening) return send(503, { error: 'retry' })
      if (limited('open' + id, 20)) return send(429, { error: 'slow' })
      return send(200, { open: await openMatches(id) })
    }
    if (req.method === 'POST' && url.pathname === '/api/online') {
      if (!listening) return send(503, { error: 'retry' })
      if (limited('online' + id, 12)) return send(429, { error: 'slow' })
      return send(200, { online: online.visit(auth.onlineKey(id), received), gamesPlayed })
    }
    if (req.method === 'POST' && url.pathname === '/api/ticket') {
      if (limited('ticket' + id, 12)) return send(429, { error: 'slow' })
      return send(200, { ticket: auth.ticket(sessionKey, req.headers.origin!) })
    }
    // Networks that block the direct WebSocket can use the first-party HTTPS
    // gateway. Both paths share action limits, match locks and server deadlines.
    if (req.method === 'POST' && (url.pathname === '/api/action' || url.pathname === '/api/daily')) {
      const isDaily = url.pathname === '/api/daily'
      if (!isDaily && limited('actions' + id, 30)) return send(429, { error: 'slow' })
      let body = ''
      for await (const chunk of req) {
        body += chunk
        if (body.length > 2048) return send(413, { error: 'invalid' })
      }
      if (isDaily) {
        const action = parseDaily(body)
        // Both leaderboard tabs share the rankings limit. Browsing them must
        // leave room to pause, resume and finish an active quiz.
        if (action?.type === 'board' ? limited('rankings' + id, 30) : limited('daily' + id, 50))
          return send(429, { error: 'slow' })
        if (!action) return send(400, { error: 'invalid' })
        const daily = await playDaily(id, action, sessionKey, received)
        // Renew the same guest after a finish so streaks can exceed 30 days.
        if (daily.completed)
          res.setHeader('Set-Cookie', cookie(auth.signedCookie(sessionKey), 60 * 60 * 24 * 30))
        return send(200, { daily, now: now() })
      }
      try {
        const action = parseAction(body)
        if ((action.type === 'join' || action.type === 'joinOpen') && limited('join' + id, 6))
          throw new GameError('slow')
        await command(id, action, now(), sessionKey)
        if (action.type === 'sync' || action.type === 'answer')
          await command(id, { type: 'pulse' }, received, sessionKey)
        return send(200, { view: await snapshot(id, sessionKey), now: now() })
      } catch (e) {
        if (e instanceof GameError)
          return send(200, { ...(await actionFailure(id, sessionKey, e)), now: now() })
        throw e
      }
    }
    if (req.method === 'POST' && url.pathname === '/api/event') {
      if (limited('event' + id, 16)) return send(429, {})
      const kind = url.searchParams.get('kind') || ''
      if (
        !['landing_view', 'referred_visit', 'queue_started', 'share_clicked', 'replay_started'].includes(kind)
      )
        return send(400, {})
      const lang = url.searchParams.get('lang') === 'hi' ? 'hi' : 'en'
      const mode = url.searchParams.get('mode') || ''
      await pool.query('insert into championship.events(kind,guest,lang,mode) values($1,$2,$3,$4)', [
        kind,
        id,
        lang,
        ['live', 'recorded', 'practice', 'bot', 'daily'].includes(mode) ? mode : null,
      ])
      return send(200, { ok: true })
    }
    if (req.method === 'POST' && url.pathname === '/api/report') {
      if (limited('report' + id, 2)) return send(429, { error: 'slow' })
      let data = ''
      for await (const chunk of req) {
        data += chunk
        if (data.length > 2048) return send(413, {})
      }
      let body
      try {
        body = JSON.parse(data)
      } catch {
        return send(400, {})
      }
      if (typeof body?.comment !== 'string' || !body.comment.trim() || body.comment.length > 500)
        return send(400, {})
      await pool.query(
        `insert into championship.reports(guest,match_id,round,comment)
        values($1,(select match_id from championship.guests where id=$1),$2,$3)`,
        [
          id,
          Number.isInteger(body.round) && body.round >= 0 && body.round <= 32767 ? body.round : null,
          body.comment.trim(),
        ],
      )
      return send(200, { ok: true })
    }
    if (req.method === 'DELETE' && url.pathname === '/api/session') {
      if (id !== sessionKey) return send(403, { error: 'credentials' })
      if (!(await tx((db) => deleteGuest(db, id)))) return send(409, { error: 'active' })
      res.setHeader('Set-Cookie', [cookie('', 0), cookie('', 0, 'state_return')])
      return send(200, { ok: true })
    }
    send(404, {})
  } catch (e) {
    if (req.aborted) return
    if (e instanceof GameError && e.message === 'session') return send(403, { error: 'session' })
    console.error('HTTP failure', e instanceof Error ? e.name : 'unknown')
    send(503, { error: 'retry' })
  }
})
const sockets = new WebSocketServer({ noServer: true, maxPayload: 2048, perMessageDeflate: false })
const connections = new Map<string, Set<WebSocket>>()
const alive = new WeakSet<WebSocket>()
function push(socket: WebSocket, payload: Omit<Message, 'now'>) {
  if (socket.readyState !== WebSocket.OPEN) return
  if (socket.bufferedAmount > 64000) return socket.close(1013)
  socket.send(JSON.stringify({ ...payload, now: now() }))
}
server.on('upgrade', async (req, stream, head) => {
  // ws selects the first offered protocol. Never echo the credential as the selected value.
  const protocols = req.headers['sec-websocket-protocol']?.split(',').map((s) => s.trim())
  const key = protocols
    ? protocols.length === 2 && protocols[0] === 'smartest-state-v1' && protocols[1].startsWith('ticket.')
      ? auth.fromTicket(protocols[1].slice(7), req.headers.origin || '')
      : undefined
    : !gatewayKey
      ? auth.fromCookie(req.headers.cookie)
      : undefined
  const id = key && allowed(req.headers.origin) ? await playerFor(key).catch(() => undefined) : undefined
  if (
    !id ||
    !key ||
    !listening ||
    req.url !== '/api/play' ||
    !allowed(req.headers.origin) ||
    limited('socket' + id, 12) ||
    (connections.get(id)?.size ?? 0) >= 4
  ) {
    stream.end('HTTP/1.1 403 Forbidden\r\n\r\n')
    return
  }
  sockets.handleUpgrade(req, stream, head, (socket) => {
    const set = connections.get(id) ?? new Set()
    connections.set(id, set)
    set.add(socket)
    alive.add(socket)
    socket.on('error', () => socket.terminate())
    socket.on('pong', () => alive.add(socket))
    socket.on('close', () => {
      set.delete(socket)
      if (!set.size) connections.delete(id)
    })
    let pending = Promise.resolve()
    socket.on('message', (data) => {
      const received = now()
      if (limited('actions' + id, 30)) return socket.close(1008, 'Too many requests')
      pending = pending
        .then(async () => {
          if ((await playerFor(key)) !== id) return socket.close(1008, 'Session changed')
          const action = parseAction(data.toString())
          if (action.type === 'sync') {
            const view = await snapshot(id, key)
            // Count a returning searcher immediately, just like an HTTPS sync.
            if (view.phase === 'queue') await command(id, { type: 'pulse' }, received, key)
            return push(socket, { view })
          }
          if ((action.type === 'join' || action.type === 'joinOpen') && limited('join' + id, 6))
            throw new GameError('slow')
          await command(id, action, received, key)
          if (action.type === 'pulse') push(socket, {})
        })
        .catch(async (e) => {
          if (e instanceof GameError) return push(socket, await actionFailure(id, key, e))
          throw e
        })
        .catch((e) => {
          console.error('Game action failed', e)
          push(socket, { error: 'retry' })
        })
    })
  })
})
setInterval(() => {
  for (const [key, value] of windows) if (value.until < now()) windows.delete(key)
  for (const socket of sockets.clients) {
    if (!alive.has(socket)) socket.terminate()
    else {
      alive.delete(socket)
      socket.ping()
    }
  }
}, 15000).unref()

// NOTIFY only fires after commit. On listener loss, force clients to resume from Postgres.
let listener: pg.Client
async function listen() {
  listener = new pg.Client(config)
  let ended = false
  const reconnect = () => {
    if (stopping || ended) return
    ended = true
    listening = false
    for (const s of sockets.clients) s.close(1012)
    listener.end().catch(() => {})
    setTimeout(listen, 1500)
  }
  listener.on('error', reconnect).on('end', reconnect)
  listener.on('notification', (n) => {
    try {
      if (n.channel === 'championship_revoked') {
        for (const s of connections.get(n.payload!) ?? []) s.close(1008, 'Session changed')
        return
      }
      if (n.channel === 'championship_online') return online.receive(n.payload!, now())
      if (n.channel === 'championship_daily') {
        gamesChanged = true
        return
      }
      const msg = JSON.parse(n.payload!) as { id: string; view: View }
      if (msg.view.phase === 'done') gamesChanged = true
      for (const s of connections.get(msg.id) ?? []) push(s, { view: msg.view })
    } catch {
      console.error('Invalid database notification')
    }
  })
  try {
    await listener.connect()
    await listener.query(
      'listen championship_updates; listen championship_online; listen championship_daily; listen championship_revoked',
    )
    gamesChanged = true
    listening = true
  } catch (e) {
    console.error('Database listener failed', e)
    reconnect()
  }
}
async function worker(task: () => Promise<unknown>, interval: number) {
  if (stopping) return
  let delay = interval
  try {
    if (listening && (await task()) === 16) delay = 1
  } catch (e) {
    console.error('Game worker failed', e)
    delay = 1000
  }
  setTimeout(() => worker(task, interval), delay).unref()
}
// Fail before accepting traffic if this worker can't read the new game schema.
await pool.query(`
  select g.player_number,g.username, r.earned_points, m.daily_player, d.deck
  from championship.guests g, championship.results r, championship.matches m, championship.daily_editions d
  limit 0
`)
await pool.query(
  'select id from championship.account_sessions limit 0;select player from championship.accounts limit 0;select token from championship.friend_rooms limit 0',
)
await pool.query(
  'select guest_alias from championship.guests limit 0;select google_sub,display_name,eligible_from_day from championship.accounts limit 0;select source from championship.guest_imports limit 0;select nonce from championship.google_attempts limit 0',
)
await listen()
worker(async () => {
  await pool.query('delete from championship.google_attempts where expires_at<=now()')
  await pool.query('delete from championship.account_sessions where expires_at<=now()')
  await pool.query('delete from championship.friend_rooms where expires_at<=$1', [now()])
}, 60000)
// Prebuild the next two weeks at startup, then top up on each IST date change.
if (process.env.DAILY_JOB !== 'off') await worker(runDailyJob, 30_000)
worker(tick, 100)
worker(sweep, 400)
worker(flushPresence, 500)
worker(async () => {
  const batches = online.batches(now())
  if (batches.length) {
    await listener.query(
      "select pg_notify('championship_online', payload) from unnest($1::text[]) as u(payload)",
      [batches],
    )
  }
}, 1000)
worker(expireQueue, 15000)
// Match "Games finished" in the private report. A completion can notify two
// players, so refresh from the match rows instead of counting notifications.
// Never run an all-time query per visitor or while the count is unchanged.
worker(async () => {
  if (!gamesChanged) return
  gamesChanged = false
  try {
    const { rows } = await pool.query(
      "select count(*) as total from championship.matches where finished_at is not null and state->>'phase'='done'",
    )
    gamesPlayed = Number(rows[0].total)
  } catch (error) {
    gamesChanged = true
    throw error
  }
}, 15000)
const port = Number(process.env.PORT || 8080)
server.listen(port, process.env.HOST || '127.0.0.1', () => console.log('Game server listening on', port))
async function close() {
  if (stopping) return
  stopping = true
  listening = false
  // Finish in-flight requests before releasing the database pool on a rollout.
  const drained = new Promise<void>((resolve) => server.close(() => resolve()))
  for (const s of sockets.clients) s.close(1012)
  await drained
  await listener.end()
  await pool.end()
}
process.once('SIGINT', close)
process.once('SIGTERM', close)
