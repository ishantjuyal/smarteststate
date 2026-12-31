import assert from 'node:assert/strict'
import type { Browser, BrowserContext, Page } from 'playwright'

// The real game service and database come from play.browser's local fixture.
// Both the clipboard and the WhatsApp composer stay inside this test.
export async function friendFlow(browser: Browser, base: string) {
  const site = new URL(base)
  assert.equal(site.protocol, 'http:')
  assert.ok(['127.0.0.1', 'localhost'].includes(site.hostname))
  const contexts: BrowserContext[] = []
  const issues: string[] = []
  const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
  async function open(width: number) {
    const context = await browser.newContext({ viewport: { width, height: 760 } })
    contexts.push(context)
    // No third-party traffic, including GTM, Mixpanel and WhatsApp.
    await context.route('**/*', (route) =>
      new URL(route.request().url()).origin === site.origin ? route.continue() : route.abort(),
    )
    const page = await context.newPage()
    page.setDefaultTimeout(9000)
    page.on('pageerror', (err) => issues.push(err.message))
    return page
  }

  try {
    const host = await open(320)
    const guest = await open(1100)
    await host.goto(base)
    await button(host, 'Bollywood').click()
    await button(host, 'Challenge a friend').click()
    await button(host, 'Share on WhatsApp').waitFor()
    await host.screenshot({ path: '.local/challenge.png', animations: 'disabled' })
    assert.equal(await button(host, 'Start match').count(), 0)
    assert.ok(await host.getByRole('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth))
    await host.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          async writeText(link: string) {
            document.body.dataset.invite = link
          },
        },
      })
      window.open = (url) => {
        document.body.dataset.composer = String(url)
        return null
      }
    })
    await button(host, 'Copy link').click()
    await button(host, 'Copied!').waitFor()
    const link = await host.locator('body').getAttribute('data-invite')
    assert.ok(link)
    const invite = new URL(link)
    assert.equal(invite.origin, site.origin)
    assert.equal(invite.search, '')
    assert.match(invite.hash, /^#friend=[A-Za-z0-9_-]{32}$/)
    await button(host, 'Share on WhatsApp').click()
    const composer = new URL((await host.locator('body').getAttribute('data-composer'))!)
    assert.equal(composer.origin, 'https://wa.me')
    assert.equal(composer.pathname, '/')
    const message = composer.searchParams.get('text')
    assert.ok(message?.includes('Bollywood') && message.includes('Big Head Quiz') && message.endsWith(link))

    // A refresh restores the host. Opening the link previews the challenge
    // without accepting it or changing the guest's normal quiz preference.
    await host.reload()
    await button(host, 'Cancel challenge').waitFor()
    const actions: string[] = []
    guest.on('request', (req) => {
      if (req.url() === site.origin + '/api/friend') actions.push(req.postDataJSON().type)
    })
    await guest.goto(link)
    await button(guest, 'Accept challenge').waitFor()
    assert.equal(new URL(guest.url()).hash, '')
    assert.equal(await guest.locator('.friend-topic strong').innerText(), 'Bollywood')
    assert.ok(actions.includes('status') && !actions.includes('accept'))
    assert.equal(await guest.locator('.answers').count(), 0)
    await button(guest, 'Accept challenge').click()
    await button(guest, 'Leave challenge').waitFor()
    assert.equal(await button(guest, 'Start match').count(), 0)
    await button(host, 'Start match').waitFor()
    const names = await host.locator('.friend-seats strong').allTextContents()
    assert.equal(names.length, 2)
    assert.notEqual(names[0], names[1])
    assert.deepEqual(await guest.locator('.friend-seats strong').allTextContents(), names)
    const players = [host, guest]
    async function checkFirstRound() {
      for (const page of players) {
        await page.locator('.answers button:enabled').first().waitFor()
        assert.equal(await page.locator('.panel .eyebrow').textContent(), 'Friend match')
        assert.equal(await page.locator('.answers button').count(), 4)
        assert.equal(await page.getByRole('dialog').count(), 0)
        assert.equal(await page.evaluate(() => sessionStorage.getItem('friend-room')), null)
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      }
      assert.deepEqual(await host.locator('.matchup strong').allTextContents(), names)
      assert.deepEqual(await guest.locator('.matchup strong').allTextContents(), [...names].reverse())
      assert.equal(await host.locator('.panel h3').innerText(), await guest.locator('.panel h3').innerText())
      assert.deepEqual(
        await host.locator('.answers button').allTextContents(),
        await guest.locator('.answers button').allTextContents(),
      )
    }
    await button(host, 'Start match').click()
    await checkFirstRound()
    assert.equal(actions.filter((a) => a === 'accept').length, 1)
    assert.ok(!actions.includes('start'))
    const questions = new Set<string>()
    for (let round = 0; round < 5; round++) {
      await Promise.all(players.map((page) => page.locator('.answers button:enabled').first().waitFor()))
      questions.add(await host.locator('.panel h3').innerText())
      await Promise.all(players.map((page) => page.locator('.answers button:enabled').first().click()))
      await Promise.all(players.map((page) => page.locator('.answers .right').waitFor()))
    }
    for (const page of players) {
      await button(page, 'Rematch').waitFor()
      await button(page, 'Find a new opponent').waitFor()
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    }
    await host.screenshot({ path: '.local/friend-result.png', fullPage: true, animations: 'disabled' })

    // Either player can request a rematch. Cancelling restores both results.
    await button(host, 'Rematch').click()
    await button(host, 'Cancel rematch').waitFor()
    await button(guest, 'Accept rematch').waitFor()
    await button(host, 'Cancel rematch').click()
    for (const page of players) await button(page, 'Rematch').waitFor()

    await button(guest, 'Rematch').click()
    await button(guest, 'Cancel rematch').waitFor()
    // Resume the pending request on a network that blocks direct game sockets.
    await guest.route('**/api/ticket', (route) => route.abort())
    await guest.reload()
    await button(guest, 'Cancel rematch').waitFor()
    await button(host, 'Accept rematch').click()
    await checkFirstRound()
    assert.ok(!questions.has(await host.locator('.panel h3').innerText()))
    host.once('dialog', (dialog) => dialog.accept())
    await button(host, 'Leave match').click()
    await guest.getByText('Match ended early').waitFor()
    assert.deepEqual(issues, [])
  } finally {
    await Promise.all(contexts.map((context) => context.close()))
  }
}
