import type { IncomingHttpHeaders } from 'node:http'
import { teams } from './game.js'

// Older IP datasets can return historic subdivision codes. DN is the merged UT in the game.
const aliases: Record<string, string> = {
  CT: 'CG',
  OR: 'OD',
  TG: 'TS',
  UT: 'UK',
  UL: 'UK',
  DH: 'DN',
  DD: 'DN',
}
export function indianTeam(country: unknown, region: unknown, name?: unknown): string | undefined {
  if (typeof country !== 'string' || country.trim().toUpperCase() !== 'IN') return
  if (typeof region === 'string') {
    const key = region.trim().toUpperCase().replace(/^IN-/, '')
    if (Object.prototype.hasOwnProperty.call(teams, key)) return key
    if (Object.prototype.hasOwnProperty.call(aliases, key)) return aliases[key]
  }
  if (typeof name === 'string') {
    const value = name.trim().toLowerCase().replace(/&/g, 'and')
    return Object.keys(teams).find((k) => teams[k][0].toLowerCase() === value)
  }
}
// Only use a configured edge. This is a convenience hint, never proof of residency.
export function locationHint(headers: IncomingHttpHeaders, provider = process.env.GEO_PROVIDER) {
  switch (provider) {
    case 'cloudflare':
      return indianTeam(headers['cf-ipcountry'], headers['cf-region-code'], headers['cf-region'])
    case 'vercel':
      return indianTeam(headers['x-vercel-ip-country'], headers['x-vercel-ip-country-region'])
    default:
      return undefined
  }
}
