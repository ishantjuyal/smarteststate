import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { calendar } from '../server/src/engine.js'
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

test('Online count includes browsing sessions across hosts without creating guest or activity rows', async () => {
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
    for (const table of ['guests', 'events', 'matches']) {
      assert.equal((await db.query('select 1 from championship.' + table)).rowCount, 0)
    }
  } finally {
    await stop()
  }
})

test('Cross-server play, reconnect, duplicate pick, atomic scores and season lock', async () => {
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
    assert.equal(((await session.json()) as Message).suggestion, 'MH')
    assert.match(session.headers.get('Cache-Control')!, /no-store/)
    let a = await client(one, session.headers.get('set-cookie')!.split(';')[0])
    const b = await client(two)
    clients.push(a, b)
    a.send({ type: 'join', team: 'KL', lang: 'en', mode: 'live' })
    await a.wait('queue')
    b.send({ type: 'join', team: 'PB', lang: 'hi', mode: 'live' })
    const { id } = await a.match('paired')
    assert.equal((await b.match('paired')).id, id)
    a.send({ type: 'ready', id })
    b.send({ type: 'ready', id })
    for (let round = 0; round < 5; round++) {
      const first = await a.match('round'),
        second = await b.match('round')
      assert.equal(first.round, round)
      assert.equal(second.due, first.due)
      assert.deepEqual(second.question, first.question)
      assert.equal(first.question?.options.length, 4)
      assert.doesNotMatch(JSON.stringify(first), /"(solution|explanation|answer|players|picks|deck)":/)
      await delay(Math.max(0, first.starts - Date.now() + 60))
      a.send({ type: 'answer', id, round, choice: 1 })
      assert.equal((await a.match('round')).choice, 1)
      if (round === 0) {
        a.send({ type: 'answer', id, round, choice: 2 })
        assert.equal(await a.wait('error'), 'stale')
        a.close()
        a = await client(two, a.cookie)
        clients.push(a)
        a.send({ type: 'sync' })
        assert.equal((await a.match('round')).choice, 1)
      }
      b.send({ type: 'answer', id, round, choice: 3 })
      const left = await a.match('reveal'),
        right = await b.match('reveal')
      assert.equal(left.solution?.option, right.solution?.option)
      assert.equal(left.solution?.explanation, right.solution?.explanation)
      assert.deepEqual(left.solution?.choices, [1, 3])
    }
    const done = await a.match('done')
    assert.equal(done.reason, 'ranked')
    assert.deepEqual(done.scores, (await b.match('done')).scores.reverse())
    assert.equal((await db.query('select * from championship.results where ranked')).rowCount, 2)
    const board = (await (await fetch(new URL('/api/rankings', sessionUrl))).json()) as Board
    assert.deepEqual(board.qualification, { players: 5, matches: 10 })
    assert.deepEqual(
      board.rows.map((r) => [r.rank, r.qualified]),
      [
        [1, false],
        [2, false],
      ],
    )
    const kerala = board.rows.find((r) => r.team === 'KL')!
    assert.deepEqual([kerala.players, kerala.played], [1, 1])
    assert.deepEqual(
      [kerala.wins, kerala.losses, kerala.draws, kerala.winPercentage],
      done.verdict === 'win' ? [1, 0, 0, 100] : done.verdict === 'loss' ? [0, 1, 0, 0] : [0, 0, 1, 0],
    )
    const saved = (await fetch(sessionUrl, { headers: { ...headers, cookie: a.cookie } }).then((r) =>
      r.json(),
    )) as Message
    assert.ok(!saved.suggestion && saved.view && 'teams' in saved.view && saved.view.teams[0] === 'KL')
    a.send({ type: 'join', team: 'HR', lang: 'en', mode: 'live' })
    assert.equal(await a.wait('error'), 'locked')
    a.send({ type: 'cancel' })
    await a.wait('home')
    a.send({ type: 'join', team: 'KL', lang: 'en', mode: 'live' })
    await a.wait('queue')
    const c = await client(one)
    clients.push(c)
    c.send({ type: 'join', team: 'KL', lang: 'en', mode: 'live' })
    await c.wait('queue')
    await delay(500)
    assert.equal(
      (await db.query('select * from championship.guests where queued_at is not null')).rowCount,
      2,
    )
    a.send({ type: 'cancel' })
    await a.wait('home')
    c.send({ type: 'join', team: 'KL', lang: 'en', mode: 'recorded' })
    assert.equal(await c.wait('error'), 'early')
    await db.query('update championship.guests set queued_at=queued_at-9000 where queued_at is not null')
    c.send({ type: 'pulse' })
    await delay(1100)
    const pulse = await db.query(
      'select seen_at-queued_at as elapsed from championship.guests where queued_at is not null',
    )
    assert.ok(Number(pulse.rows[0].elapsed) > 9300)
    c.send({ type: 'join', team: 'KL', lang: 'en', mode: 'recorded' })
    const recording = await c.match('paired')
    assert.equal(recording.mode, 'recorded')
    assert.deepEqual(recording.teams, ['KL', 'PB'])
    c.send({ type: 'ready', id: recording.id })
    const replay = await c.match('round')
    await delay(Math.max(0, replay.starts - Date.now() + 50))
    c.send({ type: 'answer', id: recording.id, round: 0, choice: 2 })
    assert.deepEqual((await c.match('reveal')).solution?.choices, [2, 3])
    c.send({ type: 'leave', id: recording.id })
    await c.match('aborted')
    await waitForGameTotal(one, a.cookie, 1)
    const sql = readFileSync('deploy/void-match.sql', 'utf8')
      .replace(":'match_id'", '$1')
      .replace(":'reason'", '$2')
    assert.equal((await db.query(sql, [id, 'Test removal'])).rowCount, 2)
    assert.equal((await db.query('select * from championship.results where ranked')).rowCount, 0)
  } finally {
    clients.forEach((c) => c.close())
    await stop()
  }
})

test('Separate live pools, fallback picks, recordings and five-question accuracy', async () => {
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
    a.send({ type: 'join', quiz: 'maths', team: 'GA', lang: 'en', mode: 'live' })
    await a.wait('queue')
    b.send({ type: 'join', quiz: 'gk', team: 'KA', lang: 'en', mode: 'live' })
    await b.wait('queue')
    await delay(600)
    const waiting = await db.query(
      'select quiz from championship.guests where queued_at is not null order by quiz',
    )
    assert.deepEqual(
      waiting.rows.map((r) => r.quiz),
      ['gk', 'maths'],
    )
    c.send({ type: 'join', quiz: 'maths', team: 'MP', lang: 'en', mode: 'live' })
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
    assert.equal((await c.match('done')).reason, 'ranked')
    for (const quiz of ['maths', 'gk', 'mixed']) {
      const board: Board = await (await fetch(base + '/api/rankings?quiz=' + quiz)).json()
      assert.equal(board.quiz, quiz)
      assert.equal(board.rows.length, quiz === 'maths' ? 2 : 0)
      if (quiz === 'maths')
        assert.deepEqual(
          board.rows.map((r) => r.accuracy.maths),
          [100, 0],
        )
    }
    b.send({ type: 'join', quiz: 'gk', team: 'KA', lang: 'en', mode: 'live' })
    await b.wait('queue')
    await db.query('update championship.guests set queued_at=queued_at-9000 where queued_at is not null')
    b.send({ type: 'join', quiz: 'gk', mode: 'recorded', team: 'KA', lang: 'en' })
    assert.equal(await b.wait('error'), 'noRecording')
    b.send({ type: 'cancel' })
    await b.wait('home')
    b.send({ type: 'join', quiz: 'maths', team: 'KA', lang: 'en', mode: 'live' })
    await b.wait('queue')
    await db.query('update championship.guests set queued_at=queued_at-9000 where queued_at is not null')
    b.send({ type: 'join', quiz: 'maths', team: 'KA', lang: 'en', mode: 'recorded' })
    assert.equal((await b.match('paired')).quiz, 'maths')
  } finally {
    clients.forEach((c) => c.close())
    await stop()
  }
})

test('Solo starts immediately, leaves the team open, stays unranked and never displaces a live match', async () => {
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
    const join = { type: 'join', quiz: 'gk', team: 'MH', lang: 'en', mode: 'live' } as const
    const bot = { ...join, mode: 'bot' } as const
    // Historical live results count once even if unranked. Aborts don't count.
    await db.query(`insert into championship.matches(id,state,deck,finished_at) values
        (gen_random_uuid(), '{"phase":"done","mode":"live","reason":"daily"}','[]',now()-interval '3 weeks'),
        (gen_random_uuid(), '{"phase":"aborted","mode":"live"}','[]',now())`)
    a.send(bot)
    const game = await a.match('paired')
    assert.equal(game.mode, 'bot')
    assert.equal(game.quiz, 'gk')
    assert.equal(game.teams[0], 'MH')
    assert.notEqual(game.teams[0], game.teams[1])
    assert.deepEqual(
      (await db.query('select team,season,switched_week,queued_at from championship.guests')).rows,
      [{ team: null, season: null, switched_week: null, queued_at: null }],
    )
    a.send({ type: 'ready', id: game.id })
    for (let round = 0; round < 5; round++) {
      const v = await a.match('round')
      assert.equal(v.category, 'gk')
      assert(!('botPick' in v))
      await delay(Math.max(0, v.starts - Date.now() + 150))
      a.send({ type: 'answer', round, id: v.id, choice: 0 })
      const reveal = await a.match('reveal')
      assert.ok(reveal.due - v.starts < 3500)
      assert.equal(reveal.solution?.choices.length, 2)
      assert.notEqual(reveal.solution?.choices[1], null)
    }
    assert.equal((await a.match('done')).reason, 'bot')
    const rows = await db.query('select quiz,ranked,opponent from championship.results')
    assert.deepEqual(rows.rows, [{ quiz: 'gk', ranked: false, opponent: null }])
    assert.equal((await db.query('select id from championship.guests')).rowCount, 1)
    a.send({ ...join, team: 'MP' })
    await a.wait('queue')
    b.send({ ...join, team: 'TN' })
    const live = await a.match('paired')
    a.send({ ...bot, team: 'MP' })
    assert.equal((await a.match('paired')).id, live.id)
    assert.equal(live.mode, 'live')
    assert.equal(
      (await db.query('select id from championship.matches where next_at is not null')).rowCount,
      1,
    )
    // The other replica sees the historical game and the finished solo game,
    // excluding the live match that has just started.
    await waitForGameTotal(two, b.cookie, 2)
    assert.equal((await (await ping(two, b.cookie)).json()).online, 1)
  } finally {
    clients.forEach((c) => c.close())
    await stop()
  }
})

test('Overall pools ranked results by team and week and counts repeat players once across quizzes', async () => {
  const {
    db,
    ports: [port],
    stop,
  } = await fixture()
  const { season, previous } = calendar(Date.now())
  const boards = async (query: string): Promise<Board> => {
    const r = await fetch('http://127.0.0.1:' + port + '/api/rankings?quiz=' + query)
    assert.equal(r.status, 200)
    return r.json()
  }
  try {
    const players = Array.from({ length: 5 }, () => randomUUID())
    const opponents = Array.from({ length: 4 }, () => randomUUID())
    // Ten matches across four queues. One profile plays in every category.
    const quizzes = ['maths', 'sprint', 'gk', 'mixed', 'gk', 'mixed', 'maths', 'gk', 'sprint', 'maths']
    for (const [i, quiz] of [...quizzes, 'maths', 'mixed'].entries()) {
      const match = randomUUID()
      const week = i === 11 ? previous : season
      const a = players[i < 4 ? 0 : (i - 3) % 5]
      const b = opponents[i % 4]
      const result = i < 6 ? 2 : i === 6 ? 1 : 0
      const attempts = quiz === 'sprint' ? 12 : 5
      const correct =
        quiz === 'sprint' ? [8, 0, 0] : quiz === 'maths' ? [3, 0, 0] : quiz === 'gk' ? [0, 3, 0] : [1, 1, 1]
      await db.query(
        "insert into championship.matches(id,state,deck,finished_at) values ($1,'{}','[]',now())",
        [match],
      )
      await db.query(
        `insert into championship.results(match_id,player,opponent,team,season,day,ranked,quiz,outcome,maths,gk,logic,attempts,speed_bonus)
         values ($1,$2,$3,'KA',$4,$4,$5,$6,$7,$8,$9,$10,$11,15),
                ($1,$3,$2,'MP',$4,$4,$5,$6,2-$7,$8,$9,$10,$11,5)`,
        [match, a, b, week, i !== 10, quiz, result, ...correct, attempts],
      )
    }
    const all = await boards('overall')
    assert.equal(all.quiz, 'overall')
    assert.equal(all.season, season)
    assert.equal(all.rows.length, 2)
    const ka = all.rows.find((r) => r.team === 'KA')!
    const mp = all.rows.find((r) => r.team === 'MP')!
    assert.deepEqual(
      [ka.players, ka.played, ka.wins, ka.draws, ka.losses, ka.qualified],
      [5, 10, 6, 1, 3, true],
    )
    assert.deepEqual([mp.players, mp.played, mp.qualified], [4, 10, false])
    assert.equal(ka.score, 55)
    assert.equal(ka.totalPoints, 4150)
    assert.equal(mp.totalPoints, 4050)
    assert.deepEqual(ka.accuracy, { maths: 63, gk: 58, logic: 100 })
    const prior = await boards('overall&season=previous')
    assert.equal(prior.season, previous)
    assert.deepEqual(
      prior.rows.map((r) => r.played),
      [1, 1],
    )
    assert.equal(prior.rows.find((r) => r.team === 'KA')?.totalPoints, 315)
    const categories = await Promise.all(['maths', 'sprint', 'gk', 'mixed'].map(boards))
    const kaByQuiz = categories.map((b) => b.rows.find((r) => r.team === 'KA')!)
    assert.deepEqual(
      kaByQuiz.map((r) => r.played),
      [3, 2, 3, 2],
    )
    assert.equal(
      kaByQuiz.reduce((n, r) => n + r.totalPoints, 0),
      ka.totalPoints,
    )
    assert.ok(kaByQuiz.every((r) => !r.qualified))
  } finally {
    await stop()
  }
})

test('Sprint shares a deck across servers, counts attempts and preserves the former state’s results', async () => {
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
    const join = { type: 'join', quiz: 'sprint', team: 'KA', mode: 'live', lang: 'en' } as const
    a.send(join)
    const waiting = await a.wait('queue')
    assert(typeof waiting !== 'string')
    const change = { type: 'switchTeam', team: 'MP', from: 'KA', season: waiting.season } as const
    assert.equal((await action(change)).error, 'locked')
    b.send({ ...join, team: 'DL' })
    const { id } = await a.match('paired')
    await b.match('paired')
    a.send({ type: 'ready', id })
    b.send({ type: 'ready', id })
    const left = await a.match('round'),
      right = await b.match('round')
    assert.equal(left.duration, 60000)
    assert.equal(left.due, right.due)
    assert.deepEqual(left.question, right.question)
    assert.equal((await action(change)).error, 'locked')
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
        'select team,attempts,maths,speed_bonus from championship.results where match_id=$1 order by team',
        [id],
      )
    ).rows
    assert.deepEqual(rows, [
      { team: 'DL', attempts: 1, maths: 0, speed_bonus: 0 },
      { team: 'KA', attempts: 12, maths: 12, speed_bonus: 120 },
    ])
    await action({ type: 'cancel' })
    const [x, y] = await Promise.all([action(change), action(change)])
    assert.equal([x, y].filter((m) => m.error === 'locked').length, 1)
    const home = (x.view || y.view)!
    assert(home.phase === 'home' && home.team === 'MP' && home.canSwitch === false)
    assert.equal((await action({ ...change, from: 'MP', team: 'UP' })).error, 'locked')
    assert.equal((await action({ ...join, quiz: 'gk' })).error, 'locked')
    const board = (await (await fetch(base + '/api/rankings?quiz=sprint')).json()) as Board
    assert.deepEqual(
      board.rows.map((r) => [r.team, r.wins, r.accuracy.maths]),
      [
        ['KA', 1, 100],
        ['DL', 0, 0],
      ],
    )
    assert.equal((await (await fetch(base + '/api/rankings?quiz=maths')).json()).rows.length, 0)
    // A new week allows a fresh starting state and one additional confirmed switch.
    await db.query("update championship.guests set switched_week=season-7,season=season-7 where team='MP'")
    assert.equal((await action({ ...join, team: 'AP', quiz: 'mixed' })).view?.phase, 'queue')
    await action({ type: 'cancel' })
    const next = (await action({ ...change, from: 'AP', team: 'UP' })).view
    assert(next?.phase === 'home' && next.team === 'UP' && !next.canSwitch)
  } finally {
    a.close()
    b.close()
    await stop()
  }
})

function openClient(port: number, cookie: string) {
  const base = 'http://127.0.0.1:' + port + '/api/'
  const headers = { cookie, origin }
  const request = (team: string) => fetch(base + 'open?team=' + team, { method: 'POST', headers })
  async function openings(team: string) {
    const response = await request(team)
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

test('Open matches count only eligible people, oldest quiz first, and never register a viewer', async () => {
  const {
    db,
    ports: [one, two],
    stop,
  } = await fixture()
  try {
    const visitor = openClient(one, await login(one))
    assert.equal((await openClient(two, '').request('KA')).status, 403)
    assert.equal((await visitor.request('invalid')).status, 400)
    const { season } = calendar(Date.now())
    const t = Date.now()
    const add = async (
      team: string,
      quiz: string,
      wait: number,
      rating = 0.5,
      age = 0,
      cooldown = 0,
      week = season,
    ) => {
      const id = randomUUID()
      await db.query(
        `insert into championship.guests(id,team,quiz,season,queued_at,rating,seen_at,cooldown)
        values ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [id, team, quiz, week, t - wait, rating, t - age, cooldown],
      )
      return id
    }
    const oldest = await add('KA', 'sprint', 9000, 0.95)
    await add('KA', 'sprint', 7000)
    await add('DL', 'mixed', 8000)
    await add('DL', 'gk', 0, 0.95)
    await add('DL', 'maths', 38000, 0.5, 26000)
    await add('DL', 'maths', 15000, 0.5, 0, t + 60000)
    await add('DL', 'maths', 25000, 0.5, 0, 0, '2000-01-01')
    const sprint = { quiz: 'sprint', waiting: 2 },
      mixed = { quiz: 'mixed', waiting: 1 }
    assert.deepEqual(await Promise.all(['PB', 'KA', 'DL'].map((team) => visitor.openings(team))), [
      [sprint, mixed],
      [mixed],
      [sprint],
    ])
    assert.equal((await db.query('select id from championship.guests')).rowCount, 7)
    const claim = { type: 'joinOpen', lang: 'en', team: 'PB', quiz: 'sprint' } as const
    const first = await visitor.act(claim)
    assert.ok(first.view?.phase === 'paired')
    const match = first.view.id
    assert.equal(
      (await db.query('select match_id from championship.guests where id=$1', [oldest])).rows[0].match_id,
      match,
    )
    assert.deepEqual(await visitor.openings('PB'), [])
    const duplicate = await visitor.act({ ...claim, quiz: 'mixed' })
    assert.ok(duplicate.view?.phase === 'paired' && duplicate.view.id === match)
    assert.equal((await db.query('select id from championship.matches')).rowCount, 1)
    const empty = openClient(two, await login(two))
    assert.equal((await empty.act({ ...claim, team: 'KA' })).error, 'filled')
    const home = (await empty.act({ type: 'sync' })).view
    assert.ok(home?.phase === 'home' && home.team === null)
    assert.equal((await db.query('select id from championship.guests')).rowCount, 8)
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
    const search = { type: 'join', mode: 'live', lang: 'en', team: 'KA', quiz: 'maths' } as const
    const claim = { type: 'joinOpen', lang: 'en', team: 'KA', quiz: 'sprint' } as const
    for (const player of [a, b]) assert.equal((await player.act(search)).view?.phase, 'queue')
    await target.act({ ...search, team: 'PB', quiz: 'sprint' })
    const fresh = (await a.act({ type: 'sync' })).view
    assert.ok(fresh?.phase === 'queue')
    assert.equal((await a.act({ ...claim, from: { quiz: 'maths', since: fresh.since! } })).error, 'filled')
    await db.query("update championship.guests set queued_at=queued_at-7000 where team='KA'")
    const from = await Promise.all(
      [a, b].map(async (c) => {
        const v = (await c.act({ type: 'sync' })).view
        assert.ok(v?.phase === 'queue' && v.since)
        return { quiz: 'maths' as const, since: v.since }
      }),
    )
    assert.deepEqual(await target.openings('PB'), [{ quiz: 'maths', waiting: 2 }])
    assert.deepEqual(await target.openings('KA'), [])
    assert.deepEqual(await a.openings('KA'), [{ quiz: 'sprint', waiting: 1 }])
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
        lost.view.quiz === 'maths' &&
        lost.view.since === from[loser].since &&
        lost.view.canSwitch,
    )
    assert.equal((await db.query('select id from championship.matches')).rowCount, 1)
    assert.equal(
      (await db.query('select id from championship.guests where queued_at is not null')).rowCount,
      1,
    )
    const left = clients[loser]
    const repeat = { ...claim, from: from[loser] }
    await left.act({ type: 'cancel' })
    await other.act({ ...search, team: 'MH', quiz: 'sprint' })
    assert.equal((await left.act(repeat)).view?.phase, 'home')
    await other.act({ type: 'cancel' })
    assert.deepEqual(await left.openings('KA'), [])
    await left.act(search)
    const actual = (await other.act({ ...search, team: 'MH' })).view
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
    const search = { type: 'join', mode: 'live', quiz: 'sprint', team: 'KA', lang: 'hi' } as const
    const other = openClient(two, await login(two))
    for (const player of [a, b]) {
      player.send(search)
      await player.wait('queue')
    }
    await other.act(search)
    assert.equal((await other.act({ type: 'cancel' })).view?.phase, 'home')
    assert.deepEqual(await other.openings('KA'), [])

    const late = openClient(one, await login(one))
    assert.deepEqual(await late.openings('PB'), [{ quiz: 'sprint', waiting: 2 }])
    // This browser left immediately after joining. The initial join is its
    // only activity until the socket reconnects below.
    await openClient(one, cookie).act({ ...search, quiz: 'maths' })
    await db.query("update championship.guests set queued_at=$1,seen_at=$1 where quiz='maths'", [
      Date.now() - 16000,
    ])
    // Both replicas may sweep at once. A new join must respect the cutoff
    // even if the worker hasn't assigned the two bots yet.
    await db.query(
      "update championship.guests set queued_at=$1 where queued_at is not null and quiz='sprint'",
      [Date.now() - 15_100],
    )
    assert.equal((await late.act({ ...search, team: 'PB' })).view?.phase, 'queue')
    assert.deepEqual(await late.openings('PB'), [])
    const matches = await Promise.all([a.match('paired'), b.match('paired')])
    assert.notEqual(matches[0].id, matches[1].id)
    for (const [i, match] of matches.entries()) {
      assert.equal(match.mode, 'bot')
      assert.equal(match.quiz, 'sprint')
      assert.equal(match.lang, 'hi')
      assert.equal(match.teams[0], 'KA')
      assert.notEqual(match.teams[1], 'KA')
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
