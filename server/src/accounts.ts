import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import type { PoolClient } from 'pg'
import { pool, tx } from './db.js'
import { reservedName } from './rankings.js'

type Action =
  | { type: 'register' | 'login'; username: string; password: string }
  | { type: 'recover'; username: string; code: string; password: string }
  | { type: 'password'; current: string; password: string }
  | { type: 'delete'; current: string }
  | { type: 'logout' }
type Result =
  | { error: 'active' | 'session' | 'credentials' | 'slow' | 'taken' }
  | { session: string | null; code?: string }
type Credentials = { player: string; password_hash: string; recovery_hash: string }
const password = (v: unknown): v is string => typeof v === 'string' && v.length >= 10 && v.length <= 128
export function parseAccount(body: string): Action | undefined {
  let a
  try {
    a = JSON.parse(body)
  } catch {
    return
  }
  if (a?.type === 'logout') return { type: 'logout' }
  if (a?.type === 'delete' && password(a.current)) return { type: 'delete', current: a.current }
  if (!password(a?.password)) return
  if (a.type === 'password' && password(a.current))
    return { type: 'password', current: a.current, password: a.password }
  if (typeof a.username !== 'string' || !/^[A-Za-z][A-Za-z0-9_]{2,17}$/.test(a.username)) return
  if (a.type === 'login' || a.type === 'register')
    return { type: a.type, username: a.username, password: a.password }
  if (a.type === 'recover' && typeof a.code === 'string' && a.code.length <= 100)
    return { type: a.type, username: a.username, code: a.code, password: a.password }
}

// UUIDs inside a signed cookie identify either an unclaimed guest or an expiring
// account session. Claiming an account permanently disables the original cookie.
export async function playerFor(
  key: string,
  db: PoolClient | typeof pool = pool,
): Promise<string | undefined> {
  const r = await db.query<{ player: string }>(
    `select player from championship.account_sessions where id=$1 and expires_at>now()
      union all select id from championship.guests where id=$1 and username is null`,
    [key],
  )
  return r.rows[0]?.player
}

const recoveryDigest = (code: string) =>
  createHash('sha256').update(code.replace(/[-\s]/g, '').toUpperCase()).digest()
function derive(text: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(text, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 48 * 1024 * 1024 }, (error, key) =>
      error ? reject(error) : resolve(key),
    ),
  )
}
async function hashPassword(text: string) {
  const salt = randomBytes(16)
  const key = await derive(text, salt)
  return 's1:' + salt.toString('hex') + ':' + key.toString('hex')
}
async function matchesPassword(text: string, stored?: string) {
  const [, salt, key] = stored?.split(':') ?? []
  const actual = await derive(text, salt ? Buffer.from(salt, 'hex') : randomBytes(16))
  return !!key && timingSafeEqual(actual, Buffer.from(key, 'hex'))
}
async function revoke(db: PoolClient, player: string, only?: string) {
  await db.query(
    'delete from championship.account_sessions where player=$1 and ($2::uuid is null or id=$2)',
    [player, only],
  )
  await db.query("select pg_notify('championship_revoked',$1)", [player])
}
async function issue(db: PoolClient, player: string, code?: string) {
  const session = randomUUID()
  await db.query('insert into championship.account_sessions(id,player) values ($1,$2)', [session, player])
  return { session, code }
}

export async function deleteGuest(db: PoolClient, player: string, registered = false) {
  const removed = await db.query(
    `delete from championship.guests where id=$1 and (username is not null)=$2 and queued_at is null
      and (match_id is null or exists(select 1 from championship.matches where id=match_id and next_at is null))`,
    [player, registered],
  )
  if (!removed.rowCount) return false
  await db.query('delete from championship.reports where guest=$1', [player])
  await db.query('delete from championship.events where guest=$1', [player])
  await db.query("select pg_notify('championship_revoked',$1)", [player])
  return true
}

let jobs = 0
export async function account(id: string, key: string, a: Action): Promise<Result> {
  if (jobs >= 3) return { error: 'slow' }
  jobs++
  try {
    if (a.type === 'register' && reservedName(a.username)) return { error: 'taken' }
    // Hash outside the transaction. Recheck the credential version under lock
    // so a concurrent recovery can never reuse a code or an old password.
    let target: Credentials | undefined
    if (a.type !== 'register' && a.type !== 'logout') {
      const byName = 'username' in a
      const result = await pool.query<Credentials>(
        `select player,password_hash,recovery_hash
        from championship.accounts join championship.guests on id=player
        where ${byName ? 'lower(username)=lower($1)' : 'player=$1'}`,
        [byName ? a.username : id],
      )
      target = result.rows[0]
      if (a.type === 'recover') {
        if (!target || !timingSafeEqual(recoveryDigest(a.code), Buffer.from(target.recovery_hash, 'hex')))
          return { error: 'credentials' }
      } else if (
        !(await matchesPassword('current' in a ? a.current : a.password, target?.password_hash)) ||
        !target
      ) {
        return { error: 'credentials' }
      }
    }
    const hash =
      a.type === 'register' || a.type === 'recover' || a.type === 'password'
        ? await hashPassword(a.password)
        : undefined
    const code = randomBytes(16).toString('hex').toUpperCase().match(/.{4}/g)!.join('-')
    const recovery = recoveryDigest(code).toString('hex')
    return await tx<Result>(async (db) => {
      const player = target?.player ?? id
      const { rows } = await db.query<{ id: string; username: string | null; active: boolean }>(
        `
        select g.id,g.username,(g.queued_at is not null or m.next_at is not null) active
        from championship.guests g left join championship.matches m on m.id=g.match_id
        where g.id=any($1::uuid[]) order by g.id for update of g`,
        [[id, player]],
      )
      const me = rows.find((r) => r.id === id)
      if (!me || (await playerFor(key, db)) !== id) return { error: 'session' }
      if (me.active) return { error: 'active' }
      if (a.type === 'logout') {
        if (!me.username) return { error: 'session' }
        await revoke(db, id, key)
        return { session: null }
      }
      if (a.type === 'register') {
        if (me.username) return { error: 'session' }
        await db.query('update championship.guests set username=$2 where id=$1', [id, a.username])
        await db.query(
          'insert into championship.accounts(player,password_hash,recovery_hash) values($1,$2,$3)',
          [id, hash, recovery],
        )
        await revoke(db, id)
        return issue(db, id, code)
      }
      if (!target || ('username' in a && me.username)) return { error: 'session' }
      const valid = await db.query(
        'select 1 from championship.accounts where player=$1 and password_hash=$2 and recovery_hash=$3',
        [player, target.password_hash, target.recovery_hash],
      )
      if (!valid.rowCount) return { error: 'credentials' }
      if (a.type === 'delete') {
        if (!(await deleteGuest(db, player, true))) return { error: 'active' }
        return { session: null }
      }
      if (a.type === 'login') return issue(db, player)
      await db.query('update championship.accounts set password_hash=$2,recovery_hash=$3 where player=$1', [
        player,
        hash,
        recovery,
      ])
      await revoke(db, player)
      return issue(db, player, code)
    })
  } catch (error) {
    if ((error as { code?: string }).code === '23505') return { error: 'taken' }
    throw error
  } finally {
    jobs--
  }
}
