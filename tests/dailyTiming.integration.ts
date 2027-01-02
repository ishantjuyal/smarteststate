import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import type { DailyState } from '../server/src/daily.js'
import type { Card } from '../server/src/questions.js'
import { dailyCount, type DailyView } from '../shared/daily.js'
import { fixture, login, origin } from './fixture.js'

async function post(port: number, cookie: string, path: string, data: object) {
  const response = await fetch('http://127.0.0.1:' + port + '/api/' + path, {
    method: 'POST',
    headers: { origin, cookie, 'content-type': 'application/json' },
    body: JSON.stringify(data),
  })
  assert.equal(response.status, 200)
  assert.match(response.headers.get('cache-control')!, /no-store/)
  return response
}

async function register(port: number, cookie: string, username: string) {
  const response = await post(port, cookie, 'account', { type: 'register', username, password: randomUUID() })
  return response.headers.get('set-cookie')!.split(';')[0]
}

async function daily(port: number, cookie: string, action: object): Promise<DailyView> {
  return (await (await post(port, cookie, 'daily', action)).json()).daily
}

test('Both leaderboard tabs share a limit that leaves daily questions playable', async () => {
  const {
    ports: [port],
    stop,
  } = await fixture(origin, '', {}, [19651, 19652])
  try {
    const cookie = await login(port)
    const { day } = await daily(port, cookie, { type: 'status' })
    const matchRankings = () => fetch('http://127.0.0.1:' + port + '/api/rankings', { headers: { cookie } })
    for (let i = 0; i < 15; i++) {
      assert.equal((await matchRankings()).status, 200)
      assert.ok((await daily(port, cookie, { type: 'board', previous: false })).board)
    }
    assert.equal((await matchRankings()).status, 429)
    assert.ok((await daily(port, cookie, { type: 'start', day, timed: true })).question)
  } finally {
    await stop()
  }
})

test('Daily clocks run only during questions and membership determines current and final IST ranks', async () => {
  const {
    db,
    ports: [one, two],
    stop,
  } = await fixture(origin, '', {}, [19651, 19652])
  try {
    const original = await login(one)
    const id = original.split('=')[1].split('.')[0]
    const member = await register(one, original, 'Mira')
    const guest = await login(two)
    const status = { type: 'status' }
    const { day } = await daily(one, member, status)
    const start = { type: 'start', day, timed: true }
    const board = { type: 'board', previous: false }
    const first = await daily(one, member, start)
    assert.ok(first.started && first.openedAt && first.question)
    const cards = (
      await db.query<{ deck: Card[] }>('select deck from championship.daily_editions where day=$1', [day])
    ).rows[0].deck
    const state = async () =>
      (
        await db.query<{ state: DailyState }>(
          'select state from championship.matches where daily_player=$1',
          [id],
        )
      ).rows[0].state

    // Model a long break between sessions, 10 seconds on the first question
    // before leaving, and another 2 seconds on that question after resuming.
    const openedAt = first.openedAt - 10000
    await db.query(
      `update championship.matches set state=state || jsonb_build_object(
         'begin',$2::bigint,'openedAt',$3::bigint) where daily_player=$1`,
      [id, first.openedAt - 3600000, openedAt],
    )
    const pause = { type: 'pause', day, openedAt }
    // A late presentation report gets a bounded correction once. The
    // server ignores the client's claimed time and duplicate reports.
    const shown = { type: 'visible', day, openedAt, visibleAt: Date.now() }
    await daily(two, member, shown)
    assert.equal((await state()).visibleAt, openedAt + 1000)
    await daily(one, member, shown)
    assert.equal((await state()).visibleAt, openedAt + 1000)
    await daily(two, member, pause)
    const paused = await state()
    assert.ok(paused.answerMs !== undefined && paused.answerMs >= 9000)
    assert.equal(paused.openedAt, undefined)
    assert.equal(paused.visibleAt, undefined)
    await daily(one, member, pause)
    assert.deepEqual((await daily(two, member, { type: 'answer', day, index: 0, choice: 0 })).results, [])
    const resume = await daily(one, member, start)
    assert.equal(resume.started, undefined)
    assert.deepEqual(resume.question, first.question)
    assert.ok(resume.openedAt)
    await daily(two, member, pause)
    assert.equal((await state()).openedAt, resume.openedAt)
    assert.equal((await state()).answerMs, paused.answerMs)
    await db.query(
      "update championship.matches set state=jsonb_set(state,'{openedAt}',to_jsonb($2::bigint)) where daily_player=$1",
      [id, resume.openedAt - 2000],
    )
    await daily(two, member, start)
    assert.ok((await state()).answerMs! >= paused.answerMs + 2000)

    async function finish(cookie: string) {
      for (const [index, card] of cards.entries()) {
        const prompt = await daily(one, cookie, start)
        assert.equal(prompt.question?.stem, card.en.stem)
        assert.equal(
          prompt.difficulty,
          index < 3 ? 'easy' : index < 7 ? 'moderate' : index < 9 ? 'difficult' : 'expert',
        )
        const choice = cookie === member && index === 0 ? (card.answer + 1) % 4 : card.answer
        const answer = { type: 'answer', day, index, choice, answerMs: 900000, duration: 1, openedAt: 1 }
        const result = await daily(two, cookie, answer)
        assert.equal(result.reveal?.choice, choice)
        assert.equal(result.question, undefined)
        assert.equal(result.openedAt, undefined)
        if (index === 0 && cookie === member) {
          const reading = await state()
          assert.equal(reading.openedAt, undefined)
          assert.equal((await daily(one, cookie, answer)).reveal, undefined)
          assert.equal((await daily(two, cookie, { ...answer, index: 1 })).results.length, 1)
          assert.deepEqual(await state(), reading)
        }
        if (index === dailyCount - 1) {
          const retry = await daily(one, cookie, answer)
          assert.equal(retry.completed, undefined)
          assert.equal(retry.answerMs, result.answerMs)
          return result
        }
      }
      assert.fail('Incomplete edition')
    }
    const done = await finish(member)
    assert.ok(done.completed && done.answerMs !== undefined && done.answerMs >= 11000)
    // Only 12 seconds of the simulated hour were spent answering. Allow the
    // real test runtime and a little rounding across the two server clocks.
    assert.ok(done.duration !== undefined && done.duration >= 3600000)
    assert.ok(done.answerMs <= 12000 + (Date.now() - first.openedAt) + 100)
    assert.deepEqual(done.standing, { rank: 1, total: 1 })
    const reopened = await daily(two, member, status)
    assert.equal(reopened.answerMs, done.answerMs)
    assert.deepEqual(reopened.standing, done.standing)
    const privateResult = await finish(guest)
    assert.equal(privateResult.standing, undefined)
    assert.ok(privateResult.completed && privateResult.answerMs !== undefined)
    assert.deepEqual((await daily(two, guest, board)).board, {
      day,
      total: 1,
      rows: [{ rank: 1, name: 'Mira', score: 9, answerMs: done.answerMs }],
    })
    const claimed = await register(two, guest, 'Rohan')
    const saved = await daily(one, claimed, status)
    assert.equal(saved.answerMs, privateResult.answerMs)
    assert.deepEqual(saved.standing, { rank: 1, total: 2 })
    assert.deepEqual((await daily(two, member, status)).standing, { rank: 2, total: 2 })
    const weekly = await fetch('http://127.0.0.1:' + two + '/api/rankings', { headers: { cookie: claimed } })
    assert.deepEqual((await weekly.json()).rows, [])
    assert.equal((await db.query('select 1 from championship.results')).rowCount, 2)

    // Shift the complete edition and membership dates back one IST date.
    const yesterday = (
      await db.query(
        `insert into championship.daily_editions select day-1,deck from championship.daily_editions returning day::text`,
      )
    ).rows[0].day
    await db.query(`update championship.matches set daily_day=daily_day-1;
      update championship.results set day=day-1;
      update championship.accounts set eligible_from_day=eligible_from_day-1`)
    const returned = await daily(one, member, status)
    assert.equal(returned.phase, 'new')
    assert.equal(returned.streak, 1)
    assert.deepEqual(returned.yesterday, { rank: 2, total: 2 })
    assert.deepEqual((await daily(two, member, board)).board, { day, total: 0, rows: [] })
    const previous = (await daily(one, member, { ...board, previous: true })).board
    assert.equal(previous?.day, yesterday)
    assert.equal(previous?.rank, 2)
    assert.equal(previous?.rows[1].mine, true)
  } finally {
    await stop()
  }
})
