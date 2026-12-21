import { indianTeam } from '../shared/location.js'

// Vercel supplies these headers at the visitor-facing edge. No IP or city leaves this handler.
export function GET(request: Request) {
  const suggestion = indianTeam(
    request.headers.get('x-vercel-ip-country'),
    request.headers.get('x-vercel-ip-country-region'),
  )
  return Response.json(
    { suggestion: suggestion ?? null },
    { headers: { 'Cache-Control': 'private, no-store' } },
  )
}
