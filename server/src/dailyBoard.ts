import type { PoolClient } from 'pg'
import type { DailyBoard } from '../../shared/daily.js'
import { gameplayName, type PlayerAlias } from './rankings.js'

type Row = PlayerAlias & {
  display_name: string | null
  score: number
  answerMs: number
  rank: number
  total: number
  mine: boolean
}

// Match dailyRecord's choice before checking completion. A native attempt
// sorts first (no import date), followed by imports in their original order.
// Resolve membership as of the end of this IST edition, independent of the
// weekly board's rollout and the player's current sign-in method.
export async function dailyBoard(
  db: PoolClient,
  day: string,
  player: string,
  includeRows: boolean,
): Promise<DailyBoard> {
  const { rows } = await db.query<Row>(
    `with chosen as (
       select distinct on (a.player) a.player, a.display_name, m.daily_player, m.id,
         m.finished_at, m.void_reason, m.state->>'phase' as phase, (m.state->>'answerMs')::int as "answerMs"
       from championship.matches m
       left join championship.guest_imports i on i.source=m.daily_player
         and i.imported_at < (($1::date + 1)::timestamp at time zone 'Asia/Kolkata')
       join championship.accounts a on a.player=coalesce(i.player,m.daily_player)
       where m.daily_day=$1 and a.eligible_from_day <= $1
       order by a.player, i.imported_at nulls first, m.daily_player
     ), standings as (
       select g.player_number,g.username,g.guest_alias,c.display_name,c.player=$2 as mine,
         r.gk as score, c."answerMs", (count(*) over ())::int as total,
         (rank() over (order by r.gk desc,c."answerMs"))::int as rank,
         row_number() over (order by r.gk desc,c."answerMs",g.player_number) as position
       from chosen c
       join championship.guests g on g.id=c.player
       join championship.results r on r.match_id=c.id and r.player=c.daily_player
       where c.phase='done' and c.finished_at is not null and c.void_reason is null and c."answerMs" >= 0
     )
     select * from standings where position <= $3 or mine order by position`,
    [day, player, includeRows ? 100 : 1],
  )
  // The first row gives us the field size even when the viewer hasn't played.
  const board: DailyBoard = { day, total: rows[0]?.total ?? 0, rows: [] }
  for (const row of rows) {
    const { rank, score, answerMs, mine } = row
    if (mine) board.rank = rank
    if (includeRows)
      board.rows.push({
        rank,
        name: row.display_name ?? gameplayName(row),
        score,
        answerMs,
        ...(mine && { mine: true }),
      })
  }
  return board
}
