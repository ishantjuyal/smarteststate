import { randomInt } from 'node:crypto'
import type { PoolClient } from 'pg'
import {
  dailyRankedLimits,
  matchAwards,
  type Board,
  type Profile,
  type RankingScope,
  type Reason,
  type Standing,
} from '../../shared/game.js'
import { calendar, now, verdict, type Game, type Card } from './engine.js'
import { recentLimit } from './questions.js'
import { pool } from './db.js'
import { externalOpponent } from './imports.js'

// Fixed vocabulary and order keep existing aliases stable. A public sequence
// is separate from the private cookie ID. Every block of 256 has its own suffix.
const adjectives = [
  'Swift',
  'Clever',
  'Bold',
  'Quick',
  'Sharp',
  'Wild',
  'Lucky',
  'Bright',
  'Mighty',
  'Curious',
  'Cosmic',
  'Happy',
  'Brave',
  'Nimble',
  'Sunny',
  'Turbo',
]
const animals = [
  'Fox',
  'Panda',
  'Koala',
  'Eagle',
  'Tiger',
  'Otter',
  'Owl',
  'Lynx',
  'Cobra',
  'Wolf',
  'Robin',
  'Hawk',
  'Orca',
  'Lion',
  'Falcon',
  'Bear',
]
export function playerName(number: string) {
  const index = BigInt(number) - 1n
  const slot = Number(index % 256n)
  const suffix = index / 256n
  return adjectives[slot % 16] + animals[(Math.floor(slot / 16) + slot) % 16] + (suffix ? suffix + 1n : '')
}

export function randomAlias(attempt = 0) {
  // The old sequence never generated a suffix starting with zero.
  const digits = attempt < 2 ? 3 : 6
  return playerName(String(randomInt(1, 257))) + '0' + String(randomInt(10 ** digits)).padStart(digits, '0')
}

export type PlayerAlias = { player_number: string; username: string | null; guest_alias: string | null }

// Match snapshots and invitation links keep a handle even if a member opts
// into displaying their real name on the leaderboard.
export function gameplayName(player: PlayerAlias) {
  return player.username ?? player.guest_alias ?? playerName(player.player_number)
}

export function reservedName(name: string) {
  const value = name.toLowerCase()
  if (/^(chip|replay|admin|moderator|support|bigheadclub|bigheadquiz|you|guest)\d*$/.test(value)) return true
  const stem = value.replace(/\d+$/, '')
  return adjectives.some((a) => animals.some((b) => (a + b).toLowerCase() === stem))
}

type Match = { state: Game; deck: Card[] }
type Previous = { player: string; opponent: string | null; day: string }
export function eligibility(g: Game, previous: Previous[]): Reason {
  if (g.mode !== 'live' && g.mode !== 'bot') return g.mode
  if (g.players.some((p, i) => p.id && g.picks.every((round) => !round[i]))) return 'incomplete'
  const day = calendar(g.begin).day
  const counts = g.players.map((p, i) => {
    const today = previous.filter((r) => r.player === p.id && r.day === day)
    return { total: today.length, pair: today.filter((r) => r.opponent === g.players[1 - i].id).length }
  })
  if (counts.some((r) => r.total >= dailyRankedLimits.perPlayer)) return 'daily'
  if (g.mode === 'live' && counts.some((r) => r.pair >= dailyRankedLimits.perPair)) return 'pair'
  return 'ranked'
}

// Match scores (including sprint speed bonuses) determine the winner. Fixed
// awards keep a one-minute sprint and a five-question duel comparable.
export function earnedPoints(g: Game, side: number) {
  if (g.mode !== 'live' && g.mode !== 'bot') return null
  if (g.reason !== 'ranked' || g.scores[side].correct === 0) return 0
  return matchAwards[g.mode][verdict(g.scores[side], g.scores[1 - side])]
}

type Totals = Omit<Standing, 'name' | 'rank'> & PlayerAlias & { player: string; display_name: string | null }
type PrivateTotals = Totals & {
  account: Profile['account']
  imported_played: number | null
  imported_points: number | null
}
const totals = `count(*)::int played,
  count(*) filter(where outcome=2)::int wins,
  count(*) filter(where outcome=1)::int draws,
  count(*) filter(where outcome=0)::int losses,
  sum(earned_points)::int as "totalPoints"`

function publicRecord(row: Totals): Omit<Standing, 'rank'> {
  const { played, wins, draws, losses, totalPoints } = row
  return { name: row.display_name ?? gameplayName(row), played, wins, draws, losses, totalPoints }
}

function profile(row: PrivateTotals): Profile {
  const { account, username, imported_played, imported_points } = row
  return {
    ...publicRecord(row),
    account,
    ...(account === 'legacy' &&
      process.env.GOOGLE_CLIENT_ID &&
      process.env.GOOGLE_LINKS_PAUSED !== 'true' && {
        migration: { lastLoginDay: process.env.LEGACY_LOGIN_UNTIL || undefined },
      }),
    ...(username && { username }),
    ...(imported_played !== null && {
      imported: { played: imported_played, totalPoints: imported_points ?? 0 },
    }),
  }
}

// Derive every total from the same ledger. Voiding a match needs no separate
// counter adjustment, and the transaction finishing a match sees its own write.
export async function profiles(db: PoolClient | typeof pool, ids: string[]) {
  const { rows } = await db.query<PrivateTotals>(
    `with imported as (
      select player,count(*)::int as imported_played, sum(earned_points)::int as imported_points
      from (
        select distinct on (i.player,r.match_id) i.player,r.earned_points
        from championship.guest_imports i join championship.results r on r.player=i.source
        left join championship.guest_imports opponent_owner on opponent_owner.source=r.opponent
        where i.player=any($1::uuid[]) and r.earned_points is not null and ${externalOpponent}
        order by i.player,r.match_id,i.imported_at,i.source
      ) games group by player
    )
    select g.id as player,g.player_number,g.username,g.guest_alias,a.display_name,
      case when a.player is null then 'guest' when a.google_sub is null then 'legacy' else 'google' end account,
      i.imported_played,i.imported_points,
      coalesce(t.played,0) played,coalesce(t.wins,0) wins,coalesce(t.draws,0) draws,
      coalesce(t.losses,0) losses,coalesce(t."totalPoints",0) as "totalPoints"
    from championship.guests g
    left join championship.accounts a on a.player=g.id
    left join imported i on i.player=g.id
    left join (
      select player,${totals} from championship.results
      where player=any($1::uuid[]) and earned_points is not null group by player
    ) t on t.player=g.id where g.id=any($1::uuid[])`,
    [ids],
  )
  return new Map(rows.map((r) => [r.player, profile(r)]))
}

// A batch never contains two active matches for one guest. All match rows are already locked.
// Count both players' caps before writing either result, including across IST midnight.
export async function record(db: PoolClient, games: Match[]) {
  if (!games.length) return new Map<string, Profile>()
  const ids = games.flatMap(({ state: g }) => g.players.map((p) => p.id).filter(Boolean))
  const days = [...new Set(games.map(({ state: g }) => calendar(g.begin).day))]
  const { rows: previous } = await db.query<Previous>(
    `with owned as (
      select id as player,id as source from unnest($1::uuid[]) p(id)
      union all select player,source from championship.guest_imports where player=any($1::uuid[])
    )
    select distinct on (o.player,r.match_id) o.player,coalesce(i.player,r.opponent) opponent,r.day::text
    from owned o join championship.results r on r.player=o.source
    left join championship.guest_imports i on i.source=r.opponent
    where r.day=any($2::date[]) and r.ranked and r.earned_points is not null`,
    [ids, days],
  )
  const entries = games.flatMap(({ state: g, deck: cards }) => {
    g.reason = eligibility(g, previous)
    g.earnedPoints = g.players.map((p, i) => (p.id ? earnedPoints(g, i) : null))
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
          quiz: g.quiz ?? 'mixed',
          season: g.season,
          day: calendar(g.begin).day,
          ranked: g.reason === 'ranked',
          earned_points: g.earnedPoints![i],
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
      select * from jsonb_to_recordset($1) as r(match_id uuid,player uuid,opponent uuid,quiz text,
        season date,day date,ranked boolean,outcome smallint,maths smallint,gk smallint,logic smallint,
        attempts smallint,speed_bonus smallint,earned_points smallint,recent text[])
    ), ledger as (
      insert into championship.results(match_id,player,opponent,quiz,season,day,ranked,outcome,maths,gk,logic,attempts,speed_bonus,earned_points)
        select match_id,player,opponent,quiz,season,day,ranked,outcome,maths,gk,logic,attempts,speed_bonus,earned_points from scores
    )
    update championship.guests p set recent=(s.recent || p.recent)[1:${recentLimit}],
      rating=case when s.ranked then 0.8*p.rating+0.2*(s.maths+s.gk+s.logic)/greatest(s.attempts,1) else p.rating end
    from scores s where p.id=s.player`,
    [JSON.stringify(entries)],
  )
  return profiles(db, ids)
}

const boardSize = 100
const cutover = process.env.MEMBERS_BOARD_FROM
if (
  cutover &&
  (!/^\d{4}-\d{2}-\d{2}$/.test(cutover) ||
    new Date(cutover).getUTCDay() !== 1 ||
    new Date(cutover).toISOString().slice(0, 10) !== cutover)
)
  throw Error('MEMBERS_BOARD_FROM must be a Monday in YYYY-MM-DD format')

export async function board(previous: boolean, quiz: RankingScope = 'overall', id?: string): Promise<Board> {
  const time = now()
  const week = calendar(time)
  const season = previous ? week.previous : week.season
  const membersOnly = !!cutover && season >= cutover
  const { rows } = await pool.query<Totals & { rank: number }>(
    `with records as (
      select player,${totals} from championship.results
      where season=$1 and ranked and earned_points is not null and ($2::text is null or quiz=$2)
      group by player
    ), standings as (
      select r.*,g.player_number,g.username,g.guest_alias,a.display_name,
        (row_number() over(order by "totalPoints" desc,wins desc,losses,g.player_number))::int as rank
      from records r join championship.guests g on g.id=r.player
      left join championship.accounts a on a.player=r.player
      where not $5::boolean or
        (a.player is not null and (a.eligible_from_week is null or a.eligible_from_week <= $1))
    )
    select * from standings s where rank <= $3 or s.player=$4 order by rank`,
    [season, quiz === 'overall' ? null : quiz, boardSize, id, membersOnly],
  )
  // Both week filters roll over at the same Monday midnight. Use the server clock.
  const nextSeasonInMs = Date.parse(week.season + 'T00:00:00+05:30') + 7 * 86_400_000 - time
  const result: Board = { season, quiz, previous: week.previous, nextSeasonInMs, rows: [] }
  if (membersOnly) result.membersOnly = true
  for (const row of rows) {
    const standing = { ...publicRecord(row), rank: row.rank }
    if (row.rank <= boardSize) result.rows.push(standing)
    if (row.player === id) result.me = standing
  }
  return result
}
