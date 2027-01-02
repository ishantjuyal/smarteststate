import type { Page } from 'playwright'

export const profileName = (page: Page) => page.locator('.profile-name strong')

export async function openProfile(page: Page) {
  await page.getByRole('button', { name: 'Your profile', exact: true }).click()
  await profileName(page).waitFor()
}

// Account changes reload the page. Wait before opening the new player's menu.
export async function confirmAccountChange(page: Page, name: string) {
  await Promise.all([
    page.waitForEvent('domcontentloaded'),
    page.getByRole('button', { name, exact: true }).click(),
  ])
}
