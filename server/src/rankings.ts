import type { PoolClient } from 'pg'
import {
  basePoints,
  dailyRankedLimits,
  qualification,
  teams,
  type Board,
  type RankingScope,
  type TeamRecord,
  type Standing,
  type Reason,
} from '../../shared/game.js'
import { calendar, now, verdict, type Game, type Card } from './engine.js'
import { recentLimit } from './questions.js'
import { pool } from './db.js'

export const adjusted = (wins: number, draws: number, matches: number) =>
  (100 * (wins + draws / 2 + 10)) / (matches + 20)
export function rank(rows: TeamRecord[]): Standing[] {
  return rows
    .filter((r) => r.played > 0)
    .map((r) => ({
      ...r,
      qualified: r.players >= qualification.players && r.played >= qualification.matches,
      losses: r.played - r.wins - r.draws,
      winPercentage: (100 * r.wins) / r.played,
      score: adjusted(r.wins, r.draws, r.played),
    }))
    .sort(
      (a, b) =>
        Number(b.qualified) - Number(a.qualified) ||
        b.score - a.score ||
        b.players - a.players ||
        teams[a.team][0].localeCompare(teams[b.team][0], 'en'),
    )
    .map((r, i) => ({ ...r, rank: i + 1 }))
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
  if (counts.some((r) => r.total >= dailyRankedLimits.perPlayer)) return 'daily'
  if (counts.some((r) => r.pair >= dailyRankedLimits.perPair)) return 'pair'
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
        const attempts = g.sprint?.[i].round ?? cards.length
        const played = cards.slice(0, attempts)
        played.forEach((q, n) => {
          if (g.picks[n]?.[i]?.option === q.answer) counts[q.category]++
        })
        const outcome =
          g.mode === 'practice' ? 0 : { win: 2, draw: 1, loss: 0 }[verdict(g.scores[i], g.scores[1 - i])]
        return {
          match_id: g.id,
          player: p.id,
          opponent: g.players[1 - i]?.id || null,
          team: p.team,
          quiz: g.quiz ?? 'mixed',
          season: g.season,
          day: calendar(g.begin).day,
          ranked: g.reason === 'ranked',
          outcome,
          ...counts,
          attempts,
          speed_bonus: g.scores[i].bonus ?? 0,
          recent: played.map((c) => c.id),
        }
      })
  })
  await db.query(
    `with scores as (
      select * from jsonb_to_recordset($1) as r(match_id uuid,player uuid,opponent uuid,team text,quiz text,
        season date,day date,ranked boolean,outcome smallint,maths smallint,gk smallint,logic smallint,
        attempts smallint,speed_bonus smallint,recent text[])
    ), ledger as (
      insert into championship.results(match_id,player,opponent,team,quiz,season,day,ranked,outcome,maths,gk,logic,attempts,speed_bonus)
        select match_id,player,opponent,team,quiz,season,day,ranked,outcome,maths,gk,logic,attempts,speed_bonus from scores
    )
    update championship.guests p set recent=(s.recent || p.recent)[1:${recentLimit}],
      rating=case when s.ranked then 0.8*p.rating+0.2*(s.maths+s.gk+s.logic)/greatest(s.attempts,1) else p.rating end
    from scores s where p.id=s.player`,
    [JSON.stringify(entries)],
  )
}
async function standings(season: string, quiz: RankingScope): Promise<Board> {
  // Group the original ranked results once per team. A profile can play several
  // quizzes in one week and must count only once toward that team's qualification.
  const { rows } = await pool.query(
    `select team, count(*)::int played,count(distinct player)::int players,
    count(*) filter(where outcome=2)::int wins, count(*) filter(where outcome=1)::int draws,
    sum((maths+gk+logic)*$3::int + speed_bonus) total_points,
    100.0*sum(maths)/nullif(sum(case quiz when 'mixed' then 2 when 'gk' then 0 else attempts end),0) maths,
    100.0*sum(gk)/nullif(sum(case quiz when 'mixed' then 2 when 'gk' then 5 else 0 end),0) gk,
    100.0*sum(logic)/nullif(count(*) filter(where quiz='mixed'),0) logic
    from championship.results where season=$1 and ranked and ($2::text is null or quiz=$2)
    group by team`,
    [season, quiz === 'overall' ? null : quiz, basePoints],
  )
  return {
    season,
    quiz,
    previous: calendar(now()).previous,
    qualification,
    rows: rank(
      rows.map(({ team, played, players, wins, draws, total_points, maths, gk, logic }) => ({
        team,
        played,
        players,
        totalPoints: Number(total_points),
        wins,
        draws,
        accuracy: { maths: Math.round(maths), gk: Math.round(gk), logic: Math.round(logic) },
      })),
    ),
  }
}
const cached = new Map<string, { until: number; pending: Promise<Board> }>()
export function board(previous: boolean, quiz: RankingScope = 'mixed') {
  const season = calendar(now())[previous ? 'previous' : 'season']
  const key = season + ':' + quiz
  const entry = cached.get(key)
  if (entry && entry.until > now()) return entry.pending
  const pending = standings(season, quiz).catch((e) => {
    cached.delete(key)
    throw e
  })
  cached.set(key, { until: now() + 5000, pending })
  return pending
}
