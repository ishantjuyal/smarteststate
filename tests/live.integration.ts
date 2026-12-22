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
