import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomUUID, scryptSync } from 'node:crypto'
import type { Pool } from 'pg'
import { fixture, login, origin } from './fixture.js'
import { googleTestEnv, googleCredential } from './google.fixture.js'
import { calendar, createGame } from '../server/src/engine.js'
import { facts } from '../server/src/india.js'
import { factCard } from '../server/src/questions.js'
import type { GooglePreview } from '../shared/account.js'

const guestId = (cookie: string) => cookie.split('=')[1].split('.')[0]
type RequestBody = Record<string, unknown>
async function send(
  port: number,
  cookie: string,
  path = 'session',
  data?: RequestBody,
  method = data ? 'POST' : 'GET',
) {
  const r = await fetch('http://127.0.0.1:' + port + '/api/' + path, {
    method,
    headers: { cookie, origin, 'content-type': 'application/json' },
    body: JSON.stringify(data),
  })
  const cookies = r.headers.getSetCookie().map((c) => c.split(';')[0])
  return { status: r.status, body: await r.json(), cookie: cookies[0], backup: cookies[1] }
}
const account = (port: number, cookie: string, data: RequestBody) => send(port, cookie, 'account', data)
async function review(
  port: number,
  cookie: string,
  claims: RequestBody = {},
  action: RequestBody = { action: 'signin' },
): Promise<GooglePreview> {
  const start = await account(port, cookie, { type: 'begin', ...action })
  assert.equal(start.status, 200, JSON.stringify(start.body))
  const nonce = start.body.nonce
  const verified = await account(port, cookie, {
    type: 'verify',
    nonce,
    credential: googleCredential(nonce, claims),
  })
  assert.equal(verified.status, 200, JSON.stringify(verified.body))
  return verified.body.preview
}
function confirm(
  port: number,
  cookie: string,
  preview: GooglePreview,
  choice = 'save',
  identity: { username?: string; name?: string } = {},
) {
  return account(port, cookie, { type: 'confirm', operation: preview.operation, choice, ...identity })
}

async function seedWin(db: Pool, player: string) {
  const { day, season } = calendar(Date.now())
  const match = randomUUID()
  await db.query(
    `insert into championship.matches(id,state,deck,finished_at) values ($1,'{"mode":"live","phase":"done"}','[]',now())`,
    [match],
  )
  await db.query(
    `insert into championship.results(match_id,player,opponent,season,day,ranked,quiz,outcome,maths,gk,logic,earned_points)
      values($1,$2,null,$3,$4,true,'gk',2,0,5,0,30)`,
    [match, player, season, day],
  )
  return match
}

test('Google signup binds the current guest, rejects stale proofs and preserves privately imported history', async () => {
  const {
    db,
    ports: [a, b],
    stop,
  } = await fixture(origin, '', { ...googleTestEnv, MEMBERS_BOARD_FROM: calendar(Date.now()).season })
  try {
    const guest = await login(a),
      second = await login(b)
    const owner = guestId(guest),
      source = guestId(second)
    const { day } = calendar(Date.now())
    await db.query('insert into championship.daily_editions(day,deck) values($1,$2) on conflict do nothing', [
      day,
      JSON.stringify(facts.slice(0, 10).map(factCard)),
    ])
    const match = await seedWin(db, source)
    assert.deepEqual((await send(a, second, 'rankings')).body.rows, [])
    assert.equal(
      (await account(a, guest, { type: 'register', username: 'Tester', password: randomUUID() })).body.error,
      'disabled',
    )
    const { nonce } = (await account(a, guest, { type: 'begin', action: 'signin' })).body
    const verify = { type: 'verify', nonce, credential: googleCredential(nonce) }
    assert.equal((await account(b, second, verify)).body.error, 'stale')
    assert.equal(
      (await account(a, guest, { ...verify, credential: googleCredential(randomUUID()) })).body.error,
      'google',
    )
    const fresh = (await account(b, guest, verify)).body.preview
    assert.equal(fresh.kind, 'new')
    assert.equal(fresh.username, undefined)
    assert.equal(fresh.googleName, 'Mira Shah')
    const names = { username: 'Pilot01', name: 'Flight Club' }
    assert.equal((await account(a, guest, verify)).body.error, 'stale')
    assert.equal((await confirm(b, second, fresh, 'save', names)).body.error, 'stale')
    assert.equal((await confirm(a, guest, fresh)).body.error, 'invalid')
    for (const username of ['a', '2pilot', 'two words', 'a'.repeat(19)])
      assert.equal((await confirm(a, guest, fresh, 'save', { username })).body.error, 'invalid')
    for (const username of ['Admin', 'cHiP', 'SwiftFox0123'])
      assert.equal((await confirm(a, guest, fresh, 'save', { username })).body.error, 'taken')
    assert.equal((await confirm(a, guest, fresh, 'save', { ...names, name: 'Admin' })).body.error, 'name')
    const daily = await send(b, guest, 'daily', { type: 'start', day })
    assert.equal(daily.body.daily.phase, 'playing')
    assert.equal((await confirm(a, guest, fresh, 'save', names)).body.error, 'stale')
    const next = await review(b, guest)
    const parallelGuest = await login(a)
    const parallelSignup = await review(a, parallelGuest)
    const race = await Promise.all([
      confirm(a, guest, next, 'save', names),
      confirm(b, guest, next, 'save', names),
    ])
    assert.equal(race.filter((r) => r.body.ok).length, 1)
    const session = race.find((r) => r.body.ok)!.cookie
    const user = (await db.query('select * from championship.accounts where player=$1', [owner])).rows[0]
    assert.equal(user.email, 'player@example.com')
    assert.equal(user.google_name, 'Mira Shah')
    assert.equal(user.password_hash, null)
    assert.equal(user.recovery_hash, null)
    const profile = (await send(a, session)).body.view.profile
    assert.equal(profile.account, 'google')
    assert.equal(profile.username, names.username)
    assert.equal(profile.name, names.name)
    assert.equal(
      (await db.query('select guest_alias from championship.guests where id=$1', [owner])).rows[0]
        .guest_alias,
      null,
    )
    assert.doesNotMatch(JSON.stringify(profile), /Mira Shah|@|11223344556677889900/)
    assert.equal((await send(b, guest, 'ticket', {})).status, 403)
    assert.equal((await send(b, guest, 'session', undefined, 'DELETE')).status, 403)
    assert.equal((await send(b, session, 'daily', { type: 'status' })).body.daily.phase, 'playing')

    const returning = await review(a, second, { email: 'changed@example.org' })
    assert.equal(returning.kind, 'return')
    assert.equal(returning.guest?.totalPoints, 30)
    assert.equal(returning.merged?.played, 1)
    assert.equal((await confirm(b, second, returning)).body.error, 'invalid')
    assert.equal(
      (await confirm(b, second, returning, 'separate', { username: 'Other' })).body.error,
      'invalid',
    )
    const kept = await confirm(b, second, returning, 'separate')
    assert.match(kept.backup, /^state_return=/)
    assert.equal((await account(a, kept.cookie, { type: 'logout' })).status, 200)
    const restored = await send(b, kept.backup)
    assert.equal(restored.cookie, second)
    assert.equal(restored.body.view.profile.totalPoints, 30)
    const joining = await review(b, second)
    const imported = await confirm(a, second, joining, 'import')
    assert.equal(imported.status, 200)
    const merged = (await send(b, imported.cookie)).body.view.profile
    assert.equal(merged.username, names.username)
    assert.equal(merged.name, names.name)
    assert.equal(merged.totalPoints, 0)
    assert.deepEqual(merged.imported, { played: 1, totalPoints: 30 })
    assert.equal((await send(a, second, 'ticket', {})).status, 403)
    assert.notEqual((await send(a, kept.backup)).cookie, second)
    const challenge = await account(b, session, { type: 'begin', action: 'delete' })
    const remove = challenge.body.nonce
    assert.equal(
      (
        await account(a, session, {
          type: 'verify',
          nonce: remove,
          credential: googleCredential(remove, { sub: '999' }),
        })
      ).body.error,
      'credentials',
    )
    const deletion = await review(b, session, {}, { action: 'delete' })
    assert.equal((await confirm(a, session, deletion, 'delete', { username: 'Other' })).body.error, 'invalid')
    assert.equal((await confirm(a, session, deletion, 'delete')).status, 200)
    assert.equal((await confirm(a, parallelGuest, parallelSignup, 'save', names)).body.error, 'stale')
    assert.equal((await send(a, imported.cookie, 'ticket', {})).status, 403)
    assert.equal(
      (await db.query('select 1 from championship.guests where id in ($1,$2)', [owner, source])).rowCount,
      0,
    )
    for (const table of ['accounts', 'account_sessions', 'google_attempts', 'guest_imports'])
      assert.equal((await db.query('select 1 from championship.' + table)).rowCount, 0)
    assert.equal(
      (await db.query('select 1 from championship.results where match_id=$1', [match])).rowCount,
      1,
    )
  } finally {
    await stop()
  }
})

test('Saving from a finished match replaces the guest name on the player’s own result', async () => {
  const {
    db,
    ports: [a, b],
    stop,
  } = await fixture(origin, '', googleTestEnv)
  try {
    const guest = await login(a)
    const rival = await login(b)
    const seats = await Promise.all(
      [rival, guest].map(async (cookie) => ({
        id: guestId(cookie),
        name: (await send(a, cookie)).body.view.profile.name,
        lang: 'en' as const,
      })),
    )
    const game = createGame(seats, 'live', calendar(Date.now()).season, Date.now(), 'gk')
    game.phase = 'done'
    await db.query('insert into championship.matches(id,state,deck,finished_at) values ($1,$2,$3,now())', [
      game.id,
      game,
      JSON.stringify([factCard(facts[0])]),
    ])
    await db.query('update championship.guests set match_id=$1 where id in ($2,$3)', [
      game.id,
      seats[0].id,
      seats[1].id,
    ])
    assert.equal((await send(a, guest)).body.view.players[0], seats[1].name)
    const saved = await confirm(a, guest, await review(a, guest), 'save', {
      username: 'NewPilot',
      name: 'Quiz Captain',
    })
    const result = (await send(b, saved.cookie)).body.view
    assert.deepEqual(result.players, ['NewPilot', seats[0].name])
    assert.equal(result.profile.name, 'Quiz Captain')
    assert.ok(!JSON.stringify(result).includes(seats[1].name))
    assert.deepEqual((await send(a, rival)).body.view.players, [seats[0].name, seats[1].name])
  } finally {
    await stop()
  }
})

test('Concurrent Google signups reserve one case-insensitive username and let the other player retry', async () => {
  const {
    db,
    ports: [a, b],
    stop,
  } = await fixture(origin, '', googleTestEnv)
  try {
    const guests = [await login(a), await login(b)]
    const aliases = await Promise.all(
      guests.map(async (cookie) => (await send(a, cookie)).body.view.profile.name),
    )
    const reviews = await Promise.all([
      review(a, guests[0], { sub: '111' }),
      review(b, guests[1], { sub: '222' }),
    ])
    const claims = await Promise.all([
      confirm(a, guests[0], reviews[0], 'save', { username: 'SharedPilot' }),
      confirm(b, guests[1], reviews[1], 'save', { username: 'SHAREDPILOT' }),
    ])
    assert.equal(claims.filter((c) => c.body.ok).length, 1)
    const loser = claims.findIndex((c) => c.body.error === 'taken')
    assert.notEqual(loser, -1)
    assert.equal(claims[loser].cookie, undefined)
    assert.equal((await db.query('select 1 from championship.accounts')).rowCount, 1)
    assert.equal((await db.query('select 1 from championship.account_sessions')).rowCount, 1)
    const guest = guests[loser]
    const profile = (await send(a, guest)).body.view.profile
    assert.equal(profile.account, 'guest')
    assert.equal(profile.name, aliases[loser])
    assert.equal(profile.username, undefined)
    const username = 'A' + '1'.repeat(17)
    const retry = await confirm(b, guest, reviews[loser], 'save', { username })
    assert.equal(retry.status, 200)
    const conflict = await account(a, retry.cookie, {
      type: 'rename',
      username: 'sharedpilot',
      name: 'Discard me',
    })
    assert.equal(conflict.body.error, 'taken')
    const unchanged = (await send(b, retry.cookie)).body.view.profile
    assert.equal(unchanged.name, username)
    assert.equal(unchanged.username, username)
    assert.equal((await send(a, guest, 'ticket', {})).status, 403)
    assert.equal(
      (await db.query('select 1 from championship.guests where guest_alias is not null')).rowCount,
      0,
    )
  } finally {
    await stop()
  }
})

test('An older Google player can replace the guest alias without exposing the leaderboard name in games', async () => {
  const {
    db,
    ports: [a, b],
    stop,
  } = await fixture(origin, '', googleTestEnv)
  try {
    // Before usernames were available, signup copied the guest alias to display_name.
    const oldCookie = await login(a)
    const player = guestId(oldCookie)
    const alias = (await send(b, oldCookie)).body.view.profile.name
    await db.query(
      `insert into championship.accounts(player,google_sub,email,google_name,display_name,linked_at)
       values($1,'789','player@example.com','Mira Shah',$2,now())`,
      [player, alias],
    )
    await seedWin(db, player)
    const guest = await login(b)
    const returning = await review(b, guest, { sub: '789' })
    assert.equal(returning.kind, 'return')
    assert.equal(returning.username, undefined)
    const session = (await confirm(a, guest, returning)).cookie
    const rename = (fields: RequestBody) => account(b, session, { type: 'rename', ...fields })
    assert.equal((await account(a, oldCookie, { type: 'rename', username: 'ij' })).status, 403)
    assert.equal((await rename({ username: 'i' })).body.error, 'invalid')
    assert.equal((await rename({ username: 'Guest' })).body.error, 'taken')
    assert.equal((await rename({ username: 'ij' })).status, 200)
    const upgraded = (await send(a, session)).body.view.profile
    assert.equal(upgraded.username, 'ij')
    assert.equal(upgraded.name, 'ij')
    assert.equal(upgraded.totalPoints, 30)
    assert.equal((await send(b, guest, 'rankings')).body.rows[0].name, 'ij')
    assert.deepEqual(
      (await db.query('select username,guest_alias from championship.guests where id=$1', [player])).rows,
      [{ username: 'ij', guest_alias: null }],
    )
    assert.equal((await send(b, oldCookie, 'ticket', {})).status, 403)

    const display = 'Quiz Captain'
    assert.equal((await rename({ name: display })).status, 200)
    assert.equal((await send(a, session)).body.view.profile.username, 'ij')
    const pending = await review(a, guest, { sub: '789' })
    const username = 'Pilot_02'
    assert.equal((await rename({ username })).status, 200)
    // Changing the username invalidates a login preview even when the display stays the same.
    assert.equal((await confirm(b, guest, pending)).body.error, 'stale')
    const board = (await send(a, guest, 'rankings')).body
    assert.equal(board.rows[0].name, display)
    assert.equal(board.rows[0].totalPoints, 30)
    assert.doesNotMatch(JSON.stringify(board), /Pilot_02|Mira Shah|@|username/)
    assert.equal((await rename({ username, name: username })).status, 200)
    assert.equal((await send(a, guest, 'rankings')).body.rows[0].name, username)
    assert.equal((await rename({ username: 'ij', name: display })).status, 200)
    assert.equal((await account(a, session, { type: 'options' })).body.alias, 'ij')

    const room = (await send(a, session, 'friend', { type: 'create', quiz: 'maths', lang: 'en' })).body.friend
    assert.equal(room.host, 'ij')
    const token = room.token
    const accepted = (await send(b, guest, 'friend', { type: 'accept', token, lang: 'en' })).body.friend
    assert.equal(accepted.host, 'ij')
    assert.equal((await rename({ username: 'Other' })).body.error, 'active')
    const started = await send(a, session, 'friend', { type: 'start', token, revision: accepted.revision })
    assert.equal(started.body.friend.phase, 'started')
    const match = (await send(b, guest)).body.view
    assert.equal(match.friend, true)
    assert.equal(match.players[1], 'ij')
    const visible = JSON.stringify([accepted, match])
    assert.ok(!visible.includes(alias))
    assert.doesNotMatch(visible, /Quiz Captain|Mira Shah|player@example.com/)
  } finally {
    await stop()
  }
})

test('A shared browser can start fresh, resume its guest after expiry and migrate past the login deadline', async () => {
  const {
    db,
    ports: [a, b],
    stop,
  } = await fixture(origin, '', { ...googleTestEnv, LEGACY_LOGIN_UNTIL: '2020-01-01' })
  try {
    const guest = await login(a)
    const id = guestId(guest)
    const options = (await account(b, guest, { type: 'options' })).body
    assert.equal(options.registration, false)
    assert.equal(options.legacyLogin, false)
    const first = await review(a, guest)
    const fresh = { username: 'FreshPilot' }
    assert.equal((await confirm(a, guest, first, 'fresh')).body.error, 'invalid')
    await db.query(
      `insert into championship.friend_rooms(token,host,quiz,host_lang,expires_at,host_seen)
       values ($1,$2,'maths','en',$3,$4)`,
      [randomUUID(), id, Date.now() + 60_000, Date.now()],
    )
    assert.equal((await confirm(b, guest, first, 'fresh', fresh)).body.error, 'active')
    assert.equal((await db.query('select * from championship.accounts')).rowCount, 0)
    await db.query('delete from championship.friend_rooms where host=$1', [id])
    const separate = await confirm(a, guest, first, 'fresh', fresh)
    assert.equal(separate.status, 200)
    const member = (await send(b, separate.cookie)).body.view.profile
    assert.equal(member.account, 'google')
    assert.equal(member.name, fresh.username)
    assert.equal(member.username, fresh.username)
    assert.equal(member.totalPoints, 0)
    await db.query("update championship.account_sessions set expires_at=now()-interval '1 second'")
    const resumed = await send(b, separate.cookie + '; ' + separate.backup)
    assert.equal(resumed.cookie, guest)
    assert.equal(resumed.body.view.profile.account, 'guest')
    assert.equal(resumed.body.view.profile.name, options.alias)

    const oldId = guestId(await login(a))
    const username = 'OldPilot'
    const code = '0001-0002-0003-0004'
    await db.query('update championship.guests set username=$2 where id=$1', [oldId, username])
    await db.query(
      "insert into championship.accounts(player,password_hash,recovery_hash) values ($1,'unused',$2)",
      [oldId, createHash('sha256').update(code.replaceAll('-', '')).digest('hex')],
    )
    const oldLogin = { type: 'recover', username, code, password: randomUUID() }
    assert.equal((await account(b, guest, oldLogin)).body.error, 'disabled')
    const migrated = await review(a, guest, { sub: '54321' }, { action: 'link', username, code })
    assert.equal(migrated.name, username)
    assert.equal(migrated.googleName, undefined)
    const connected = await confirm(b, guest, migrated)
    assert.equal(connected.status, 200)
    const linked = (await send(a, connected.cookie)).body.view.profile
    assert.equal(linked.name, username)
    assert.equal(linked.username, username)
  } finally {
    await stop()
  }
})

test('Existing accounts require current proof, retain their player and disable legacy access atomically', async () => {
  const {
    db,
    ports: [a, b],
    stop,
  } = await fixture(origin, '', googleTestEnv)
  try {
    const password = randomUUID(),
      code = 'D2AC-DEAD-AA10-BEEF'
    const salt = Buffer.alloc(16, 9)
    const key = scryptSync(password, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 48 * 1024 * 1024 })
    const passwordHash = 's1:' + salt.toString('hex') + ':' + key.toString('hex')
    const recovery = createHash('sha256').update(code.replaceAll('-', '')).digest('hex')
    async function legacy(username: string) {
      const id = guestId(await login(a))
      await db.query('update championship.guests set username=$2 where id=$1', [id, username])
      await db.query(
        'insert into championship.accounts(player,password_hash,recovery_hash) values ($1,$2,$3)',
        [id, passwordHash, recovery],
      )
      return id
    }
    const username = 'PilotQuiz'
    const player = await legacy(username)
    const guest = await login(a)
    const link = { action: 'link', username, password }
    const signedIn = await account(a, guest, { type: 'login', username, password })
    assert.equal(signedIn.status, 200)
    const previousProfile = (await send(b, signedIn.cookie)).body.view.profile
    assert.equal(previousProfile.account, 'legacy')
    assert.ok(previousProfile.migration)
    const bad = await account(a, signedIn.cookie, { type: 'begin', ...link, password: randomUUID() })
    assert.equal(bad.body.error, 'credentials')
    const first = await review(b, signedIn.cookie, {}, link)
    assert.equal(first.name, username)
    assert.equal(first.username, username)
    assert.equal(first.kind, 'link')
    const signedOut = await login(a)
    const pending = await review(a, signedOut, {}, { action: 'link', username, code })
    const connected = await confirm(b, signedIn.cookie, first)
    assert.equal(connected.status, 200)
    const migrated = (await send(b, connected.cookie)).body.view.profile
    assert.equal(migrated.migration, undefined)
    assert.equal(migrated.username, username)
    assert.equal(migrated.name, username)
    assert.equal((await confirm(a, signedOut, pending)).body.error, 'credentials')
    assert.equal((await send(a, signedIn.cookie, 'ticket', {})).status, 403)
    assert.equal((await account(b, guest, { type: 'login', username, password })).body.error, 'credentials')
    assert.equal(
      (await account(b, guest, { type: 'recover', username, password, code })).body.error,
      'credentials',
    )
    assert.equal(
      (await db.query('select player from championship.accounts where google_sub is not null')).rows[0]
        .player,
      player,
    )
    const other = 'PilotOther'
    const otherId = await legacy(other)
    const proof = { action: 'link', username: other, code }
    const nonce = (await account(b, guest, { type: 'begin', ...proof })).body.nonce
    const conflict = await account(a, guest, { type: 'verify', nonce, credential: googleCredential(nonce) })
    assert.equal(conflict.body.error, 'linked')
    const byCode = await review(b, guest, { sub: '999' }, proof)
    assert.equal(
      (await confirm(a, guest, byCode, 'save', { username: username.toUpperCase() })).body.error,
      'taken',
    )
    const accepted = await confirm(a, guest, byCode, 'save', { username: 'UpdatedPilot' })
    assert.equal(accepted.status, 200)
    const updated = (await send(a, accepted.cookie)).body.view.profile
    assert.equal(updated.username, 'UpdatedPilot')
    assert.equal(updated.name, 'UpdatedPilot')
    assert.equal(
      (await db.query('select player from championship.accounts where google_sub=$1', ['999'])).rows[0]
        .player,
      otherId,
    )
    // Two Google subjects can legitimately share a contact address. It never links accounts.
    assert.equal(
      (await db.query('select 1 from championship.accounts where email=$1', ['player@example.com'])).rowCount,
      2,
    )
  } finally {
    await stop()
  }
})
