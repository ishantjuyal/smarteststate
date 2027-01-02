import assert from 'node:assert/strict'
import type { Browser, BrowserContext, Page } from 'playwright'
import { googleCredential, googleTestClientId } from './google.fixture.js'
import { confirmAccountChange, openProfile, profileName } from './profile.flow.js'

// Replace only the external button. The app still requests nonces, sends signed
// credentials through the gateway, previews the result and rotates real cookies.
const googleScript = `
  let options
  window.google = { accounts: { id: {
    initialize(config) { options = config },
    renderButton(host) {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = 'Sign in with Google'
      button.onclick = async () => {
        const { client_id, nonce, callback } = options
        callback({ credential: await window.localGoogleCredential(client_id, nonce) })
      }
      host.replaceChildren(button)
    },
    disableAutoSelect() {},
    cancel() {},
  } } }
`

export async function mockGoogleButton(page: Page) {
  await page.route(
    (url) => url.origin === 'https://accounts.google.com' && url.pathname === '/gsi/client',
    (route) => route.fulfill({ contentType: 'application/javascript', body: googleScript }),
  )
  await page.exposeFunction('localGoogleCredential', (id: string, nonce: string) => {
    assert.equal(id, googleTestClientId)
    assert.ok(nonce)
    return googleCredential(nonce)
  })
}

export async function googleFlow(
  browser: Browser,
  base: string,
  recoveryCode: string,
  simulateEarlierAccount: () => Promise<void>,
) {
  const site = new URL(base)
  assert.equal(site.protocol, 'http:')
  assert.ok(['127.0.0.1', 'localhost'].includes(site.hostname))
  const contexts: BrowserContext[] = []
  const issues: string[] = []
  const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
  const guest = (page: Page) => button(page, 'Save profile or log in')
  const manage = (page: Page) => button(page, 'Manage account')
  const google = (page: Page) => button(page, 'Sign in with Google')
  const username = (page: Page) => page.getByRole('dialog').getByLabel('Username', { exact: true })
  const display = (page: Page) => page.getByRole('dialog').getByLabel('Display name', { exact: true })
  const edit = (page: Page) => button(page, 'Edit username and display name')

  async function signedOut(page: Page) {
    await openProfile(page)
    await guest(page).waitFor()
    const alias = await profileName(page).innerText()
    assert.match(alias, /[A-Za-z]/)
    assert.notEqual(alias, 'Mira Quiz')
  }

  async function open(width: number) {
    const context = await browser.newContext({ viewport: { width, height: 760 } })
    contexts.push(context)
    await context.route('**/*', (route) => {
      const url = new URL(route.request().url())
      if (url.origin === site.origin) return route.continue()
      return route.abort()
    })
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    page.on('pageerror', (e) => issues.push(e.message))
    await mockGoogleButton(page)
    await page.goto(base)
    await signedOut(page)
    return page
  }

  async function signedIn(page: Page, name: string) {
    await openProfile(page)
    await manage(page).waitFor()
    assert.equal(await profileName(page).textContent(), name)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
  }

  try {
    const phone = await open(320)
    const alias = await profileName(phone).textContent()
    await guest(phone).click()
    await google(phone).waitFor()
    await button(phone, 'Continue as guest').click()
    await phone.getByRole('dialog').waitFor({ state: 'hidden' })
    await openProfile(phone)
    assert.equal(await profileName(phone).textContent(), alias)

    await guest(phone).click()
    await google(phone).click()
    assert.equal(await username(phone).inputValue(), '')
    assert.equal(await display(phone).inputValue(), 'Mira Shah')
    assert.equal(await phone.getByRole('button', { name: /^Use (username|Google name)/ }).count(), 0)
    await button(phone, 'Save this player').click()
    await phone.getByRole('alert').filter({ hasText: 'Choose a username' }).waitFor()
    // A collision with the pre-existing password account must leave the
    // verified preview and the separate display-name choice available.
    await username(phone).fill('quizpilot')
    await display(phone).fill('Mira Quiz')
    await button(phone, 'Save this player').click()
    await phone.getByRole('alert').filter({ hasText: 'username is taken or reserved' }).waitFor()
    assert.equal(await display(phone).inputValue(), 'Mira Quiz')
    await username(phone).fill('ij')
    await display(phone).fill('Mira Shah')
    assert.ok(await phone.getByRole('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth))
    await phone.screenshot({ path: '.local/google-preview.png', animations: 'disabled' })
    await confirmAccountChange(phone, 'Save this player')
    await signedIn(phone, 'Mira Shah')

    const desktop = await open(1024)
    await guest(desktop).click()
    await confirmAccountChange(desktop, 'Sign in with Google')
    await signedIn(desktop, 'Mira Shah')
    await manage(desktop).click()
    await edit(desktop).waitFor()
    assert.deepEqual(await desktop.locator('.account-names dd').allTextContents(), ['ij', 'Mira Shah'])
    await edit(desktop).click()
    assert.equal(await username(desktop).inputValue(), 'ij')
    await desktop
      .getByRole('dialog')
      .screenshot({ path: '.local/google-edit-names.png', animations: 'disabled' })
    await username(desktop).fill('MiraPlays')
    assert.equal(await display(desktop).inputValue(), 'Mira Shah')
    await confirmAccountChange(desktop, 'Save changes')
    await signedIn(desktop, 'Mira Shah')
    await manage(desktop).click()
    await edit(desktop).click()
    assert.equal(await username(desktop).inputValue(), 'MiraPlays')
    assert.equal(await button(desktop, 'Use username').count(), 0)
    await display(desktop).clear()
    assert.equal(await display(desktop).inputValue(), '')
    assert.equal(await display(desktop).getAttribute('placeholder'), 'MiraPlays')
    await confirmAccountChange(desktop, 'Save changes')
    await signedIn(desktop, 'MiraPlays')
    await manage(desktop).click()
    await edit(desktop).click()
    await display(desktop).fill('Mira Quiz')
    await confirmAccountChange(desktop, 'Save changes')
    await signedIn(desktop, 'Mira Quiz')
    await phone.reload()
    await signedIn(phone, 'Mira Quiz')

    await simulateEarlierAccount()
    await desktop.reload()
    await signedIn(desktop, 'ij')
    await manage(desktop).click()
    await edit(desktop).waitFor()
    assert.deepEqual(await desktop.locator('.account-names dd').allTextContents(), [
      'Choose a username',
      'ij',
    ])
    await edit(desktop).click()
    assert.equal(await username(desktop).inputValue(), 'ij')
    assert.equal(await display(desktop).inputValue(), 'ij')
    await display(desktop).fill('Quiz Captain')
    await confirmAccountChange(desktop, 'Save changes')
    await signedIn(desktop, 'Quiz Captain')
    await manage(desktop).click()
    await edit(desktop).waitFor()
    assert.deepEqual(await desktop.locator('.account-names dd').allTextContents(), ['ij', 'Quiz Captain'])
    assert.ok(!(await desktop.getByRole('dialog').innerText()).includes('CleverFox0456'))
    await button(desktop, 'Delete account').click()
    await google(desktop).click()
    await confirmAccountChange(desktop, 'Delete account')
    await signedOut(desktop)
    await phone.reload()
    await signedOut(phone)
    // A signed-out player can recover the original player without ever
    // replacing the browser guest with an intermediate password session.
    await guest(phone).click()
    await button(phone, 'I already have a username').click()
    await phone.getByLabel('Username', { exact: true }).fill('QuizPilot')
    await button(phone, 'Use recovery code').click()
    await phone.getByLabel('Recovery code', { exact: true }).fill(recoveryCode)
    await button(phone, 'Continue to Google').click()
    await google(phone).click()
    assert.equal(await username(phone).inputValue(), 'QuizPilot')
    assert.equal(await display(phone).inputValue(), '')
    assert.equal(await display(phone).getAttribute('placeholder'), 'QuizPilot')
    await confirmAccountChange(phone, 'Connect Google')
    await signedIn(phone, 'QuizPilot')
    await manage(phone).click()
    await edit(phone).waitFor()
    assert.deepEqual(await phone.locator('.account-names dd').allTextContents(), ['QuizPilot', 'QuizPilot'])
    assert.deepEqual(issues, [])
  } finally {
    await Promise.all(contexts.map((context) => context.close()))
  }
}
