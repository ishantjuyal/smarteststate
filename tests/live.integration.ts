import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { fixture, login, connect } from './fixture.js'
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

test('Bot requires consent after 15s, never displaces a live match, and contributes no ranked results', async () => {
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
    a.send(join)
    await a.wait('queue')
    a.send(bot)
    assert.equal(await a.wait('error'), 'early')
    await db.query('update championship.guests set queued_at=queued_at-16000 where queued_at is not null')
    a.send({ type: 'sync' })
    await a.wait('queue')
    a.send({ ...bot, quiz: 'maths' })
    assert.equal(await a.wait('error'), 'early')
    a.send(bot)
    const game = await a.match('paired')
    assert.equal(game.mode, 'bot')
    assert.equal(game.quiz, 'gk')
    assert.equal(game.teams[0], 'MH')
    assert.notEqual(game.teams[0], game.teams[1])
    assert.equal(
      (await db.query('select id from championship.guests where queued_at is not null')).rowCount,
      0,
    )
    a.send({ type: 'ready', id: game.id })
    for (let round = 0; round < 5; round++) {
      const v = await a.match('round')
      assert.equal(v.category, 'gk')
      assert(!('botPick' in v))
      // Fast-forward the bot's private delay in the disposable test only.
      await db.query(
        "update championship.matches set state=jsonb_set(state,'{botPick,ms}','100') where id=$1",
        [v.id],
      )
      await delay(Math.max(0, v.starts - Date.now() + 150))
      a.send({ type: 'answer', round, id: v.id, choice: 0 })
      const reveal = await a.match('reveal')
      assert.equal(reveal.solution?.choices.length, 2)
      assert.notEqual(reveal.solution?.choices[1], null)
    }
    assert.equal((await a.match('done')).reason, 'bot')
    const rows = await db.query('select quiz,ranked,opponent from championship.results')
    assert.deepEqual(rows.rows, [{ quiz: 'gk', ranked: false, opponent: null }])
    assert.equal((await db.query('select id from championship.guests')).rowCount, 1)
    a.send(join)
    await a.wait('queue')
    await db.query('update championship.guests set queued_at=queued_at-16000 where queued_at is not null')
    b.send({ ...join, team: 'TN' })
    const live = await a.match('paired')
    a.send(bot)
    assert.equal((await a.match('paired')).id, live.id)
    assert.equal(live.mode, 'live')
    assert.equal(
      (await db.query('select id from championship.matches where next_at is not null')).rowCount,
      1,
    )
  } finally {
    clients.forEach((c) => c.close())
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
