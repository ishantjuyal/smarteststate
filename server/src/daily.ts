import { randomUUID } from 'node:crypto'
import type { PoolClient } from 'pg'
import { dailyCount, type DailyAction, type DailyView } from '../../shared/daily.js'
import { tx } from './db.js'
import { calendar, now } from './engine.js'
import { dailyDeck, type Card } from './questions.js'

type State = {
  mode: 'daily'
  quiz: 'gk'
  phase: 'playing' | 'done'
  begin: number
  picks: number[]
  results: boolean[]
  streak: number
}

export function parseDaily(body: string): DailyAction | undefined {
  let a
  try {
    a = JSON.parse(body)
  } catch {
    return
  }
  if (a?.type === 'status') return { type: 'status' }
  if (typeof a?.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(a.day)) return
  if (a.type === 'start') return { type: 'start', day: a.day }
  if (
    a.type === 'answer' &&
    Number.isInteger(a.index) &&
    a.index >= 0 &&
    a.index < dailyCount &&
    Number.isInteger(a.choice) &&
    a.choice >= 0 &&
    a.choice < 4
  )
    return a
}

// Concurrent starts on different servers must all read the winning insert,
// including the shuffled distractors, even after a restart or a bank update.
async function edition(db: PoolClient, day: string) {
  const read = async () =>
    (await db.query<{ deck: Card[] }>('select deck from championship.daily_editions where day=$1', [day]))
      .rows[0]?.deck
  const saved = await read()
  if (saved) return saved
  const recent = await db.query<{ id: string }>(
    `select card->>'id' id from championship.daily_editions, jsonb_array_elements(deck) card
     where day >= $1::date-7 and day < $1`,
    [day],
  )
  const cards = dailyDeck(recent.rows.map((r) => r.id))
  const inserted = await db.query(
    'insert into championship.daily_editions (day,deck) values ($1,$2) on conflict (day) do nothing',
    [day, JSON.stringify(cards)],
  )
  return inserted.rowCount ? cards : read()
}

export function playDaily(player: string, action: DailyAction) {
  return tx<DailyView>(async (db) => {
    const time = now()
    const { day, season } = calendar(time)
    const current = action.type !== 'status' && action.day === day
    const status = await db.query<{ id: string; state: State; today: boolean }>(
      `select id,state,daily_day=$2::date as today from championship.matches
       where daily_player=$1 and daily_day in ($2::date, $2::date-1)
       order by daily_day desc limit 1 ${action.type === 'answer' && current ? 'for update' : ''} `,
      [player, day],
    )
    const row = status.rows[0]
    const previous = row && !row.today && row.state.phase === 'done' ? row.state.streak : 0
    let match = row?.today ? row : undefined
    const view = (state?: State): DailyView => ({
      day,
      results: state?.results ?? [],
      phase: state?.phase ?? 'new',
      streak: state?.streak ?? previous,
    })
    if (!current || match?.state.phase === 'done') return view(match?.state)
    if (!match && action.type !== 'start') return view()

    const cards = await edition(db, day)
    let started = false
    if (!match) {
      const state: State = {
        mode: 'daily',
        quiz: 'gk',
        phase: 'playing',
        begin: time,
        picks: [],
        results: [],
        streak: previous,
      }
      const id = randomUUID()
      const added = await db.query(
        `insert into championship.matches(id,daily_player,daily_day,state,deck)
         values($1,$2,$3,$4,'[]') on conflict (daily_player,daily_day) where daily_player is not null do nothing`,
        [id, player, day, state],
      )
      started = !!added.rowCount
      match = started
        ? { id, state, today: true }
        : (
            await db.query(
              'select id,state from championship.matches where daily_player=$1 and daily_day=$2',
              [player, day],
            )
          ).rows[0]
    }
    const { id, state } = match!
    const result = view(state)
    if (started) result.started = true
    if (action.type === 'answer' && action.index === state.picks.length && state.phase === 'playing') {
      const card = cards[action.index]
      state.picks.push(action.choice)
      state.results.push(action.choice === card.answer)
      result.reveal = { choice: action.choice, answer: card.answer, explanation: card.en.explanation }
      if (state.results.length === dailyCount) {
        state.phase = result.phase = 'done'
        result.streak = ++state.streak
        result.completed = true
        result.duration = Math.max(0, time - state.begin)
        await db.query(
          `insert into championship.results(match_id, player, season, day, ranked, outcome, maths, gk, logic, quiz, attempts)
           values ($1,$2,$3,$4,false,0,0,$5,0,'gk',$6)`,
          [id, player, season, day, state.results.filter(Boolean).length, dailyCount],
        )
        await db.query("select pg_notify('championship_daily','done')")
      }
      await db.query(
        'update championship.matches set state=$2, finished_at=case when $3 then now() end where id=$1',
        [id, state, state.phase === 'done'],
      )
    }
    if (state.phase === 'playing') {
      const { stem, options, topic } = cards[state.picks.length].en
      result.question = { stem, options, topic }
    }
    return result
  })
}
