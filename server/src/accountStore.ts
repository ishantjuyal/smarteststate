import { createHash, randomUUID } from 'node:crypto'
import type { PoolClient } from 'pg'
import { pool } from './db.js'
import { now } from './engine.js'

export type Result =
  | {
      error:
        | 'active'
        | 'session'
        | 'credentials'
        | 'slow'
        | 'taken'
        | 'invalid'
        | 'disabled'
        | 'google'
        | 'linked'
        | 'name'
        | 'stale'
    }
  | { data: object }
  | { session: string | null; code?: string; keepGuest?: boolean }

export const digest = (s: string) => createHash('sha256').update(s).digest('hex')

// Never let a name determine ownership. A signed player ID stops working
// as soon as its player becomes an account or a source of imported history.
export async function playerFor(
  key: string,
  db: PoolClient | typeof pool = pool,
): Promise<string | undefined> {
  const r = await db.query<{ player: string }>(
    `select player from championship.account_sessions where id=$1 and expires_at>now()
     union all select g.id from championship.guests g where g.id=$1
       and not exists (select 1 from championship.accounts where player=g.id)
       and not exists (select 1 from championship.guest_imports where source=g.id)`,
    [key],
  )
  return r.rows[0]?.player
}

export async function revoke(db: PoolClient, player: string, only?: string) {
  await db.query(
    'delete from championship.account_sessions where player=$1 and ($2::uuid is null or id=$2)',
    [player, only],
  )
  await db.query("select pg_notify('championship_revoked',$1)", [player])
}

export async function issue(db: PoolClient, player: string, code?: string, keepGuest = false) {
  const session = randomUUID()
  await db.query('insert into championship.account_sessions(id,player) values ($1,$2)', [session, player])
  return { session, code, keepGuest }
}

export async function lockPlayers(db: PoolClient, ids: string[]) {
  const unique = [...new Set(ids)]
  const locked = await db.query(
    'select id from championship.guests where id=any($1::uuid[]) order by id for update',
    [unique],
  )
  if (locked.rowCount !== unique.length) return 'session' as const
  // A separate statement sees the latest committed game, invitation and owner.
  const busy = await db.query(
    `select 1 from championship.guests g left join championship.matches m on m.id=g.match_id
      where g.id=any($1::uuid[]) and (g.queued_at is not null or m.next_at is not null
        or (m.state->'rematch' ? 'by' and (m.state->'rematch'->>'until')::bigint > $2)
        or exists (select 1 from championship.friend_rooms f
          where (f.host=g.id or f.guest=g.id) and f.match_id is null and f.expires_at>$2))`,
    [unique, now()],
  )
  if (busy.rowCount) return 'active' as const
}

export async function deleteGuest(db: PoolClient, player: string, registered = false) {
  // Recheck after locking, including when a simultaneous claim just committed.
  const locked = await db.query('select id from championship.guests where id=$1 for update', [player])
  if (!locked.rowCount) return false
  const owned = await db.query<{ source: string }>(
    'select source from championship.guest_imports where player=$1',
    [player],
  )
  const ids = [player, ...owned.rows.map((r) => r.source)]
  const removed = await db.query(
    `delete from championship.guests g where id=$1
      and (exists(select 1 from championship.accounts where player=g.id))=$2
      and not exists(select 1 from championship.guest_imports where source=g.id)
      and queued_at is null and (match_id is null or exists(
        select 1 from championship.matches where id=g.match_id and next_at is null))`,
    [player, registered],
  )
  if (!removed.rowCount) return false
  if (owned.rowCount)
    await db.query('delete from championship.guests where id=any($1::uuid[])', [ids.slice(1)])
  await db.query('delete from championship.reports where guest=any($1::uuid[])', [ids])
  await db.query('delete from championship.events where guest=any($1::uuid[])', [ids])
  await db.query("select pg_notify('championship_revoked',$1)", [player])
  return true
}
