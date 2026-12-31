import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'vite'
import { pages, topics } from '../web/src/pages.js'
import vercel from '../vercel.json' with { type: 'json' }

const origin = 'https://www.bigheadquiz.com'

function tags(html: string, name: string) {
  return [...html.matchAll(new RegExp(`<${name}\\b([^>]*)>`, 'gi'))].map(([, attributes]) =>
    Object.fromEntries(
      [...attributes.matchAll(/([\w:-]+)\s*=\s*(["'])(.*?)\2/g)].map(([, key, , value]) => [key, value]),
    ),
  )
}

test('The production build exposes crawlable quiz pages without JavaScript or game data', async () => {
  const result = await build({ root: 'web', build: { write: false }, logLevel: 'error' })
  const bundle = Array.isArray(result) ? result[0] : result
  assert.ok('output' in bundle)
  const assets = new Map<string, string>()
  for (const item of bundle.output) {
    if (item.type === 'chunk') {
      for (const id of item.moduleIds) assert.doesNotMatch(id, /\/server\/(src|content)\//)
    } else if (/\.(html|xml|txt)$/.test(item.fileName)) {
      assets.set(item.fileName, Buffer.from(item.source).toString())
    }
  }
  assert.equal(vercel.cleanUrls, true)
  const urls = [...(assets.get('sitemap.xml') ?? '').matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)]
  assert.equal(urls.length, 6)
  assert.deepEqual(
    urls.map(([, url]) => url).sort(),
    Object.values(pages)
      .map(({ path }) => origin + path)
      .sort(),
  )
  const robots = assets.get('robots.txt') ?? ''
  assert.match(robots, /^Disallow:\s*\/api\/\s*$/im)
  assert.match(robots, /^Sitemap:\s*https:\/\/www\.bigheadquiz\.com\/sitemap\.xml\s*$/im)

  const titles = new Set<string>()
  const descriptions = new Set<string>()
  for (const key of ['home', ...topics] as const) {
    const { path } = pages[key]
    const html = assets.get(key === 'home' ? 'index.html' : path.slice(1) + '.html')
    assert.ok(html, path)
    assert.doesNotMatch(html, /18\+/, path)
    const title = html.match(/<title>\s*([^<]+)<\/title>/i)?.[1].trim()
    const meta = tags(html, 'meta')
    const description = meta.find((m) => m.name === 'description')?.content.trim()
    assert.ok(title && description, path)
    assert.match(title, / \| Big Head Quiz$/)
    assert.equal(meta.find((m) => m.property === 'og:site_name')?.content, 'Big Head Quiz')
    assert.equal(meta.find((m) => m.property === 'og:image')?.content, origin + '/big-head-quiz.png')
    assert.equal(meta.find((m) => m.name === 'twitter:image')?.content, origin + '/big-head-quiz.png')
    if (key === 'home' || key === 'friends') {
      const choices = tags(html, 'button').filter((b) => b['aria-describedby']?.startsWith('format-'))
      assert.deepEqual(
        choices.map((b) => [b['aria-label'], b['aria-pressed']]),
        [
          ['Bollywood', 'true'],
          ['India Trivia', 'false'],
        ],
      )
    }
    if (key === 'home') {
      assert.match(title, /Daily Bollywood Quiz/)
      assert.match(description, /daily Bollywood quiz/)
      assert.match(html, /Daily Bollywood quiz/)
      assert.doesNotMatch(html, /daily India quiz|Daily GK quiz|10 India trivia questions/i)
    }
    titles.add(title)
    descriptions.add(description)
    assert.equal(tags(html, 'link').find((l) => l.rel === 'canonical')?.href, origin + path)
    assert.equal(meta.find((m) => m.property === 'og:url')?.content, origin + path)
    const schemas = [
      ...html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>(.*?)<\/script>/gis),
    ]
    const data = schemas.flatMap(([, body]) => JSON.parse(body))
    const type = key === 'home' ? 'WebSite' : 'BreadcrumbList'
    const schema = data.find((item) => item['@type'] === type)
    assert.ok(schema, `${path} missing ${type}`)
    assert.equal(key === 'home' ? schema.name : schema.itemListElement[0].name, 'Big Head Quiz')
    assert.equal(tags(html, 'h1').length, 1, path)
    assert.ok(
      html
        .match(/<h1\b[^>]*>(.*?)<\/h1>/is)?.[1]
        .replace(/<[^>]*>/g, '')
        .trim(),
      path,
    )
    const links = tags(html, 'a').map((a) => a.href)
    for (const target of key === 'home' ? topics : (['home'] as const))
      assert.ok(links.includes(pages[target].path), `${path} → ${pages[target].path}`)
    if (key !== 'home' && key !== 'friends') assert.match(html, /<details\b[^>]*>\s*<summary\b/i)

    const hash = html.indexOf('#friend=')
    const scrub = html.indexOf('history.replaceState')
    assert.ok(hash >= 0 && hash < scrub && scrub < html.indexOf('www.googletagmanager.com/gtm.js'), path)
  }
  assert.equal(titles.size, urls.length)
  assert.equal(descriptions.size, urls.length)
})
