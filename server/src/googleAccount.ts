import { randomUUID } from 'node:crypto'
import type { PoolClient } from 'pg'
import {
  validDisplayName,
  validUsername,
  type GoogleChoice,
  type GooglePreview,
  type Progress,
} from '../../shared/account.js'
import { deleteGuest, digest, issue, lockPlayers, playerFor, revoke, type Result } from './accountStore.js'
import { pool, tx } from './db.js'
import { calendar, now } from './engine.js'
import { verifyGoogle } from './google.js'
import { importGuest, importSummary } from './imports.js'
import { gameplayName, reservedName, type PlayerAlias } from './rankings.js'
import { insertGuest } from './service.js'

type Identity = NonNullable<Awaited<ReturnType<typeof verifyGoogle>>>
type Attempt = {
  nonce: string
  purpose: 'signin' | 'link' | 'delete'
  target: string | null
  proof_digest: string | null
}
type Verified = Attempt & { operation: string; identity_claims: Identity; preview_digest: string }
type Player = PlayerAlias & {
  display_name: string | null
  google_sub: string | null
  password_hash: string | null
  recovery_hash: string | null
}
const paused = () => process.env.GOOGLE_LINKS_PAUSED === 'true'

async function getPlayer(db: PoolClient, id: string) {
  const result = await db.query<Player>(
    `select g.username,g.player_number,g.guest_alias,a.google_sub,a.display_name,a.password_hash,a.recovery_hash
     from championship.guests g left join championship.accounts a on a.player=g.id where g.id=$1`,
    [id],
  )
  return result.rows[0]
}
function permittedName(name: string, username?: string) {
  return (
    validDisplayName(name) &&
    (name === username || !reservedName(name.normalize('NFKC').replace(/[ ._’'-]/gu, '')))
  )
}

type Names = { username?: string; name?: string }

// A display that followed the old handle should follow the new one. Preserve
// an independently chosen display unless the player explicitly changes it.
function resolveNames(
  input: Names,
  previous: Names,
  previousHandle: string,
): { error: 'invalid' | 'taken' | 'name' } | { username: string; display: string } {
  const username = input.username ?? previous.username
  if (!validUsername(username)) return { error: 'invalid' }
  if (username !== previous.username && reservedName(username.replaceAll('_', ''))) return { error: 'taken' }
  const custom = previous.name !== previousHandle ? previous.name : undefined
  const display = input.name ?? custom ?? username
  if (!permittedName(display, username)) return { error: 'name' }
  return { username, display }
}

// The unique index arbitrates concurrent claims. Let conflicts roll back
// the entire edit, including the consumed Google confirmation if applicable.
async function setUsername(db: PoolClient, player: string, username: string) {
  await db.query('update championship.guests set username=$2,guest_alias=null where id=$1', [
    player,
    username,
  ])
}

export async function rename(id: string, key: string, input: Names) {
  return tx<Result>(async (db) => {
    const status = await lockPlayers(db, [id])
    if (status) return { error: status }
    if ((await playerFor(key, db)) !== id) return { error: 'session' }
    const current = await getPlayer(db, id)
    if (!current.google_sub) return { error: 'credentials' }
    const names = resolveNames(
      input,
      { username: current.username ?? undefined, name: current.display_name ?? undefined },
      gameplayName(current),
    )
    if ('error' in names) return names
    await setUsername(db, id, names.username)
    await db.query('update championship.accounts set display_name=$2 where player=$1', [id, names.display])
    return { data: {} }
  })
}

export async function beginGoogle(
  id: string,
  key: string,
  purpose: Attempt['purpose'],
  legacy?: string,
  proof?: string,
) {
  if (purpose === 'link' && paused()) return { error: 'disabled' } as const
  const guest = id === key
  if (
    (purpose === 'signin' && !guest) ||
    (purpose === 'delete' && guest) ||
    (purpose === 'link' && (!legacy || (!guest && legacy !== id)))
  )
    return { error: 'session' } as const
  const nonce = randomUUID()
  // A session digest binds the browser even when several devices share an account.
  await pool.query(
    `insert into championship.google_attempts(nonce,initiator,session_digest,purpose,target,proof_digest)
     values($1,$2,$3,$4,$5,$6)`,
    [nonce, id, digest(key), purpose, purpose === 'delete' ? id : legacy, proof],
  )
  return { data: { nonce } }
}

function visible({ played, totalPoints, today, streak }: Progress) {
  return { played, totalPoints, today, streak }
}

// Rebuild the same preview under the player locks at confirmation time. This
// also catches a renamed or recovered legacy account and a new daily answer.
async function preview(db: PoolClient, id: string, attempt: Attempt, identity: Identity, operation: string) {
  const player = attempt.target ?? id
  const row = await getPlayer(db, player)
  const kind = attempt.purpose === 'signin' ? (attempt.target ? 'return' : 'new') : attempt.purpose
  if (!row) return { error: 'stale' } as const
  if (
    kind === 'link' &&
    (!row.password_hash ||
      !row.recovery_hash ||
      digest(row.password_hash + row.recovery_hash) !== attempt.proof_digest)
  )
    return { error: 'credentials' } as const
  if ((kind === 'return' || kind === 'delete') && row.google_sub !== identity.sub)
    return { error: 'credentials' } as const
  if ((kind === 'new' || kind === 'link') && paused()) return { error: 'disabled' } as const
  const account = await importSummary(db, player)
  const view: GooglePreview = {
    operation,
    kind,
    ...(row.username && { username: row.username }),
    name: row.display_name ?? gameplayName(row),
    player: visible(account),
  }
  if (kind === 'new' && identity.name && permittedName(identity.name)) view.googleName = identity.name
  const versions = [account.version]
  if (player !== id) {
    const guest = await importSummary(db, id)
    versions.push(guest.version)
    if (
      guest.played ||
      guest.today !== 'new' ||
      guest.streak ||
      (await db.query('select 1 from championship.matches where daily_player=$1 limit 1', [id])).rowCount
    ) {
      const merged = await importSummary(db, player, id)
      versions.push(merged.version)
      view.guest = visible(guest)
      view.merged = visible(merged)
    }
  }
  return { view, hash: digest(JSON.stringify([view, versions])) }
}

export async function verifyAttempt(
  id: string,
  key: string,
  nonce: string,
  credential: string,
): Promise<Result> {
  const bound = [nonce, id, digest(key)]
  const where = `nonce=$1 and initiator=$2 and session_digest=$3 and operation is null and expires_at>clock_timestamp()`
  const {
    rows: [attempt],
  } = await pool.query<Attempt>(
    `select nonce,purpose,target,proof_digest
    from championship.google_attempts where ${where}`,
    bound,
  )
  if (!attempt) return { error: 'stale' }
  // Certificate retrieval happens outside database transactions.
  const identity = await verifyGoogle(credential, nonce)
  if (!identity) return { error: 'google' }
  return tx<Result>(async (db) => {
    const {
      rows: [existing],
    } = await db.query<{ player: string }>('select player from championship.accounts where google_sub=$1', [
      identity.sub,
    ])
    if (attempt.purpose === 'link' && existing) return { error: 'linked' }
    if (attempt.purpose === 'signin') attempt.target = existing?.player ?? null
    if (attempt.purpose === 'delete' && existing?.player !== id) return { error: 'credentials' }
    const busy = await lockPlayers(db, [id, attempt.target ?? id])
    if (busy) return { error: busy }
    if ((await playerFor(key, db)) !== id) return { error: 'session' }
    const operation = randomUUID()
    const snapshot = await preview(db, id, attempt, identity, operation)
    if (snapshot.error) return { error: snapshot.error }
    const saved = await db.query(
      `update championship.google_attempts set operation=$4,target=$5,identity_claims=$6,preview_digest=$7
       where ${where}`,
      [...bound, operation, attempt.target, identity, snapshot.hash],
    )
    if (!saved.rowCount) return { error: 'stale' }
    return { data: { preview: snapshot.view } }
  })
}

export function confirmGoogle(
  id: string,
  key: string,
  action: { operation: string; choice: GoogleChoice } & Names,
) {
  return tx<Result>(async (db) => {
    const params = [action.operation, id, digest(key)]
    const valid = `operation=$1 and initiator=$2 and session_digest=$3 and expires_at>clock_timestamp()`
    const {
      rows: [attempt],
    } = await db.query<Verified>(`select * from championship.google_attempts where ${valid}`, params)
    if (!attempt) return { error: 'stale' }
    let player = attempt.target ?? id
    const busy = await lockPlayers(db, [id, player])
    if (busy) return { error: busy }
    if ((await playerFor(key, db)) !== id) return { error: 'session' }
    const identity = attempt.identity_claims
    const snapshot = await preview(db, id, attempt, identity, action.operation)
    if (snapshot.error) return { error: snapshot.error }
    if (snapshot.hash !== attempt.preview_digest) return { error: 'stale' }
    const { kind, guest } = snapshot.view
    const { choice } = action
    if (
      kind === 'delete'
        ? choice !== 'delete'
        : kind === 'new'
          ? choice !== 'save' && choice !== 'fresh'
          : guest
            ? choice !== 'separate' && choice !== 'import'
            : choice !== 'save'
    )
      return { error: 'invalid' }
    if (choice === 'import' && paused()) return { error: 'disabled' }
    const choosingNames = kind === 'new' || kind === 'link'
    if (!choosingNames && (action.username !== undefined || action.name !== undefined))
      return { error: 'invalid' }
    const names = choosingNames
      ? resolveNames(action, snapshot.view, snapshot.view.username ?? snapshot.view.name)
      : undefined
    if (names && 'error' in names) return names
    const consumed = await db.query(`delete from championship.google_attempts where ${valid}`, params)
    if (!consumed.rowCount) return { error: 'stale' }
    if (kind === 'delete') {
      if (!(await deleteGuest(db, id, true))) return { error: 'active' }
      // A second browser may have previewed a new signup before this account
      // existed. Such a preview has no target foreign key to cascade on delete.
      await db.query("delete from championship.google_attempts where identity_claims->>'sub'=$1", [
        identity.sub,
      ])
      return { session: null }
    }
    if (names) {
      if (choice === 'fresh') {
        player = randomUUID()
        await insertGuest(db, player)
      }
      await setUsername(db, player, names.username)
      if (kind === 'new') {
        await db.query(
          `insert into championship.accounts(player,google_sub,email,google_name,display_name,linked_at,eligible_from_week)
            values($1,$2,$3,$4,$5,now(),$6)`,
          [player, identity.sub, identity.email, identity.name, names.display, calendar(now()).season],
        )
      } else {
        await db.query(
          `update championship.accounts set google_sub=$2,email=$3,google_name=$4,display_name=$5,
            linked_at=now(),password_hash=null,recovery_hash=null where player=$1`,
          [player, identity.sub, identity.email, identity.name, names.display],
        )
      }
    } else {
      await db.query('update championship.accounts set email=$2,google_name=$3 where player=$1', [
        player,
        identity.email,
        identity.name,
      ])
    }
    if (kind !== 'return') await revoke(db, player)
    if (choice === 'import') {
      await importGuest(db, player, id)
      await revoke(db, id)
    }
    const separate = player !== id && choice !== 'import'
    if (separate) await db.query("select pg_notify('championship_revoked',$1)", [id])
    return issue(db, player, undefined, separate)
  })
}
