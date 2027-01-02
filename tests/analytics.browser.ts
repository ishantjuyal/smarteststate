import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium, type Page } from 'playwright'
import { build } from 'vite'
import { openProfile, profileName } from './profile.flow.js'

const origin = 'https://quiz.test'
const token = 'offline-test-only'
type Event = { event: string; properties: Record<string, unknown> }

// Exercise the production bundle and real SDK with a disposable token.
// Every request, including GTM and Mixpanel, terminates in this test.
async function serve(page: Page, deployment: string) {
  const bundle = await build({
    root: 'web',
    logLevel: 'error',
    define: {
      'import.meta.env.VITE_VERCEL_ENV': JSON.stringify(deployment),
      'import.meta.env.VITE_MIXPANEL_TOKEN': JSON.stringify(token),
    },
    build: { write: false },
  })
  const result = Array.isArray(bundle) ? bundle[0] : bundle
  assert.ok('output' in result)
  const { output } = result
  const events: Event[] = []
  const requests: string[] = []
  const errors: string[] = []
  let openMatch = false
  const home = {
    phase: 'home',
    profile: {
      account: 'guest',
      name: 'private-alias',
      played: 0,
      totalPoints: 0,
      wins: 0,
      losses: 0,
      draws: 0,
    },
    season: 'week',
  }
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(12000)
  await page.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname
    if (url.hostname === 'www.googletagmanager.com')
      return route.fulfill({ contentType: 'text/javascript', body: '' })
    if (url.origin !== origin) {
      requests.push(url.href)
      const data = new URLSearchParams(request.postData() ?? '').get('data')
      if (data) events.push(...[JSON.parse(data)].flat())
      return route.fulfill({
        body: '1',
        headers: { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true' },
      })
    }
    if (path === '/api/session') return route.fulfill({ json: { now: 1000, view: home } })
    if (path === '/api/rankings') return route.fulfill({ json: { rows: [], membersOnly: true } })
    if (path === '/api/daily') {
      const { type, previous } = request.postDataJSON()
      assert.ok(type === 'status' || type === 'board')
      const board = {
        day: previous ? '2026-12-25' : '2026-12-26',
        rows: [{ rank: 1, name: 'private-leader', score: 9, answerMs: 41000 }],
        total: 1,
      }
      return route.fulfill({
        json: {
          now: Date.parse('2026-12-26T12:00:00Z'),
          daily: {
            day: '2026-12-26',
            quiz: 'bollywood',
            phase: 'done',
            streak: 1,
            results: Array(10).fill(true),
            answerMs: 45000,
            ...(type === 'board' && { board }),
          },
        },
      })
    }
    if (path === '/api/ticket') return route.abort()
    if (path === '/api/action') {
      const action = request.postDataJSON()
      if (action.type === 'join' || action.type === 'joinOpen') openMatch = action.type === 'joinOpen'
      const match = {
        id: 'private-match',
        quiz: 'gk',
        mode: openMatch ? 'live' : 'bot',
        lang: 'en',
        round: 0,
        choice: null,
        players: ['private-alias', 'private-rival'],
        scores: [
          { correct: 1, ms: 3000 },
          { correct: 0, ms: 0 },
        ],
        starts: 1000,
        due: 21000,
        duration: 20000,
        category: 'gk',
        elapsed: 3000,
        phase: action.type === 'answer' ? 'done' : 'round',
        verdict: 'win',
        reason: openMatch ? 'ranked' : 'bot',
        question: { stem: 'private-question', options: ['private-answer'] },
      }
      const view =
        action.type === 'cancel'
          ? home
          : action.mode === 'live'
            ? { ...home, phase: 'queue', since: 1000, quiz: 'gk' }
            : match
      return route.fulfill({ json: { now: 1100, view } })
    }
    if (path.startsWith('/api/')) return route.fulfill({ status: 503, json: {} })
    const filename = path === '/' ? 'index.html' : path.slice(1)
    const file = output.find((item) => item.fileName === filename || item.fileName === filename + '.html')
    if (!file) return route.abort()
    const contentType = file.fileName.endsWith('.html')
      ? 'text/html'
      : path.endsWith('.js')
        ? 'text/javascript'
        : path.endsWith('.css')
          ? 'text/css'
          : 'application/octet-stream'
    return route.fulfill({ contentType, body: file.type === 'chunk' ? file.code : Buffer.from(file.source) })
  })
  await page.goto(
    origin +
      '/?utm_source=school&utm_medium=link&utm_campaign=week_1&ref=match&gclid=private-ad&email=private-email',
    {
      referer: 'https://news.example.org/private-article?q=private-query',
    },
  )
  await openProfile(page)
  assert.equal(await profileName(page).textContent(), 'private-alias')
  await page.keyboard.press('Escape')
  return { events, requests, errors }
}

test('Mixpanel reports only explicit events, strips URLs, resets identity and stays off previews', async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    const { events, requests, errors } = await serve(page, 'production')
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const leaderboard = page.getByRole('dialog', { name: 'Leaderboard', exact: true })
    const tab = (name: string) => leaderboard.getByRole('tab', { name, exact: true })
    const closeBoard = () => leaderboard.getByRole('button', { name: 'Close', exact: true }).click()
    assert.equal(await button('How to play').count(), 0)
    assert.equal(await button('Rules & privacy').count(), 0)
    assert.equal(await button('Bollywood').getAttribute('aria-pressed'), 'true')
    await button('View today’s result').click()
    await button('Play Bollywood').click()
    assert.equal(await button('Bollywood').getAttribute('aria-pressed'), 'true')
    await button('Leaderboard').click()
    await leaderboard.getByText('private-leader').waitFor()
    await button('Yesterday').click()
    await tab('Matches').click()
    await page.getByLabel('Season').selectOption({ label: 'Last week' })
    await tab('Daily Quiz').click()
    await page.keyboard.press('Escape')
    await button('View all').click()
    assert.equal(await tab('Matches').getAttribute('aria-selected'), 'true')
    await closeBoard()
    await button('View rankings').click()
    assert.equal(await tab('Daily Quiz').getAttribute('aria-selected'), 'true')
    await closeBoard()
    await button('View today’s result').click()
    await button('View rankings').click()
    assert.equal(await tab('Daily Quiz').getAttribute('aria-selected'), 'true')
    await closeBoard()
    await button('Try India Trivia').click()
    assert.equal(await button('India Trivia').getAttribute('aria-pressed'), 'true')
    await button('Play live').click()
    await button('Cancel search').click()
    await page.locator('.solo-action').click()
    await page.locator('.answers button').first().click()
    page.on('dialog', (dialog) => dialog.accept())
    // Keep the user's actual clipboard and native share sheet out of the test.
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'share', { value: undefined })
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          async writeText(value: string) {
            document.body.dataset.copied = value
          },
        },
      })
    })
    await button('Share result').click()
    const card = page.getByRole('dialog', { name: 'Share your score' })
    const preview = card.getByRole('img', { name: 'Big Head Quiz · India Trivia · 1/5' })
    await preview.waitFor()
    assert.deepEqual(
      await preview.evaluate(async (el: HTMLImageElement) => {
        await el.decode()
        return [el.naturalWidth, el.naturalHeight]
      }),
      [1200, 1200],
    )
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      card.getByRole('link', { name: 'Save image' }).click(),
    ])
    assert.equal(download.suggestedFilename(), 'big-head-quiz-gk.png')
    await button('Copy score & link').click()
    await button('Copied').waitFor()
    assert.equal(
      await page.locator('body').getAttribute('data-copied'),
      'Big Head Quiz · India Trivia · 1/5\n🟩⬜⬜⬜⬜\n\nCan you beat it?\nhttps://quiz.test/?ref=match&quiz=gk',
    )
    await card.getByRole('button', { name: 'Close' }).click()
    const sent = (marker: string) =>
      page.waitForResponse(
        (response) =>
          response.url().startsWith('https://api-js.mixpanel.com/track') &&
          !!response.request().postData()?.includes(marker),
      )
    // The first four leaderboard views may still be batched. Wait for the final entry point.
    await Promise.all([sent('match_result'), button('View match rankings').click()])
    assert.equal(await tab('Matches').getAttribute('aria-selected'), 'true')
    await closeBoard()
    await button('Back home').click()
    await openProfile(page)
    assert.deepEqual(
      events.map(({ event, properties }) =>
        event === 'rankings_viewed' ? [event, properties.entry_point, properties.language] : event,
      ),
      [
        'site_visited',
        ['rankings_viewed', 'header', 'en'],
        ['rankings_viewed', 'home_preview', 'en'],
        ['rankings_viewed', 'daily_home', 'en'],
        ['rankings_viewed', 'daily_result', 'en'],
        'quiz_selected',
        'play_clicked',
        'search_started',
        'search_cancelled',
        'play_clicked',
        'match_started',
        'match_completed',
        'share_clicked',
        ['rankings_viewed', 'match_result', 'en'],
      ],
    )
    const first = events[0].properties
    assert.equal(first.quiz, 'bollywood')
    const selection = events.find(({ event }) => event === 'quiz_selected')?.properties
    assert.equal(selection?.previous_quiz, 'bollywood')
    assert.equal(selection?.quiz, 'gk')
    assert.deepEqual(
      events.filter(({ event }) => event === 'play_clicked').map(({ properties: p }) => [p.quiz, p.mode]),
      [
        ['gk', 'live'],
        ['gk', 'bot'],
      ],
    )
    assert.equal(first.source, 'school')
    assert.equal(first.referring_domain, 'news.example.org')
    assert.equal(first.initial_source, 'school')
    assert.equal(first.initial_referring_domain, 'news.example.org')
    assert.equal(first.utm_campaign, 'week_1')
    assert.equal(first.is_match_link, true)
    assert.ok(first.distinct_id)
    assert.ok(events.every(({ properties: p }) => p.token === token && p.distinct_id === first.distinct_id))
    assert.doesNotMatch(
      JSON.stringify(events),
      /private-|needs_team|team_selected|\$current_url|\$referrer|\$user_id|gclid|https?:/,
    )
    assert.ok(
      requests.every(
        (url) =>
          url.startsWith('https://api-js.mixpanel.com/track') && new URL(url).searchParams.get('ip') === '1',
      ),
    )
    await Promise.all([sent('site_visited'), button('Delete guest profile').click()])
    assert.equal(events.at(-1)?.event, 'site_visited')
    assert.ok(events.at(-1)?.properties.distinct_id)
    assert.notEqual(events.at(-1)?.properties.distinct_id, first.distinct_id)
    const visit = sent('site_visited')
    await page.goto(origin + '/mental-maths-quiz', {
      referer: 'https://www.google.co.in/search?q=private-query',
    })
    await page.getByRole('heading', { name: 'Mental maths quiz', exact: true }).waitFor()
    await page.locator('#practice summary').first().click()
    await visit
    assert.equal(events.at(-1)?.properties.quiz, 'maths')
    assert.equal(events.at(-1)?.properties.referring_domain, 'www.google.co.in')
    assert.equal(events.filter((e) => e.event === 'site_visited').length, 3)
    assert.doesNotMatch(JSON.stringify(events.at(-1)), /private-|mental-maths-quiz|https?:/)

    // Availability and repeat polls are silent. Only an explicit tap starts an attempt.
    await page.route('**/api/open', (route) =>
      route.fulfill({ json: { open: [{ quiz: 'gk', waiting: 2 }] } }),
    )
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    const list = page.getByRole('region', { name: 'Open challenges' })
    await list.getByText('2 players waiting').waitFor()
    const beforeJoin = events.length
    await Promise.all([
      page.waitForResponse((r) => r.url() === origin + '/api/open'),
      page.evaluate(() => window.dispatchEvent(new Event('online'))),
    ])
    // Independent HTTP requests may arrive out of order. Observe the start
    // before finishing the one-question fixture, just as in a live match.
    await Promise.all([
      sent('match_started'),
      list.getByRole('button', { name: 'Join India Trivia' }).click(),
    ])
    await Promise.all([sent('match_completed'), page.locator('.answers button').first().click()])
    const joined = events.slice(beforeJoin)
    assert.deepEqual(
      joined.map((e) => e.event),
      ['play_clicked', 'search_started', 'match_started', 'match_completed'],
    )
    assert.equal(joined[1].properties.is_queued, false)
    assert.equal(new Set(joined.map((e) => e.properties.attempt_id)).size, 1)
    for (const { properties } of joined) {
      assert.equal(properties.entry_point, 'open_matches')
      assert.equal(properties.is_open_match, true)
      assert.equal(properties.quiz, 'gk')
      assert.equal(properties.mode, 'live')
    }
    assert.doesNotMatch(JSON.stringify(joined), /private-|waiting|https?:/)
    assert.deepEqual(errors, [])

    for (const deployment of ['preview', 'production']) {
      const other = await browser.newPage()
      if (deployment === 'production')
        await other.addInitScript(() =>
          Object.defineProperty(navigator, 'globalPrivacyControl', { value: true }),
        )
      const offline = await serve(other, deployment)
      await other.getByRole('button', { name: 'Leaderboard', exact: true }).click()
      assert.deepEqual(
        await other.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('mp_'))),
        [],
      )
      assert.deepEqual(offline.requests, [])
      assert.deepEqual(offline.errors, [])
    }
  } finally {
    await browser.close()
  }
})
