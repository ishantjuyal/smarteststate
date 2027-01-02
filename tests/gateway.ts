import type { Plugin } from 'vite'
import { buffer } from 'node:stream/consumers'
import * as health from '../api/health.js'
import * as session from '../api/session.js'
import * as ticket from '../api/ticket.js'
import * as rankings from '../api/rankings.js'
import * as event from '../api/event.js'
import * as report from '../api/report.js'
import * as action from '../api/action.js'
import * as account from '../api/account.js'
import * as friend from '../api/friend.js'
import * as daily from '../api/daily.js'
import * as online from '../api/online.js'
import * as open from '../api/open.js'

type Route = (request: Request) => Response | Promise<Response>
const handlers: Record<string, Record<string, Route>> = {
  '/api/health': health,
  '/api/session': session,
  '/api/ticket': ticket,
  '/api/rankings': rankings,
  '/api/event': event,
  '/api/report': report,
  '/api/action': action,
  '/api/daily': daily,
  '/api/account': account,
  '/api/friend': friend,
  '/api/online': online,
  '/api/open': open,
}

// Exercise the actual Vercel handlers before Vite's development proxy.
export function testGateway(base: string): Plugin {
  return {
    name: 'test-vercel-handlers',
    configureServer(vite) {
      vite.middlewares.use(async (req, res, next) => {
        try {
          const url = new URL(req.url || '/', base)
          if (!url.pathname.startsWith('/api/')) return next()
          const method = req.method || 'GET'
          const route = handlers[url.pathname]?.[method]
          if (!route) {
            res.writeHead(404).end()
            return
          }
          const headers = new Headers()
          for (const [key, value] of Object.entries(req.headers)) {
            if (typeof value === 'string') headers.set(key, value)
          }
          const body = method === 'POST' ? (await buffer(req)).toString() : undefined
          const result = await route(new Request(url, { method, headers, body }))
          const cookies = result.headers.getSetCookie()
          res.writeHead(result.status, {
            ...Object.fromEntries(result.headers),
            ...(cookies.length && { 'set-cookie': cookies }),
          })
          res.end(Buffer.from(await result.arrayBuffer()))
        } catch (e) {
          next(e)
        }
      })
    },
  }
}
