import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium, type Browser, type Page } from 'playwright'
import { createServer, type ViteDevServer } from 'vite'
import { randomBytes } from 'node:crypto'
import { matchAwards } from '../shared/game.js'
import { pages, topics } from '../web/src/pages.js'
import { fixture, testPort } from './fixture.js'
import { testGateway } from './gateway.js'
import { accountFlow } from './accounts.flow.js'
import { friendFlow } from './friend.flow.js'
import { confirmAccountChange, openProfile, profileName } from './profile.flow.js'
import { checkDeployment } from '../scripts/check-deployment.js'

test('Split hosts, English-only matches, individual points, bots, unified leaderboard, sprint and daily', async () => {
  const port = testPort(5193)
  const base = 'http://127.0.0.1:' + port
  process.env.NODE_ENV = 'test'
  process.env.GATEWAY_SECRET = randomBytes(32).toString('hex')
  const { ports, stop, db } = await fixture(base, process.env.GATEWAY_SECRET)
  const gameHost = 'http://localhost:' + ports[0]
  delete process.env.GAME_SERVER_URL
  const sockets: string[] = []
  let web: ViteDevServer | undefined, browser: Browser | undefined
  const issues: string[] = []
  const tagRequests: string[] = []
  const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
  const leaderboard = (p: Page) => p.getByRole('dialog', { name: 'Leaderboard', exact: true })
  const boardTab = (p: Page, name: 'Daily Quiz' | 'Matches', selected?: boolean) =>
    leaderboard(p).getByRole('tab', { name, exact: true, selected })
  const matchBoard = (p: Page) => leaderboard(p).getByRole('tabpanel', { name: 'Matches', exact: true })
  const previewHeading = (p: Page) =>
    p.getByRole('heading', { name: 'Match rankings · This week', exact: true })
  // A waiting indicator can add a tooltip to a category's accessible name.
  const category = (p: Page, name: string) => p.locator('.categories button').filter({ hasText: name })
  const liveButton = (p: Page) => p.locator('.match-buttons .primary')
  const challenge = (p: Page, name: string) =>
    p.locator('.open-challenges').getByRole('button', { name, exact: true })
  const botButton = (p: Page) => button(p, 'Play a bot')
  const selectedQuiz = (p: Page) => p.locator('.quizzes [aria-pressed="true"]').getAttribute('aria-label')
  async function fitsScreen(p: Page) {
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
  }
  async function leave(p: Page) {
    p.once('dialog', (dialog) => dialog.accept())
    await button(p, 'Leave match').click()
    await p.getByText('Match ended early').waitFor()
    assert.equal(await p.locator('.award').count(), 0)
  }
  async function open(width: number) {
    const context = await browser!.newContext({ viewport: { width, height: 850 } })
    await context.route(/https:\/\/[^/]*mixpanel\.com\//, (route) => route.abort())
    const p = await context.newPage()
    // Exercise the real loader without sending test traffic to analytics.
    await context.route('https://www.googletagmanager.com/**', (route) => {
      tagRequests.push(route.request().url())
      return route.fulfill({ contentType: 'application/javascript', body: '' })
    })
    p.on('websocket', (ws) => {
      if (ws.url().includes('/api/play')) sockets.push(ws.url())
    })
    p.on('pageerror', (e) => issues.push(e.message))
    p.setDefaultTimeout(8000)
    await p.goto(base)
    await p.locator('.brand').filter({ hasText: 'Big Head Quiz' }).waitFor()
    await p.locator('.match-buttons').waitFor()
    await fitsScreen(p)
    return p
  }
  async function snap(p: Page, name: string) {
    await p.screenshot({ path: '.local/' + name + '.png', fullPage: true, animations: 'disabled' })
  }
  try {
    web = await createServer({
      root: 'web',
      plugins: [testGateway(base)],
      server: { port, strictPort: true, hmr: false },
      logLevel: 'error',
    })
    await web.listen()
    browser = await chromium.launch()
    const offline = await open(390)
    await offline.getByText('Play is unavailable until the game server is connected.').waitFor()
    assert.ok(await liveButton(offline).isDisabled())
    assert.ok(await botButton(offline).isDisabled())
    assert.ok(await button(offline, 'Your profile').isDisabled())
    assert.equal(await offline.locator('.site-activity').count(), 0)
    await offline.context().close()
    process.env.GAME_SERVER_URL = gameHost
    assert.equal((await fetch(gameHost + '/api/session')).status, 403)
    await checkDeployment(base)
    assert.equal(
      (await db.query("select has_schema_privilege('championship','create') as ddl")).rows[0].ddl,
      false,
    )
    const a = await open(1320)
    await a.locator('.online-count').getByText('1', { exact: true }).waitFor()
    assert.equal(await a.locator('.games-played').innerText(), '0 games completed')
    // The counter can fail independently of matchmaking, including on resume.
    await a.route('**/api/online', (route) => route.abort(), { times: 1 })
    await a.evaluate(() => window.dispatchEvent(new Event('online')))
    await a.locator('.site-activity').waitFor({ state: 'hidden' })
    assert.ok(await liveButton(a).isEnabled())
    const b = await open(390)
    await b.locator('.online-count b').filter({ hasText: '2' }).waitFor({ state: 'attached' })
    await a.evaluate(() => window.dispatchEvent(new Event('online')))
    await a.locator('.online-count').getByText('2', { exact: true }).waitFor()
    const tag = 'https://www.googletagmanager.com/gtm.js?id=GTM-W44ZDPQD'
    assert.deepEqual(tagRequests, [tag, tag, tag])
    await a.evaluate(() => document.fonts.ready)
    await b.evaluate(() => document.fonts.ready)
    for (const p of [a, b]) {
      await button(p, 'Play daily quiz').waitFor()
      assert.equal(await p.locator('html').getAttribute('lang'), 'en')
      assert.equal(await p.getByLabel('Language').count(), 0)
      assert.equal(await p.locator('.daily-kicker span').textContent(), 'Daily Bollywood quiz')
      await p.locator('.preview .empty-board').waitFor()
      assert.equal(await selectedQuiz(p), 'Bollywood')
      assert.deepEqual(await p.locator('.categories button').allTextContents(), ['Trivia', 'Maths'])
      assert.equal(await p.locator('.waiting-count').count(), 0)
      assert.equal(await p.locator('.open-challenges button').count(), 0)
      assert.equal(await p.locator('.quizzes button').count(), 2)
      await previewHeading(p).waitFor()
      const trigger = p.locator('header').getByRole('button', { name: 'Your profile' })
      assert.equal(await trigger.getAttribute('aria-expanded'), 'false')
      assert.equal(await p.locator('main .player-card').count(), 0)
      await openProfile(p)
      assert.equal(await trigger.getAttribute('aria-expanded'), 'true')
      assert.equal(await trigger.textContent(), (await profileName(p).innerText())[0].toUpperCase())
      assert.deepEqual(await p.locator('.stats dd').allTextContents(), ['0', '0', '—'])
      assert.equal(await button(p, 'Your points').textContent(), '0 pts')
      await fitsScreen(p)
      await snap(p, p === a ? 'profile-desktop' : 'profile-mobile')
    }
    const player = await profileName(a).innerText()
    const opponent = await profileName(b).innerText()
    assert.notEqual(player, opponent)
    await a.keyboard.press('Escape')
    await a.locator('.profile-trigger:focus').waitFor()
    await previewHeading(b).click()
    for (const p of [a, b]) await profileName(p).waitFor({ state: 'hidden' })
    await snap(a, 'landing')
    await snap(b, 'landing-mobile')
    await liveButton(a).click()
    await a.getByText('Finding an opponent').waitFor()
    assert.equal(await button(a, 'Your profile').count(), 0)
    assert.equal(await a.locator('.online-count').textContent(), '2 online')
    assert.equal(await b.locator('.online-count').textContent(), '2 online')
    assert.equal(await b.locator('.games-played').innerText(), '0 games completed')
    await liveButton(b).click()
    await a.locator('.answers button:enabled').first().waitFor()
    assert.deepEqual(await a.locator('.matchup strong').allTextContents(), [player, opponent])
    // Control both outcomes from the private fixture so the leaderboard and
    // personal awards can be checked independently of the random questions.
    const bollywood: { answer: number }[] = (
      await db.query("select deck from championship.matches where state->>'quiz'='bollywood'")
    ).rows[0].deck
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
      const correct = bollywood[round].answer
      if (round === 0) {
        await fitsScreen(b)
        await snap(b, 'question-mobile')
        await a.keyboard.press(String(correct + 1))
        await a.locator('.selected').waitFor()
        await a.reload()
        await a.locator('.selected').waitFor()
        await a.locator('.online-count').getByText('2', { exact: true }).waitFor()
        assert.equal(await b.locator('.right').count(), 0)
      } else await answers.nth(correct).click()
      await a.locator('.answers .selected svg').waitFor()
      const others = await answerColors()
      const [locked] = others.splice(correct, 1)
      assert.equal(new Set(others).size, 1)
      assert.notEqual(locked, others[0])
      assert.equal(await b.locator('.answers .selected').count(), 0)
      assert.equal(await b.locator('.answers .right').count(), 0)
      await b
        .locator('.answers button')
        .nth(round === 0 ? correct : (correct + 1) % 4)
        .click()
      await Promise.all([a, b].map((p) => p.locator('.right').waitFor()))
      assert.equal(await a.locator('.right b').innerText(), await b.locator('.right b').innerText())
    }
    await a.getByText('Play again').waitFor()
    await b.getByText('Play again').waitFor()
    const won = matchAwards.live.win
    const lost = matchAwards.live.loss
    assert.match(await a.locator('.matchup').innerText(), /Score\s*\d+/)
    assert.equal((await a.locator('.award').textContent())?.trim(), `+${won} points · ${won} total`)
    assert.equal((await b.locator('.award').textContent())?.trim(), `+${lost} points · ${lost} total`)
    await fitsScreen(b)
    await snap(a, 'result')
    for (const [page, alias, name, screenshot] of [
      [a, player, 'Asha Rao', 'share-desktop'],
      [b, opponent, 'आशा शालिनी श्रीवास्तव', 'share-mobile'],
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
      await button(page, 'Share result').click()
      const modal = page.getByRole('dialog')
      const share = modal.getByRole('button', { name: 'Share card' })
      await share.waitFor()
      assert.ok(await modal.evaluate((el) => el.scrollWidth === el.clientWidth))
      await snap(page, screenshot)
      await share.click()
      const caption = await page.locator('body').getAttribute('data-caption')
      assert.ok(caption?.includes('Bollywood'))
      assert.ok(caption?.endsWith(base + '/?ref=match&quiz=bollywood'))
      assert.equal(await page.locator('body').getAttribute('data-image'), 'big-head-quiz-bollywood.png')
      const include = modal.getByLabel('Show my name')
      const field = modal.getByLabel('Name on this card')
      assert.ok(!caption?.includes(alias))
      assert.equal(await include.isChecked(), false)
      await include.check()
      assert.equal(await field.inputValue(), alias)
      await field.fill(name)
      await modal.getByRole('img', { name: new RegExp(name) }).waitFor()
      await share.click()
      assert.ok((await page.locator('body').getAttribute('data-caption'))?.includes(name + ' · '))
      assert.equal(await page.locator('body').getAttribute('data-image'), 'big-head-quiz-bollywood.png')
      // Hold the next PNG until we verify that the named one is immediately unavailable.
      await page.evaluate(() => {
        const render = HTMLCanvasElement.prototype.toBlob
        HTMLCanvasElement.prototype.toBlob = function (...args) {
          HTMLCanvasElement.prototype.toBlob = render
          document.body.dataset.pendingCard = 'true'
          window.addEventListener('finish-card', () => render.apply(this, args), { once: true })
        }
      })
      await include.uncheck()
      await page.locator('body[data-pending-card]').waitFor()
      assert.equal(await modal.locator('a[download], img').count(), 0)
      assert.ok(await modal.getByRole('button', { name: 'Share score & link' }).isDisabled())
      await page.evaluate(() => window.dispatchEvent(new Event('finish-card')))
      await share.click()
      assert.equal(await page.locator('body').getAttribute('data-caption'), caption)
      await page.keyboard.press('Escape')
      await modal.waitFor({ state: 'hidden' })
    }
    // Check the player's weekly rank directly from a finished match.
    await button(a, 'View match rankings').click()
    await boardTab(a, 'Matches', true).waitFor()
    const board = matchBoard(a)
    await board.locator('tr.mine').filter({ hasText: player }).waitFor()
    await a.keyboard.press('Escape')
    await leaderboard(a).waitFor({ state: 'hidden' })
    await button(a, 'Play again').waitFor()
    assert.equal((await a.locator('.award').textContent())?.trim(), `+${won} points · ${won} total`)
    await button(a, 'Back home').click()
    const preview = a.locator('.preview .mine')
    await preview.waitFor()
    await openProfile(a)
    assert.equal(await profileName(a).innerText(), player)
    assert.deepEqual(await a.locator('.stats dd').allTextContents(), ['1', '1', '100%'])
    assert.equal(await button(a, 'Your points').textContent(), won + ' pts')
    assert.equal(await preview.locator('.place').textContent(), '1')
    assert.equal(await preview.locator('td').last().textContent(), won + ' pts')
    await button(a, 'Your points').click()
    const details = a.getByRole('dialog', { name: player })
    await details.getByText(won + ' all-time points').waitFor()
    assert.deepEqual(await details.locator('tbody tr:first-child td').allTextContents(), [
      'Live',
      '+' + won,
      '+' + matchAwards.live.draw,
      '+' + lost,
    ])
    await a.keyboard.press('Escape')
    await details.waitFor({ state: 'hidden' })
    await a.locator('.profile-trigger:focus').waitFor()
    await button(a, 'View all').click()
    await boardTab(a, 'Matches', true).waitFor()
    const rows = board.locator('tbody tr')
    await rows.first().waitFor()
    assert.equal(await board.locator('.filters [aria-pressed="true"]').textContent(), 'Overall')
    assert.equal(await board.locator('.filters button').count(), 5)
    assert.equal(await rows.count(), 2)
    assert.deepEqual(await rows.locator('.place').allTextContents(), ['1', '2'])
    assert.deepEqual(await board.locator('thead th').allTextContents(), [
      '#',
      'Player',
      'Matches',
      'Wins',
      'Draws',
      'Losses',
      'Points',
    ])
    assert.deepEqual((await rows.first().locator('td').allTextContents()).slice(2), [
      '1',
      '1',
      '0',
      '0',
      String(won),
    ])
    assert.deepEqual((await rows.last().locator('td').allTextContents()).slice(2), [
      '1',
      '0',
      '0',
      '1',
      String(lost),
    ])
    assert.ok((await board.locator('tr.mine .player').textContent())?.includes(player))
    assert.equal(await rows.last().locator('.player').textContent(), opponent)
    assert.equal(await board.locator('.rank-summary').textContent(), 'You ranked #1 with ' + won + ' points.')
    await snap(a, 'overall-rankings')
    await a.setViewportSize({ width: 320, height: 800 })
    await a.locator('.games-played').waitFor()
    await fitsScreen(a)
    assert.ok(await leaderboard(a).evaluate((el) => el.scrollWidth <= el.clientWidth))
    await snap(a, 'overall-mobile')
    await leaderboard(a).getByRole('button', { name: 'Close' }).click()
    await openProfile(a)
    assert.equal(await profileName(a).innerText(), player)
    await fitsScreen(a)
    await button(a, 'Your profile').click()
    await profileName(a).waitFor({ state: 'hidden' })
    await button(a, 'View all').click()
    await rows.first().waitFor()
    const guide = board.locator('details')
    await guide.locator('summary').focus()
    await a.keyboard.press('Enter')
    assert.match(await guide.innerText(), /Monday at midnight IST/)
    assert.match(await guide.innerText(), /live and bot matches/)
    assert.match(await board.locator('.rank-summary').innerText(), /ranked #1/)
    await fitsScreen(a)
    await guide.locator('summary').click()
    await board.getByRole('button', { name: 'India Trivia', exact: true }).click()
    await board.locator('.empty-board').waitFor()
    await board.getByRole('button', { name: 'Bollywood', exact: true }).click()
    await rows.first().waitFor()
    assert.equal(await rows.count(), 2)
    await fitsScreen(a)
    await snap(a, 'rankings-mobile')
    await board.getByLabel('Season').selectOption('1')
    await board.getByText('No ranked matches last week.').waitFor()
    await board.getByRole('button', { name: 'Overall', exact: true }).click()
    await board.getByText('No ranked matches last week.').waitFor()
    assert.equal(await board.getByLabel('Season').inputValue(), '1')
    assert.equal(await rows.count(), 0)
    await board.getByLabel('Season').selectOption('0')
    await rows.first().waitFor()
    await a.keyboard.press('Escape')
    await leaderboard(a).waitFor({ state: 'hidden' })
    assert.equal(await selectedQuiz(a), 'Bollywood')
    await a.reload()
    await preview.waitFor()
    assert.equal(await selectedQuiz(a), 'Bollywood')
    await openProfile(a)
    assert.equal(await profileName(a).innerText(), player)
    assert.equal(await button(a, 'Your points').textContent(), won + ' pts')
    assert.deepEqual(tagRequests, [tag, tag, tag, tag, tag]) // two explicit page reloads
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
    const guestCookie = async () =>
      (await a.context().cookies(base + '/api/session')).find((c) => c.name === 'state_guest')?.value
    const originalCookie = await guestCookie()
    assert.ok(originalCookie)
    await button(a, 'Delete guest profile').waitFor()
    a.once('dialog', (dialog) => dialog.accept())
    const deleted = a.waitForResponse(
      (r) => r.url() === base + '/api/session' && r.request().method() === 'DELETE',
    )
    await confirmAccountChange(a, 'Delete guest profile')
    assert.equal((await deleted).status(), 200)
    await openProfile(a)
    await profileName(a)
      .filter({ hasNotText: player, hasText: /[A-Za-z]+/ })
      .waitFor()
    await a.locator('.preview tr').filter({ hasText: opponent }).first().waitFor()
    assert.ok(await guestCookie())
    assert.notEqual(await guestCookie(), originalCookie)
    assert.equal(await button(a, 'Your points').textContent(), '0 pts')
    await a.keyboard.press('Escape')
    assert.equal(await selectedQuiz(a), 'Bollywood')
    assert.equal(await preview.count(), 0)
    assert.equal(await a.locator('.preview tr').count(), 1)
    assert.equal((await db.query('select 1 from championship.reports')).rowCount, 0)
    assert.equal((await db.query("select 1 from championship.results where quiz='bollywood'")).rowCount, 2)
    // A network blocking direct sockets must still support a complete GK-only
    // game against a player with a normal connection, including fast reveals.
    const c = await open(360)
    const d = await open(900)
    await c.route('**/api/ticket', (route) => route.abort())
    for (const p of [c, d]) {
      await p.getByRole('button', { name: 'India Trivia', exact: true }).click()
      await button(p, 'India Trivia').getByText('5 questions · 20s each').waitFor()
      if (p === c) await snap(p, 'india-trivia-mobile')
    }
    await liveButton(c).click()
    await liveButton(d).click()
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
    await c.locator('.preview .mine').waitFor()
    assert.equal(await selectedQuiz(c), 'India Trivia')
    await category(c, 'Maths').click()
    assert.equal(await selectedQuiz(c), 'Mental Maths')
    await botButton(c).click()
    await c.getByText('Bot match', { exact: true }).waitFor()
    await c.locator('.answers button:enabled').first().waitFor()
    assert.match(await c.locator('.panel').innerText(), /Mental maths/i)
    await leave(c)
    await button(c, 'Back home').click()
    await c.locator('.preview .mine').waitFor()
    await openProfile(c)
    assert.equal(await c.locator('.stats dd').first().innerText(), '1')
    await c.keyboard.press('Escape')
    const e = await open(390)
    await e
      .locator('.games-played b')
      .filter({ hasText: /^[1-9]/ })
      .waitFor({ timeout: 20000 })
    await button(c, 'Leaderboard').click()
    await boardTab(c, 'Daily Quiz', true).waitFor()
    await boardTab(c, 'Matches').click()
    await boardTab(c, 'Matches', true).waitFor()
    await matchBoard(c).getByRole('table', { name: 'Player rankings' }).waitFor()
    await fitsScreen(c)
    await button(e, 'India Trivia').click()
    await button(e, 'Play live').click()
    await e.getByText('Finding an opponent').waitFor()
    assert.deepEqual(await e.locator('.panel button').allTextContents(), ['Cancel search'])
    await e.getByText('If nobody joins in 15 seconds, you’ll play a bot.').waitFor()
    const since = Number(
      (await db.query('select queued_at from championship.guests where queued_at is not null')).rows[0]
        .queued_at,
    )
    // A separate Maths search times out independently on the HTTP path.
    const http = await open(320)
    await http.route('**/api/ticket', (route) => route.abort())
    await category(http, 'Maths').click()
    await button(http, 'Play live').click()
    await http.getByText('Finding an opponent').waitFor()
    await fitsScreen(http)
    await e.waitForFunction(() => (document.querySelector('progress')?.value ?? 0) >= 2000)
    await e.reload()
    await e.getByText('Finding an opponent').waitFor()
    await e.getByText('Cancel search').waitFor()
    const timer = e.getByRole('progressbar', { name: 'Search time' })
    assert.equal(await timer.getAttribute('max'), '15000')
    assert.ok(Number(await timer.getAttribute('value')) >= 2000)
    assert.equal(await botButton(e).count(), 0)
    await snap(e, 'bot-waiting')
    // Both searches reach the home screen and the Matches tab in the dialog.
    for (const name of ['Join India Trivia', 'Join Mental Maths']) {
      await challenge(a, name).waitFor()
      await matchBoard(c).getByRole('button', { name, exact: true }).waitFor()
    }
    await fitsScreen(a)
    await fitsScreen(c)
    assert.ok(await leaderboard(c).evaluate((el) => el.scrollWidth <= el.clientWidth))
    await matchBoard(c).getByRole('button', { name: 'Join Mental Maths' }).scrollIntoViewIfNeeded()
    await snap(c, 'open-leaderboard')
    await c.goto(base + pages.bollywood.path)
    await challenge(c, 'Join Mental Maths').waitFor()
    assert.equal(await selectedQuiz(a), 'Bollywood')
    await liveButton(a).click()
    await button(a, 'Cancel search').waitFor()
    const alternatives = e.locator('.open-offer')
    await alternatives.getByRole('button', { name: 'Join Bollywood' }).waitFor()
    await alternatives.getByRole('button', { name: 'Join Mental Maths' }).waitFor()
    assert.equal(await alternatives.getByRole('button').count(), 2)
    await button(a, 'Cancel search').click()
    await liveButton(a).waitFor()
    await e.getByText('Bot match', { exact: true }).waitFor({ timeout: 16000 })
    assert.ok(Date.now() - since >= 15000)
    await e.locator('.matchup').getByText('Bot', { exact: true }).waitFor()
    await snap(e, 'auto-bot')
    await http.getByText('Bot match', { exact: true }).waitFor()
    await http.locator('.matchup').getByText('Bot', { exact: true }).waitFor()
    await fitsScreen(http)
    await snap(http, 'auto-bot-http')
    await http.context().close()
    assert.equal(
      (await db.query('select id from championship.guests where queued_at is not null')).rowCount,
      0,
    )
    const botMatch = (
      await db.query(
        "select id, deck from championship.matches where state->>'mode'='bot' and state->>'quiz'='gk'",
      )
    ).rows[0]
    for (let round = 0; round < 5; round++) {
      await e.locator('.answers button:enabled').nth(botMatch.deck[round].answer).click()
      await e.locator('.answers .right').waitFor({ timeout: 1800 })
      assert.match(await e.locator('.feedback').innerText(), /Bot/)
    }
    await button(e, 'Play bot again').waitFor()
    const result = await db.query(
      'select ranked,opponent,quiz,earned_points from championship.results where match_id=$1',
      [botMatch.id],
    )
    const botAward = matchAwards.bot.win
    assert.deepEqual(result.rows, [{ ranked: true, opponent: null, quiz: 'gk', earned_points: botAward }])
    assert.ok((await e.locator('.award').textContent())?.includes('+' + botAward + ' points'))
    await button(e, 'Play bot again').click()
    await e.getByText('Bot match', { exact: true }).waitFor()
    await leave(e)
    await button(e, 'Back home').click()
    await e.locator('.preview .mine').waitFor()
    await openProfile(e)
    assert.equal(await button(e, 'Your points').textContent(), botAward + ' pts')
    await e.keyboard.press('Escape')
    assert.equal(await e.locator('.preview .mine td').last().textContent(), botAward + ' pts')

    // Browser tabs share one profile, including a pending search.
    const f = await open(390)
    await f.locator('.match-buttons .primary:enabled').waitFor()
    const otherTab = await f.context().newPage()
    await otherTab.goto(base)
    await otherTab.locator('.match-buttons .primary:enabled').waitFor()
    await openProfile(f)
    await openProfile(otherTab)
    assert.equal(await profileName(f).textContent(), await profileName(otherTab).textContent())
    await f.keyboard.press('Escape')
    await otherTab.keyboard.press('Escape')
    await liveButton(f).click()
    await button(f, 'Cancel search').waitFor()
    await otherTab.reload()
    await otherTab.getByText('Finding an opponent').waitFor()
    await button(otherTab, 'Cancel search').click()
    await f.locator('.match-buttons .primary:enabled').waitFor()
    await otherTab.close()

    const sprintLabel = 'Maths Sprint'
    await category(f, 'Maths').click()
    await button(f, sprintLabel).click()
    await button(f, sprintLabel).getByText('60s • Unlimited').waitFor()
    await snap(f, 'sprint-home')
    await botButton(f).click()
    await f.locator('.sprint .answers button:enabled').first().waitFor()
    const firstStem = await f.locator('h3').innerText()
    const cards = (await db.query("select deck from championship.matches where state->>'quiz'='sprint'"))
      .rows[0].deck
    await f.locator('.answers button').nth(cards[0].answer).click()
    await f
      .locator('.feedback')
      .getByText(/Score \+110.*speed bonus/)
      .waitFor()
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
    const rival = await open(390)
    await category(rival, 'Maths').click()
    await button(rival, sprintLabel).click()
    await liveButton(rival).click()
    await rival.getByText('Finding an opponent').waitFor()
    const seeker = await open(320)
    await seeker.locator('.categories .waiting-dot').waitFor({ state: 'attached' })
    await challenge(seeker, 'Join ' + sprintLabel).waitFor()
    assert.equal(await selectedQuiz(seeker), 'Bollywood')
    await category(seeker, 'Maths').click()
    const sprintTile = button(seeker, sprintLabel)
    await sprintTile.getByText('1 waiting').waitFor()
    await sprintTile.click()
    await seeker
      .locator('.match-buttons')
      .getByRole('button', { name: 'Join ' + sprintLabel })
      .waitFor()
    await fitsScreen(seeker)
    await snap(seeker, 'open-home')
    await seeker.context().setOffline(true)
    await sprintTile.getByText('1 waiting').waitFor({ state: 'hidden' })
    await challenge(seeker, 'Join ' + sprintLabel).waitFor({ state: 'hidden' })
    await seeker.context().setOffline(false)
    await sprintTile.getByText('1 waiting').waitFor()
    await challenge(seeker, 'Join ' + sprintLabel).waitFor()
    await button(seeker, 'Mental Maths').click()
    await seeker.route('**/api/ticket', (route) => route.abort())
    await button(seeker, 'Play live').click()
    await seeker.getByText('Finding an opponent').waitFor()
    const offer = seeker.locator('.open-offer')
    await seeker.getByText('2s', { exact: true }).waitFor()
    assert.equal(await offer.count(), 0)
    await offer.getByText('Your Mental Maths search stays active.').waitFor()
    assert.equal(await offer.count(), 1)
    assert.equal(await botButton(seeker).count(), 0)
    await snap(seeker, 'open-switch')
    await rival.getByText('Cancel search').click()
    await rival.locator('.match-buttons .primary:enabled').waitFor()
    await offer.getByRole('button').click()
    await seeker.getByText('That spot just filled. Still looking in Mental Maths.').waitFor()
    await offer.waitFor({ state: 'hidden' })
    const searching = (await db.query('select id,quiz from championship.guests where queued_at is not null'))
      .rows
    assert.equal(searching.length, 1)
    assert.equal(searching[0].quiz, 'maths')
    await liveButton(rival).click()
    await offer.getByRole('button', { name: 'Join ' + sprintLabel }).click()
    for (const p of [rival, seeker]) await p.locator('.sprint .answers button:enabled').first().waitFor()
    assert.equal(await seeker.locator('h3').innerText(), await rival.locator('h3').innerText())
    assert.equal(
      (
        await db.query(
          "select count(*)::int as searches from championship.events where guest=$1 and kind='queue_started'",
          [searching[0].id],
        )
      ).rows[0].searches,
      1,
    )
    await leave(seeker)
    for (const p of [rival, seeker]) await button(p, 'Back home').click()
    await seeker.getByRole('button', { name: 'Mental Maths', exact: true, pressed: true }).waitFor()
    // Join across categories in one tap, keeping the player's preferred quiz.
    await category(seeker, 'Trivia').click()
    assert.equal(await selectedQuiz(seeker), 'Bollywood')
    await liveButton(seeker).click()
    await challenge(rival, 'Join Bollywood').waitFor()
    assert.equal(await selectedQuiz(rival), sprintLabel)
    await fitsScreen(rival)
    await snap(rival, 'open-home-cross-category')
    await challenge(rival, 'Join Bollywood').click()
    for (const p of [rival, seeker]) await p.locator('.answers button:enabled').first().waitFor()
    assert.equal(await seeker.locator('h3').innerText(), await rival.locator('h3').innerText())
    await leave(seeker)
    await button(rival, 'Back home').click()
    await rival.getByRole('button', { name: sprintLabel, exact: true, pressed: true }).waitFor()
    // Resume the daily quiz through a reload, then reopen the result without a second attempt.
    const daily = await open(390)
    const day = await daily.locator('.daily-kicker time').getAttribute('datetime')
    await daily.getByRole('button', { name: 'Play daily quiz' }).click()
    const dailyAnswers = daily.locator('.daily-game .answers button')
    await dailyAnswers.first().waitFor()
    const firstQuestion = await daily.locator('.daily-game h3').innerText()
    await openProfile(daily)
    await dailyAnswers.first().waitFor({ state: 'hidden' })
    await daily.keyboard.press('1')
    await daily.keyboard.press('Escape')
    await dailyAnswers.first().waitFor()
    assert.equal(await daily.locator('.daily-game h3').innerText(), firstQuestion)
    await snap(daily, 'daily-question')
    assert.equal(await daily.locator('.matchup').count(), 0)
    for (let i = 0; i < 10; i++) {
      await daily
        .locator('.daily-topic')
        .filter({ hasText: 'Question ' + (i + 1) + '/10' })
        .waitFor()
      if (i === 2) {
        const stem = await daily.locator('.daily-game h3').innerText()
        await daily.reload()
        await daily.getByRole('button', { name: 'Resume challenge' }).click()
        assert.equal(await daily.locator('.daily-game h3').innerText(), stem)
      }
      await dailyAnswers.first().click()
      await daily.locator('.daily-game .right').waitFor()
      assert.equal(await daily.locator('.daily-game .answers button:enabled').count(), 0)
      if (i === 0) await snap(daily, 'daily-answer')
      await daily.getByRole('button', { name: i === 9 ? 'See results' : 'Next question' }).click()
    }
    await daily.getByText('1-day streak').waitFor()
    const score = await daily.locator('.daily-score').innerText()
    const answerTime = (await daily.locator('.daily-time').innerText()).trim()
    assert.match(answerTime, /^\d+(\.\d+)? seconds?$/)
    assert.match(score, /^\d+\/10$/)
    await snap(daily, 'daily-finish')
    await daily.getByRole('button', { name: 'Share result' }).click()
    const shareImage = daily.locator('.share-card img')
    await shareImage.waitFor()
    assert.ok((await shareImage.getAttribute('alt'))?.includes(score))
    assert.ok((await shareImage.getAttribute('alt'))?.includes(answerTime))
    assert.ok((await shareImage.getAttribute('alt'))?.includes('The Big Ten · Bollywood'))
    await daily.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          async writeText(value: string) {
            document.body.dataset.copied = value
          },
        },
      })
    })
    await button(daily, 'Copy score & link').click()
    await button(daily, 'Copied').waitFor()
    const shareLink = (await daily.locator('body').getAttribute('data-copied'))!.split('\n').at(-1)!
    assert.equal(shareLink, base + '/?ref=match&quiz=bollywood&daily=' + day)
    assert.match(
      (await daily.locator('.share-card a').getAttribute('download'))!,
      /^big-head-quiz-daily-\d{4}-\d{2}-\d{2}\.png$/,
    )
    await snap(daily, 'daily-share')
    const showName = daily.getByLabel('Show my name')
    await showName.check()
    await daily.getByLabel('Name on this card').fill('Leela Kapoor')
    await daily.getByRole('img', { name: /Leela Kapoor/ }).waitFor()
    await button(daily, 'Copy score & link').click()
    await button(daily, 'Copied').waitFor()
    const namedMessage = (await daily.locator('body').getAttribute('data-copied'))!
    assert.ok(namedMessage.includes(answerTime + ".\nThink you're faster?"))
    assert.ok(namedMessage.includes('Leela Kapoor · ' + score))
    assert.equal(namedMessage.split('\n').at(-1), shareLink)
    assert.ok(!(await daily.locator('.share-card a').getAttribute('download'))?.includes('Leela'))
    await daily.keyboard.press('Escape')
    await button(daily, 'Share result').click()
    await shareImage.waitFor()
    assert.equal(await showName.isChecked(), false)
    assert.ok(!(await shareImage.getAttribute('alt'))?.includes('Leela'))
    await daily.keyboard.press('Escape')
    await button(daily, 'Try India Trivia').click()
    await daily.locator('.quizzes [aria-pressed=true]:focus').waitFor()
    assert.equal(await selectedQuiz(daily), 'India Trivia')
    await daily.getByRole('button', { name: 'View today’s result' }).waitFor()
    await openProfile(daily)
    assert.equal(await button(daily, 'Your points').textContent(), '0 pts')
    assert.equal(await daily.locator('.stats dd').first().textContent(), '0')
    await daily.keyboard.press('Escape')
    await snap(daily, 'daily-completed')
    await daily.reload()
    await daily.locator('.solo-action:enabled').waitFor()
    assert.equal(await selectedQuiz(daily), 'India Trivia')
    await daily.getByRole('button', { name: 'View today’s result' }).click()
    assert.equal(await daily.locator('.daily-score').innerText(), score)
    await daily.setViewportSize({ width: 320, height: 760 })
    await button(daily, 'Try India Trivia').waitFor()
    await fitsScreen(daily)
    await snap(daily, 'daily-finish-narrow')
    await button(daily, 'Play Bollywood').click()
    await daily.locator('.quizzes [aria-pressed=true]:focus').waitFor()
    assert.equal(await selectedQuiz(daily), 'Bollywood')
    await daily.route('**/api/ticket', (route) => route.abort())
    const nextMatch = daily.waitForRequest('**/api/action')
    await botButton(daily).click()
    assert.equal((await nextMatch).postDataJSON().quiz, 'bollywood')
    await daily.locator('.answers button:enabled').first().waitFor()
    await leave(daily)
    await button(daily, 'Back home').click()
    await button(daily, 'View today’s result').click()
    assert.equal(await daily.locator('.daily-score').innerText(), score)
    await daily.getByText('1-day streak').waitFor()
    await button(daily, 'Back home').click()
    assert.equal(
      (
        await db.query(
          'select 1 from championship.matches where daily_day is not null and finished_at is not null',
        )
      ).rowCount,
      1,
    )
    await accountFlow(browser, base)
    await friendFlow(browser, base)

    // A search visit should have useful HTML even before the game connects.
    const reader = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 320, height: 720 } })
    await reader.route('**/*', (route) =>
      route
        .request()
        .url()
        .startsWith(base + '/')
        ? route.continue()
        : route.abort(),
    )
    assert.equal((await reader.goto(base + '/missing-game'))?.status(), 404)
    for (const topic of topics) {
      const { path, heading } = pages[topic]
      assert.equal((await reader.goto(base + path + '?utm_source=test'))?.status(), 200)
      assert.equal(await reader.locator('h1').textContent(), heading)
      if (topic !== 'friends') {
        await reader.locator('#practice summary').first().click()
        assert.ok(await reader.locator('#practice details[open] strong').isVisible())
      }
      await fitsScreen(reader)
    }
    await reader.close()

    const visitor = await open(390)
    await visitor.locator('a[href="/bollywood-quiz"]').click()
    await visitor.locator('.solo-action:enabled').waitFor()
    await visitor.locator('#practice summary').first().click()
    await fitsScreen(visitor)
    await snap(visitor, 'bollywood-quiz-mobile')
    await visitor.locator('.back-to-match').click()
    await visitor.route('**/api/ticket', (route) => route.abort())
    const join = visitor.waitForRequest('**/api/action')
    await botButton(visitor).click()
    assert.equal((await join).postDataJSON().quiz, 'bollywood')
    await visitor.locator('.answers button:enabled').first().waitFor()
    assert.equal(await visitor.locator('#practice').count(), 0)
    await leave(visitor)
    await button(visitor, 'Back home').click()
    await visitor.setViewportSize({ width: 1320, height: 850 })
    await visitor.locator('a[href="/60-second-maths-challenge"]').click()
    await visitor.locator('.solo-action:enabled').waitFor()
    await snap(visitor, 'maths-sprint-page')
    await visitor.locator('.friend-link').click()
    await visitor.locator('.invite-action:enabled').waitFor()
    assert.equal(await selectedQuiz(visitor), 'Maths Sprint')
    await snap(visitor, 'quiz-with-friends')
    await visitor.locator('.brand').click()
    await button(visitor, 'Play daily quiz').waitFor()
    await visitor.goto(base + '/?ref=match&quiz=maths')
    await visitor.locator('.solo-action:enabled').waitFor()
    assert.equal(await selectedQuiz(visitor), 'Mental Maths')
    assert.equal(
      await visitor.locator('link[rel=canonical]').getAttribute('href'),
      'https://www.bigheadquiz.com/',
    )
    await visitor.goto(shareLink)
    await button(visitor, 'Play daily quiz').waitFor()
    assert.equal(await selectedQuiz(visitor), 'Mental Maths')
    assert.equal(await visitor.locator('.daily-kicker time').getAttribute('datetime'), day)
    // A returning visitor's old preference must not change the UI after hydration.
    await visitor.evaluate(() => localStorage.setItem('lang', 'hi'))
    await visitor.goto(base + pages.gk.path)
    await visitor.locator('.solo-action:enabled').waitFor()
    await visitor.getByRole('heading', { name: pages.gk.heading, exact: true }).waitFor()
    assert.equal(await visitor.locator('html').getAttribute('lang'), 'en')
    assert.equal(await visitor.getByLabel('Language').count(), 0)
    assert.equal(await visitor.locator('#practice').getAttribute('lang'), 'en')
    await visitor.goto(base + '/?quiz=gk')
    await visitor.locator('.solo-action:enabled').waitFor()
    assert.equal(await selectedQuiz(visitor), 'India Trivia')
    assert.equal(await button(visitor, 'How to play').count(), 0)
    assert.equal(await button(visitor, 'Rules & privacy').count(), 0)
    assert.equal(await visitor.getByRole('link', { name: 'Privacy policy' }).getAttribute('href'), '/privacy')
    await visitor.context().close()
    assert.deepEqual(issues, [])
  } finally {
    await browser?.close()
    await web?.close()
    await stop()
  }
})
