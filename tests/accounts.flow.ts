import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import type { Browser, BrowserContext, Page } from 'playwright'
import { confirmAccountChange, openProfile, profileName } from './profile.flow.js'

// Use only the disposable database and same-origin HTTP gateway from play.browser.ts.
export async function accountFlow(browser: Browser, base: string) {
  const site = new URL(base)
  assert.equal(site.protocol, 'http:')
  assert.ok(['127.0.0.1', 'localhost'].includes(site.hostname))
  const contexts: BrowserContext[] = []
  const issues: string[] = []
  const username = 'Aria_' + randomBytes(6).toString('hex')
  const password = randomBytes(12).toString('hex')
  const changed = randomBytes(12).toString('hex')
  const recovered = randomBytes(12).toString('hex')
  const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
  const field = (page: Page, label: string) => page.getByRole('dialog').getByLabel(label, { exact: true })
  const guest = (page: Page) => button(page, 'Save profile or log in')
  const manage = (page: Page) => button(page, 'Manage account')

  async function signedOut(page: Page) {
    await openProfile(page)
    await guest(page).waitFor()
    const alias = await profileName(page).innerText()
    assert.match(alias, /[A-Za-z]/)
    assert.notEqual(alias, username)
  }

  async function open(width: number) {
    const context = await browser.newContext({ viewport: { width, height: 760 } })
    contexts.push(context)
    // Block all external requests, including Google Tag Manager and Mixpanel.
    await context.route('**/*', (route) =>
      new URL(route.request().url()).origin === site.origin ? route.continue() : route.abort(),
    )
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    page.on('pageerror', (e) => issues.push(e.message))
    await page.goto(base)
    await signedOut(page)
    return page
  }

  async function signedIn(page: Page) {
    await openProfile(page)
    await manage(page).waitFor()
    assert.equal(await profileName(page).textContent(), username)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
  }

  async function saveCode(page: Page) {
    const dialog = page.getByRole('dialog', { name: 'Save your recovery code' })
    const code = (await dialog.locator('.account-code code').innerText()).trim()
    assert.ok(code)
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth))
    await page.keyboard.press('Escape')
    assert.ok(await dialog.isVisible())
    // Keep fixture secrets off the system clipboard.
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          async writeText(value: string) {
            if (value !== document.querySelector('.account-code code')?.textContent)
              throw Error('Unexpected code')
          },
        },
      })
    })
    await button(page, 'Copy code').click()
    await button(page, 'Copied').waitFor()
    await confirmAccountChange(page, 'I saved my code')
    await signedIn(page)
    return code
  }

  async function signOut(page: Page) {
    await manage(page).click()
    await confirmAccountChange(page, 'Sign out')
    await signedOut(page)
  }

  try {
    const phone = await open(320)
    await guest(phone).click()
    await phone.screenshot({ path: '.local/save-profile.png', animations: 'disabled' })
    await field(phone, 'Username').fill(username)
    await field(phone, 'Password').fill(password)
    await button(phone, 'Create account').click()
    const firstCode = await saveCode(phone)
    await signOut(phone)

    const desktop = await open(1024)
    await guest(desktop).click()
    await button(desktop, 'Log in').click()
    await field(desktop, 'Username').fill(username.toLowerCase())
    await field(desktop, 'Password').fill(password)
    await confirmAccountChange(desktop, 'Log in')
    await signedIn(desktop)
    await manage(desktop).click()
    await button(desktop, 'Change password').click()
    await field(desktop, 'Current password').fill(password)
    await field(desktop, 'New password').fill(changed)
    await button(desktop, 'Change password').click()
    const nextCode = await saveCode(desktop)
    assert.ok(nextCode !== firstCode)

    await guest(phone).click()
    await button(phone, 'Recover account').click()
    await field(phone, 'Username').fill(username)
    await field(phone, 'Recovery code').fill(nextCode)
    await field(phone, 'New password').fill(recovered)
    await button(phone, 'Recover account').click()
    const finalCode = await saveCode(phone)
    assert.ok(finalCode !== nextCode && finalCode !== firstCode)
    // Recovery must invalidate the earlier session on the other device.
    await desktop.reload()
    await signedOut(desktop)
    await signOut(phone)
    assert.deepEqual(issues, [])
  } finally {
    await Promise.all(contexts.map((context) => context.close()))
  }
}
