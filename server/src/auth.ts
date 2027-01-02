import { createHmac, timingSafeEqual } from 'node:crypto'

// Vercel permanently redirects both previous entry points to www. Normalize
// older deployment settings, never the Origin header sent by the browser.
export function browserOrigin(configured: string | undefined, production: boolean) {
  if (!production) return configured || 'http://127.0.0.1:5173'
  if (configured === 'https://smartest-state-navy.vercel.app' || configured === 'https://bigheadquiz.com')
    return 'https://www.bigheadquiz.com'
  return configured || ''
}

export const validId = (v: unknown): v is string =>
  typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v)

export function equalSecret(a: unknown, b: string) {
  if (typeof a !== 'string') return false
  const given = Buffer.from(a)
  const expected = Buffer.from(b)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

export function sessionAuth(secret: string) {
  function sign(value: string) {
    return createHmac('sha256', secret).update(value).digest('base64url')
  }
  return {
    signedCookie(id: string) {
      return id + '.' + sign(id)
    },
    returnCookie(id: string) {
      return id + '.' + sign('return:' + id)
    },
    returningGuest(cookie?: string) {
      const value = cookie?.match(/(?:^|;\s*)state_return=([^;]*)/)?.[1]
      if (!value) return
      const [id, signature, ...rest] = value.split('.')
      if (!rest.length && validId(id) && equalSecret(signature, sign('return:' + id))) return id
    },
    fromCookie(cookie?: string) {
      const raw = cookie?.match(/(?:^|;\s*)state_guest=([^;]*)/)?.[1]
      if (!raw) return
      const [id, signature, ...rest] = raw.split('.')
      if (!rest.length && validId(id) && equalSecret(signature, sign(id))) return id
    },
    // Replicas need a common key to count a browser once, never its cookie or guest ID.
    onlineKey(id: string) {
      return sign('online:' + id).slice(0, 22)
    },
    // A distinct, origin-bound credential for the WebSocket upgrade. Never place the
    // long-lived cookie or the short-lived ticket in a URL, client storage or logs.
    ticket(id: string, origin: string, now = Date.now()) {
      const payload = id + '.' + (now + 30000)
      return payload + '.' + sign('play:' + origin + ':' + payload)
    },
    fromTicket(ticket: string, origin: string, now = Date.now()) {
      const [id, expiry, signature, ...rest] = ticket.split('.')
      if (rest.length || !validId(id) || !/^\d+$/.test(expiry) || Number(expiry) <= now) return
      if (equalSecret(signature, sign('play:' + origin + ':' + id + '.' + expiry))) return id
    },
  }
}
