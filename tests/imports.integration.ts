import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import type { Pool, PoolClient } from 'pg'
import { calendar, createGame } from '../server/src/engine.js'
import { importGuest, importSummary } from '../server/src/imports.js'
import { profiles, record } from '../server/src/rankings.js'
import { facts } from '../server/src/india.js'
import { factCard } from '../server/src/questions.js'
import { dailyCount, type DailyView } from '../shared/daily.js'
import { rankingScopes, quizzes, type Board } from '../shared/game.js'
import { fixture, login, origin } from './fixture.js'

const { day, season, previous } = calendar(Date.now())
const start = () => fixture(origin, '', { MEMBERS_BOARD_FROM: season }, [19474, 19475])
const guestId = (cookie: string) => cookie.split('=')[1].split('.')[0]
const api = (port: number, path: string, cookie: string, body?: unknown) =>
  fetch(`http://127.0.0.1:${port}/api/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { origin, cookie, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

async function member(port: number, username: string) {
  const guest = await login(port)
  const res = await api(port, 'account', guest, { type: 'register', username, password: randomUUID() })
  assert.equal(res.status, 200)
  return { id: guestId(guest), cookie: res.headers.get('set-cookie')!.split(';')[0] }
}

async function bring(db: PoolClient, player: string, source: string) {
  await db.query('begin')
  try {
    await db.query('select id from championship.guests where id in ($1,$2) order by id for update', [
      player,
      source,
    ])
    await importGuest(db, player, source)
    await db.query('commit')
  } catch (error) {
    await db.query('rollback')
    throw error
  }
}

async function matches(
  db: Pool | PoolClient,
  player: string,
  count: number,
  opponent?: string,
  week = season,
  quiz = 'gk',
) {
  await db.query(
    `with games as (
       insert into championship.matches(id,state,deck,finished_at)
       select gen_random_uuid(),'{"mode":"live","phase":"done","reason":"ranked"}','[]',now()
       from generate_series(1,$2::int) returning id
     )
     insert into championship.results(match_id,player,opponent,season,day,ranked,quiz,outcome,maths,gk,logic,earned_points)
     select id,$1,$3,$4,$5,true,$6,2,0,5,0,30 from games`,
    [player, count, opponent, week, day, quiz],
  )
}

test('Member eligibility is applied before ranking, including duplicate names and the private row', async () => {
  const {
    db,
    ports: [one, two],
    stop,
  } = await start()
  try {
    const a = await member(one, 'MiraOne')
    const b = await member(two, 'MiraTwo')
    const guest = await login(one)
    const id = guestId(guest)
    const source = guestId(await login(two))
    const future = guestId(await login(one))
    // Grandfather a legacy member and let a Google member choose the same name.
    await db.query(
      `update championship.accounts set display_name='Mira',eligible_from_week=null where player=$1`,
      [a.id],
    )
    await db.query(
      `update championship.accounts set display_name='Mira',eligible_from_week=$2,
      password_hash=null,recovery_hash=null,google_sub='subject',email='private@example.com',linked_at=now()
      where player=$1`,
      [b.id, season],
    )
    await db.query(
      `insert into championship.accounts(player,password_hash,recovery_hash,eligible_from_week)
      values ($1,'legacy','legacy',$2::date+7)`,
      [future, season],
    )
    await db.query('insert into championship.guest_imports(player,source) values($1,$2)', [a.id, source])
    for (const quiz of quizzes) {
      for (const player of [id, source, future]) await matches(db, player, 2, undefined, season, quiz)
      for (const player of [a.id, b.id]) await matches(db, player, 1, undefined, season, quiz)
    }
    for (const quiz of rankingScopes) {
      const board: Board = await (await api(two, 'rankings?quiz=' + quiz, b.cookie)).json()
      assert.equal(board.membersOnly, true)
      assert.deepEqual(
        board.rows.map((r) => [r.rank, r.name]),
        [
          [1, 'Mira'],
          [2, 'Mira'],
        ],
      )
      assert.equal(board.me?.rank, 2)
      assert.doesNotMatch(JSON.stringify(board), /MiraOne|MiraTwo|username|account|imported|subject|private@/)
    }
    assert.equal((await (await api(one, 'rankings', guest)).json()).me, undefined)
    await matches(db, id, 1, undefined, previous)
    const older: Board = await (await api(one, 'rankings?season=previous', guest)).json()
    assert.ok(!older.membersOnly)
    assert.equal(older.me?.rank, 1)
    // Both filters advance at the end of the current week, even when the older
    // standings predate the members-only rollout.
    const monday = Date.parse(season + 'T00:00:00+05:30') + 7 * 86_400_000
    const current: Board = await (await api(two, 'rankings', guest)).json()
    for (const result of [current, older]) {
      assert.ok(result.nextSeasonInMs && result.nextSeasonInMs <= 7 * 86_400_000)
      assert.ok(Math.abs(Date.now() + result.nextSeasonInMs - monday) < 10_000)
    }
    // Even the viewer below the public cutoff can see their own position.
    await db.query(
      `with people as (
      insert into championship.guests(id,seen_at) select gen_random_uuid(),0 from generate_series(1,100) returning id
    ), members as (
      insert into championship.accounts(player,password_hash,recovery_hash)
      select id,'legacy','legacy' from people returning player
    ), games as (
      insert into championship.matches(id,state,deck,finished_at)
      select player,'{"phase":"done"}','[]',now() from members returning id
    )
    insert into championship.results(match_id,player,season,day,ranked,quiz,outcome,maths,gk,logic,earned_points)
    select id,id,$1,$2,true,'gk',2,0,5,0,30 from games`,
      [season, day],
    )
    // Earlier player_number wins a tie. Move one member just below the other 101.
    await db.query(`update championship.results set earned_points=15 where player=$1 and quiz='gk'`, [b.id])
    const deep: Board = await (await api(one, 'rankings?quiz=gk', b.cookie)).json()
    assert.equal(deep.rows.length, 100)
    assert.equal(deep.me?.rank, 102)
  } finally {
    await stop()
  }
})

test('An imported daily resumes in place on both servers and duplicate dates never create a second attempt', async () => {
  const {
    db,
    ports: [one, two],
    stop,
  } = await start()
  const client = await db.connect()
  try {
    const memberA = await member(one, 'DailyMember')
    const guest = await login(two)
    const source = guestId(guest)
    const another = guestId(await login(one))
    const cards = facts.slice(0, dailyCount).map(factCard)
    await db.query(
      `insert into championship.daily_editions(day,deck)
      select $1::date-n,$2 from generate_series(0,3) n`,
      [day, JSON.stringify(cards)],
    )
    const attempt = (player: string, age: number, count: number) =>
      db.query(
        `insert into championship.matches(id,daily_player,daily_day,state,deck,finished_at)
       values (gen_random_uuid(),$1,$2::date-$3::int,$4,'[]',case when $5 then now() end)`,
        [
          player,
          day,
          age,
          {
            mode: 'daily',
            quiz: 'gk',
            phase: count === dailyCount ? 'done' : 'playing',
            begin: Date.now(),
            picks: cards.slice(0, count).map((card) => card.answer),
            results: Array(count).fill(true),
            streak: 1,
          },
          count === dailyCount,
        ],
      )
    await attempt(memberA.id, 1, 10)
    await attempt(source, 2, 10)
    await attempt(source, 0, 9)
    await attempt(another, 0, 10)
    const first = await importSummary(client, memberA.id, source)
    assert.equal(first.streak, 2)
    assert.equal(first.today, 'playing')
    await bring(client, memberA.id, source)
    await assert.rejects(bring(client, memberA.id, source), { code: '23505' })
    assert.equal((await api(two, 'daily', guest, { type: 'status' })).status, 403)
    // The first import wins over a later perfect score.
    assert.equal((await importSummary(client, memberA.id, another)).today, 'playing')
    await bring(client, memberA.id, another)
    const daily = async (port: number, body: object): Promise<DailyView> =>
      (await (await api(port, 'daily', memberA.cookie, body)).json()).daily
    const resume = await daily(one, { type: 'start', day })
    assert.equal(resume.started, undefined)
    assert.equal(resume.quiz, 'gk')
    assert.equal(resume.results.length, 9)
    assert.equal(resume.streak, 2)
    const submit = { type: 'answer', day, index: 9, choice: (cards[9].answer + 1) % 4 }
    const answers = await Promise.all([daily(one, submit), daily(two, submit)])
    assert.equal(answers.filter((a) => a.completed).length, 1)
    for (const answer of answers) assert.equal(answer.streak, 3)
    assert.deepEqual((await db.query('select player,gk,quiz from championship.results')).rows, [
      { player: source, gk: 9, quiz: 'gk' },
    ])
    assert.equal(
      (
        await db.query('select 1 from championship.matches where daily_player=$1 and daily_day=$2', [
          memberA.id,
          day,
        ])
      ).rowCount,
      0,
    )
    const saved = await daily(two, { type: 'status' })
    assert.equal(saved.streak, 3)
    assert.equal(saved.results[9], false)
    // A member's own in-progress attempt wins over any imported completion.
    const memberB = await member(two, 'OtherMember')
    const duplicate = guestId(await login(two))
    await attempt(memberB.id, 0, 1)
    await attempt(duplicate, 0, 10)
    const preview = await importSummary(client, memberB.id, duplicate)
    assert.equal(preview.today, 'playing')
    await bring(client, memberB.id, duplicate)
    const current = await (await api(two, 'daily', memberB.cookie, { type: 'start', day })).json()
    assert.equal(current.daily.results.length, 1)
    assert.equal(current.daily.streak, 0)
  } finally {
    client.release()
    await stop()
  }
})

test('Guest history never adds member points and caps follow both players through imports', async () => {
  const {
    db,
    ports: [one, two],
    stop,
  } = await start()
  const client = await db.connect()
  try {
    const a = await member(one, 'TeamA')
    const b = await member(two, 'TeamB')
    const source = guestId(await login(one))
    const opponent = guestId(await login(two))
    await db.query(`update championship.guests set recent=array['shared','member'] where id=$1`, [a.id])
    await db.query(
      `update championship.guests set recent=array['shared','guest'],cooldown=12345 where id=$1`,
      [source],
    )
    await matches(db, a.id, 1)
    await matches(db, source, 5, opponent)
    await matches(db, source, 1, a.id)
    const preview = await importSummary(client, a.id, source)
    assert.equal(preview.played, 5)
    assert.equal(preview.totalPoints, 150)
    await bring(client, a.id, source)
    await bring(client, b.id, opponent)
    const original = (await profiles(client, [a.id])).get(a.id)!
    assert.equal(original.totalPoints, 30)
    assert.equal(original.played, 1)
    assert.deepEqual(original.imported, { played: 5, totalPoints: 150 })
    assert.equal((await db.query('select 1 from championship.results')).rowCount, 7)
    assert.deepEqual(
      (await db.query('select recent,cooldown::int from championship.guests where id=$1', [a.id])).rows,
      [{ recent: ['shared', 'member', 'guest'], cooldown: 12345 }],
    )
    const duel = async () => {
      const game = createGame(
        [a, b].map(({ id }) => ({ id, name: 'Player', lang: 'en' })),
        'live',
        season,
        Date.now(),
        'gk',
      )
      const card = factCard(facts[0])
      game.begin = Date.now()
      game.phase = 'done'
      game.picks = [
        [
          { option: card.answer, ms: 200 },
          { option: card.answer, ms: 200 },
        ],
      ]
      game.scores.forEach((s) => s.correct++)
      await db.query("insert into championship.matches(id,state,deck,finished_at) values($1,$2,'[]',now())", [
        game.id,
        game,
      ])
      await record(client, [{ state: game, deck: [card] }])
      return game.reason
    }
    assert.equal(await duel(), 'pair')
    await db.query(
      `update championship.results set earned_points=null, ranked=false
      where match_id=(select match_id from championship.results where player=$1 and opponent=$2 limit 1)`,
      [source, opponent],
    )
    assert.deepEqual((await profiles(client, [a.id])).get(a.id)?.imported, { played: 4, totalPoints: 120 })
    assert.equal(await duel(), 'ranked')
    await matches(db, source, 18)
    assert.equal(await duel(), 'daily')
  } finally {
    client.release()
    await stop()
  }
})
