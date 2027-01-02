import { randomUUID } from 'node:crypto'
import { dailyCount, type DailyAction, type DailyView } from '../../shared/daily.js'
import { tx } from './db.js'
import { calendar, now } from './engine.js'
import { dailyUnavailable, edition } from './dailySchedule.js'
import { dailyMatchIds, recentLimit } from './questions.js'
import { playerFor } from './accountStore.js'
import { GameError } from './service.js'
import { dailyRecord } from './imports.js'
import { dailyBoard } from './dailyBoard.js'

export type DailyState = {
  mode: 'daily'
  quiz: 'gk' | 'bollywood'
  phase: 'playing' | 'done'
  begin: number
  // Missing on attempts that predate per-question timing.
  answerMs?: number
  openedAt?: number
  visibleAt?: number
  picks: number[]
  results: boolean[]
  streak: number
}

// A shared India edition that started before the switch stays open until
// midnight, even for players opening the app for the first time today.
const editionQuiz = (firstId: string): DailyState['quiz'] =>
  firstId.startsWith('bollywood.') ? 'bollywood' : 'gk'

export function parseDaily(body: string): DailyAction | undefined {
  let a
  try {
    a = JSON.parse(body)
  } catch {
    return
  }
  if (a?.type === 'status') return { type: 'status' }
  if (a?.type === 'board' && typeof a.previous === 'boolean') return { type: 'board', previous: a.previous }
  if (typeof a?.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(a.day)) return
  if (a.type === 'start') return { type: 'start', day: a.day, timed: a.timed === true }
  if ((a.type === 'pause' || a.type === 'visible') && Number.isSafeInteger(a.openedAt) && a.openedAt > 0)
    return { type: a.type, day: a.day, openedAt: a.openedAt }
  if (
    a.type === 'answer' &&
    Number.isInteger(a.index) &&
    a.index >= 0 &&
    a.index < dailyCount &&
    Number.isInteger(a.choice) &&
    a.choice >= 0 &&
    a.choice < 4
  )
    return { type: 'answer', day: a.day, index: a.index, choice: a.choice }
}

function stopClock(state: DailyState, received: number) {
  if (state.answerMs === undefined || state.openedAt === undefined) return
  state.answerMs += Math.max(0, received - (state.visibleAt ?? state.openedAt))
  delete state.openedAt
  delete state.visibleAt
}

export function playDaily(player: string, action: DailyAction, key: string, received = now()) {
  return tx<DailyView>(async (db) => {
    // Recheck the session after taking the same lock used for account claims.
    // A request that started before an import must not modify a claimed guest.
    await db.query('select id from championship.guests where id=$1 for update', [player])
    if ((await playerFor(key, db)) !== player) throw new GameError('session')
    const time = now()
    const { day, season } = calendar(time)
    const yesterday = calendar(time - 86400000).day
    const current = 'day' in action && action.day === day
    const resolved = await dailyRecord(db, player, day)
    let match: { id: string; state: DailyState; daily_player: string } | undefined = resolved.match
    const view = (state?: DailyState): DailyView => ({
      day,
      quiz: state?.quiz ?? 'bollywood',
      results: state?.results ?? [],
      phase: state?.phase ?? 'new',
      streak: state?.streak ?? resolved.streak,
      ...(state?.phase === 'done' && { answerMs: state.answerMs }),
    })
    if (action.type === 'board') {
      const board = await dailyBoard(db, action.previous ? yesterday : day, player, true)
      return { ...view(match?.state), board }
    }
    // Measure between two incoming requests so a normal network round trip
    // and the previous transaction's commit don't count as thinking time.
    // The server allows one bounded adjustment per opening, never a client
    // duration. A late or missing acknowledgement cannot stop the clock.
    if (action.type === 'visible' || action.type === 'pause') {
      if (!current || !match || match.state.openedAt !== action.openedAt) return view(match?.state)
      const { state } = match
      if (action.type === 'visible') {
        if (state.visibleAt !== undefined) return view(state)
        state.visibleAt = Math.min(received, action.openedAt + 1000)
      } else {
        stopClock(state, received)
      }
      await db.query('update championship.matches set state=$2 where id=$1', [match.id, state])
      return view(state)
    }
    async function position(date: string) {
      const { rank, total } = await dailyBoard(db, date, player, false)
      return rank ? { rank, total } : undefined
    }
    if (!current || match?.state.phase === 'done' || (!match && action.type !== 'start')) {
      const summary = view(match?.state)
      if (!match) {
        const saved = await db.query<{ first: string }>(
          "select deck->0->>'id' as first from championship.daily_editions where day=$1",
          [day],
        )
        if (saved.rows[0]) summary.quiz = editionQuiz(saved.rows[0].first)
        else if (dailyUnavailable(day)) summary.unavailable = true
      }
      if (player !== key) {
        if (summary.answerMs !== undefined) summary.standing = await position(day)
        else if (summary.phase !== 'done' && summary.streak) summary.yesterday = await position(yesterday)
      }
      return summary
    }

    const cards = await edition(db, day)
    if (!cards) return { ...view(), unavailable: true }
    let started = false
    if (!match) {
      const state: DailyState = {
        mode: 'daily',
        quiz: editionQuiz(cards[0].id),
        phase: 'playing',
        begin: time,
        // Older clients prefetch the next question during the explanation.
        // Preserve their streaks without mixing wall time into the standings.
        ...(action.type === 'start' && action.timed && { answerMs: 0, openedAt: now() }),
        picks: [],
        results: [],
        streak: resolved.streak,
      }
      const id = randomUUID()
      const added = await db.query(
        `insert into championship.matches(id,daily_player,daily_day,state,deck)
         values($1,$2,$3,$4,'[]') on conflict (daily_player,daily_day) where daily_player is not null do nothing`,
        [id, player, day, state],
      )
      started = !!added.rowCount
      match = started
        ? { id, state, daily_player: player }
        : (
            await db.query(
              'select id,state,daily_player from championship.matches where daily_player=$1 and daily_day=$2',
              [player, day],
            )
          ).rows[0]
    }
    const { id, state, daily_player } = match!
    const result = view(state)
    if (started) result.started = true
    let changed = false
    if (action.type === 'start' && state.answerMs !== undefined && !started) {
      // An extra start cannot erase time already spent on this question.
      stopClock(state, received)
      state.openedAt = now()
      changed = true
    } else if (
      action.type === 'answer' &&
      action.index === state.picks.length &&
      (state.answerMs === undefined || state.openedAt !== undefined)
    ) {
      stopClock(state, received)
      changed = true
      const card = cards[action.index]
      state.picks.push(action.choice)
      state.results.push(action.choice === card.answer)
      result.reveal = { choice: action.choice, answer: card.answer, explanation: card.en.explanation }
      if (state.results.length === dailyCount) {
        state.phase = result.phase = 'done'
        result.streak = ++state.streak
        result.completed = true
        result.duration = Math.max(0, time - state.begin)
        result.answerMs = state.answerMs
        await db.query(
          `insert into championship.results(match_id, player, season, day, ranked, outcome, maths, gk, logic, quiz, attempts)
           values ($1,$2,$3,$4,false,0,0,$5,0,$6,$7)`,
          [id, daily_player, season, day, state.results.filter(Boolean).length, state.quiz, dailyCount],
        )
        const recent = dailyMatchIds(cards)
        if (recent.length) {
          await db.query(
            `update championship.guests set recent=($2::text[] || recent)[1:${recentLimit}] where id=$1`,
            [player, recent],
          )
        }
        await db.query("select pg_notify('championship_daily','done')")
      }
    }
    if (changed) {
      await db.query(
        'update championship.matches set state=$2, finished_at=case when $3 then now() end where id=$1',
        [id, state, state.phase === 'done'],
      )
    }
    if (result.completed && result.answerMs !== undefined && player !== key)
      result.standing = await position(day)
    // A reveal never exposes the next timed prompt. The next start request
    // opens that question, however long the player spends on the explanation.
    if (state.phase === 'playing' && (action.type === 'start' || state.answerMs === undefined)) {
      const card = cards[state.picks.length]
      const { stem, options, topic } = card.en
      result.question = { stem, options, topic }
      result.openedAt = state.openedAt
      if (state.quiz === 'bollywood')
        result.difficulty = card.expert
          ? 'expert'
          : ({ E: 'easy', M: 'moderate', H: 'difficult' } as const)[card.level]
    }
    return result
  })
}
