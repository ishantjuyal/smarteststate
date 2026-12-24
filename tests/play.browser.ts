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
    const context = await browser!.newContext({
      viewport: { width, height: 850 },
      extraHTTPHeaders: region
        ? { 'x-vercel-ip-country': 'IN', 'x-vercel-ip-country-region': region }
        : { 'x-vercel-ip-country': 'US' },
    })
    const p = await context.newPage()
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
    if (region) await p.locator('.selectteam small').waitFor()
    else await p.getByText('Select your state or UT').waitFor()
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    return p
  }
  async function snap(p: Page, name: string) {
    await p.screenshot({ path: '.local/' + name + '.png', fullPage: true, animations: 'disabled' })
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
    assert.equal(await offline.locator('.site-activity').count(), 0)
    await offline.context().close()
    process.env.GAME_SERVER_URL = gameHost
    assert.equal((await fetch(gameHost + '/api/session')).status, 403)
    assert.equal(await checkDeployment(base), null)
    assert.equal(
      (await db.query("select has_schema_privilege('championship','create') as ddl")).rows[0].ddl,
      false,
    )
    const a = await open('MH', 1320)
    await a.locator('.online-count').getByText('1', { exact: true }).waitFor()
    assert.equal(await a.locator('.games-played').innerText(), '0 games played')
    // The counter can fail independently of matchmaking, including on resume.
    await a.route('**/api/online', (route) => route.abort(), { times: 1 })
    await a.evaluate(() => window.dispatchEvent(new Event('online')))
    await a.locator('.site-activity').waitFor({ state: 'hidden' })
    assert.ok(await a.locator('.primary').isEnabled())
    const b = await open('PB', 390)
    await b.locator('.online-count').getByText('2', { exact: true }).waitFor()
    await a.evaluate(() => window.dispatchEvent(new Event('online')))
    await a.locator('.online-count').getByText('2', { exact: true }).waitFor()
    const tag = 'https://www.googletagmanager.com/gtm.js?id=GTM-W44ZDPQD'
    assert.deepEqual(tagRequests, [tag, tag, tag])
    await a.evaluate(() => document.fonts.ready)
    await b.evaluate(() => document.fonts.ready)
    await snap(a, 'landing')
    await snap(b, 'landing-mobile')
    for (const p of [a, b]) {
      assert.equal(await p.locator('.quizzes [aria-pressed="true"]').getAttribute('aria-label'), 'Maths')
      assert.equal(await p.locator('.waiting-count').count(), 0)
      assert.equal(await p.locator('.quizzes button').count(), 4)
      assert.equal(await p.locator('.boardhead h2').innerText(), 'Overall rankings')
      assert.equal(await p.locator('.board-quiz').innerText(), 'This week · All four quizzes')
      await p.getByRole('button', { name: 'Mixed', exact: true }).click()
      await p.getByText('2 maths · 2 India trivia · 1 logic').waitFor()
    }
    assert.match(await a.locator('.selectteam').innerText(), /Maharashtra/)
    await a.locator('.selectteam').click()
    await a.locator('.search input').fill('Kerala')
    await a.locator('.teamlist button').click()
    await a.locator('.primary').click()
    await a.getByText('Finding an opponent').waitFor()
    assert.equal(await a.locator('.online-count').innerText(), '2 online')
    await b.locator('.language select').selectOption('hi')
    assert.equal(await b.locator('.online-count').innerText(), '2 ऑनलाइन')
    assert.equal(await b.locator('.games-played').innerText(), '0 मैच पूरे')
    assert.match(await b.locator('.selectteam').innerText(), /पंजाब/)
    await b.locator('.primary').click()
    for (let round = 0; round < 5; round++) {
      await a.locator('.answers button:enabled').first().waitFor()
      await b.locator('.answers button:enabled').first().waitFor()
      assert.equal(await a.locator('.answers button').count(), 4)
      // A pointer parked over the previous pick must not preselect the next round.
      const answers = a.locator('.answers button')
      await answers.first().hover()
      const answerColors = () =>
        answers.evaluateAll(async (items) => {
          // Read the final colors, even if the lock appeared during the background transition.
          await Promise.all(items.flatMap((el) => el.getAnimations().map((animation) => animation.finished)))
          return items.map((el) => {
            const style = getComputedStyle(el)
            return style.backgroundColor + ' ' + style.borderColor
          })
        })
      assert.equal(new Set(await answerColors()).size, 1)
      assert.equal(await a.locator('.answers .selected').count(), 0)
      assert.equal(await b.locator('.answers .selected').count(), 0)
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
        await a.locator('.online-count').getByText('2', { exact: true }).waitFor()
        assert.equal(await b.locator('.right').count(), 0)
      } else await a.locator('.answers button').first().click()
      await a.locator('.answers .selected svg').waitFor()
      const [locked, ...others] = await answerColors()
      assert.equal(new Set(others).size, 1)
      assert.notEqual(locked, others[0])
      assert.equal(await b.locator('.answers .selected').count(), 0)
      assert.equal(await b.locator('.answers .right').count(), 0)
      await b.locator('.answers button').last().click()
      await Promise.all([a, b].map((p) => p.locator('.right').waitFor()))
      assert.equal(await a.locator('.right b').innerText(), await b.locator('.right b').innerText())
    }
    await a.getByText('Play again').waitFor()
    await b.getByText('फिर खेलें').waitFor()
    assert.match(await a.locator('.panel').innerText(), /\d+\s*pts/)
    await snap(a, 'result')
    for (const [page, hi] of [
      [a, false],
      [b, true],
    ] as const) {
      await page.evaluate(() => {
        Object.defineProperties(navigator, {
          canShare: {
            value(data: ShareData) {
              return data.files?.[0]?.type === 'image/png'
            },
          },
          share: {
            async value({ files, text }: ShareData) {
              document.body.dataset.caption = text
              document.body.dataset.image = files?.[0]?.name
            },
          },
        })
      })
      await page.getByRole('button', { name: hi ? 'नतीजा शेयर करें' : 'Share result' }).click()
      const modal = page.getByRole('dialog')
      const share = modal.getByRole('button', { name: hi ? 'कार्ड शेयर करें' : 'Share card' })
      await share.waitFor()
      assert.ok(await modal.evaluate((el) => el.scrollWidth === el.clientWidth))
      await snap(page, hi ? 'share-hi' : 'share-en')
      await share.click()
      const caption = await page.locator('body').getAttribute('data-caption')
      assert.ok(caption?.includes(hi ? 'मिश्रित' : 'Mixed'))
      assert.ok(caption?.endsWith(base + '/?ref=match&quiz=mixed'))
      assert.equal(await page.locator('body').getAttribute('data-image'), 'smartest-state-mixed.png')
      await page.keyboard.press('Escape')
      await modal.waitFor({ state: 'hidden' })
    }
    await a.getByText('Back home').click()
    await a.locator('.selectteam').waitFor()
    assert.match(await a.locator('.selectteam').innerText(), /Kerala/)
    assert.ok(await a.locator('.selectteam').isEnabled())
    await a.locator('.leaders .mine').getByText('Provisional').waitFor()
    assert.match(await a.locator('.leaders .mine .leader-counts').innerText(), /1 player · 1 match/)
    assert.match(await a.locator('.leaders .mine .leader-score').innerText(), /[\d.]+%\s+Adjusted/)
    assert.doesNotMatch(await a.locator('.leaders').innerText(), /pts|points/i)
    const guide = a.locator('.rank-guide')
    await guide.getByText('How rankings work').click()
    assert.match(await guide.innerText(), /5 different players and 10 ranked matches/)
    assert.match(await guide.innerText(), /Monday at 00:00 IST/)
    assert.match(
      await a.locator('.leaders .mine .leader-record').innerText(),
      /Wins \d · Losses \d · Draws \d · Win rate [\d.]+%/,
    )
    await a.locator('nav').getByText('Rankings').click()
    await a.locator('table tbody tr').first().waitFor()
    assert.equal(await a.locator('.quizzes [aria-pressed="true"]').innerText(), 'Overall')
    assert.equal(await a.locator('.quizzes button').count(), 5)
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
    ])
    assert.match(await active.first().locator('.adjusted').innerText(), /^[\d.]+%$/)
    assert.match(await guide.innerText(), /Qualified teams always rank above provisional teams/)
    assert.match(await guide.innerText(), /5 different players and 10 ranked matches/)
    const outcome = await active.first().locator('.record').allTextContents()
    assert.equal(Number(outcome[0]) + Number(outcome[1]) + Number(outcome[2]), 1)
    assert.equal(outcome[3], Number(outcome[0]) ? '100.0%' : '0.0%')
    assert.ok(await a.locator('.scroll').evaluate((el) => el.scrollWidth === el.clientWidth))
    await snap(a, 'overall-rankings')
    await a.setViewportSize({ width: 320, height: 800 })
    assert.ok(await a.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    assert.equal(await active.first().locator('.mobile-counts').innerText(), '1 player · 1 match')
    await snap(a, 'overall-mobile')
    await guide.locator('summary').focus()
    await a.keyboard.press('Enter')
    assert.match(await guide.innerText(), /11 ranked matches from 3 players still needs 2 more players/)
    assert.match(await guide.innerText(), /counts each player once per team/)
    assert.ok(await a.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    await a.locator('.language select').selectOption('hi')
    assert.match(await guide.innerText(), /5 अलग-अलग खिलाड़ी और 10 रैंक वाले मैच/)
    assert.match(await guide.innerText(), /हर सोमवार/)
    assert.doesNotMatch(await a.locator('.standings').innerText(), /कुल अंक|\d+\s*अंक/)
    assert.ok(await a.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    await guide.locator('summary').click()
    await a.locator('.language select').selectOption('en')
    await a.getByRole('button', { name: 'Mixed', exact: true }).click()
    await a.locator('thead').getByText('Logic').waitFor()
    await guide.locator('summary').click()
    assert.match(await guide.innerText(), /Only ranked matches in this quiz/)
    await guide.locator('summary').click()
    assert.deepEqual((await a.locator('thead th').allTextContents()).slice(-3), ['Maths', 'Trivia', 'Logic'])
    await a.setViewportSize({ width: 360, height: 800 })
    assert.ok(await a.locator('.scroll').evaluate((el) => el.scrollWidth === el.clientWidth))
    assert.ok(await active.first().locator('.record').last().isVisible())
    await snap(a, 'rankings-mobile')
    await a.getByLabel('Season').selectOption('1')
    await a.locator('table tbody tr').first().waitFor()
    assert.equal(await active.count(), 0)
    await a.getByRole('button', { name: 'India Trivia', exact: true }).click()
    await a.locator('thead').getByText('Accuracy').waitFor()
    assert.equal(await a.getByLabel('Season').inputValue(), '1')
    assert.equal(await active.count(), 0)
    await a.getByRole('button', { name: 'Overall', exact: true }).click()
    await a.locator('.season').filter({ hasText: 'All four quizzes' }).waitFor()
    assert.doesNotMatch(await a.locator('.standings').innerText(), /pts|points/i)
    assert.equal(await a.getByLabel('Season').inputValue(), '1')
    assert.equal(await active.count(), 0)
    await a.locator('nav').getByText('Play', { exact: true }).click()
    assert.equal(await a.locator('.quizzes [aria-pressed="true"]').getAttribute('aria-label'), 'Mixed')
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
    // A network blocking direct sockets must still support a complete GK-only
    // game against a player with a normal connection, including fast reveals.
    const c = await open('MH', 360)
    const d = await open('KL', 900)
    await c.route('**/api/ticket', (route) => route.abort())
    for (const p of [c, d]) {
      await p.getByRole('button', { name: 'India Trivia', exact: true }).click()
      await p.getByText('5 questions about India · 20s each').waitFor()
      if (p === c) await snap(p, 'india-trivia-mobile')
      await p.locator('.primary').click()
    }
    for (let round = 0; round < 5; round++) {
      await Promise.all([c, d].map((p) => p.locator('.answers button:enabled').first().waitFor()))
      assert.equal(await c.locator('h3').innerText(), await d.locator('h3').innerText())
      assert.equal(await c.locator('.answers button').count(), 4)
      await c.locator('.answers button').last().click()
      await c.locator('.answers .selected').waitFor()
      await d.locator('.answers button').first().click()
      await Promise.all([c, d].map((p) => p.locator('.right').waitFor({ timeout: 3000 })))
    }
    await c.getByText('Play again').waitFor()
    await c.getByText('Back home').click()
    await c.locator('.selectteam').waitFor()
    assert.equal(await c.locator('.quizzes [aria-pressed="true"]').getAttribute('aria-label'), 'India Trivia')
    await c.getByRole('button', { name: 'Maths', exact: true }).click()
    const soloButton = (p: Page) => p.getByRole('button', { name: /Play solo Against a bot · Unranked/ })
    await soloButton(c).click()
    await c.getByText('Unranked match', { exact: true }).waitFor()
    await c.locator('.answers button:enabled').first().waitFor()
    assert.match(await c.locator('.panel').innerText(), /Mental maths/)
    const e = await open('GA', 390)
    await e
      .locator('.games-played b')
      .filter({ hasText: /^[1-9]/ })
      .waitFor({ timeout: 20000 })
    assert.doesNotMatch(await e.locator('.actions').innerText(), /recorded|solo practice/i)
    await e.getByRole('button', { name: 'Play live', exact: true }).click()
    await e.getByText('Finding an opponent').waitFor()
    assert.deepEqual(await e.locator('.panel button').allInnerTexts(), ['Cancel search'])
    assert.doesNotMatch(await e.locator('.panel').innerText(), /solo|bot|recorded/i)
    const since = Number(
      (await db.query('select queued_at from championship.guests where queued_at is not null')).rows[0]
        .queued_at,
    )
    // A second browser on the same team waits independently over HTTP.
    const http = await open('GA', 320)
    await http.route('**/api/ticket', (route) => route.abort())
    await http.locator('.language select').selectOption('hi')
    await http.getByRole('button', { name: 'लाइव खेलें' }).click()
    await http.getByText('प्रतिद्वंद्वी की तलाश').waitFor()
    assert.doesNotMatch(await http.locator('.panel').innerText(), /अकेले|बॉट/)
    await e.waitForFunction(() => (document.querySelector('progress')?.value ?? 0) >= 2000)
    await e.reload()
    await e.getByText('Finding an opponent').waitFor()
    await e.getByText('Cancel search').waitFor()
    const timer = e.getByRole('progressbar', { name: 'Search time' })
    assert.equal(await timer.getAttribute('max'), '15000')
    assert.ok(Number(await timer.getAttribute('value')) >= 2000)
    assert.equal(await soloButton(e).count(), 0)
    await snap(e, 'solo-waiting')
    await e.getByText('Unranked match', { exact: true }).waitFor({ timeout: 16000 })
    assert.ok(Date.now() - since >= 15000)
    await e.locator('.matchup').getByText('Bot', { exact: true }).waitFor()
    await snap(e, 'auto-unranked')
    await http.getByText('बिना रैंक का मैच').waitFor()
    await http.locator('.matchup').getByText('बॉट', { exact: true }).waitFor()
    assert.ok(await http.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    await snap(http, 'auto-unranked-hi')
    await http.context().close()
    assert.equal(
      (await db.query('select id from championship.guests where queued_at is not null')).rowCount,
      0,
    )
    for (let round = 0; round < 5; round++) {
      await e.locator('.answers button:enabled').first().click()
      await e.locator('.answers .right').waitFor({ timeout: 1800 })
      assert.match(await e.locator('.feedback').innerText(), /Bot/)
    }
    await e.getByText('Solo vs bot · Unranked').waitFor()
    const result = await db.query("select ranked,opponent,quiz from championship.results where team='GA'")
    assert.deepEqual(result.rows, [{ ranked: false, opponent: null, quiz: 'maths' }])
    await e.getByRole('button', { name: 'Play solo again' }).click()
    await e.getByText('Unranked match', { exact: true }).waitFor()
    await e.locator('.answers button:enabled').first().waitFor()
    // With no location hint, picking a team must enter solo directly.
    const abroad = await open('', 320)
    await soloButton(abroad).click()
    await abroad.locator('.search input').fill('Karnataka')
    await abroad.locator('.teamlist button').click()
    await abroad.getByText('Unranked match', { exact: true }).waitFor()
    assert.match(await abroad.locator('.matchup').innerText(), /Karnataka/)
    assert.ok(await abroad.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    // Two tabs share a guest. The older tab must recover if the newer one
    // reserved a different team while its state picker was open.
    const f = await open('KA', 390)
    await f.locator('.primary:enabled').waitFor()
    const otherTab = await f.context().newPage()
    await otherTab.route('https://www.googletagmanager.com/**', (route) =>
      route.fulfill({ contentType: 'application/javascript', body: '' }),
    )
    await otherTab.goto(base)
    await otherTab.locator('.selectteam').click()
    await otherTab.locator('.search input').fill('Gujarat')
    await otherTab.locator('.teamlist button').click()
    await f.locator('.selectteam').click()
    await f.locator('.search input').fill('Odisha')
    await f.locator('.teamlist button').click()
    await f.locator('.primary').click()
    await f.getByText('Cancel search').click()
    await f.getByText('One state change left this week.').waitFor()
    await otherTab.locator('.primary').click()
    await otherTab.locator('.selectteam:enabled').getByText('Odisha').waitFor({ timeout: 5000 })
    await otherTab.locator('.primary').click()
    await otherTab.getByText('Finding an opponent').waitFor({ timeout: 5000 })
    await otherTab.getByText('Cancel search').click()
    await f.reload()
    await f.getByText('One state change left this week.').waitFor()
    for (const cancel of [true, false]) {
      await f.locator('.selectteam').click()
      await f.locator('.search input').fill('Madhya Pradesh')
      await f.locator('.teamlist button').click()
      await f.getByText('Change your state?').waitFor()
      if (cancel) {
        await f.getByRole('button', { name: 'Cancel', exact: true }).click()
        assert.match(await f.locator('.selectteam').innerText(), /Odisha/)
      } else {
        await snap(f, 'switch-confirm')
        await f.getByRole('button', { name: 'Switch to Madhya Pradesh' }).click()
      }
    }
    await f.locator('.selectteam:disabled').getByText('Madhya Pradesh').waitFor()
    await f.reload()
    await f.locator('.selectteam:disabled').getByText('Madhya Pradesh').waitFor()
    const sprintLabel = 'Maths Sprint · 60s'
    await f.getByRole('button', { name: sprintLabel, exact: true }).click()
    await f.getByText('Solve as many as you can in 60s.').waitFor()
    await snap(f, 'sprint-home')
    await soloButton(f).click()
    await f.locator('.sprint .answers button:enabled').first().waitFor()
    const firstStem = await f.locator('h3').innerText()
    const cards = (await db.query("select deck from championship.matches where state->>'quiz'='sprint'"))
      .rows[0].deck
    await f.locator('.answers button').nth(cards[0].answer).click()
    await f.getByText(/110 pts.*speed bonus/).waitFor()
    await snap(f, 'sprint-mobile')
    const secondStem = await f.locator('h3').innerText()
    assert.notEqual(firstStem, secondStem)
    await f.reload()
    await f.locator('.sprint .answers button:enabled').first().waitFor()
    assert.equal(await f.locator('h3').innerText(), secondStem)
    await f
      .locator('.answers button')
      .nth((cards[1].answer + 1) % 4)
      .click()
    await f.locator('.sprint .miss').waitFor()
    assert.equal(await f.locator('.answers button:enabled').count(), 0)
    await f.locator('.answers button:enabled').first().waitFor()
    assert.notEqual(await f.locator('h3').innerText(), secondStem)
    assert.ok(await f.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))

    // A second quiz is suggested only after four seconds. Race a cancellation
    // against the tap, then try again over the HTTPS fallback.
    const rival = await open('PB', 390)
    await rival.getByRole('button', { name: sprintLabel, exact: true }).click()
    await rival.locator('.primary').click()
    await rival.getByText('Finding an opponent').waitFor()
    const seeker = await open('KA', 320)
    const sprintTile = seeker.getByRole('button', { name: sprintLabel, exact: true })
    await sprintTile.getByText('1 waiting').waitFor()
    await sprintTile.click()
    await seeker.getByRole('button', { name: 'Join ' + sprintLabel, exact: true }).waitFor()
    assert.ok(
      await sprintTile.evaluate(
        (button) =>
          getComputedStyle(button).color === getComputedStyle(button.querySelector('.waiting-count')!).color,
      ),
    )
    assert.ok(await seeker.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    await snap(seeker, 'open-home')
    await seeker.context().setOffline(true)
    await sprintTile.getByText('1 waiting').waitFor({ state: 'hidden' })
    await seeker.context().setOffline(false)
    await sprintTile.getByText('1 waiting').waitFor()
    await seeker.getByRole('button', { name: 'Maths', exact: true }).click()
    await seeker.route('**/api/ticket', (route) => route.abort())
    await seeker.getByText('Play live', { exact: true }).click()
    await seeker.getByText('Finding an opponent').waitFor()
    const offer = seeker.locator('.open-offer')
    await seeker.getByText('2s', { exact: true }).waitFor()
    assert.equal(await offer.count(), 0)
    await offer.getByText('Your Maths search stays active.').waitFor()
    assert.equal(await offer.count(), 1)
    assert.doesNotMatch(await seeker.locator('.panel').innerText(), /solo|bot/i)
    await snap(seeker, 'open-switch')
    await rival.getByText('Cancel search').click()
    await rival.getByText('One state change left this week.').waitFor()
    await offer.getByRole('button').click()
    await seeker.getByText('That spot just filled. Still looking in Maths.').waitFor()
    await offer.waitFor({ state: 'hidden' })
    assert.equal(
      (await db.query('select quiz from championship.guests where queued_at is not null')).rows[0].quiz,
      'maths',
    )
    await rival.locator('.primary').click()
    await offer.getByRole('button', { name: 'Join ' + sprintLabel }).click()
    for (const p of [rival, seeker]) await p.locator('.sprint .answers button:enabled').first().waitFor()
    assert.equal(await seeker.locator('h3').innerText(), await rival.locator('h3').innerText())
    assert.equal(
      (
        await db.query(
          "select count(*)::int as searches from championship.events where team='KA' and kind='queue_started'",
        )
      ).rows[0].searches,
      1,
    )
    seeker.once('dialog', (dialog) => dialog.accept())
    await seeker.getByRole('button', { name: 'Leave match' }).click()
    for (const p of [rival, seeker]) await p.getByText('Back home').click()
    await seeker.getByRole('button', { name: 'Maths', pressed: true, exact: true }).waitFor()
    await seeker.getByText('One state change left this week.').waitFor()
    // A direct home claim also works, including in the Hindi UI.
    await seeker.getByRole('button', { name: 'Mixed', exact: true }).click()
    await seeker.locator('.primary').click()
    await rival.locator('.language select').selectOption('hi')
    await rival.getByRole('button', { name: 'मिश्रित', exact: true }).click()
    await rival.getByText('1 इंतज़ार में').waitFor()
    await rival.getByRole('button', { name: 'मिश्रित खेलें', exact: true }).click()
    for (const p of [rival, seeker]) await p.locator('.answers button:enabled').first().waitFor()
    assert.equal(await seeker.locator('h3').innerText(), await rival.locator('h3').innerText())
    assert.deepEqual(issues, [])
  } finally {
    await browser?.close()
    await web?.close()
    await stop()
  }
})
