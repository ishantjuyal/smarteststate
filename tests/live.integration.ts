import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { calendar } from '../server/src/engine.js'
import { facts } from '../server/src/india.js'
import { factCard, type Card } from '../server/src/questions.js'
import { dailyCount, type DailyView } from '../shared/daily.js'
import type { FriendAction, FriendResponse } from '../shared/friends.js'
import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { fixture, login, connect, origin } from './fixture.js'
import type { Action, Board, MatchView, Message, View } from '../shared/game.js'

async function client(port: number, cookie?: string) {
  cookie ??= await login(port)
  const socket = connect(port, cookie)
  const messages: Message[] = []
  socket.on('message', (raw) => messages.push(JSON.parse(raw.toString())))
  await once(socket, 'open')
  const send = (a: Action) => socket.send(JSON.stringify(a))
  async function wait(phase: View['phase'] | 'error') {
    const end = Date.now() + 7000
    while (Date.now() < end) {
      const message = messages.shift()
      if (!message) {
        await delay(10)
        continue
      }
      if (phase === 'error' && message.error) return message.error
      if (message.error) throw Error(message.error)
      if (message.view?.phase === phase) return message.view
    }
    throw Error('Timeout waiting for ' + phase + ' ' + JSON.stringify(messages))
  }
  return {
    send,
    wait,
    match: async (phase: MatchView['phase']) => (await wait(phase)) as MatchView,
    close: () => socket.terminate(),
    cookie,
  }
}
const guestId = (cookie: string) => cookie.split('=')[1].split('.')[0]

async function standings(port: number, cookie = '', query = ''): Promise<Board> {
  const response = await fetch('http://127.0.0.1:' + port + '/api/rankings' + query, { headers: { cookie } })
  assert.equal(response.status, 200)
  assert.match(response.headers.get('cache-control')!, /no-store/)
  const board = await response.json()
  assert.doesNotMatch(JSON.stringify(board), /[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/i)
  return board
}

const ping = (port: number, cookie: string, site = origin) =>
  fetch('http://127.0.0.1:' + port + '/api/online', { method: 'POST', headers: { cookie, origin: site } })

async function waitForGameTotal(port: number, cookie: string, total: number) {
  const end = Date.now() + 18000
  while (Date.now() < end) {
    const response = await ping(port, cookie)
    assert.equal(response.status, 200)
    if ((await response.json()).gamesPlayed === total) return
    await delay(1000)
  }
  assert.fail('Expected ' + total + ' completed games')
}

test('Online count includes browsing sessions across hosts without duplicating guests or creating activity rows', async () => {
  const {
    db,
    ports: [one, two],
    stop,
  } = await fixture()
  try {
    const a = await login(one)
    const b = await login(two)
    assert.equal((await ping(one, '')).status, 403)
    assert.equal((await ping(one, a, 'https://other.test')).status, 403)
    const first = await ping(one, a)
    assert.match(first.headers.get('cache-control')!, /no-store/)
    assert.deepEqual(await first.json(), { online: 1, gamesPlayed: 0 })
    assert.deepEqual(await (await ping(one, a)).json(), { online: 1, gamesPlayed: 0 })
    await delay(1500)
    assert.deepEqual(await (await ping(two, b)).json(), { online: 2, gamesPlayed: 0 })
    assert.deepEqual(await (await ping(two, a)).json(), { online: 2, gamesPlayed: 0 })
    await delay(1500)
    assert.deepEqual(await (await ping(one, a)).json(), { online: 2, gamesPlayed: 0 })
    assert.equal((await db.query('select 1 from championship.guests')).rowCount, 2)
    for (const table of ['events', 'matches']) {
      assert.equal((await db.query('select 1 from championship.' + table)).rowCount, 0)
    }
  } finally {
    await stop()
  }
})

const postDaily = (port: number, cookie: string, data: unknown) =>
  fetch('http://127.0.0.1:' + port + '/api/daily', {
    method: 'POST',
    headers: { cookie, origin },
    body: JSON.stringify(data),
  })

async function requestDaily(port: number, cookie: string, data: unknown) {
  const res = await postDaily(port, cookie, data)
  assert.equal(res.status, 200)
  assert.match(res.headers.get('cache-control')!, /no-store/)
  return (await res.json()).daily as DailyView
}

test('An India edition saved before the switch remains playable and correctly labelled', async () => {
  const {
    db,
    ports: [one, two],
    stop,
  } = await fixture()
  try {
    const cookie = await login(one)
    const status = { type: 'status' }
    const { day } = await requestDaily(one, cookie, status)
    const cards = facts.slice(0, dailyCount).map(factCard)
    await db.query('insert into championship.daily_editions(day,deck) values($1,$2)', [
      day,
      JSON.stringify(cards),
    ])
    assert.equal((await requestDaily(two, cookie, status)).quiz, 'gk')
    const start = { type: 'start', day }
    let current = await requestDaily(one, cookie, start)
    for (const [index, card] of cards.entries()) {
      assert.equal(current.quiz, 'gk')
      assert.equal(current.question?.stem, card.en.stem)
      current = await requestDaily(two, cookie, { type: 'answer', day, index, choice: card.answer })
      if (index === 0) current = await requestDaily(one, cookie, start)
    }
    assert.equal(current.completed, true)
    assert.equal((await requestDaily(one, cookie, status)).quiz, 'gk')
    assert.deepEqual((await db.query('select quiz,gk from championship.results')).rows, [
      { quiz: 'gk', gk: 10 },
    ])
  } finally {
    await stop()
  }
})

test('One shared Bollywood daily edition, resume, duplicate answers, streaks and one unranked finish', async () => {
  const {
    db,
    ports: [one, two],
    stop,
  } = await fixture()
  try {
    const a = await login(one)
    const b = await login(two)
    const status = { type: 'status' }
    const initial = await requestDaily(one, a, status)
    const { day } = initial
    assert.deepEqual(initial, { day, quiz: 'bollywood', phase: 'new', streak: 0, results: [] })
    assert.equal((await postDaily(one, '', status)).status, 403)
    assert.equal((await postDaily(one, a, { type: 'answer', day, index: 0, choice: 4 })).status, 400)
    assert.deepEqual(await requestDaily(two, a, { type: 'start', day: '1999-01-01' }), initial)
    assert.equal((await db.query('select 1 from championship.daily_editions')).rowCount, 0)
    const start = { type: 'start', day }
    const [first, second, duplicate] = await Promise.all([
      requestDaily(one, a, start),
      requestDaily(two, b, start),
      requestDaily(two, a, start),
    ])
    assert.equal(first.quiz, 'bollywood')
    assert.equal([first, duplicate].filter((r) => r.started).length, 1)
    assert.equal(second.started, true)
    assert.deepEqual(first.question, second.question)
    assert.deepEqual(first.question, duplicate.question)
    assert.equal((await db.query('select 1 from championship.daily_editions')).rowCount, 1)
    const deck = (await db.query<{ deck: Card[] }>('select deck from championship.daily_editions')).rows[0]
      .deck
    assert.equal(deck.length, 10)
    assert.ok(deck.every((card) => card.id.startsWith('bollywood.')))
    const player = guestId(a)
    const other = guestId(b)
    // Model an existing streak and a missed day without overriding the server clock.
    await db.query(
      'insert into championship.daily_editions select day-1,deck from championship.daily_editions',
    )
    await db.query(
      'insert into championship.daily_editions select day-2,deck from championship.daily_editions where day=$1',
      [day],
    )
    await db.query('delete from championship.matches where daily_player is not null')
    for (const [id, age] of [
      [player, 1],
      [other, 2],
    ]) {
      await db.query(
        "insert into championship.matches(id,state,deck,daily_player,daily_day,finished_at) values($1,$2,'[]',$3,$4::date-$5::int,now()-interval '1 day')",
        [randomUUID(), { mode: 'daily', quiz: 'gk', phase: 'done', streak: 3, results: [] }, id, day, age],
      )
    }
    assert.equal((await requestDaily(two, a, status)).streak, 3)
    assert.equal((await requestDaily(one, b, status)).streak, 0)
    let left = await requestDaily(one, a, start)
    let right = await requestDaily(two, b, start)
    for (let i = 0; i < dailyCount; i++) {
      assert.ok(left.question)
      assert.deepEqual(left.question, right.question)
      assert.equal(left.question.stem, deck[i].en.stem)
      assert.deepEqual(left.question.options, deck[i].en.options)
      assert.doesNotMatch(JSON.stringify(left.question), /"(answer|explanation|source|id)":/)
      const answer = { type: 'answer', day, index: i, choice: deck[i].answer }
      const results = await Promise.all([requestDaily(two, a, answer), requestDaily(one, a, answer)])
      assert.equal(results.filter((v) => v.reveal).length, 1)
      assert.ok(results.every((v) => v.results.length === i + 1))
      assert.equal(results.filter((v) => v.completed).length, i === dailyCount - 1 ? 1 : 0)
      right = await requestDaily(two, b, { ...answer, choice: (answer.choice + 1) % 4 })
      left = await requestDaily(one, a, start)
      assert.equal(left.started, undefined)
      assert.equal(left.completed, undefined)
      assert.equal(left.results[i], true)
      assert.equal(right.results[i], false)
    }
    assert.equal(left.streak, 4)
    assert.equal(right.streak, 1)
    assert.equal(left.phase, 'done')
    assert.equal(left.question, undefined)
    assert.equal(left.quiz, 'bollywood')
    assert.deepEqual(await requestDaily(two, a, status), left)
    const scores = await db.query('select team,ranked,gk,quiz,attempts from championship.results order by gk')
    assert.deepEqual(scores.rows, [
      { team: null, ranked: false, gk: 0, quiz: 'bollywood', attempts: 10 },
      { team: null, ranked: false, gk: 10, quiz: 'bollywood', attempts: 10 },
    ])
    assert.deepEqual((await standings(one, a)).rows, [])
    const home = (await openClient(one, a).act({ type: 'sync' })).view
    assert.ok(home?.phase === 'home')
    assert.equal(home.profile.played, 0)
    assert.equal(home.profile.totalPoints, 0)
    await waitForGameTotal(two, b, 4)

    // Concurrent answers and reopening the result must record the shared
    // questions just once, before the next match is dealt on either host.
    const shared = deck.map((card) => card.id)
    const history = await db.query('select recent from championship.guests where id=$1', [player])
    assert.deepEqual(history.rows[0].recent, shared)
    const next = (await openClient(two, a).act({ type: 'join', mode: 'bot', lang: 'en' })).view
    assert.ok(next?.phase === 'paired')
    assert.equal(next.quiz, 'bollywood')
    const followup = await db.query<{ deck: Card[] }>('select deck from championship.matches where id=$1', [
      next.id,
    ])
    assert.equal(followup.rows[0].deck.length, 5)
    assert.ok(followup.rows[0].deck.every((card) => !shared.includes(card.id)))
  } finally {
    await stop()
  }
})

test('Former teammates can pair, reconnect, reject duplicate picks and earn independent points across hosts', async () => {
  const {
    db,
    ports: [one, two],
    stop,
  } = await fixture()
  const clients: Awaited<ReturnType<typeof client>>[] = []
  try {
    const sessionUrl = 'http://127.0.0.1:' + one + '/api/session'
    const headers = { 'cf-ipcountry': 'IN', 'cf-region-code': 'MH' }
    const session = await fetch(sessionUrl, { headers })
    const initial: Message = await session.json()
    assert.ok(initial.view?.phase === 'home')
    assert.equal(initial.view.quiz, 'bollywood')
    assert.ok(!('suggestion' in initial) && !('team' in initial.view))
    const { name } = initial.view.profile
    assert.ok(name)
    assert.equal(initial.view.profile.played, 0)
    assert.equal(initial.view.profile.totalPoints, 0)
    assert.match(session.headers.get('Cache-Control')!, /no-store/)
    let a = await client(one, session.headers.get('set-cookie')!.split(';')[0])
    const b = await client(two)
    clients.push(a, b)
    // Both players picked the same state under the old rules.
    await db.query("update championship.guests set team='KL', season=$1", [initial.view.season])
    const join = { type: 'join', lang: 'en', mode: 'live' } as const
    a.send(join)
    const queued = await a.wait('queue')
    assert.ok(typeof queued !== 'string' && queued.quiz === 'bollywood')
    b.send({ ...join, lang: 'hi' })
    const { id, players, quiz } = await a.match('paired')
    const other = await b.match('paired')
    assert.equal(other.id, id)
    assert.equal(quiz, 'bollywood')
    assert.ok(!('friend' in other))
    assert.equal(players[0], name)
    assert.ok(players[1] && players[1] !== name)
    assert.deepEqual(other.players, [players[1], players[0]])
    const cards = (await db.query('select deck from championship.matches where id=$1', [id])).rows[0].deck
    a.send({ type: 'ready', id })
    b.send({ type: 'ready', id })
    for (let round = 0; round < 5; round++) {
      const first = await a.match('round'),
        second = await b.match('round')
      assert.equal(first.round, round)
      assert.equal(second.due, first.due)
      assert.deepEqual(second.question, first.question)
      assert.equal(first.question?.options.length, 4)
      assert.doesNotMatch(JSON.stringify(first), /"(solution|explanation|answer|picks|deck|earnedPoints)":/)
      assert.ok(!JSON.stringify(first).includes(guestId(b.cookie)))
      const choice = cards[round].answer
      const rivalChoice = round === 0 ? choice : (choice + 1) % 4
      await delay(Math.max(0, first.starts - Date.now() + 60))
      a.send({ type: 'answer', id, round, choice })
      assert.equal((await a.match('round')).choice, choice)
      if (round === 0) {
        a.send({ type: 'answer', id, round, choice: (choice + 1) % 4 })
        assert.equal(await a.wait('error'), 'stale')
        a.close()
        a = await client(two, a.cookie)
        clients.push(a)
        a.send({ type: 'sync' })
        assert.equal((await a.match('round')).choice, choice)
      }
      b.send({ type: 'answer', id, round, choice: rivalChoice })
      const left = await a.match('reveal'),
        right = await b.match('reveal')
      assert.equal(left.solution?.option, right.solution?.option)
      assert.equal(left.solution?.explanation, right.solution?.explanation)
      assert.deepEqual(left.solution?.choices, [choice, rivalChoice])
    }
    const done = await a.match('done')
    const rival = await b.match('done')
    assert.equal(done.reason, 'ranked')
    assert.deepEqual(done.scores, rival.scores.reverse())
    assert.equal(done.earnedPoints, 30)
    assert.equal(rival.earnedPoints, 5)
    const me = { name, played: 1, wins: 1, draws: 0, losses: 0, totalPoints: 30 }
    assert.deepEqual(done.profile, { ...me, account: 'guest' })
    const board = await standings(one, a.cookie)
    assert.equal(board.quiz, 'overall')
    assert.deepEqual(board.me, { ...me, rank: 1 })
    assert.deepEqual(board.rows, [
      board.me,
      { name: players[1], played: 1, wins: 0, draws: 0, losses: 1, totalPoints: 5, rank: 2 },
    ])
    assert.deepEqual((await standings(two, b.cookie)).me, board.rows[1])
    assert.equal((await standings(two)).me, undefined)
    const saved: Message = await (
      await fetch(sessionUrl, { headers: { ...headers, cookie: a.cookie } })
    ).json()
    assert.deepEqual(saved.view, done)
    assert.equal((await db.query('select * from championship.results where ranked')).rowCount, 2)
    assert.equal(done.rematch, undefined)
    assert.equal((await openClient(two, a.cookie).act({ type: 'rematch', id })).error, 'rematchClosed')
    a.send({ type: 'cancel' })
    const home = await a.wait('home')
    assert.ok(typeof home !== 'string' && home.phase === 'home')
    assert.deepEqual(home.profile, { ...me, account: 'guest' })
    const c = await client(one)
    clients.push(c)
    c.send(join)
    await c.wait('queue')
    c.send({ ...join, mode: 'recorded' })
    assert.equal(await c.wait('error'), 'early')
    // Age the whole search. A pulse records its arrival time, not the time of
    // the next batched database write.
    const beforePulse = Date.now()
    await db.query('update championship.guests set queued_at=$1, seen_at=$1 where id=$2', [
      beforePulse - 9000,
      guestId(c.cookie),
    ])
    c.send({ type: 'pulse' })
    let seen = 0
    while (seen < beforePulse && Date.now() < beforePulse + 3000) {
      await delay(100)
      const pulse = await db.query('select seen_at from championship.guests where id=$1', [guestId(c.cookie)])
      seen = Number(pulse.rows[0].seen_at)
    }
    assert.ok(seen >= beforePulse)
    c.send({ ...join, mode: 'recorded' })
    const recording = await c.match('paired')
    assert.equal(recording.mode, 'recorded')
    c.send({ type: 'ready', id: recording.id })
    const replay = await c.match('round')
    await delay(Math.max(0, replay.starts - Date.now() + 50))
    c.send({ type: 'answer', id: recording.id, round: 0, choice: 2 })
    assert.deepEqual((await c.match('reveal')).solution?.choices, [2, cards[0].answer])
    c.send({ type: 'leave', id: recording.id })
    await c.match('aborted')
    assert.equal((await db.query('select * from championship.results')).rowCount, 2)
    await waitForGameTotal(one, a.cookie, 1)
    const sql = readFileSync('deploy/void-match.sql', 'utf8')
      .replace(":'match_id'", '$1')
      .replace(":'reason'", '$2')
    assert.equal((await db.query(sql, [id, 'Test removal'])).rowCount, 2)
    assert.equal((await db.query('select * from championship.results where ranked')).rowCount, 0)
    assert.deepEqual((await standings(two, a.cookie)).rows, [])
    const afterVoid = (await openClient(two, a.cookie).act({ type: 'sync' })).view
    assert.ok(afterVoid?.phase === 'home')
    assert.deepEqual(afterVoid.profile, initial.view.profile)
  } finally {
    clients.forEach((c) => c.close())
    await stop()
  }
})

test('Separate live pools, fallback picks, recordings and no free points for all-wrong answers', async () => {
  const {
    db,
    ports: [one, two],
    stop,
  } = await fixture()
  const clients: Awaited<ReturnType<typeof client>>[] = []
  const base = 'http://127.0.0.1:' + one
  try {
    const a = await client(one),
      b = await client(two),
      c = await client(two)
    clients.push(a, b, c)
    a.send({ type: 'join', quiz: 'maths', lang: 'en', mode: 'live' })
    await a.wait('queue')
    b.send({ type: 'join', quiz: 'gk', lang: 'en', mode: 'live' })
    await b.wait('queue')
    await delay(600)
    const waiting = await db.query(
      'select quiz from championship.guests where queued_at is not null order by quiz',
    )
    assert.deepEqual(
      waiting.rows.map((r) => r.quiz),
      ['gk', 'maths'],
    )
    c.send({ type: 'join', quiz: 'maths', lang: 'en', mode: 'live' })
    const { id } = await a.match('paired')
    assert.equal((await c.match('paired')).id, id)
    b.send({ type: 'cancel' })
    await b.wait('home')
    a.send({ type: 'ready', id })
    c.send({ type: 'ready', id })
    const cards = (await db.query('select deck from championship.matches where id=$1', [id])).rows[0].deck
    const http = async (action: Action) => {
      const r = await fetch(base + '/api/action', {
        method: 'POST',
        headers: { origin: 'http://127.0.0.1:5173', cookie: a.cookie },
        body: JSON.stringify(action),
      })
      assert.equal(r.status, 200)
      return (await r.json()).view as MatchView
    }
    for (let round = 0; round < 5; round++) {
      const v = await c.match('round')
      assert.equal(v.quiz, 'maths')
      assert.equal(v.category, 'maths')
      assert.equal(v.duration, 25000)
      if (round === 0) {
        await a.match('round')
        a.close()
        assert.equal((await http({ type: 'sync' })).id, id)
      }
      await delay(Math.max(0, v.starts - Date.now() + 40))
      const choice = cards[round].answer
      assert.equal((await http({ type: 'answer', id, round, choice })).choice, choice)
      c.send({ type: 'answer', id, round, choice: (choice + 1) % 4 })
      await c.match('reveal')
      assert.equal((await http({ type: 'sync' })).phase, 'reveal')
    }
    const result = await c.match('done')
    assert.equal(result.reason, 'ranked')
    assert.equal(result.earnedPoints, 0)
    for (const quiz of ['maths', 'gk', 'bollywood']) {
      const board = await standings(one, a.cookie, '?quiz=' + quiz)
      assert.equal(board.quiz, quiz)
      assert.equal(board.rows.length, quiz === 'maths' ? 2 : 0)
      if (quiz === 'maths') {
        assert.deepEqual(
          board.rows.map((r) => r.totalPoints),
          [30, 0],
        )
        assert.deepEqual(board.me, board.rows[0])
      } else assert.equal(board.me, undefined)
    }
    b.send({ type: 'join', quiz: 'gk', lang: 'en', mode: 'live' })
    await b.wait('queue')
    await db.query('update championship.guests set queued_at=queued_at-9000 where queued_at is not null')
    b.send({ type: 'join', quiz: 'gk', mode: 'recorded', lang: 'en' })
    assert.equal(await b.wait('error'), 'noRecording')
    b.send({ type: 'cancel' })
    await b.wait('home')
    b.send({ type: 'join', quiz: 'maths', lang: 'en', mode: 'live' })
    await b.wait('queue')
    await db.query('update championship.guests set queued_at=queued_at-9000 where queued_at is not null')
    b.send({ type: 'join', quiz: 'maths', lang: 'en', mode: 'recorded' })
    assert.equal((await b.match('paired')).quiz, 'maths')
  } finally {
    clients.forEach((c) => c.close())
    await stop()
  }
})

test('Bollywood bots award only the human, keep the same profile and never displace a live match', async () => {
  const {
    db,
    ports: [one, two],
    stop,
  } = await fixture()
  const clients: Awaited<ReturnType<typeof client>>[] = []
  try {
    const a = await client(one),
      b = await client(two)
    clients.push(a, b)
    const join = { type: 'join', quiz: 'bollywood', lang: 'en', mode: 'live' } as const
    const bot = { ...join, mode: 'bot' } as const
    // Historical live results count once even if unranked. Aborts don't count.
    await db.query(`insert into championship.matches(id,state,deck,finished_at) values
        (gen_random_uuid(), '{"phase":"done","mode":"live","reason":"daily"}','[]',now()-interval '3 weeks'),
        (gen_random_uuid(), '{"phase":"aborted","mode":"live"}','[]',now())`)
    a.send(bot)
    const game = await a.match('paired')
    assert.equal(game.mode, 'bot')
    assert.equal(game.quiz, 'bollywood')
    assert.notEqual(game.players[0], game.players[1])
    const deck = (await db.query('select deck from championship.matches where id=$1', [game.id])).rows[0].deck
    assert.equal(deck.length, 5)
    const remove = () =>
      fetch('http://127.0.0.1:' + two + '/api/session', {
        method: 'DELETE',
        headers: { cookie: a.cookie, origin },
      })
    assert.equal((await remove()).status, 409)
    a.send({ type: 'ready', id: game.id })
    for (let round = 0; round < 5; round++) {
      const v = await a.match('round')
      assert.equal(v.category, 'gk')
      assert.equal(v.quiz, 'bollywood')
      assert.equal(v.duration, 20_000)
      assert.equal(v.question?.stem, deck[round].en.stem)
      assert(!('botPick' in v))
      await delay(Math.max(0, v.starts - Date.now() + 150))
      a.send({ type: 'answer', round, id: v.id, choice: deck[round].answer })
      const reveal = await a.match('reveal')
      assert.ok(reveal.due - v.starts < 3500)
      assert.equal(reveal.solution?.choices.length, 2)
      assert.notEqual(reveal.solution?.choices[1], null)
    }
    const result = await a.match('done')
    assert.equal(result.reason, 'ranked')
    assert.equal(result.verdict, 'win')
    assert.equal(result.earnedPoints, 15)
    const rows = await db.query('select quiz,ranked,opponent,earned_points from championship.results')
    assert.deepEqual(rows.rows, [{ quiz: 'bollywood', ranked: true, opponent: null, earned_points: 15 }])
    const board = await standings(two, a.cookie, '?quiz=bollywood')
    assert.equal(board.rows.length, 1)
    assert.deepEqual(board.me, {
      rank: 1,
      name: game.players[0],
      played: 1,
      wins: 1,
      losses: 0,
      draws: 0,
      totalPoints: 15,
    })
    assert.deepEqual((await standings(one, a.cookie, '?quiz=gk')).rows, [])
    a.send(join)
    const queue = await a.wait('queue')
    assert.ok(typeof queue !== 'string' && queue.phase === 'queue')
    assert.deepEqual(queue.profile, result.profile)
    b.send(join)
    const live = await a.match('paired')
    assert.equal(live.players[0], game.players[0])
    a.send(bot)
    assert.equal((await a.match('paired')).id, live.id)
    assert.equal(live.mode, 'live')
    assert.equal(
      (await db.query('select id from championship.matches where next_at is not null')).rowCount,
      1,
    )
    a.send({ type: 'leave', id: live.id })
    await a.match('aborted')
    assert.deepEqual((await standings(one, a.cookie)).me, board.me)
    const removed = await remove()
    assert.equal(removed.status, 200)
    assert.match(removed.headers.get('set-cookie')!, /Max-Age=0/)
    assert.deepEqual((await standings(one, b.cookie)).rows, [])
    // A tab still holding the old session cannot bring back a deleted profile.
    assert.equal((await openClient(one, a.cookie).act(join)).error, 'session')
    const renewed = await fetch('http://127.0.0.1:' + one + '/api/session', { headers: { cookie: a.cookie } })
    assert.equal(renewed.status, 200)
    const freshCookie = renewed.headers.get('set-cookie')!.split(';')[0]
    assert.notEqual(guestId(freshCookie), guestId(a.cookie))
    const fresh = (await openClient(two, freshCookie).act({ type: 'sync' })).view
    assert.ok(fresh?.phase === 'home')
    assert.notEqual(fresh.profile.name, game.players[0])
    assert.equal(fresh.profile.totalPoints, 0)
    // The game counter still includes the two completed matches, excluding the abort.
    await waitForGameTotal(two, b.cookie, 2)
    assert.equal((await (await ping(two, b.cookie)).json()).online, 1)
  } finally {
    clients.forEach((c) => c.close())
    await stop()
  }
})

test('Weekly rankings split quizzes, lifetime profiles span weeks and players outside the top 100 see their rank', async () => {
  const {
    db,
    ports: [one, two],
    stop,
  } = await fixture()
  const { season, previous } = calendar(Date.now())
  try {
    const cookie = await login(one)
    const api = openClient(two, cookie)
    const start = (await api.act({ type: 'sync' })).view
    assert.ok(start?.phase === 'home')
    const { name } = start.profile
    const query = (filter: string) => standings(one, cookie, '?quiz=' + filter)
    const seed = async (
      quiz: string,
      week: string,
      outcome: number,
      points: number | null,
      ranked = true,
    ) => {
      await db.query(
        `with game as (
          insert into championship.matches(id,state,deck,finished_at)
          values (gen_random_uuid(),'{"mode":"bot","phase":"done"}','[]',now()) returning id
        )
        insert into championship.results(match_id,player,season,day,ranked,quiz,outcome,maths,gk,logic,earned_points)
          select id,$1,$2,$2,$3,$4,$5,1,1,0,$6 from game`,
        [guestId(cookie), week, ranked, quiz, outcome, points],
      )
    }
    await seed('maths', season, 2, 15)
    await seed('sprint', season, 1, 8)
    await seed('gk', season, 0, 3)
    await seed('bollywood', season, 0, 3)
    await seed('gk', season, 2, 0, false)
    await seed('gk', previous, 2, 15)
    await seed('mixed', previous, 2, null) // Legacy state points
    const all = await query('overall')
    assert.equal(all.quiz, 'overall')
    assert.equal(all.season, season)
    assert.equal(all.rows.length, 1)
    assert.deepEqual(all.me, {
      name,
      rank: 1,
      played: 4,
      totalPoints: 29,
      wins: 1,
      losses: 2,
      draws: 1,
    })
    const prior = await query('overall&season=previous')
    assert.equal(prior.season, previous)
    assert.deepEqual(prior.me, {
      name,
      rank: 1,
      played: 1,
      totalPoints: 15,
      wins: 1,
      losses: 0,
      draws: 0,
    })
    const categories = await Promise.all(['maths', 'sprint', 'gk', 'bollywood'].map(query))
    assert.deepEqual(
      categories.map((b) => b.me?.totalPoints),
      [15, 8, 3, 3],
    )
    const current = (await api.act({ type: 'sync' })).view
    assert.ok(current?.phase === 'home')
    assert.deepEqual(current.profile, {
      account: 'guest',
      name,
      played: 6,
      totalPoints: 44,
      wins: 3,
      losses: 2,
      draws: 1,
    })
    // Two bot wins per guest place them ahead of this player on total points.
    await db.query(
      `with players as (
         insert into championship.guests(id,seen_at)
         select gen_random_uuid(),0 from generate_series(1,100) returning id
       ), games as (
         select p.id,gen_random_uuid() match_id from players p cross join generate_series(1,2)
       ), finished as (
         insert into championship.matches(id,state,deck,finished_at)
         select match_id,'{"mode":"bot","phase":"done"}','[]',now() from games
       )
       insert into championship.results(match_id,player,season,day,ranked,quiz,outcome,maths,gk,logic,earned_points)
       select match_id,id,$1,$1,true,'maths',2,4,0,0,15 from games`,
      [season],
    )
    const deep = await query('overall')
    assert.equal(deep.rows.length, 100)
    assert.equal(new Set(deep.rows.map((r) => r.name)).size, 100)
    assert.equal(deep.rows.at(-1)?.rank, 100)
    assert.ok(deep.rows.every((r) => r.name !== name && r.totalPoints === 30))
    assert.deepEqual(deep.me, { ...all.me, rank: 101 })
    assert.deepEqual((await standings(two)).rows, deep.rows)
  } finally {
    await stop()
  }
})

test('Sprint shares a deck across servers and awards a single win regardless of attempt count', async () => {
  const {
    db,
    ports: [one, two],
    stop,
  } = await fixture()
  const a = await client(one),
    b = await client(two)
  const base = 'http://127.0.0.1:' + one
  const action = async (body: Action) => {
    const r = await fetch(base + '/api/action', {
      method: 'POST',
      headers: { origin: 'http://127.0.0.1:5173', cookie: a.cookie },
      body: JSON.stringify(body),
    })
    assert.equal(r.status, 200)
    return (await r.json()) as Message
  }
  try {
    const join = { type: 'join', quiz: 'sprint', mode: 'live', lang: 'en' } as const
    a.send(join)
    await a.wait('queue')
    b.send(join)
    const { id } = await a.match('paired')
    await b.match('paired')
    a.send({ type: 'ready', id })
    b.send({ type: 'ready', id })
    const left = await a.match('round'),
      right = await b.match('round')
    assert.equal(left.duration, 60000)
    assert.equal(left.due, right.due)
    assert.deepEqual(left.question, right.question)
    const cards = (await db.query('select deck from championship.matches where id=$1', [id])).rows[0].deck
    await delay(Math.max(0, left.starts - Date.now() + 35))
    b.send({ type: 'answer', round: 0, id, choice: (cards[0].answer + 1) % 4 })
    assert((await b.match('round')).sprint?.paused)
    let current = left
    for (let i = 0; i < 12; i++) {
      await delay(Math.max(0, current.starts - Date.now() + 25))
      const res = await action({ type: 'answer', id, round: i, choice: cards[i].answer })
      assert(!res.error)
      current = res.view as MatchView
      assert.equal(current.round, i + 1)
      assert.equal(current.scores[0].correct, i + 1)
      assert.equal(current.due, left.due)
    }
    assert.equal((await action({ type: 'answer', id, round: 11, choice: 0 })).error, 'stale')
    const again = await fetch(base + '/api/session', { headers: { cookie: a.cookie } })
    assert.deepEqual((await again.json()).view.question, current.question)
    const saved = (await db.query('select deck from championship.matches where id=$1', [id])).rows[0].deck
    assert.equal(saved[12].en.stem, current.question!.stem)
    // Move only the disposable test deadline; the engine unit tests use a full virtual minute.
    await db.query(
      "update championship.matches set state=jsonb_set(state,'{due}',to_jsonb($1::bigint)),next_at=$1 where id=$2",
      [Date.now(), id],
    )
    const result = await a.match('done')
    assert.equal(result.reason, 'ranked')
    assert.equal(result.verdict, 'win')
    assert.equal((await b.match('done')).verdict, 'loss')
    const rows = (
      await db.query(
        'select earned_points,attempts,maths,speed_bonus from championship.results where match_id=$1 order by attempts',
        [id],
      )
    ).rows
    assert.deepEqual(rows, [
      { earned_points: 0, attempts: 1, maths: 0, speed_bonus: 0 },
      { earned_points: 30, attempts: 12, maths: 12, speed_bonus: 120 },
    ])
    const home = (await action({ type: 'cancel' })).view
    assert.ok(home?.phase === 'home')
    assert.equal(home.profile.totalPoints, 30)
    const board = await standings(two, a.cookie, '?quiz=sprint')
    const { account: accountType, ...publicRecord } = home.profile
    assert.equal(accountType, 'guest')
    assert.deepEqual(board.me, { ...publicRecord, rank: 1 })
    assert.deepEqual((await standings(one, a.cookie, '?quiz=maths')).rows, [])
    assert.equal((await action({ ...join, quiz: 'gk' })).view?.phase, 'queue')
    await action({ type: 'cancel' })
  } finally {
    a.close()
    b.close()
    await stop()
  }
})

function openClient(port: number, cookie: string) {
  const base = 'http://127.0.0.1:' + port + '/api/'
  const headers = { cookie, origin }
  const request = () => fetch(base + 'open', { method: 'POST', headers })
  async function openings() {
    const response = await request()
    assert.equal(response.status, 200)
    assert.match(response.headers.get('cache-control')!, /no-store/)
    return (await response.json()).open
  }
  async function act(action: Action): Promise<Message> {
    const response = await fetch(base + 'action', { method: 'POST', headers, body: JSON.stringify(action) })
    assert.equal(response.status, 200)
    return response.json()
  }
  return { request, openings, act }
}

test('Live and bot results share a daily cap across quizzes, even on replay', async () => {
  const {
    db,
    ports: [one, two],
    stop,
  } = await fixture()
  const player = await client(one)
  try {
    const { day, season } = calendar(Date.now())
    await db.query(
      `with games as (
        insert into championship.matches(id,state,deck,finished_at)
        select gen_random_uuid(),'{"mode":"live","phase":"done"}','[]',now()
        from generate_series(1,24) returning id
      )
      insert into championship.results(match_id,player,opponent,season,day,ranked,quiz,outcome,maths,gk,logic,earned_points)
      select id,$1,gen_random_uuid(),$2,$3,true,'gk',0,0,1,0,5 from games`,
      [guestId(player.cookie), season, day],
    )
    for (const count of [25, 26]) {
      player.send({ type: 'join', mode: 'bot', quiz: 'sprint', lang: 'en' })
      const { id } = await player.match('paired')
      player.send({ type: 'ready', id })
      const { starts } = await player.match('round')
      const { deck } = (await db.query('select deck from championship.matches where id=$1', [id])).rows[0]
      await delay(Math.max(0, starts - Date.now() + 50))
      player.send({ type: 'answer', id, round: 0, choice: deck[0].answer })
      assert.equal((await player.match('round')).scores[0].correct, 1)
      // End this disposable sprint before the bot's first scheduled answer.
      await db.query(
        "update championship.matches set state=jsonb_set(state,'{due}',to_jsonb($1::bigint)),next_at=$1 where id=$2",
        [Date.now(), id],
      )
      const done = await player.match('done')
      assert.equal(done.verdict, 'win')
      assert.equal(done.reason, count === 25 ? 'ranked' : 'daily')
      assert.equal(done.earnedPoints, count === 25 ? 15 : 0)
      assert.equal(done.profile?.played, count)
      assert.equal(done.profile?.totalPoints, 135)
      const board = await standings(two, player.cookie)
      assert.equal(board.me?.played, 25)
      assert.equal(board.me?.totalPoints, 135)
    }
  } finally {
    player.close()
    await stop()
  }
})

test('Open matches count only eligible players, order quizzes by wait and never enqueue a viewer', async () => {
  const {
    db,
    ports: [one, two],
    stop,
  } = await fixture()
  try {
    const visitor = openClient(one, await login(one))
    assert.equal((await openClient(two, '').request()).status, 403)
    assert.equal(
      (await visitor.act({ type: 'join', mode: 'live', quiz: 'mixed', lang: 'en' })).error,
      'invalid',
    )
    const { season } = calendar(Date.now())
    const t = Date.now()
    const add = async (quiz: string, wait: number, rating = 0.5, age = 0, cooldown = 0, week = season) => {
      const id = randomUUID()
      await db.query(
        `insert into championship.guests(id,quiz,season,queued_at,rating,seen_at,cooldown)
        values ($1,$2,$3,$4,$5,$6,$7)`,
        [id, quiz, week, t - wait, rating, t - age, cooldown],
      )
      return id
    }
    // Both Sprint players are in the viewer's skill band, but not each other's.
    const oldest = await add('sprint', 1500, 0.32)
    await add('sprint', 500, 0.68)
    await add('bollywood', 1000)
    await add('gk', 0, 0.95)
    await add('maths', 38000, 0.5, 26000)
    await add('maths', 15000, 0.5, 0, t + 60000)
    await add('maths', 25000, 0.5, 0, 0, '2000-01-01')
    assert.deepEqual(await visitor.openings(), [
      { quiz: 'sprint', waiting: 2 },
      { quiz: 'bollywood', waiting: 1 },
    ])
    assert.equal(
      (await db.query('select id from championship.guests where queued_at is not null')).rowCount,
      7,
    )
    const claim = { type: 'joinOpen', lang: 'en', quiz: 'sprint' } as const
    const first = await visitor.act(claim)
    assert.ok(first.view?.phase === 'paired')
    const match = first.view.id
    assert.equal(
      (await db.query('select match_id from championship.guests where id=$1', [oldest])).rows[0].match_id,
      match,
    )
    assert.deepEqual(await visitor.openings(), [])
    const duplicate = await visitor.act({ ...claim, quiz: 'bollywood' })
    assert.ok(duplicate.view?.phase === 'paired' && duplicate.view.id === match)
    assert.equal((await db.query('select id from championship.matches')).rowCount, 1)
    const empty = openClient(two, await login(two))
    assert.equal((await empty.act({ ...claim, quiz: 'maths' })).error, 'filled')
    const home = (await empty.act({ type: 'sync' })).view
    assert.ok(home?.phase === 'home' && home.profile.played === 0)
    assert.equal((await db.query('select id from championship.matches')).rowCount, 1)
  } finally {
    await stop()
  }
})

test('Cross-server claims keep the losing search in place and cannot replace a cancel or existing match', async () => {
  const {
    db,
    ports: [one, two],
    stop,
  } = await fixture()
  try {
    const clients = await Promise.all(
      [one, two, one, two].map(async (port) => openClient(port, await login(port))),
    )
    const [a, b, target, other] = clients
    const search = { type: 'join', mode: 'live', lang: 'en', quiz: 'maths' } as const
    const claim = { type: 'joinOpen', lang: 'en', quiz: 'sprint' } as const
    assert.equal((await a.act(search)).view?.phase, 'queue')
    assert.equal((await b.act({ ...search, quiz: 'gk' })).view?.phase, 'queue')
    await target.act({ ...search, quiz: 'sprint' })
    const fresh = (await a.act({ type: 'sync' })).view
    assert.ok(fresh?.phase === 'queue')
    assert.equal((await a.act({ ...claim, from: { quiz: 'maths', since: fresh.since! } })).error, 'filled')
    await db.query(
      "update championship.guests set queued_at=queued_at-case quiz when 'maths' then 8000 else 7000 end where quiz in ('maths','gk')",
    )
    const from = await Promise.all(
      [a, b].map(async (c) => {
        const v = (await c.act({ type: 'sync' })).view
        assert.ok(v?.phase === 'queue' && v.since && v.quiz)
        return { quiz: v.quiz, since: v.since }
      }),
    )
    assert.deepEqual(await target.openings(), [
      { quiz: 'maths', waiting: 1 },
      { quiz: 'gk', waiting: 1 },
    ])
    assert.deepEqual(await a.openings(), [
      { quiz: 'gk', waiting: 1 },
      { quiz: 'sprint', waiting: 1 },
    ])
    const results = await Promise.all([a, b].map((c, i) => c.act({ ...claim, from: from[i] })))
    const winner = results.findIndex((r) => r.view?.phase === 'paired')
    assert.ok(winner >= 0)
    const paired = results[winner].view,
      loser = 1 - winner,
      lost = results[loser]
    assert.ok(paired?.phase === 'paired' && paired.mode === 'live' && paired.quiz === 'sprint')
    assert.equal(lost.error, 'filled')
    assert.ok(
      lost.view?.phase === 'queue' &&
        lost.view.quiz === from[loser].quiz &&
        lost.view.since === from[loser].since,
    )
    assert.equal((await db.query('select id from championship.matches')).rowCount, 1)
    assert.equal(
      (await db.query('select id from championship.guests where queued_at is not null')).rowCount,
      1,
    )
    const left = clients[loser]
    const repeat = { ...claim, from: from[loser] }
    await left.act({ type: 'cancel' })
    await other.act({ ...search, quiz: 'sprint' })
    assert.equal((await left.act(repeat)).view?.phase, 'home')
    await other.act({ type: 'cancel' })
    assert.deepEqual(await left.openings(), [])
    await left.act(search)
    const actual = (await other.act(search)).view
    assert.ok(actual?.phase === 'paired')
    const saved = (await left.act(repeat)).view
    assert.ok(saved?.phase === 'paired' && saved.id === actual.id && saved.quiz === 'maths')
  } finally {
    await stop()
  }
})

test('The 15-second deadline gives each remaining search one bot and closes it to late opponents', async () => {
  const {
    db,
    ports: [one, two],
    stop,
  } = await fixture()
  const a = await client(one),
    b = await client(two)
  const cookie = await login(one)
  let returning: Awaited<ReturnType<typeof client>> | undefined
  try {
    const search = { type: 'join', mode: 'live', quiz: 'sprint', lang: 'hi' } as const
    const other = openClient(two, await login(two))
    const quizzes = ['sprint', 'bollywood'] as const
    for (const [index, player] of [a, b].entries()) {
      player.send({ ...search, quiz: quizzes[index] })
      await player.wait('queue')
    }
    await other.act({ ...search, quiz: 'gk' })
    assert.equal((await other.act({ type: 'cancel' })).view?.phase, 'home')
    const late = openClient(one, await login(one))
    assert.deepEqual(
      await late.openings(),
      quizzes.map((quiz) => ({ quiz, waiting: 1 })),
    )
    // This browser left immediately after joining. The initial join is its
    // only activity until the socket reconnects below.
    await openClient(one, cookie).act({ ...search, quiz: 'maths' })
    await db.query("update championship.guests set queued_at=$1,seen_at=$1 where quiz='maths'", [
      Date.now() - 16000,
    ])
    // Both replicas may sweep at once. A new join must respect the cutoff
    // even if the worker hasn't assigned the two bots yet.
    await db.query(
      "update championship.guests set queued_at=$1 where queued_at is not null and quiz in ('sprint','bollywood')",
      [Date.now() - 15_100],
    )
    assert.equal((await late.act(search)).view?.phase, 'queue')
    assert.deepEqual(await late.openings(), [])
    const matches = await Promise.all([a.match('paired'), b.match('paired')])
    assert.notEqual(matches[0].id, matches[1].id)
    for (const [i, match] of matches.entries()) {
      assert.equal(match.mode, 'bot')
      assert.equal(match.quiz, quizzes[i])
      assert.equal(match.lang, 'hi')
      assert.notEqual(match.players[0], match.players[1])
      const replica = openClient(i === 0 ? two : one, [a, b][i].cookie)
      assert.deepEqual((await replica.act({ type: 'sync' })).view, match)
    }
    assert.equal((await other.act({ type: 'sync' })).view?.phase, 'home')
    assert.equal((await db.query('select id from championship.matches')).rowCount, 2)
    returning = await client(two, cookie)
    returning.send({ type: 'sync' })
    await returning.wait('queue')
    const resumed = await returning.match('paired')
    assert.equal(resumed.mode, 'bot')
    assert.equal(resumed.quiz, 'maths')
    assert.equal(
      (await db.query('select id from championship.guests where queued_at is not null')).rowCount,
      1,
    )
  } finally {
    a.close()
    b.close()
    returning?.close()
    await stop()
  }
})

test('Private links reserve one opponent, require a present pair and start one live match across replicas', async () => {
  const {
    db,
    ports: [one, two],
    stop,
  } = await fixture()
  try {
    const host = await login(one)
    const guests = [await login(two), await login(one)]
    const send = async (port: number, cookie: string, action: FriendAction) => {
      const response = await fetch('http://127.0.0.1:' + port + '/api/friend', {
        method: 'POST',
        headers: { cookie, origin, 'Content-Type': 'application/json' },
        body: JSON.stringify(action),
      })
      assert.equal(response.status, 200)
      assert.match(response.headers.get('cache-control')!, /no-store/)
      const data = await response.json()
      for (const owner of [host, ...guests]) assert.ok(!JSON.stringify(data).includes(guestId(owner)))
      return data as FriendResponse
    }
    const create = { type: 'create', quiz: 'bollywood', lang: 'hi' } as const
    const room = (await send(one, host, create)).friend!
    const { token } = room
    assert.match(token, /^[a-zA-Z0-9_-]{32}$/)
    assert.equal(room.role, 'host')
    assert.equal(room.phase, 'waiting')
    assert.equal((await send(two, host, create)).friend?.token, token)
    const status = { type: 'status', token } as const
    const accept = { type: 'accept', token, lang: 'en' } as const
    assert.equal((await send(two, guests[0], status)).friend?.role, 'visitor')
    assert.equal((await send(one, host, accept)).error, 'forbidden')
    assert.equal((await send(one, host, { type: 'start', token, revision: 0 })).error, 'stale')
    await db.query('update championship.friend_rooms set host_seen=0')
    assert.equal((await send(two, guests[0], accept)).error, 'offline')
    await send(one, host, status)
    const claims = await Promise.all(guests.map((cookie, i) => send(i ? one : two, cookie, accept)))
    const claimed = claims.findIndex((c) => c.friend?.role === 'guest')
    assert.notEqual(claimed, -1)
    const guest = guests[claimed],
      other = guests[1 - claimed]
    assert.equal(claims[1 - claimed].error, 'full')
    const first = claims[claimed].friend!
    assert.equal(first.phase, 'ready')
    assert.equal((await send(two, guest, { type: 'cancel', token })).error, 'forbidden')
    assert.equal(
      (await send(two, guest, { type: 'start', token, revision: first.revision })).error,
      'forbidden',
    )
    assert.equal((await send(two, guest, { type: 'leave', token })).friend, undefined)
    assert.equal((await send(one, host, status)).friend?.phase, 'waiting')
    const second = (await send(two, other, accept)).friend!
    assert.notEqual(second.revision, first.revision)
    assert.equal((await send(one, host, { type: 'start', token, revision: first.revision })).error, 'stale')
    const start = { type: 'start', token, revision: second.revision } as const
    await db.query('update championship.friend_rooms set guest_seen=0')
    assert.equal((await send(one, host, start)).error, 'offline')
    assert.equal((await send(two, other, status)).friend?.phase, 'ready')
    assert.equal((await db.query('select id from championship.matches')).rowCount, 0)
    assert.deepEqual(await openClient(one, guest).openings(), [])
    assert.equal(
      (await db.query('select id from championship.guests where queued_at is not null')).rowCount,
      0,
    )
    const starts = await Promise.all([send(one, host, start), send(two, host, start)])
    assert.ok(starts.every((s) => s.friend?.phase === 'started'))
    assert.equal((await send(two, other, status)).friend?.phase, 'started')
    assert.equal((await send(one, guest, status)).error, 'closed')
    const a = openClient(one, host),
      b = openClient(two, other)
    const left = (await a.act({ type: 'sync' })).view
    const right = (await b.act({ type: 'sync' })).view
    assert.ok(left?.phase === 'paired' && right?.phase === 'paired')
    assert.equal(left.mode, 'live')
    assert.ok(left.friend && right.friend)
    assert.equal(left.id, right.id)
    assert.equal(left.quiz, 'bollywood')
    assert.equal(left.lang, 'hi')
    assert.equal(right.lang, 'en')
    assert.deepEqual(left.players, [second.host, second.guest])
    assert.deepEqual(right.players, [second.guest, second.host])
    assert.ok(!JSON.stringify(left).includes(token))
    const matches = await db.query("select state->'friend' as private from championship.matches")
    assert.deepEqual(matches.rows, [{ private: true }])
    await a.act({ type: 'ready', id: left.id })
    assert.equal((await b.act({ type: 'ready', id: left.id })).view?.phase, 'round')
    await b.act({ type: 'leave', id: left.id })
    const request = { type: 'rematch', id: left.id } as const
    const waiting = (await a.act(request)).view
    assert.ok(waiting?.phase === 'aborted' && waiting.rematch?.status === 'waiting')
    await a.act({ type: 'cancel' })
    assert.equal((await b.act(request)).error, 'rematchClosed')
    assert.equal((await a.act({ type: 'sync' })).view?.phase, 'home')
    assert.equal((await db.query('select id from championship.matches')).rowCount, 1)
  } finally {
    await stop()
  }
})

test('A friend rematch requires both players and starts one fresh private game across replicas', async () => {
  const {
    db,
    ports: [one, two],
    stop,
  } = await fixture()
  const a = await client(one),
    b = await client(two)
  const host = openClient(one, a.cookie)
  const guest = openClient(two, b.cookie)
  const invite = async (cookie: string, action: FriendAction) => {
    const response = await fetch('http://127.0.0.1:' + one + '/api/friend', {
      method: 'POST',
      headers: { cookie, origin },
      body: JSON.stringify(action),
    })
    const { friend }: FriendResponse = await response.json()
    assert.ok(friend)
    return friend
  }
  try {
    const { token } = await invite(a.cookie, { type: 'create', quiz: 'sprint', lang: 'hi' })
    const { revision } = await invite(b.cookie, { type: 'accept', token, lang: 'en' })
    await invite(a.cookie, { type: 'start', token, revision })
    const { id } = await a.match('paired')
    a.send({ type: 'ready', id })
    b.send({ type: 'ready', id })
    const { starts } = await a.match('round')
    const { deck } = (await db.query('select deck from championship.matches where id=$1', [id])).rows[0]
    await delay(Math.max(0, starts - Date.now() + 40))
    const pick = { type: 'answer', id, round: 0, choice: deck[0].answer } as const
    await host.act(pick)
    await guest.act({ ...pick, choice: (pick.choice + 1) % 4 })
    // End the disposable sprint early, keeping normal scoring and notifications.
    await db.query(
      "update championship.matches set state=jsonb_set(state,'{due}',to_jsonb($1::bigint)),next_at=$1 where id=$2",
      [Date.now(), id],
    )
    const result = await a.match('done')
    assert.equal(result.earnedPoints, 30)
    assert.equal(result.rematch?.status, 'open')
    assert.equal((await b.match('done')).rematch?.status, 'open')
    const request = { type: 'rematch', id } as const
    const outsider = openClient(two, await login(two))
    const rejected = await outsider.act(request)
    assert.equal(rejected.error, 'rematchClosed')
    assert.equal(rejected.view?.phase, 'home')
    await db.query('update championship.guests set cooldown=$1 where id=$2', [
      Date.now() + 60_000,
      guestId(b.cookie),
    ])
    assert.equal((await host.act(request)).error, 'cooldown')
    await db.query('update championship.guests set cooldown=0 where id=$1', [guestId(b.cookie)])

    // Two tabs of one player cannot supply both votes, even on different servers.
    const duplicate = await Promise.all([host.act(request), openClient(two, a.cookie).act(request)])
    for (const { view } of duplicate) {
      assert.ok(view?.phase === 'done')
      assert.equal(view.rematch?.status, 'waiting')
      assert.deepEqual(view.profile, result.profile)
    }
    assert.equal((await b.match('done')).rematch?.status, 'offered')
    assert.deepEqual(await outsider.openings(), [])
    await host.act({ type: 'cancelRematch', id })
    for (const player of [host, guest]) {
      const { view } = await player.act({ type: 'sync' })
      assert.ok(view?.phase === 'done')
      assert.equal(view.rematch?.status, 'open')
    }

    await Promise.all([host.act(request), guest.act(request)])
    const left = await a.match('paired')
    const right = await b.match('paired')
    assert.notEqual(left.id, id)
    assert.equal(left.id, right.id)
    assert.ok(left.friend && right.friend)
    assert.equal(left.mode, 'live')
    assert.equal(left.quiz, 'sprint')
    assert.deepEqual(left.players, result.players)
    assert.equal(left.lang, 'hi')
    assert.equal(right.lang, 'en')
    const stale = await host.act(request)
    assert.equal(stale.error, 'rematchClosed')
    assert.deepEqual(stale.view, left)
    assert.equal(
      (await db.query('select id from championship.guests where queued_at is not null')).rowCount,
      0,
    )

    await host.act({ type: 'leave', id: left.id })
    const again = { type: 'rematch', id: left.id } as const
    assert.equal((await guest.act(again)).error, undefined)
    await db.query(
      "update championship.matches set state=jsonb_set(state,'{rematch,until}','0') where id=$1",
      [left.id],
    )
    assert.equal((await host.act(again)).error, 'rematchClosed')
    assert.equal((await db.query('select id from championship.matches')).rowCount, 2)
    assert.equal((await db.query('select 1 from championship.results')).rowCount, 2)
    assert.equal((await standings(one, a.cookie)).me?.totalPoints, 30)
  } finally {
    a.close()
    b.close()
    await stop()
  }
})

test('Private rooms expire, cancel and retire when a player chooses another game', async () => {
  const {
    db,
    ports: [one, two],
    stop,
  } = await fixture()
  try {
    const host = await login(one),
      guest = await login(two)
    const send = async (cookie: string, action: unknown, expected = 200, port = one) => {
      const res = await fetch('http://127.0.0.1:' + port + '/api/friend', {
        method: 'POST',
        headers: { cookie, origin },
        body: JSON.stringify(action),
      })
      assert.equal(res.status, expected)
      return res.json()
    }
    const create = { type: 'create', quiz: 'maths', lang: 'en' }
    await send('', create, 403)
    await send(host, { ...create, quiz: 'mixed' }, 400)
    await send(host, { type: 'status', token: 'abc' }, 400)
    const expired = (await send(host, create)).friend
    await db.query('update championship.friend_rooms set expires_at=0')
    assert.equal((await send(guest, { type: 'status', token: expired.token })).error, 'closed')
    const cancelled = (await send(host, create)).friend
    assert.notEqual(cancelled.token, expired.token)
    await send(host, { type: 'cancel', token: cancelled.token })
    assert.equal((await send(guest, { type: 'status', token: cancelled.token })).error, 'closed')
    const { token } = (await send(host, create)).friend
    const { revision } = (await send(guest, { type: 'accept', token, lang: 'en' })).friend
    const b = openClient(two, guest)
    assert.equal(
      (await b.act({ type: 'join', mode: 'live', quiz: 'maths', lang: 'en' })).view?.phase,
      'queue',
    )
    assert.equal((await send(guest, create)).error, 'busy')
    await b.act({ type: 'cancel' })
    assert.equal((await send(host, { type: 'start', token, revision })).error, 'closed')
    assert.equal((await db.query('select id from championship.matches')).rowCount, 0)

    // If a host starts just as somebody leaves, both replicas must agree
    // whether the match began. The loser of the race learns the final state.
    for (const close of ['cancel', 'leave'] as const) {
      const inviter = await login(one)
      const visitor = await login(two)
      const { token } = (await send(inviter, create)).friend
      const { revision } = (await send(visitor, { type: 'accept', token, lang: 'en' })).friend
      const [started, ended] = await Promise.all([
        send(inviter, { type: 'start', token, revision }),
        send(close === 'cancel' ? inviter : visitor, { type: close, token }, 200, two),
      ])
      const left = (await openClient(one, inviter).act({ type: 'sync' })).view
      const right = (await openClient(two, visitor).act({ type: 'sync' })).view
      if (started.friend) {
        assert.equal(started.friend.phase, 'started')
        assert.equal(ended.friend?.phase, 'started')
        assert.ok(left?.phase === 'paired' && right?.phase === 'paired' && left.id === right.id)
        await openClient(one, inviter).act({ type: 'leave', id: left.id })
      } else {
        assert.equal(started.error, close === 'cancel' ? 'closed' : 'stale')
        assert.ok(!ended.error && !ended.friend)
        assert.equal(left?.phase, 'home')
        assert.equal(right?.phase, 'home')
      }
    }
  } finally {
    await stop()
  }
})

test('Claiming a guest preserves the daily attempt and rotates access across devices and replicas', async () => {
  const {
    db,
    ports: [one, two],
    stop,
  } = await fixture()
  try {
    const guest = await login(one)
    const other = await login(two)
    const user = guestId(guest)
    const username = 'Orbit_' + randomUUID().slice(0, 8)
    const password = randomUUID()
    const api = async (port: number, cookie: string, path: string, data: unknown, method = 'POST') => {
      const r = await fetch('http://127.0.0.1:' + port + '/api/' + path, {
        method,
        headers: { origin, cookie, 'content-type': 'application/json' },
        body: method === 'POST' ? JSON.stringify(data) : undefined,
      })
      return {
        status: r.status,
        body: await r.json(),
        cookie: r.headers.get('set-cookie')?.split(';')[0] ?? '',
      }
    }
    const session = (port: number, cookie: string) => api(port, cookie, 'session', null, 'GET')
    const account = (port: number, cookie: string, data: unknown) => api(port, cookie, 'account', data)
    const day = (await api(one, guest, 'daily', { type: 'status' })).body.daily.day
    await db.query('insert into championship.daily_editions(day,deck) values($1,$2) on conflict do nothing', [
      day,
      JSON.stringify(facts.slice(0, dailyCount).map(factCard)),
    ])
    const daily = await api(two, guest, 'daily', { type: 'start', day })
    assert.equal(daily.body.daily.phase, 'playing')
    const register = { type: 'register', username, password }
    assert.equal((await account(one, guest, { ...register, username: 'Chip' })).body.error, 'taken')
    assert.equal((await account(one, guest, { ...register, username: 'guest name' })).body.error, 'invalid')
    const claimed = await account(one, guest, register)
    assert.equal(claimed.body.ok, true)
    assert.notEqual(claimed.cookie, guest)
    assert.ok(claimed.body.code)
    assert.equal((await api(two, guest, 'ticket', {})).status, 403)
    assert.equal((await api(two, guest, 'session', null, 'DELETE')).status, 403)
    assert.equal((await api(two, claimed.cookie, 'session', null, 'DELETE')).status, 403)
    const stored = (await db.query('select * from championship.accounts where player=$1', [user])).rows[0]
    assert.ok(
      stored &&
        !JSON.stringify(stored).includes(password) &&
        !JSON.stringify(stored).includes(claimed.body.code),
    )
    assert.equal(
      (await account(two, other, { ...register, username: username.toUpperCase() })).body.error,
      'taken',
    )
    const second = await account(two, other, { type: 'login', username: username.toUpperCase(), password })
    assert.ok(second.body.ok)
    const profile = (await session(one, second.cookie)).body.view.profile
    assert.equal(profile.name, username)
    assert.equal(profile.username, username)
    assert.equal((await api(one, second.cookie, 'daily', { type: 'status' })).body.daily.phase, 'playing')
    assert.equal((await account(two, second.cookie, { type: 'logout' })).status, 200)
    assert.equal((await api(one, second.cookie, 'ticket', {})).status, 403)
    assert.equal((await api(two, claimed.cookie, 'ticket', {})).status, 200)
    const recover = { type: 'recover', username, password: randomUUID(), code: claimed.body.code }
    const attempts = await Promise.all([account(one, other, recover), account(two, other, recover)])
    assert.equal(attempts.filter((r) => r.body.ok).length, 1)
    assert.equal(attempts.filter((r) => r.body.error === 'credentials').length, 1)
    assert.equal((await api(two, claimed.cookie, 'ticket', {})).status, 403)
    const active = attempts.find((r) => r.body.ok)!.cookie
    assert.equal(
      (await account(one, active, { type: 'delete', current: password })).body.error,
      'credentials',
    )
    assert.equal((await account(two, active, { type: 'delete', current: recover.password })).body.ok, true)
    assert.equal((await api(one, active, 'ticket', {})).status, 403)
    assert.equal((await db.query('select 1 from championship.accounts where player=$1', [user])).rowCount, 0)
    assert.equal(
      (await db.query('select 1 from championship.account_sessions where player=$1', [user])).rowCount,
      0,
    )
  } finally {
    await stop()
  }
})
