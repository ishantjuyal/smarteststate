import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { GET as rankings } from '../api/rankings.js'
import { POST as issueTicket } from '../api/ticket.js'
import { GET as session } from '../api/session.js'
import { browserOrigin, sessionAuth } from '../server/src/auth.js'
import { databaseConfig } from '../server/src/db.js'

const site = 'https://example.test'
test('Production settings follow the canonical quiz host while keeping unrelated deployments isolated', () => {
  const canonical = 'https://www.bigheadquiz.com'
  for (const value of ['https://smartest-state-navy.vercel.app', 'https://bigheadquiz.com', canonical])
    assert.equal(browserOrigin(value, true), canonical)
  assert.equal(browserOrigin(site, true), site)
  assert.equal(browserOrigin(undefined, true), '')
  assert.equal(browserOrigin(undefined, false), 'http://127.0.0.1:5173')
})
test('WebSocket credentials expire in 30 seconds and only authenticate the intended origin', () => {
  const guest = randomUUID()
  const auth = sessionAuth(randomBytes(32).toString('hex'))
  const cookie = auth.signedCookie(guest)
  const ticket = auth.ticket(guest, site, 1000)
  assert.equal(auth.fromCookie('state_guest=' + cookie), guest)
  assert.equal(auth.fromCookie('state_guest=' + ticket), undefined)
  assert.equal(auth.fromTicket(cookie, site, 2000), undefined)
  assert.equal(auth.fromTicket(ticket, site, 30999), guest)
  assert.equal(auth.fromTicket(ticket, site, 31000), undefined)
  assert.equal(auth.fromTicket(ticket, 'https://other.test', 2000), undefined)
  assert.equal(auth.fromTicket(ticket.replace(guest, randomUUID()), site, 2000), undefined)
  assert.equal(auth.fromTicket(ticket + '.extra', site, 2000), undefined)
})

test('Rankings forward only the guest cookie and keep the personal row out of shared caches', async (t) => {
  const host = 'https://game.example.test'
  const before = { ...process.env }
  t.after(() => {
    for (const name of ['GAME_SERVER_URL', 'GATEWAY_SECRET']) {
      if (before[name] === undefined) delete process.env[name]
      else process.env[name] = before[name]
    }
  })
  process.env.GAME_SERVER_URL = host
  process.env.GATEWAY_SECRET = randomBytes(32).toString('hex')
  t.mock.method(globalThis, 'fetch', async (url: URL, options: RequestInit) => {
    assert.equal(url.href, host + '/api/rankings?season=previous&quiz=bollywood')
    assert.equal(new Headers(options.headers).get('cookie'), 'state_guest=first')
    return Response.json({ rows: [] }, { headers: { 'cache-control': 'public, max-age=5' } })
  })
  const response = await rankings(
    new Request(site + '/api/rankings?season=previous&quiz=bollywood&team=GA', {
      headers: { cookie: 'other=private; state_guest=first' },
    }),
  )
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'private, no-store')
})

test('Gateway limits credentials to the server and requires same-origin writes', async (t) => {
  const key = randomBytes(32).toString('hex')
  const host = 'https://game.example.test'
  const oldOrigin = process.env.GAME_SERVER_URL,
    oldKey = process.env.GATEWAY_SECRET
  t.after(() => {
    if (oldOrigin === undefined) delete process.env.GAME_SERVER_URL
    else process.env.GAME_SERVER_URL = oldOrigin
    if (oldKey === undefined) delete process.env.GATEWAY_SECRET
    else process.env.GATEWAY_SECRET = oldKey
  })
  const upstream = t.mock.method(globalThis, 'fetch', async (url: URL, options: RequestInit) => {
    const headers = new Headers(options.headers)
    assert.equal(url.href, host + '/api/ticket')
    assert.equal(headers.get('x-game-gateway'), key)
    assert.equal(headers.get('x-game-client'), '192.0.2.3')
    assert.equal(headers.get('cookie'), 'state_guest=guest')
    assert.equal(headers.get('authorization'), null)
    assert.equal(headers.get('origin'), site)
    assert.equal(options.redirect, 'error')
    return Response.json(
      { ticket: 'example' },
      { headers: { 'set-cookie': 'other=cookie', 'x-game-gateway': key } },
    )
  })
  process.env.GATEWAY_SECRET = key
  for (const invalid of ['', 'http://game.example.test', host + '/api', host + '?redirect=1']) {
    process.env.GAME_SERVER_URL = invalid
    assert.equal((await session(new Request(site + '/api/session'))).status, 503)
  }
  process.env.GAME_SERVER_URL = host
  const request = (origin: string) =>
    new Request(site + '/api/ticket', {
      method: 'POST',
      headers: {
        origin,
        authorization: 'unrelated',
        cookie: 'other=secret; state_guest=guest; another=private',
        'x-vercel-forwarded-for': '192.0.2.3',
        'x-game-client': '192.0.2.25',
      },
    })
  assert.equal((await issueTicket(request('https://other.test'))).status, 403)
  assert.equal(upstream.mock.callCount(), 0)
  const result = await issueTicket(request(site))
  assert.equal(result.status, 200)
  assert.equal(upstream.mock.callCount(), 1)
  assert.equal(result.headers.get('x-game-socket'), 'wss://game.example.test/api/play')
  assert.equal(result.headers.get('x-game-gateway'), null)
  assert.equal(result.headers.get('set-cookie'), null)
  assert.equal(result.headers.get('cache-control'), 'private, no-store')
})

test('The game needs a session connection and verifies TLS even with conflicting URI options', () => {
  assert.throws(() => databaseConfig('postgresql://user@pool.example.test:6543/postgres'), /session pooler/)
  const db = databaseConfig('postgresql://user@pool.example.test:5432/postgres?sslmode=disable')
  assert.equal(typeof db.ssl === 'object' && db.ssl.rejectUnauthorized, true)
  assert.equal(new URL(db.connectionString!).searchParams.has('sslmode'), false)
})
