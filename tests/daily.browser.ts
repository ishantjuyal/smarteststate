import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import test from 'node:test'
import { chromium, type Browser } from 'playwright'
import { createServer, type ViteDevServer } from 'vite'
import { calendar } from '../server/src/engine.js'
import { dailyDeck } from '../server/src/questions.js'
import { fixture, testPort } from './fixture.js'
import { testGateway } from './gateway.js'
import { googleTestEnv } from './google.fixture.js'
import { mockGoogleButton } from './google.flow.js'

test('A guest can sign in with Google to rank a timed result and see the final rank tomorrow', async () => {
  const port = testPort(5196)
  const base = 'http://127.0.0.1:' + port
  process.env.NODE_ENV = 'test'
  process.env.GATEWAY_SECRET = randomBytes(32).toString('hex')
  const { ports, db, stop } = await fixture(base, process.env.GATEWAY_SECRET, googleTestEnv, [19661, 19662])
  process.env.GAME_SERVER_URL = 'http://localhost:' + ports[0]
  let web: ViteDevServer | undefined, browser: Browser | undefined
  try {
    const { day } = calendar(Date.now())
    const cards = dailyDeck(new Set())
    assert.ok(cards)
    await db.query('insert into championship.daily_editions(day,deck) values($1,$2)', [
      day,
      JSON.stringify(cards),
    ])
    web = await createServer({
      root: 'web',
      plugins: [testGateway(base)],
      server: { port, strictPort: true, hmr: false },
      logLevel: 'error',
    })
    await web.listen()
    browser = await chromium.launch()
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
    // Only intercept external traffic here. The delayed daily response below
    // has its own handler and must never be continued a second time.
    await context.route(
      (url) => url.origin !== base,
      (route) => route.abort(),
    )
    const page = await context.newPage()
    await mockGoogleButton(page)
    page.setDefaultTimeout(7000)
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('response', (r) => {
      if (!r.ok() && r.url().endsWith('/api/daily'))
        errors.push(`Daily ${r.request().postDataJSON().type} returned ${r.status()}`)
    })
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const snap = (name: string) =>
      page.screenshot({ path: '.local/ranked-' + name + '.png', animations: 'disabled' })
    const modal = page.getByRole('dialog')
    const rankings = page.getByRole('dialog', { name: 'Leaderboard' })
    const dailyTab = rankings.getByRole('tab', { name: 'Daily Quiz', selected: true })
    const matchesTab = rankings.getByRole('tab', { name: 'Matches', selected: true })
    await page.goto(base)
    await page.locator('.daily-kicker time').waitFor()
    await snap('home')
    assert.equal(await button('Sign in to rank').count(), 0)
    await button('View rankings').click()
    await dailyTab.waitFor()
    assert.equal(await rankings.getByRole('tab').count(), 2)
    await dailyTab.focus()
    await page.keyboard.press('ArrowRight')
    await matchesTab.waitFor()
    await page.keyboard.press('Home')
    await dailyTab.waitFor()
    await rankings.getByText('No ranked results yet.').waitFor()
    await snap('empty')
    await page.keyboard.press('Escape')
    await rankings.waitFor({ state: 'hidden' })
    assert.equal(await button('View rankings').evaluate((el) => el === document.activeElement), true)
    await button('Play daily quiz').click()
    for (const [i, card] of cards.entries()) {
      await page
        .locator('.daily-topic')
        .filter({ hasText: 'Question ' + (i + 1) + '/10' })
        .waitFor()
      assert.equal(
        await page.locator('.daily-topic .level').textContent(),
        i < 3 ? 'Easy' : i < 7 ? 'Moderate' : i < 9 ? 'Difficult' : 'Bollywood expert',
      )
      if (i === 0) {
        const paused = page.waitForResponse(
          (r) => r.url().endsWith('/api/daily') && r.request().postDataJSON().type === 'pause',
        )
        await button('Back home').click()
        assert.equal((await paused).status(), 200)
        await button('Resume challenge').click()
        assert.equal(await page.locator('.daily-game h3').textContent(), card.en.stem)
      }
      if (i === 3) {
        const paused = page.waitForResponse(
          (r) => r.url().endsWith('/api/daily') && r.request().postDataJSON().type === 'pause',
        )
        await button('Leaderboard').click()
        await dailyTab.waitFor()
        assert.equal((await paused).status(), 200)
        await button('Close').click()
        await page.locator('.daily-game h3').filter({ hasText: card.en.stem }).waitFor()
      }
      if (i === 9) await snap('expert')
      await page.locator('.daily-game .answers button').nth(card.answer).click()
      if (i === 1) {
        // The next clock has opened, but Back home wins the race with its response.
        await button('Next question').waitFor()
        await page.route(
          '**/api/daily',
          async (route) => {
            const response = await route.fetch()
            await button('Back home').click()
            await route.fulfill({ response })
          },
          { times: 1 },
        )
        const paused = page.waitForResponse(
          (r) => r.url().endsWith('/api/daily') && r.request().postDataJSON().type === 'pause',
        )
        await button('Next question').click()
        assert.equal((await paused).status(), 200)
        await button('Resume challenge').click()
        continue
      }
      await button(i === 9 ? 'See results' : 'Next question').click()
    }
    await page.getByText(/Your rank is hidden/).waitFor()
    const time = (await page.locator('.daily-time').innerText()).trim()
    assert.match(time, /^\d+(\.\d+)? seconds?$/)
    await snap('guest')
    await button('View rankings').click()
    await dailyTab.waitFor()
    await modal.getByText(/No ranked results yet/).waitFor()
    await button('Sign in to rank in the daily quiz').waitFor()
    await button('Yesterday').click()
    await modal.getByText('No ranked results yesterday.').waitFor()
    await rankings.getByRole('tab', { name: 'Matches' }).click()
    await rankings.getByRole('tab', { name: 'Daily Quiz' }).click()
    await modal.getByText('No ranked results yesterday.').waitFor()
    await button('Close').click()
    await button('Sign in to rank').click()
    await button('Sign in with Google').click()
    await modal.getByLabel('Username', { exact: true }).fill('MiraPlays')
    await modal.getByLabel('Display name', { exact: true }).fill('MiraQuiz')
    await button('Save this player').click()
    await page.getByText('#1 today', { exact: true }).waitFor()
    await snap('home-ranked')

    // At the weekly cutoff an open board must drop the guest, and its newer
    // overall standings must also replace the old homepage preview on close.
    await page.locator('.preview .empty-board').waitFor()
    const me = { name: 'MiraQuiz', rank: 1, played: 1, wins: 1, draws: 0, losses: 0, totalPoints: 20 }
    const overall = '**/api/rankings?quiz=overall'
    await page.route(overall, (route) =>
      route.fulfill({ json: { quiz: 'overall', membersOnly: true, rows: [me], me } }),
    )
    await page.route(
      overall,
      (route) =>
        route.fulfill({
          json: { quiz: 'overall', nextSeasonInMs: 500, rows: [{ ...me, name: 'GuestOne' }] },
        }),
      { times: 1 },
    )
    await button('View all').click()
    await rankings.getByText('GuestOne').waitFor()
    await rankings.getByText('You ranked #1 with 20 points.').waitFor()
    assert.equal(await rankings.getByText('GuestOne').count(), 0)
    await button('Close').click()
    await page.locator('.preview .mine').getByText('20 pts', { exact: true }).waitFor()

    // Lose the connection after both tabs have loaded. Neither period selector
    // should let the old scores appear under a different day or week.
    await page.route('**/api/session', (route) => route.abort())
    await page.route('**/api/ticket', (route) => route.abort(), { times: 1 })
    await page.route(
      '**/api/action',
      async (route) => {
        await rankings.getByText('You’re #1 of 1 today').waitFor()
        await route.abort()
      },
      { times: 1 },
    )
    await button('Play a bot').click()
    await button('View all').click()
    await rankings.getByText('You ranked #1 with 20 points.').waitFor()
    await rankings.getByRole('tab', { name: 'Daily Quiz' }).click()
    const unavailable = rankings.getByRole('status').filter({ hasText: 'Rankings are unavailable' })
    await unavailable.waitFor()
    assert.ok(await button('Yesterday').isDisabled())
    assert.equal(await rankings.getByRole('table').count(), 0)
    assert.equal(await rankings.getByText(/You’re #|You finished #/).count(), 0)
    await rankings.getByRole('tab', { name: 'Matches' }).click()
    await unavailable.waitFor()
    assert.ok(await rankings.getByLabel('Season').isDisabled())
    assert.equal(await rankings.getByRole('table').count(), 0)
    assert.equal(await rankings.getByText(/You ranked #/).count(), 0)
    await page.unroute('**/api/session')
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await rankings.getByText('You ranked #1 with 20 points.').waitFor()
    await page.unroute(overall)
    await button('Close').click()

    await page.getByRole('button', { name: /#1 today/ }).click()
    await dailyTab.waitFor()
    await modal.locator('.mine').waitFor()
    await button('Close').click()
    await button('View today’s result').click()
    await page.getByText('You’re #1 of 1 today', { exact: true }).waitFor()
    assert.equal((await page.locator('.daily-time').innerText()).trim(), time)
    await snap('member')
    await button('You’re #1 of 1 today').click()
    await modal.locator('.mine').waitFor()
    assert.deepEqual(await modal.locator('.mine td').allTextContents(), [
      '1',
      'MiraQuiz (You)',
      '10/10',
      time.split(' ')[0] + 's',
    ])
    await snap('board')
    await button('Close').click()
    await page.setViewportSize({ width: 320, height: 750 })
    await button('You’re #1 of 1 today').click()
    await modal.locator('.mine').waitFor()
    assert.ok(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth))
    await snap('board-narrow')
    await page.setViewportSize({ width: 1280, height: 850 })
    await snap('board-desktop')
    await page.setViewportSize({ width: 320, height: 750 })

    // The board uses the match date and membership date. Leave the
    // append-only results ledger untouched by the limited game role.
    await db.query(`insert into championship.daily_editions select day-1,deck from championship.daily_editions;
      update championship.matches set daily_day=daily_day-1;
      update championship.accounts set eligible_from_day=eligible_from_day-1`)
    await page.keyboard.press('Escape')
    await page.goto(base)
    await page.getByText(/You finished #1 out of 1 yesterday/).waitFor()
    await button('Play daily quiz').waitFor()
    await snap('return')
    await button('View rankings').click()
    await dailyTab.waitFor()
    await modal.getByText(/No ranked results yet/).waitFor()
    assert.equal(await button('Sign in to rank in the daily quiz').count(), 0)
    await button('Yesterday').click()
    await modal.getByText('You finished #1 of 1', { exact: true }).waitFor()
    assert.equal(await modal.locator('.mine td').last().textContent(), time.split(' ')[0] + 's')
    assert.deepEqual(errors, [])
  } finally {
    await browser?.close()
    await web?.close()
    await stop()
  }
})
