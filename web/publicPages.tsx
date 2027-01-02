import { renderToStaticMarkup, renderToString } from 'react-dom/server'
import type { Plugin } from 'vite'
import { App } from './src/main'
import { pages, siteName, topicAt, topics, type Topic } from './src/pages'

const origin = 'https://www.bigheadquiz.com'
const resources = {
  '/robots.txt': 'User-agent: *\nDisallow: /api/\n\nSitemap: ' + origin + '/sitemap.xml\n',
  '/sitemap.xml': [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...Object.values(pages).map(({ path }) => '  <url><loc>' + origin + path + '</loc></url>'),
    '</urlset>\n',
  ].join('\n'),
}

function pageHtml(template: string, topic?: Topic) {
  const { path, title: pageTitle, description } = pages[topic ?? 'home']
  const title = pageTitle + ' | ' + siteName
  const url = origin + path
  const structured = topic
    ? {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: siteName, item: origin + '/' },
          { '@type': 'ListItem', position: 2, name: pages[topic].heading, item: url },
        ],
      }
    : { '@type': 'WebSite', name: siteName, url }
  const json = JSON.stringify({ '@context': 'https://schema.org', ...structured }).replaceAll('<', '\\u003c')
  const head = renderToStaticMarkup(
    <>
      <title>{title}</title>
      <meta name="description" content={description} />
      <link rel="canonical" href={url} />
      <meta property="og:url" content={url} />
      <meta property="og:title" content={title} />
      <meta property="og:description" content={description} />
      <meta name="twitter:title" content={title} />
      <meta name="twitter:description" content={description} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />
    </>,
  )
  const body = renderToString(<App topic={topic} />)
  return template.replace('<!--page-head-->', () => head).replace('<!--page-body-->', () => body)
}

// Render the same guest view in dev and in Vercel's static output. Wait for
// Vite's HTML plugin so every page references the same hashed client assets.
export function publicPages(): Plugin {
  return {
    name: 'big-head-public-pages',
    enforce: 'post',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0]
        if (path === '/privacy') req.url = '/privacy.html'
        if (path === '/sitemap.xml' || path === '/robots.txt') {
          res.setHeader('Content-Type', path === '/sitemap.xml' ? 'application/xml' : 'text/plain')
          res.end(resources[path])
          return
        }
        if (path && topicAt(path)) req.url = '/index.html'
        next()
      })
    },
    transformIndexHtml(html, ctx) {
      if (ctx.server) return pageHtml(html, topicAt(ctx.originalUrl?.split('?')[0] ?? '/'))
    },
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const index = bundle['index.html']
        if (index?.type !== 'asset' || typeof index.source !== 'string') this.error('Missing HTML template')
        const template = index.source
        index.source = pageHtml(template)
        for (const topic of topics) {
          const fileName = pages[topic].path.slice(1) + '.html'
          this.emitFile({ type: 'asset', fileName, source: pageHtml(template, topic) })
        }
        for (const [path, source] of Object.entries(resources))
          this.emitFile({ type: 'asset', fileName: path.slice(1), source })
      },
    },
  }
}
