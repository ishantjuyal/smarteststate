import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { dailyBoard } from '../server/src/dailyBoard.js'
import { calendar } from '../server/src/engine.js'
import { dailyCount } from '../shared/daily.js'
import { fixture, origin } from './fixture.js'

test('Daily ranks include one timed result per member, ordered by score then answer time', async () => {
  const { db, stop } = await fixture(origin, '', {}, [19641, 19642])
  const client = await db.connect()
  try {
    const { day, season } = calendar(Date.now())
    const yesterday = calendar(Date.now() - 86400000).day
    await client.query('insert into championship.daily_editions(day,deck) values ($1,$3),($2,$3)', [
      day,
      yesterday,
      JSON.stringify(Array(dailyCount).fill({})),
    ])
    async function guest() {
      const player = randomUUID()
      await client.query('insert into championship.guests(id,seen_at) values ($1,0)', [player])
      return player
    }
    async function register(name: string, player = randomUUID()) {
      await client.query('insert into championship.guests(id,seen_at) values ($1,0) on conflict do nothing', [
        player,
      ])
      await client.query(
        `insert into championship.accounts(player,password_hash,recovery_hash,display_name)
         values ($1,'legacy','legacy',$2)`,
        [player, name],
      )
      return player
    }
    async function attempt(player: string, score: number | null, answerMs?: number, date = day) {
      const id = randomUUID()
      const done = score !== null
      await client.query(
        `insert into championship.matches(id,daily_player,daily_day,state,deck,finished_at)
         values ($1,$2,$3,$4,'[]',case when $5 then now() end)`,
        [id, player, date, { mode: 'daily', phase: done ? 'done' : 'playing', answerMs }, done],
      )
      if (done)
        await client.query(
          `insert into championship.results(match_id,player,season,day,ranked,outcome,maths,gk,logic,quiz,attempts)
           values ($1,$2,$3,$4,false,0,0,$5,0,'bollywood',10)`,
          [id, player, season, date, score],
        )
      return id
    }

    const viewer = await guest()
    await attempt(viewer, 10, 1000)
    await attempt(viewer, 10, 1000, yesterday)
    await attempt(await register('Untimed'), 10)
    const voided = await attempt(await register('Voided'), 10, 10)
    await client.query("update championship.matches set void_reason='review' where id=$1", [voided])
    assert.deepEqual(await dailyBoard(client, day, viewer, true), { day, total: 0, rows: [] })

    const slow = await register('Slow')
    const fast = await register('Mira')
    const google = await register('Mira')
    await client.query(
      `update championship.accounts set password_hash=null,recovery_hash=null,
       google_sub='subject',email='hidden@example.org',google_name='Private',linked_at=now() where player=$1`,
      [google],
    )
    await attempt(slow, 10, 41001)
    await attempt(fast, 10, 41000)
    await attempt(google, 10, 41000)
    await attempt(await register('Quick'), 9, 5000)
    assert.deepEqual(await dailyBoard(client, day, google, true), {
      day,
      total: 4,
      rank: 1,
      rows: [
        { rank: 1, name: 'Mira', score: 10, answerMs: 41000 },
        { rank: 1, name: 'Mira', score: 10, answerMs: 41000, mine: true },
        { rank: 3, name: 'Slow', score: 10, answerMs: 41001 },
        { rank: 4, name: 'Quick', score: 9, answerMs: 5000 },
      ],
    })
    assert.deepEqual(await dailyBoard(client, day, slow, false), { day, total: 4, rank: 3, rows: [] })
    assert.deepEqual(await dailyBoard(client, day, viewer, false), { day, total: 4, rows: [] })
    await register('Saved', viewer)
    assert.equal((await dailyBoard(client, day, viewer, true)).rank, 1)
    assert.deepEqual(await dailyBoard(client, yesterday, viewer, true), {
      day: yesterday,
      total: 0,
      rows: [],
    })
    await client.query('delete from championship.guests where id=$1', [viewer])
    assert.equal((await dailyBoard(client, day, slow, false)).rank, 3)

    // An account's own unfinished attempt beats an imported perfect game.
    // With no native attempt, the earliest import wins even if a later one scored more.
    const pending = await register('Pending')
    await attempt(pending, null, 5000)
    const member = await register('Member')
    await client.query('update championship.accounts set eligible_from_day=$2 where player=$1', [
      member,
      yesterday,
    ])
    const earlier = await guest()
    const later = await guest()
    const ignored = await guest()
    for (const date of [yesterday, day]) {
      await attempt(earlier, 8, 40000, date)
      await attempt(later, 10, 12000, date)
      await attempt(ignored, 10, 11000, date)
    }
    await client.query(
      `insert into championship.guest_imports(player,source,imported_at)
       values ($1,$2,$6::timestamptz), ($1,$3,$6::timestamptz + interval '1 second'), ($4,$5,$6::timestamptz)`,
      [member, earlier, later, pending, ignored, day + 'T00:00:00+05:30'],
    )
    const imported = await dailyBoard(client, day, member, true)
    assert.equal(imported.total, 5)
    assert.deepEqual(imported.rows.at(-1), { rank: 5, name: 'Member', score: 8, answerMs: 40000, mine: true })
    assert.equal((await dailyBoard(client, yesterday, member, true)).total, 0)

    // Exact ties don't expand the public cutoff or obscure the caller's row.
    await client.query(
      `with people as (
         insert into championship.guests(id,seen_at) select gen_random_uuid(),0 from generate_series(1,101) returning id
       ), members as (
         insert into championship.accounts(player,password_hash,recovery_hash)
         select id,'legacy','legacy' from people returning player
       ), games as (
         insert into championship.matches(id,daily_player,daily_day,state,deck,finished_at)
         select player,player,$1,'{"mode":"daily","phase":"done","answerMs":30000}','[]',now() from members returning id
       )
       insert into championship.results(match_id,player,season,day,ranked,quiz,outcome,maths,gk,logic,attempts)
       select id,id,$2,$1,false,'bollywood',0,0,10,0,10 from games`,
      [day, season],
    )
    const large = await dailyBoard(client, day, member, true)
    assert.equal(large.rows.length, 101)
    assert.equal(large.rank, 106)
    assert.equal(large.rows.at(-1)?.mine, true)
    assert.equal((await dailyBoard(client, day, pending, true)).rows.length, 100)
  } finally {
    client.release()
    await stop()
  }
})
