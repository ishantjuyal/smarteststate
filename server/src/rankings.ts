import type { PoolClient } from 'pg'
import { teams, type Board, type Standing, type Reason } from '../../shared/game.js'
import { calendar, now, verdict, type Game, type Card } from './engine.js'
import { recentLimit } from './questions.js'
import { pool } from './db.js'

export const adjusted = (wins: number, draws: number, matches: number) =>
  (100 * (wins + draws / 2 + 10)) / (matches + 20)
export function rank(rows: Standing[]) {
  const eligible = (r: Standing) => r.players >= 30 && r.played >= 100
  rows.sort(
    (a, b) =>
      Number(eligible(b)) - Number(eligible(a)) ||
      (eligible(a) ? b.score - a.score : 0) ||
      b.players - a.players ||
      teams[a.team][0].localeCompare(teams[b.team][0], 'en'),
  )
  let i = 0
  for (const r of rows) r.rank = eligible(r) ? ++i : null
  return rows
}

type Match = { state: Game; deck: Card[] }
type Previous = { player: string; opponent: string; day: string }
export function eligibility(g: Game, previous: Previous[]): Reason {
  if (g.mode !== 'live') return g.mode
  if (g.players.some((_, i) => g.picks.every((round) => !round[i]))) return 'incomplete'
  const day = calendar(g.begin).day
  const counts = g.players.map((p, i) => {
    const today = previous.filter((r) => r.player === p.id && r.day === day)
    return { total: today.length, pair: today.filter((r) => r.opponent === g.players[1 - i].id).length }
  })
  if (counts.some((r) => r.total >= 10)) return 'daily'
  if (counts.some((r) => r.pair >= 2)) return 'pair'
  return 'ranked'
}

// A batch never contains two active matches for one guest. All match rows are already locked.
// Count both players' caps before writing either result, including across IST midnight.
export async function record(db: PoolClient, games: Match[]) {
  if (!games.length) return
  const ids = games.flatMap(({ state: g }) => g.players.map((p) => p.id).filter(Boolean))
  const days = [...new Set(games.map(({ state: g }) => calendar(g.begin).day))]
  const { rows: previous } = await db.query<Previous>(
    `select player,opponent,day::text from championship.results
    where player=any($1::uuid[]) and day=any($2::date[]) and ranked`,
    [ids, days],
  )
  const entries = games.flatMap(({ state: g, deck: cards }) => {
    g.reason = eligibility(g, previous)
    return g.players
      .filter((p) => p.id)
      .map((p, i) => {
        const counts = { maths: 0, gk: 0, logic: 0 }
        cards.forEach((q, n) => {
          if (g.picks[n][i]?.option === q.answer) counts[q.category]++
        })
        const outcome =
          g.mode === 'practice' ? 0 : { win: 2, draw: 1, loss: 0 }[verdict(g.scores[i], g.scores[1 - i])]
        return {
          match_id: g.id,
          player: p.id,
          opponent: g.players[1 - i]?.id || null,
          team: p.team,
          season: g.season,
          day: calendar(g.begin).day,
          ranked: g.reason === 'ranked',
          outcome,
          ...counts,
          recent: cards.map((c) => c.id),
        }
      })
  })
  await db.query(
    `with scores as (
      select * from jsonb_to_recordset($1) as r(match_id uuid,player uuid,opponent uuid,team text,
        season date,day date,ranked boolean,outcome smallint,maths smallint,gk smallint,logic smallint,recent text[])
    ), ledger as (
      insert into championship.results(match_id,player,opponent,team,season,day,ranked,outcome,maths,gk,logic)
        select match_id,player,opponent,team,season,day,ranked,outcome,maths,gk,logic from scores
    )
    update championship.guests p set recent=(s.recent || p.recent)[1:${recentLimit}],
      rating=case when s.ranked then 0.8*p.rating+0.2*(s.maths+s.gk+s.logic)/5 else p.rating end
    from scores s where p.id=s.player`,
    [JSON.stringify(entries)],
  )
}
async function standings(season: string): Promise<Board> {
  const { rows } = await pool.query(
    `select team, count(*)::int played,count(distinct player)::int players,
    count(*) filter(where outcome=2)::int wins, count(*) filter(where outcome=1)::int draws,
    avg(maths)*50 maths, avg(gk)*50 gk, avg(logic)*100 logic
    from championship.results where season=$1 and ranked group by team`,
    [season],
  )
  return {
    season,
    previous: calendar(now()).previous,
    rows: rank(
      rows.map(({ team, played, players, wins, draws, maths, gk, logic }) => ({
        team,
        played,
        players,
        wins,
        draws,
        score: adjusted(wins, draws, played),
        rank: null,
        accuracy: { maths: Math.round(maths), gk: Math.round(gk), logic: Math.round(logic) },
      })),
    ),
  }
}
const cached = new Map<string, { until: number; pending: Promise<Board> }>()
export function board(previous: boolean) {
  const season = calendar(now())[previous ? 'previous' : 'season']
  const entry = cached.get(season)
  if (entry && entry.until > now()) return entry.pending
  const pending = standings(season).catch((e) => {
    cached.delete(season)
    throw e
  })
  cached.set(season, { until: now() + 5000, pending })
  return pending
}
