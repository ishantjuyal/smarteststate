import { randomInt } from 'node:crypto'
import { validId } from './auth.js'
import type { PoolClient } from 'pg'
import { pool, tx } from './db.js'
import {
  advance,
  answer,
  calendar,
  createGame,
  deck,
  nextDeadline,
  now,
  ready,
  view,
  type Game,
  type Card,
  type Player,
} from './engine.js'
import { record } from './rankings.js'
import { compatible, cutoffs, queueTtlMs } from './matchmaking.js'
import {
  botFallbackMs,
  isQuiz,
  offerDelayMs,
  quizzes,
  teams,
  type Action,
  type Quiz,
  type View,
} from '../../shared/game.js'

type Guest = Player & {
  quiz: Quiz
  season: string | null
  match_id: string | null
  queued_at: string | null
  seen_at: string
  rating: number
  recent: string[]
  cooldown: string
  switched_week: string | null
}
type Match = { state: Game; deck: Card[]; extended?: boolean }
const guestFields =
  'id,team,quiz,lang,season::text,match_id,queued_at,seen_at,rating,cooldown,switched_week::text'
const matchmakingFields = guestFields + ',recent'
const candidateFields = matchmakingFields
  .split(',')
  .map((f) => 'q.' + f)
  .join(',')
const terminal = (g: Game) => g.phase === 'aborted' || g.phase === 'done'
export class GameError extends Error {}
export function parseAction(input: string): Action {
  let a
  try {
    a = JSON.parse(input)
  } catch {
    throw new GameError('invalid')
  }
  switch (a?.type) {
    case 'sync':
    case 'pulse':
    case 'cancel':
      return a
    case 'switchTeam':
      if (
        typeof a.from === 'string' &&
        Object.hasOwn(teams, a.from) &&
        typeof a.team === 'string' &&
        Object.hasOwn(teams, a.team) &&
        a.from !== a.team &&
        typeof a.season === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(a.season)
      )
        return a
      break
    case 'joinOpen':
      if (
        typeof a.team === 'string' &&
        Object.hasOwn(teams, a.team) &&
        isQuiz(a.quiz) &&
        ['en', 'hi'].includes(a.lang) &&
        (a.from === undefined ||
          (isQuiz(a.from?.quiz) &&
            a.quiz !== a.from.quiz &&
            Number.isSafeInteger(a.from.since) &&
            a.from.since > 0))
      )
        return a
      break
    case 'join':
      if (
        typeof a.team === 'string' &&
        Object.hasOwn(teams, a.team) &&
        (a.quiz === undefined || isQuiz(a.quiz)) &&
        ['en', 'hi'].includes(a.lang) &&
        ['practice', 'recorded', 'live', 'bot'].includes(a.mode)
      )
        return a
      break
    case 'answer':
      if (
        !Number.isSafeInteger(a.round) ||
        a.round < 0 ||
        a.round > 32767 ||
        !Number.isInteger(a.choice) ||
        a.choice < 0 ||
        a.choice > 3
      )
        break
      if (validId(a.id)) return a
      break
    case 'ready':
    case 'leave':
      if (validId(a.id)) return a
  }
  throw new GameError('invalid')
}
function lobby(p: Guest): View {
  const season = calendar(now()).season
  return {
    phase: p.queued_at && p.season === season && +p.seen_at > now() - queueTtlMs ? 'queue' : 'home',
    team: p.season === season ? p.team : null,
    canSwitch: p.season === season && p.switched_week !== season,
    quiz: p.quiz,
    season,
    since: Number(p.queued_at),
  }
}
export async function snapshot(id: string): Promise<View> {
  const {
    rows: [row],
  } = await pool.query<Guest & Match>(
    `select ${guestFields
      .split(',')
      .map((f) => 'p.' + f)
      .join(',')},m.state,m.deck
    from championship.guests p left join championship.matches m on p.match_id=m.id where p.id=$1`,
    [id],
  )
  if (!row) return { phase: 'home', season: calendar(now()).season, team: null }
  if (!row.state) return lobby(row)
  return view(
    row.state,
    row.deck,
    row.state.players.findIndex((p) => p.id === id),
  )
}
async function notify(db: PoolClient, id: string, v: View) {
  await db.query("select pg_notify('championship_updates',$1)", [JSON.stringify({ id, view: v })])
}
// This must be an explicit, confirmed action. Never spend a switch on an
// old tab's stale join, a new IP suggestion, a retry, or an in-progress match.
async function switchTeam(db: PoolClient, id: string, a: Extract<Action, { type: 'switchTeam' }>) {
  const { season } = calendar(now())
  if (a.season !== season) throw new GameError('locked')
  const {
    rows: [updated],
  } = await db.query<Guest>(
    `update championship.guests set team=$2,switched_week=season
     where id=$1 and season=$3::date and team=$4 and switched_week is distinct from season
       and queued_at is null and match_id is null
     returning ${guestFields}`,
    [id, a.team, season, a.from],
  )
  if (!updated) throw new GameError('locked')
  await notify(db, id, lobby(updated))
}
async function create(db: PoolClient, guests: Guest[], opponent?: Match | 'bot') {
  const season = calendar(now()).season
  const players = guests.map(({ id, team, lang }) => ({ id, team, lang }))
  const bot = opponent === 'bot'
  const recorded = opponent === 'bot' ? undefined : opponent
  const mode = bot ? 'bot' : recorded ? 'recorded' : guests.length === 2 ? 'live' : 'practice'
  const quiz = guests[0].quiz
  const cards = recorded?.deck ?? deck(guests[0].recent, guests[1]?.recent, quiz)
  if (bot) {
    const others = Object.keys(teams).filter((t) => t !== players[0].team)
    players.push({ id: '', lang: players[0].lang, team: others[randomInt(others.length)] })
  } else if (recorded) {
    const rival = recorded.state.players.find((p) => p.team !== players[0].team)!
    players.push({ id: '', lang: players[0].lang, team: rival.team })
  }
  const g = createGame(players, mode, season, now(), quiz)
  if (recorded) {
    const i = recorded.state.players.findIndex((p) => p.team === players[1].team)
    g.replay = recorded.state.picks.map((r) => r[i])
    g.ready[1] = true
  }
  // Assign and notify both guests in one round trip. NOTIFY is delivered on commit.
  await db.query(
    `with created as (
       insert into championship.matches(id,state,deck,next_at) values($1,$2,$3,$4) returning id
     ), assigned as (
       update championship.guests p set match_id=c.id,queued_at=null
       from created c where p.id=any($5::uuid[]) returning p.id
     )
     select pg_notify('championship_updates',($6::jsonb -> id::text)::text) from assigned`,
    [
      g.id,
      g,
      JSON.stringify(cards),
      g.due,
      guests.map((p) => p.id),
      Object.fromEntries(guests.map((p, side) => [p.id, { id: p.id, view: view(g, cards, side) }])),
    ],
  )
}
// The caller holds the searcher's row lock. A cancel or live pairing that
// committed first has already cleared queued_at and cannot become a bot game.
async function pair(db: PoolClient, p: Guest, time = now()) {
  if (time - Number(p.queued_at) >= botFallbackMs) {
    await create(db, [p], 'bot')
    return true
  }
  const {
    rows: [other],
  } = await db.query<Guest>(
    `select ${candidateFields} from championship.guests p join championship.guests q on ${compatible}
    where p.id=$6 and p.quiz=q.quiz
    order by q.queued_at,q.id limit 1 for update of q skip locked`,
    [...cutoffs(p.season!, time), p.id],
  )
  if (other) await create(db, [other, p])
  return Boolean(other)
}
async function queue(
  db: PoolClient,
  id: string,
  a: Extract<Action, { type: 'join' | 'joinOpen' | 'cancel' }>,
) {
  const time = now(),
    { season } = calendar(time)
  await db.query('insert into championship.guests(id,seen_at) values($1,$2) on conflict do nothing', [
    id,
    time,
  ])
  const {
    rows: [p],
  } = await db.query<Guest>(`select ${guestFields} from championship.guests where id=$1 for update`, [id])
  if (p.match_id) {
    const {
      rows: [match],
    } = await db.query<Match>('select state,deck from championship.matches where id=$1', [p.match_id])
    if (!terminal(match.state)) {
      await notify(
        db,
        id,
        view(
          match.state,
          match.deck,
          match.state.players.findIndex((p) => p.id === id),
        ),
      )
      return
    }
    if (a.type === 'joinOpen') throw new GameError('filled')
  }
  if (a.type === 'cancel') {
    await db.query('update championship.guests set queued_at=null,match_id=null where id=$1', [id])
    return notify(db, id, lobby({ ...p, queued_at: null }))
  }
  if (p.season === season && p.team !== a.team) throw new GameError('locked')
  const mode = a.type === 'joinOpen' ? 'live' : a.mode
  if (mode === 'live' && +p.cooldown > time) throw new GameError('cooldown')
  const quiz = a.quiz ?? 'mixed'
  const queued = p.season === season && +p.seen_at > time - queueTtlMs && p.queued_at !== null
  if (a.type === 'joinOpen') {
    // A stale tab must never replace a newer search or restart a cancelled one.
    if (
      a.from
        ? !queued ||
          p.quiz !== a.from.quiz ||
          Number(p.queued_at) !== a.from.since ||
          time - a.from.since < offerDelayMs ||
          time - a.from.since >= botFallbackMs
        : queued
    )
      throw new GameError('filled')
  }
  const since = queued && p.quiz === quiz ? Number(p.queued_at) : time
  if (mode === 'recorded' && time - since < 8000) throw new GameError('early')
  const {
    rows: [updated],
  } = await db.query<Guest>(
    `update championship.guests set
    team=case when $6 then $2 else team end,season=case when $6 then $3::date else season end,
    lang=$4,seen_at=$5,queued_at=case when $6 then $7::bigint else null end,match_id=null,quiz=$8
    where id=$1 returning ${matchmakingFields}`,
    [id, a.team, season, a.lang, time, mode === 'live', since, quiz],
  )
  if (mode === 'live') {
    if (await pair(db, updated)) return
    // Roll the entire transaction back, including the original queue time
    // and any first-time team choice, if the advertised slot disappeared.
    if (a.type === 'joinOpen') throw new GameError('filled')
    await notify(db, id, lobby(updated))
  } else {
    let recorded
    if (mode === 'recorded') {
      const { rows } = await db.query<Match>(
        `select state,deck from championship.matches
        where finished_at is not null and state->>'reason'='ranked' and void_reason is null
        and coalesce(state->>'quiz','mixed')=$2
        and state#>>'{players,0,id}'<>$1 and state#>>'{players,1,id}'<>$1
        order by finished_at desc limit 1`,
        [id, quiz],
      )
      recorded = rows[0]
      if (!recorded) throw new GameError('noRecording')
    }
    await create(db, [{ ...updated, team: a.team }], mode === 'bot' ? 'bot' : recorded)
  }
}
async function abandon(db: PoolClient, ids: string[]) {
  if (ids.length)
    await db.query(
      `update championship.guests set
    cooldown=case when abandoned>=2 then $2 else cooldown end,
    abandoned=case when abandoned>=2 then 0 else abandoned+1 end where id=any($1::uuid[])`,
      [ids, now() + 60000],
    )
}
// One DB round trip even when several matches expire together. Each notification contains
// only the public view for its recipient and becomes visible after the transaction commits.
async function save(db: PoolClient, matches: Match[]) {
  if (!matches.length) return
  await record(
    db,
    matches.filter((m) => m.state.phase === 'done'),
  )
  const updates = matches.map(({ state: g, deck: cards, extended }) => ({
    id: g.id,
    state: g,
    deck: extended ? cards : undefined,
    due: terminal(g) ? null : nextDeadline(g),
    events:
      g.phase === 'paired'
        ? []
        : g.players.flatMap((p, i) => {
            // The first lock changes only its owner's view. An unchanged view
            // can incorrectly clear the other player's pending answer.
            if (
              !p.id ||
              (!g.sprint && g.phase === 'round' && g.picks[g.round].some(Boolean) && !g.picks[g.round][i])
            )
              return []
            return [{ id: p.id, view: view(g, cards, i) }]
          }),
  }))
  await db.query(
    `with updates as (
      select * from jsonb_to_recordset($1) as x(id uuid,state jsonb,deck jsonb,due bigint,events jsonb)
    ), saved as (
      update championship.matches m set state=u.state,deck=coalesce(u.deck,m.deck),next_at=u.due,
        finished_at=case when u.due is null then now() end
        from updates u where m.id=u.id returning u.events
    )
    select pg_notify('championship_updates',event::text) from saved, jsonb_array_elements(events) event`,
    [JSON.stringify(updates)],
  )
}
// Heartbeats can arrive in a burst after a reconnect. Keep only the most recent
// per guest and use one pool slot for bounded batches. Never block an answer on a pulse.
const heartbeats = new Map<string, number>()
export async function flushPresence() {
  if (!heartbeats.size) return
  const batch = Array.from(heartbeats)
  heartbeats.clear()
  for (let offset = 0; offset < batch.length; offset += 500) {
    const rows = batch.slice(offset, offset + 500)
    await pool.query(
      `with incoming as (
         select g.id, h.stamp from unnest($1::uuid[], $2::bigint[]) h(id, stamp)
         join championship.guests g on g.id=h.id
         where g.seen_at<h.stamp and (g.queued_at is not null or g.match_id is not null)
         for update of g skip locked
       )
       update championship.guests g set seen_at=i.stamp from incoming i where g.id=i.id`,
      [rows.map(([id]) => id), rows.map(([, stamp]) => stamp)],
    )
  }
}

export async function command(id: string, a: Action, received: number) {
  if (a.type === 'pulse') {
    heartbeats.set(id, received)
    return
  }
  if (a.type === 'sync') return
  await tx(async (db) => {
    if (a.type === 'switchTeam') return switchTeam(db, id, a)
    if (a.type === 'join' || a.type === 'joinOpen' || a.type === 'cancel') return queue(db, id, a)
    if (!('id' in a)) return
    const {
      rows: [match],
    } = await db.query<Match>(
      `select state,deck from championship.matches
      where id=$1 and id=(select match_id from championship.guests where id=$2) for update`,
      [a.id, id],
    )
    if (!match) throw new GameError('stale')
    const { state: g, deck: cards } = match
    const length = cards.length
    const side = g.players.findIndex((p) => p.id === id)
    if (side === -1 || terminal(g)) throw new GameError('stale')
    if (a.type === 'ready') {
      if (!ready(g, cards, side, now())) return
    } else if (a.type === 'leave') {
      if (g.sprint && g.phase === 'round' && received >= g.due) return
      if (g.phase === 'reveal' && g.round === 4) return
      g.phase = 'aborted'
      if (g.mode === 'live') await abandon(db, [id])
    } else if (a.type === 'answer') {
      if (!answer(g, cards, side, a.round, a.choice, received)) throw new GameError('stale')
    }
    match.extended = length !== cards.length
    await save(db, [match])
  })
}
// Any replica can pick up deadlines after a restart. No timer per client.
// A newly scheduled deadline is at least the two-second reveal away. When
// idle, check the index once a second instead of opening ten transactions.
let nextCheck = 0
let checkIndex = true
export async function tick() {
  if (now() < nextCheck) return 0
  if (checkIndex) {
    const before = now()
    const { rows } = await pool.query(
      'select next_at from championship.matches where next_at is not null order by next_at limit 1',
    )
    nextCheck = Math.min(before + 1000, Number(rows[0]?.next_at ?? Infinity))
    if (now() < nextCheck) return 0
  }
  return tx(async (db) => {
    const { rows } = await db.query<Match>(
      `select state,deck from championship.matches
      where next_at<=$1 order by next_at limit 16 for update skip locked`,
      [now()],
    )
    const leavers: string[] = []
    for (const match of rows) {
      const { state: g, deck } = match
      const length = deck.length
      advance(g, deck, now())
      match.extended = length !== deck.length
      if (g.mode === 'live' && g.phase === 'aborted')
        leavers.push(...g.players.filter((_, i) => !g.ready[i]).map((p) => p.id))
    }
    const completed = rows.filter(({ state: g }) => g.mode === 'live' && g.phase === 'done')
    if (completed.length) {
      const { rows: offline } = await db.query(
        `select id from championship.guests
          where match_id=any($1::uuid[]) and seen_at<$2`,
        [completed.map((m) => m.state.id), now() - 16000],
      )
      const missing = new Set(offline.map((p) => p.id))
      for (const { state: g } of completed) {
        g.players.forEach((p, i) => {
          if (missing.has(p.id) && (g.sprint || !g.picks.at(-1)?.[i])) {
            g.phase = 'aborted'
            leavers.push(p.id)
          }
        })
      }
    }
    await abandon(db, leavers)
    await save(db, rows)
    checkIndex = rows.length === 0
    return rows.length
  })
}
// Retry simultaneous joins skipped by row locks and widen the skill band.
export async function sweep() {
  const time = now()
  const { season } = calendar(time)
  const cutoff = time - botFallbackMs
  return tx(async (db) => {
    // Require a heartbeat in the last search window before assigning a bot.
    // A tab closed right after joining can otherwise leave an unplayed game.
    // Batch timeouts, but lock just one live search per quiz to leave rivals free.
    const { rows } = await db.query<Guest>(
      `with overdue as (
        select ${matchmakingFields} from championship.guests
        where queued_at<=$5 and season=$1 and seen_at>$5 and cooldown<=$4
        order by queued_at limit 16 for update skip locked
      )
      select candidate.* from unnest($3::text[]) q(name) cross join lateral (
        select ${matchmakingFields} from championship.guests
        where queued_at>$5 and season=$1 and seen_at>$2 and quiz=q.name and cooldown<=$4
        order by queued_at limit 1 for update skip locked
      ) candidate
      union all select * from overdue`,
      [season, time - queueTtlMs, quizzes, time, cutoff],
    )
    for (const p of rows) await pair(db, p, time)
    return rows.filter((p) => Number(p.queued_at) <= cutoff).length
  })
}

// Abandoned tabs must not accumulate in the queue index or block account deletion.
export async function expireQueue() {
  const time = now()
  const { season } = calendar(time)
  await tx(async (db) => {
    const { rows } = await db.query<Guest>(
      `update championship.guests set queued_at=null
      where id in (select id from championship.guests where queued_at is not null
        and (seen_at<=$1 or season<>$2) limit 500 for update skip locked)
      returning ${guestFields}`,
      [time - queueTtlMs, season],
    )
    for (const p of rows) if (+p.seen_at > time - queueTtlMs) await notify(db, p.id, lobby(p))
  })
}
