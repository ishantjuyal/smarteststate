import { chromium } from 'playwright'
import { createServer } from 'vite'

// Opt-in connection check using the app's Vite environment and browser client.
// No account, database credentials or writes are needed.
const web = await createServer({
  root: 'web',
  server: { host: '127.0.0.1', port: 5194, strictPort: true },
  logLevel: 'error',
})
try {
  await web.listen()
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    // Avoid starting a game session or writing analytics events for this check.
    await page.route('**/src/main.tsx', (route) =>
      route.fulfill({ contentType: 'text/javascript', body: '' }),
    )
    await page.goto('http://127.0.0.1:5194/')
    const result = await page.evaluate(async () => {
      const source = '/src/supabase.ts'
      const { publicDatabase } = (await import(source)) as typeof import('../web/src/supabase.js')
      const client = publicDatabase()
      // The initial public marker was removed after setup. Now check the browser
      // can reach Supabase but cannot read the private game tables.
      const { error } = await client.schema('championship').from('results').select('earned_points').limit(0)
      return { ok: error?.code === 'PGRST106' || error?.code === '42501', code: error?.code }
    })
    if (!result.ok)
      throw Error('Expected private schema access to be denied: ' + (result.code || 'unexpected result'))
    console.log('Browser reached Supabase. The publishable key cannot access private scores.')
  } finally {
    await browser.close()
  }
} finally {
  await web.close()
}
