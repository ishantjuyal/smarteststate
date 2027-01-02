import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import test, { type TestContext } from 'node:test'
import { forward } from '../gateway/proxy.js'

const site = 'https://example.test'
function configure(t: TestContext) {
  const before = { ...process.env }
  t.after(() => {
    for (const name of ['GAME_SERVER_URL', 'GATEWAY_SECRET']) {
      if (before[name] === undefined) delete process.env[name]
      else process.env[name] = before[name]
    }
  })
  process.env.GAME_SERVER_URL = 'https://game.example.test'
  process.env.GATEWAY_SECRET = randomBytes(32).toString('hex')
}

test('Only account and session can exchange the guest return cookie with the game server', async (t) => {
  configure(t)
  const session = 'state_guest=rotated; Path=/api; HttpOnly; Secure; SameSite=Lax'
  const returning = 'state_return=; Path=/api; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure'
  const cookie = 'other=private; state_return=saved; state_guest=playing; state_guest_extra=unrelated'
  let forwarded: string[] = []
  t.mock.method(globalThis, 'fetch', async (_url: URL, options: RequestInit) => {
    forwarded = new Headers(options.headers).get('cookie')?.split(/;\s*/) ?? []
    const headers = new Headers()
    for (const value of [session, 'other=private', returning, 'state_return_extra=unrelated'])
      headers.append('set-cookie', value)
    return Response.json({}, { headers })
  })
  for (const endpoint of [
    'account',
    'session',
    'daily',
    'rankings',
    'health',
    'ticket',
    'action',
    'report',
    'event',
    'friend',
    'open',
    'online',
  ] as const) {
    const request = new Request(site + '/api/' + endpoint, {
      method: ['session', 'rankings', 'health'].includes(endpoint) ? 'GET' : 'POST',
      headers: { origin: site, cookie },
    })
    const result = await forward(request, endpoint)
    assert.equal(result.status, 200, endpoint)
    assert.equal(result.headers.get('cache-control'), 'private, no-store')
    const both = endpoint === 'account' || endpoint === 'session'
    const sent = endpoint === 'health' ? [] : ['state_guest=playing']
    if (both) sent.push('state_return=saved')
    assert.deepEqual(forwarded.sort(), sent.sort(), endpoint)
    const received = both ? [session, returning] : endpoint === 'daily' ? [session] : []
    assert.deepEqual(result.headers.getSetCookie().sort(), received.sort(), endpoint)
  }
})

test('Only a Google verify request can use the larger account body limit', async (t) => {
  configure(t)
  const upstream = t.mock.method(globalThis, 'fetch', async () => Response.json({ ok: true }))
  const post = (body: string, endpoint: 'account' | 'action' | 'daily' = 'account', length?: number) =>
    forward(
      new Request(site + '/api/' + endpoint, {
        method: 'POST',
        headers: { origin: site, ...(length !== undefined && { 'content-length': String(length) }) },
        body,
      }),
      endpoint,
    )
  const sized = (type: string, length: number) => {
    const empty = JSON.stringify({ type, credential: '' })
    return JSON.stringify({ type, credential: 'a'.repeat(length - empty.length) })
  }
  const large = sized('verify', 8192)
  assert.equal((await post(large, 'account', 8192)).status, 200)
  assert.equal((await post(sized('login', 2048))).status, 200)
  assert.equal((await post(large + ' ')).status, 413)
  assert.equal((await post(large, 'account', 8193)).status, 413)
  assert.equal((await post(JSON.stringify({ type: 'verify', credential: 'च'.repeat(3000) }))).status, 413)
  assert.equal((await post(sized('login', 2049))).status, 413)
  const unicodeLogin = JSON.stringify({ type: 'login', password: 'च'.repeat(1500) })
  assert.equal((await post(unicodeLogin, 'account', Buffer.byteLength(unicodeLogin))).status, 413)
  assert.equal((await post(large, 'action')).status, 413)
  assert.equal((await post(large, 'daily')).status, 413)
  assert.equal(upstream.mock.callCount(), 2)
})
