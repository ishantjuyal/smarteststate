import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { chromium, type Browser } from 'playwright'
import { createServer, type ViteDevServer } from 'vite'
import { fixture, testPort } from './fixture.js'
import { googleTestEnv } from './google.fixture.js'
import { googleFlow } from './google.flow.js'
import { testGateway } from './gateway.js'

test('Google signup, cross-device login, name choice, deletion and legacy migration over the real gateway', async () => {
  const port = testPort(5194)
  const base = 'http://127.0.0.1:' + port
  process.env.NODE_ENV = 'test'
  process.env.GATEWAY_SECRET = randomBytes(32).toString('hex')
  const { db, ports, stop } = await fixture(base, process.env.GATEWAY_SECRET, googleTestEnv, [19477, 19478])
  process.env.GAME_SERVER_URL = 'http://localhost:' + ports[0]
  let web: ViteDevServer | undefined, browser: Browser | undefined
  try {
    web = await createServer({
      root: 'web',
      plugins: [testGateway(base)],
      server: { port, strictPort: true, hmr: false },
      logLevel: 'error',
    })
    await web.listen()
    const policy = await fetch(base + '/privacy')
    assert.equal(policy.status, 200)
    const html = await policy.text()
    const contact = 'ishantnit@gmail.com'
    assert.equal(html.split(`<a href="mailto:${contact}">${contact}</a>`).length - 1, 2)
    assert.doesNotMatch(html, /<script|googletagmanager\.com/)
    browser = await chromium.launch()
    const id = randomUUID()
    const code = randomBytes(16).toString('hex').toUpperCase()
    await db.query("insert into championship.guests(id,seen_at,username) values ($1,$2,'QuizPilot')", [
      id,
      Date.now(),
    ])
    await db.query(
      "insert into championship.accounts(player,password_hash,recovery_hash) values ($1,'unused',$2)",
      [id, createHash('sha256').update(code).digest('hex')],
    )
    await googleFlow(browser, base, code, async () => {
      // Simulate the first Google release. The player picked a public display
      // name while their browser alias was still used for matches.
      const {
        rows: [member],
      } = await db.query(
        "update championship.accounts set display_name='ij' where google_sub is not null returning player",
      )
      await db.query("update championship.guests set username=null,guest_alias='CleverFox0456' where id=$1", [
        member.player,
      ])
    })
    const linked = await db.query(
      'select player from championship.accounts where google_sub is not null and recovery_hash is null',
    )
    assert.deepEqual(linked.rows, [{ player: id }])
  } finally {
    await browser?.close()
    await web?.close()
    await stop()
  }
})
