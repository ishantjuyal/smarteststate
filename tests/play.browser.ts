import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium, type Browser, type Page } from 'playwright'
import { createServer, type ViteDevServer } from 'vite'
import { randomBytes } from 'node:crypto'
import { fixture } from './fixture.js'
import { testGateway } from './gateway.js'
import { checkDeployment } from '../scripts/check-deployment.js'

test('Split hosts, private schema, IP hint, live EN/HI match, refresh, rankings and deletion', async () => {
  const base = 'http://127.0.0.1:5193'
  process.env.NODE_ENV = 'test'
  process.env.GATEWAY_SECRET = randomBytes(32).toString('hex')
  const { ports, stop, db } = await fixture(base, process.env.GATEWAY_SECRET)
  const gameHost = 'http://localhost:' + ports[0]
  delete process.env.GAME_SERVER_URL
  const sockets: string[] = []
  let web: ViteDevServer | undefined, browser: Browser | undefined
  const issues: string[] = []
  const tagRequests: string[] = []
  async function open(region: string, width: number) {
    const p = await browser!.newPage({
      viewport: { width, height: 850 },
      extraHTTPHeaders: { 'x-vercel-ip-country': 'IN', 'x-vercel-ip-country-region': region },
    })
    // Exercise the real loader without sending test traffic to analytics.
    await p.route('https://www.googletagmanager.com/**', (route) => {
      tagRequests.push(route.request().url())
      return route.fulfill({ contentType: 'application/javascript', body: '' })
    })
    p.on('websocket', (ws) => {
      if (ws.url().includes('/api/play')) sockets.push(ws.url())
    })
    p.on('pageerror', (e) => issues.push(e.message))
    p.setDefaultTimeout(8000)
    await p.goto(base)
    await p.locator('.selectteam small').waitFor()
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    return p
  }
  async function snap(p: Page, name: string) {
    await p.screenshot({ path: '.local/' + name + '.png', fullPage: true })
  }
  try {
    web = await createServer({
      root: 'web',
      plugins: [testGateway(base)],
      server: { port: 5193 },
      logLevel: 'error',
    })
    await web.listen()
    browser = await chromium.launch()
    const offline = await open('DL', 390)
    await offline.getByText('Play is unavailable until the game server is connected.').waitFor()
    assert.match(await offline.locator('.selectteam').innerText(), /Delhi/)
    assert.ok(await offline.locator('.primary').isDisabled())
    await offline.close()
    process.env.GAME_SERVER_URL = gameHost
    assert.equal((await fetch(gameHost + '/api/session')).status, 403)
    assert.equal(await checkDeployment(base), null)
    assert.equal(
      (await db.query("select has_schema_privilege('championship','create') as ddl")).rows[0].ddl,
      false,
    )
    const a = await open('MH', 1320)
    const b = await open('PB', 390)
    const tag = 'https://www.googletagmanager.com/gtm.js?id=GTM-W44ZDPQD'
    assert.deepEqual(tagRequests, [tag, tag, tag])
    await a.evaluate(() => document.fonts.ready)
    await b.evaluate(() => document.fonts.ready)
    await snap(a, 'landing')
    await snap(b, 'landing-mobile')
    assert.match(await a.locator('.selectteam').innerText(), /Maharashtra/)
    await a.locator('.selectteam').click()
    await a.locator('.search input').fill('Kerala')
    await a.locator('.teamlist button').click()
    await a.locator('.primary').click()
    await a.getByText('Finding an opponent').waitFor()
    await b.locator('.language select').selectOption('hi')
    assert.match(await b.locator('.selectteam').innerText(), /पंजाब/)
    await b.locator('.primary').click()
    for (let round = 0; round < 5; round++) {
      await a.locator('.answers button:enabled').first().waitFor()
      await b.locator('.answers button:enabled').first().waitFor()
      assert.equal(await a.locator('.answers button').count(), 4)
      assert.doesNotMatch(await b.locator('h3').innerText(), /[ऀ-ॿ]/)
      assert.equal(await b.locator('h3').innerText(), await a.locator('h3').innerText())
      assert.deepEqual(
        await b.locator('.answers button').allInnerTexts(),
        await a.locator('.answers button').allInnerTexts(),
      )
      if (round === 0) {
        await snap(b, 'question-hi')
        await a.keyboard.press('1')
        await a.locator('.selected').waitFor()
        await a.reload()
        await a.locator('.selected').waitFor()
        assert.equal(await b.locator('.right').count(), 0)
      } else await a.locator('.answers button').first().click()
      await b.locator('.answers button').last().click()
      await Promise.all([a, b].map((p) => p.locator('.right').waitFor()))
      assert.equal(await a.locator('.right b').innerText(), await b.locator('.right b').innerText())
    }
    await a.getByText('Play again').waitFor()
    await b.getByText('फिर खेलें').waitFor()
    await snap(a, 'result')
    await a.getByText('Back home').click()
    await a.locator('.selectteam').waitFor()
    assert.equal(await a.locator('.selectteam').innerText(), 'Kerala')
    assert.ok(await a.locator('.selectteam').isDisabled())
    await a.locator('.leaders .mine').getByText('Provisional').waitFor()
    assert.match(await a.locator('.leaders .mine').innerText(), /Provisional/)
    assert.match(
      await a.locator('.leaders .mine .leader-record').innerText(),
      /Wins \d · Losses \d · Draws \d · Win rate [\d.]+%/,
    )
    await a.locator('nav').getByText('Rankings').click()
    await a.locator('table tbody tr').first().waitFor()
    assert.equal(await a.locator('table tbody tr').count(), 36)
    const active = a.locator('tbody tr[data-active="true"]')
    assert.deepEqual(await active.locator('.place').allTextContents(), ['1', '2'])
    assert.equal(await active.getByText('Provisional').count(), 2)
    assert.deepEqual(await a.locator('thead th').allTextContents(), [
      '#',
      'Team',
      'Players',
      'Matches',
      'Wins',
      'Losses',
      'Draws',
      'Win %',
      'Adjusted',
      'Maths',
      'India GK',
      'Logic',
    ])
    const outcome = await active.first().locator('.record').allTextContents()
    assert.equal(Number(outcome[0]) + Number(outcome[1]) + Number(outcome[2]), 1)
    assert.equal(outcome[3], Number(outcome[0]) ? '100.0%' : '0.0%')
    assert.ok(await a.locator('.scroll').evaluate((el) => el.scrollWidth === el.clientWidth))
    await snap(a, 'rankings')
    await a.setViewportSize({ width: 360, height: 800 })
    assert.ok(await a.locator('.scroll').evaluate((el) => el.scrollWidth === el.clientWidth))
    assert.ok(await active.first().locator('.record').last().isVisible())
    await snap(a, 'rankings-mobile')
    await a.getByLabel('Season').selectOption('1')
    await a.locator('table tbody tr').first().waitFor()
    assert.equal(await active.count(), 0)
    assert.deepEqual(tagRequests, [tag, tag, tag, tag]) // one explicit page reload
    assert.ok(sockets.length >= 3)
    for (const url of sockets) assert.equal(url, 'ws://localhost:' + ports[0] + '/api/play')
    assert.equal((await a.context().cookies(gameHost + '/api/play')).length, 0)
    const post = await a.evaluate(
      async () =>
        (
          await fetch('/api/report', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ comment: 'Fixture test', round: 1 }),
          })
        ).status,
    )
    assert.equal(post, 200)
    assert.equal(
      await a.evaluate(async () => (await fetch('/api/session', { method: 'DELETE' })).status),
      200,
    )
    assert.equal(
      (await a.context().cookies(base + '/api/session')).filter((c) => c.name === 'state_guest').length,
      0,
    )
    assert.deepEqual(issues, [])
  } finally {
    await browser?.close()
    await web?.close()
    await stop()
  }
})
