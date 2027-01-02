import { createHash } from 'node:crypto'
import type { PoolClient } from 'pg'
import type { Progress } from '../../shared/account.js'
import type { DailyState } from './daily.js'
import { calendar, now } from './engine.js'
import { recentLimit } from './questions.js'

type Attempt = {
  id: string
  daily_player: string
  state: DailyState
  today: boolean
  merged: boolean
  previous: number
}

// The caller locks the member, which serializes answers and changes to the
// owner's source list. The same precedence applies to previews and live play.
export async function dailyRecord(db: PoolClient, player: string, day: string, source?: string) {
  const { rows } = await db.query<Attempt>(
    `with owners as (
       select $1::uuid as id, 0 priority, null::timestamptz imported_at
       union all select source,1,imported_at from championship.guest_imports where player=$1
       union all select $3::uuid,2,null where $3::uuid is not null
     ), chosen as (
       select distinct on (daily_day) daily_day,daily_player,m.id,m.state
       from owners o join championship.matches m on m.daily_player=o.id
       where daily_day <= $2::date and
         (daily_day >= $2::date-1 or (select count(*) from owners)>1)
       order by daily_day desc,o.priority,o.imported_at,o.id
     ), finished as (
       select daily_day, (row_number() over(order by daily_day desc))::int n
       from chosen where daily_day<$2::date and state->>'phase'='done'
     )
     select id,daily_player,state,daily_day=$2::date as today,
       (select count(*) from owners)>1 as merged,
       (select count(*)::int from finished where daily_day=$2::date-n) as previous
     from chosen where daily_day >= $2::date-1 order by daily_day desc limit 1`,
    [player, day, source],
  )
  const row = rows[0]
  const match = row?.today ? row : undefined
  // A single profile can keep its saved streak. After an import only a run
  // of consecutive, completed, chosen dates counts. Never add two streaks.
  const streak = !row
    ? 0
    : row.merged
      ? row.previous + Number(match?.state.phase === 'done')
      : row.today || row.state.phase === 'done'
        ? row.state.streak
        : 0
  if (match) match.state.streak = streak
  return { match, streak }
}

// Imported results remain on their original player. A game between two
// identities now owned by the same member is never an extra private result.
// The result primary key already guarantees one row per (match_id, player).
export const externalOpponent = `coalesce(opponent_owner.player,r.opponent) is distinct from i.player`

export async function importSummary(
  db: PoolClient,
  player: string,
  source?: string,
): Promise<Progress & { version: string }> {
  const { day } = calendar(now())
  const { match, streak } = await dailyRecord(db, player, day, source)
  const {
    rows: [record],
  } = await db.query<{ played: number; totalPoints: number }>(
    `select count(*)::int played,coalesce(sum(r.earned_points),0)::int as "totalPoints"
       from (values ($1::uuid)) i(player)
       join championship.results r on r.player=coalesce($2::uuid,i.player)
       left join championship.guest_imports opponent_owner on opponent_owner.source=r.opponent
       where r.earned_points is not null and ($2::uuid is null or ${externalOpponent})`,
    [player, source],
  )
  const today = match?.state.phase ?? 'new'
  // Picks are append-only. A change to progress, day, chosen attempt or
  // displayed totals invalidates the pending confirmation, even across hosts.
  const version = createHash('sha256')
    .update(
      JSON.stringify([player, source, day, match?.id, match?.state.results.length, today, streak, record]),
    )
    .digest('base64url')
  return { ...record, today, streak, version }
}

// Caller has verified the proof, locked both player rows in UUID order and
// checked that neither is active. Keep all of this in the session transaction.
export async function importGuest(db: PoolClient, player: string, source: string) {
  const added = await db.query(
    `insert into championship.guest_imports(player,source,imported_at)
     select $1,g.id,clock_timestamp() from championship.guests g
     where g.id=$2 and g.id<>$1 and g.username is null
       and not exists(select 1 from championship.accounts where player=g.id)`,
    [player, source],
  )
  if (!added.rowCount) throw Error('Invalid import source')
  // Interleave both recent lists by recency, retaining one copy per prompt.
  await db.query(
    `update championship.guests p set
       cooldown=greatest(p.cooldown,s.cooldown),abandoned=greatest(p.abandoned,s.abandoned),
       recent=array(
         select prompt from (
           select prompt,ord*2 as position from unnest(p.recent) with ordinality a(prompt,ord)
           union all
           select prompt,ord*2+1 from unnest(s.recent) with ordinality b(prompt,ord)
         ) prompts group by prompt order by min(position) limit $3
       )
     from championship.guests s where p.id=$1 and s.id=$2`,
    [player, source, recentLimit],
  )
  // A stale rematch offer must no longer be able to seat this source.
  await db.query('update championship.guests set match_id=null where id=$1', [source])
}
