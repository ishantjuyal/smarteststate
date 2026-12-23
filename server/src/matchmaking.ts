import { botFallbackMs, type Opening } from '../../shared/game.js'
import { pool } from './db.js'
import { calendar, now } from './engine.js'

export const queueTtlMs = 25_000
const widenAfterMs = 4000

// p is the player looking for a match, q is a candidate. Both the read-only
// counts and the locking query use these exact rules and time cutoffs.
export const compatible = `
  q.queued_at>$5 and q.id<>p.id and q.team<>p.team and q.season=$1
  and q.seen_at>$2 and q.cooldown<=$3
  and (abs(q.rating-p.rating)<=0.20 or q.queued_at<=$4 or p.queued_at<=$4)`
export const cutoffs = (season: string, time: number) => [
  season,
  time - queueTtlMs,
  time,
  time - widenAfterMs,
  time - botFallbackMs,
]

type Visitor = {
  id: string
  team: string
  resolve: (openings: Opening[]) => void
  reject: (error: unknown) => void
}
const visitors: Visitor[] = []
let busy = false

// Batch visible browsers into one indexed queue read. At most one read per
// process can occupy the game pool, even during a burst of home page visits.
export function openMatches(id: string, team: string) {
  return new Promise<Opening[]>((resolve, reject) => {
    if (visitors.length >= 1024) return resolve([])
    visitors.push({ id, team, resolve, reject })
    if (!busy) {
      busy = true
      setTimeout(flush, 80)
    }
  })
}

async function flush() {
  const batch = visitors.splice(0)
  const time = now()
  try {
    // A different quiz always starts with zero wait credit. Browsing never
    // creates a guest, locks a team, or extends a game heartbeat.
    const { rows } = await pool.query<Opening & { position: number }>(
      `with viewers as (
        select r.position, r.id, r.team, coalesce(g.rating,0.5::real) as rating, null::bigint as queued_at,
          case when g.queued_at is not null and g.season=$1 and g.seen_at>$2 then g.quiz end as searching
        from unnest($6::uuid[], $7::text[]) with ordinality r(id,team,position)
        left join championship.guests g on g.id=r.id
        where g.match_id is null and coalesce(g.cooldown,0)<=$3
          and (g.season is distinct from $1 or g.team=r.team)
      )
      select p.position::int, q.quiz, count(*)::int as waiting
      from viewers p join championship.guests q on ${compatible}
      where q.quiz is distinct from p.searching
      group by p.position,q.quiz order by p.position,min(q.queued_at),q.quiz`,
      [...cutoffs(calendar(time).season, time), batch.map((v) => v.id), batch.map((v) => v.team)],
    )
    const results = batch.map((): Opening[] => [])
    for (const { position, quiz, waiting } of rows) results[position - 1].push({ quiz, waiting })
    batch.forEach((visitor, i) => visitor.resolve(results[i]))
  } catch (error) {
    for (const visitor of batch) visitor.reject(error)
  } finally {
    if (visitors.length) setTimeout(flush, 80)
    else busy = false
  }
}
