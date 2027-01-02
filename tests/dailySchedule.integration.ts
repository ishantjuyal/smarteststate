import assert from 'node:assert/strict'
import test from 'node:test'
import { calendar } from '../server/src/engine.js'
import { bollywood } from '../server/src/bollywood.js'
import {
  approvedDaily,
  completeEditions,
  dailyDeck,
  factCard,
  initialFilms,
  releasedFilms,
  type Card,
} from '../server/src/questions.js'
import { prepareEditions } from '../server/src/dailySchedule.js'
import { fixture, login, origin } from './fixture.js'

test('Two schedulers reserve up to two weeks ahead, recover missed days and only release closed editions', async () => {
  const { db, ports, stop } = await fixture(origin, '', { DAILY_JOB: 'on' }, [19671, 19672])
  try {
    const { day } = calendar(Date.now())
    const date = (offset: number) => calendar(Date.parse(day + 'T00:00:00+05:30') + offset * 86400000).day
    const schedule = async () =>
      (
        await db.query<{ day: string; deck: Card[] }>(
          'select day::text,deck from championship.daily_editions order by day',
        )
      ).rows
    async function prepare(offset: number) {
      const client = await db.connect()
      try {
        await client.query('begin')
        const result = await prepareEditions(client, date(offset))
        await client.query('commit')
        return result
      } catch (error) {
        await client.query('rollback')
        throw error
      } finally {
        client.release()
      }
    }
    const first = await schedule()
    const supply = completeEditions(approvedDaily)
    assert.deepEqual(
      first.map((r) => r.day),
      Array.from({ length: Math.min(15, supply) }, (_, i) => date(i)),
    )
    assert.equal((await db.query('select 1 from championship.matches')).rowCount, 0)
    const initial = await prepare(0)
    assert.equal(initial.closed.size, 0)
    assert.equal(initial.spareDays, supply - first.length)
    assert.equal(initial.remainingDays, supply - 1)
    assert.deepEqual(initial.dates, [])
    assert.deepEqual(await schedule(), first)
    const results = await Promise.all([prepare(1), prepare(1)])
    assert.equal(results.flatMap((r) => r.dates).length, supply > 15 ? 1 : 0)
    for (const result of results) {
      const released = first[0].deck.map((c) => c.id)
      assert.deepEqual(result.closed, new Set(released))
      assert.equal(releasedFilms(result.closed).length, initialFilms.length + 10)
    }
    const next = await schedule()
    assert.deepEqual(next.slice(0, first.length), first)
    const later = await prepare(6)
    const all = await schedule()
    assert.equal(later.closed.size, 60)
    const cards = all.flatMap((r) => r.deck)
    assert.equal(new Set(cards.map((c) => c.id)).size, cards.length)
    assert.equal(new Set(cards.map((c) => c.en.stem)).size, cards.length)
    assert.ok(cards.every((c) => approvedDaily.some((q) => q.id === c.id)))
    const cookie = await login(ports[0])
    async function start(requestDay: string) {
      const response = await fetch('http://127.0.0.1:' + ports[1] + '/api/daily', {
        method: 'POST',
        headers: { cookie, origin },
        body: JSON.stringify({ type: 'start', day: requestDay }),
      })
      assert.ok(response.ok)
      return (await response.json()).daily
    }
    assert.equal((await start(date(1))).question, undefined)
    assert.equal((await start(day)).question.stem, first[0].deck[0].en.stem)
  } finally {
    await stop()
  }
})

test('A server restart makes yesterday’s questions playable in live and bot games and protects a saved legacy edition', async () => {
  const { day } = calendar(Date.now())
  const yesterday = dailyDeck(new Set())!
  const today = bollywood.slice(0, 10).map(factCard)
  const {
    db,
    ports: [one, two],
    stop,
  } = await fixture(origin, '', { DAILY_JOB: 'on' }, [19671, 19672], async (pool) => {
    await pool.query(
      'insert into championship.daily_editions (day,deck) values ($1::date - 1, $2), ($1, $3)',
      [day, JSON.stringify(yesterday), JSON.stringify(today)],
    )
  })
  try {
    const previous = new Set(yesterday.map((c) => c.id))
    const withheld = new Set(today.map((c) => c.id))
    async function join(port: number, mode: 'live' | 'bot', recent: string[]) {
      const cookie = await login(port)
      await db.query('update championship.guests set recent=$2 where id=$1', [
        cookie.split('=')[1].split('.')[0],
        recent,
      ])
      const response = await fetch('http://127.0.0.1:' + port + '/api/action', {
        method: 'POST',
        headers: { cookie, origin },
        body: JSON.stringify({ type: 'join', quiz: 'bollywood', mode, lang: 'en' }),
      })
      assert.ok(response.ok)
      return (await response.json()).view
    }
    async function checkBothModes(history: string[], expected: Set<string>) {
      const bot = await join(one, 'bot', history)
      assert.equal((await join(one, 'live', history)).phase, 'queue')
      const live = await join(two, 'live', history)
      for (const match of [bot, live]) {
        assert.equal(match.phase, 'paired')
        const { rows } = await db.query<{ deck: Card[] }>(
          'select deck from championship.matches where id=$1',
          [match.id],
        )
        assert.equal(rows[0].deck.length, 5)
        assert.ok(rows[0].deck.every((c) => expected.has(c.id)))
      }
    }
    const seen = initialFilms.map((q) => q.id)
    await checkBothModes(seen, previous)
    // Both players have seen the original bank and the closed edition. Only
    // the 140 immediately released questions should be dealt to either mode.
    const original = new Set(bollywood.map((q) => q.id))
    const immediate = new Set(seen.filter((id) => !original.has(id)))
    await checkBothModes([...original, ...previous], immediate)
    const legacy = await join(two, 'bot', [...seen.filter((id) => !withheld.has(id)), ...previous])
    const result = await db.query<{ deck: Card[] }>('select deck from championship.matches where id=$1', [
      legacy.id,
    ])
    assert.ok(result.rows[0].deck.every((c) => !withheld.has(c.id)))
    assert.deepEqual(
      (await db.query('select deck from championship.daily_editions where day=$1', [day])).rows[0].deck,
      today,
    )
  } finally {
    await stop()
  }
})

test('Exhausted inventory never recycles a question or spends a player’s attempt', async () => {
  const { day } = calendar(Date.now())
  const days = completeEditions(approvedDaily)
  const start = calendar(Date.now() - days * 86400000).day
  const {
    db,
    ports: [port],
    stop,
  } = await fixture(origin, '', { DAILY_JOB: 'on' }, [19671], async (pool) => {
    const client = await pool.connect()
    try {
      await client.query('begin')
      const result = await prepareEditions(client, start, days - 1)
      assert.equal(result.dates.length, days)
      assert.equal(result.spareDays, 0)
      await client.query('commit')
    } finally {
      client.release()
    }
  })
  try {
    const cookie = await login(port)
    for (const body of [{ type: 'status' }, { type: 'start', day }]) {
      const response = await fetch('http://127.0.0.1:' + port + '/api/daily', {
        method: 'POST',
        headers: { cookie, origin },
        body: JSON.stringify(body),
      })
      assert.ok(response.ok)
      const { daily } = await response.json()
      assert.equal(daily.phase, 'new')
      assert.equal(daily.unavailable, true)
      assert.equal(daily.question, undefined)
      assert.equal(daily.started, undefined)
    }
    assert.equal((await db.query('select day from championship.daily_editions')).rowCount, days)
    assert.equal((await db.query('select id from championship.matches')).rowCount, 0)
  } finally {
    await stop()
  }
})
