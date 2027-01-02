import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { pool, tx } from './db.js'
import { reservedName, gameplayName } from './rankings.js'
import { calendar, now } from './engine.js'
import { validId } from './auth.js'
import { googleClientId } from './google.js'
import { beginGoogle, confirmGoogle, rename, verifyAttempt } from './googleAccount.js'
import { deleteGuest, digest, issue, lockPlayers, playerFor, revoke, type Result } from './accountStore.js'
import { validUsername, type AccountOptions, type GoogleChoice } from '../../shared/account.js'

type Proof = { username: string } & ({ password: string } | { code: string })
type Action =
  | { type: 'register' | 'login'; username: string; password: string }
  | { type: 'recover'; username: string; code: string; password: string }
  | { type: 'password'; current: string; password: string }
  | { type: 'delete'; current: string }
  | { type: 'logout' | 'options' }
  | { type: 'begin'; action: 'signin' | 'delete' }
  | ({ type: 'begin'; action: 'link' } & Proof)
  | ({ type: 'removeLegacy' } & Proof)
  | { type: 'verify'; nonce: string; credential: string }
  | { type: 'confirm'; operation: string; choice: GoogleChoice; name?: string; username?: string }
  | { type: 'rename'; name?: string; username?: string }

type Credentials = { player: string; password_hash: string; recovery_hash: string }
const password = (v: unknown): v is string => typeof v === 'string' && v.length >= 10 && v.length <= 128
const code = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 100
export function parseAccount(body: string): Action | undefined {
  let a
  try {
    a = JSON.parse(body)
  } catch {
    return
  }
  if (a?.type === 'options' || a?.type === 'logout') return { type: a.type }
  if (a?.type === 'begin' && (a.action === 'signin' || a.action === 'delete'))
    return { type: 'begin', action: a.action }
  if (a?.type === 'verify' && validId(a.nonce) && typeof a.credential === 'string' && a.credential)
    return { type: 'verify', nonce: a.nonce, credential: a.credential }
  if (a?.type === 'confirm' || a?.type === 'rename') {
    const { name, username } = a
    if (username !== undefined && !validUsername(username)) return
    if (name !== undefined && typeof name !== 'string') return
    if (a.type === 'rename') {
      if (name === undefined && username === undefined) return
      return { type: 'rename', name, username }
    }
    if (!validId(a.operation) || !['save', 'fresh', 'import', 'separate', 'delete'].includes(a.choice)) return
    return { type: 'confirm', operation: a.operation, choice: a.choice, name, username }
  }
  if (a?.type === 'delete' && password(a.current)) return { type: 'delete', current: a.current }
  if (a?.type === 'password' && password(a.current) && password(a.password))
    return { type: 'password', current: a.current, password: a.password }
  if (typeof a?.username !== 'string' || !/^[A-Za-z][A-Za-z0-9_]{2,17}$/.test(a.username)) return
  if (a.type === 'removeLegacy' || (a.type === 'begin' && a.action === 'link')) {
    const proof =
      password(a.password) && a.code === undefined
        ? { password: a.password }
        : code(a.code) && a.password === undefined
          ? { code: a.code }
          : undefined
    if (!proof) return
    return a.type === 'removeLegacy'
      ? { type: 'removeLegacy', username: a.username, ...proof }
      : { type: 'begin', action: 'link', username: a.username, ...proof }
  }
  if (!password(a.password)) return
  if (a.type === 'login' || a.type === 'register')
    return { type: a.type, username: a.username, password: a.password }
  if (a.type === 'recover' && code(a.code))
    return { type: a.type, username: a.username, code: a.code, password: a.password }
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

function legacyLogin() {
  const last = process.env.LEGACY_LOGIN_UNTIL
  return !googleClientId() || !last || calendar(now()).day <= last
}

async function credentials(
  byName: boolean,
  lookup: string,
  proof: { code: string } | { password: string } | { current: string },
) {
  const result = await pool.query<Credentials>(
    `select player,password_hash,recovery_hash from championship.accounts join championship.guests on id=player
      where google_sub is null and ${byName ? 'lower(username)=lower($1)' : 'player=$1'}`,
    [lookup],
  )
  const target = result.rows[0]
  if ('code' in proof) {
    if (!target || !timingSafeEqual(recoveryDigest(proof.code), Buffer.from(target.recovery_hash, 'hex')))
      return
  } else if (
    !(await matchesPassword('current' in proof ? proof.current : proof.password, target?.password_hash))
  )
    return
  return target
}

let jobs = 0
export async function account(id: string, key: string, a: Action): Promise<Result> {
  const client = googleClientId()
  const registration = !process.env.GOOGLE_CLIENT_ID
  if (a.type === 'options') {
    const r = await pool.query(
      'select username,guest_alias,player_number from championship.guests where id=$1',
      [id],
    )
    if (!r.rowCount) return { error: 'session' }
    return {
      data: {
        googleClientId: client,
        registration,
        legacyLogin: legacyLogin(),
        alias: gameplayName(r.rows[0]),
      } satisfies AccountOptions,
    }
  }
  if (a.type === 'register' && !registration) return { error: 'disabled' }
  if ((a.type === 'login' || a.type === 'recover' || a.type === 'password') && !legacyLogin())
    return { error: 'disabled' }
  if ((a.type === 'begin' || a.type === 'verify' || a.type === 'confirm') && !client)
    return { error: 'disabled' }
  try {
    if (a.type === 'verify') return await verifyAttempt(id, key, a.nonce, a.credential)
    if (a.type === 'confirm') return await confirmGoogle(id, key, a)
    if (a.type === 'rename') return await rename(id, key, a)
    if (a.type === 'begin' && a.action !== 'link') return await beginGoogle(id, key, a.action)
    if (a.type === 'register' && reservedName(a.username)) return { error: 'taken' }
    // Hash outside transactions and recheck the credential version after locking.
    if (jobs >= 3) return { error: 'slow' }
    jobs++
    let target: Credentials | undefined, hash: string | undefined
    try {
      if (a.type !== 'register' && ('password' in a || 'current' in a || 'code' in a)) {
        const byName = 'username' in a
        target = await credentials(byName, byName ? a.username : id, a)
        if (!target) return { error: 'credentials' }
      }
      if (a.type === 'register' || a.type === 'password' || a.type === 'recover')
        hash = await hashPassword(a.password)
    } finally {
      jobs--
    }
    if (a.type === 'begin' && target)
      return await beginGoogle(
        id,
        key,
        'link',
        target.player,
        digest(target.password_hash + target.recovery_hash),
      )

    return await tx<Result>(async (db) => {
      const player = target?.player ?? id
      const busy = await lockPlayers(db, [id, player])
      if (busy) return { error: busy }
      if ((await playerFor(key, db)) !== id) return { error: 'session' }
      const guest = id === key
      if (a.type === 'logout') {
        if (guest) return { error: 'session' }
        await revoke(db, id, key)
        return { session: null }
      }
      const code = randomBytes(16).toString('hex').toUpperCase().match(/.{4}/g)!.join('-')
      const recovery = recoveryDigest(code).toString('hex')
      if (a.type === 'register') {
        if (!guest) return { error: 'session' }
        await db.query('update championship.guests set username=$2,guest_alias=null where id=$1', [
          id,
          a.username,
        ])
        await db.query(
          'insert into championship.accounts(player,password_hash,recovery_hash,display_name,eligible_from_week) values($1,$2,$3,$4,$5)',
          [id, hash, recovery, a.username, calendar(now()).season],
        )
        await revoke(db, id)
        return issue(db, id, code)
      }
      if (!target || ('username' in a && !guest)) return { error: 'session' }
      const valid = await db.query(
        'select 1 from championship.accounts where player=$1 and password_hash=$2 and recovery_hash=$3',
        [player, target.password_hash, target.recovery_hash],
      )
      if (!valid.rowCount) return { error: 'credentials' }
      if (a.type === 'delete' || a.type === 'removeLegacy') {
        if (!(await deleteGuest(db, player, true))) return { error: 'active' }
        return a.type === 'removeLegacy' ? { data: {} } : { session: null }
      }
      if (a.type === 'login') return issue(db, player, undefined, true)
      if (!hash) return { error: 'invalid' }
      await db.query('update championship.accounts set password_hash=$2,recovery_hash=$3 where player=$1', [
        player,
        hash,
        recovery,
      ])
      await revoke(db, player)
      return issue(db, player, code, guest)
    })
  } catch (error) {
    const violation = error as { code?: string; constraint?: string }
    if (violation.code === '23505') {
      if (violation.constraint === 'guest_username') return { error: 'taken' }
      if (violation.constraint === 'accounts_google_sub_key') return { error: 'linked' }
    }
    throw error
  }
}
