import { randomBytes } from 'node:crypto'
import type { PoolClient } from 'pg'
import { isQuiz, type ActiveQuiz, type Lang } from '../../shared/game.js'
import type { FriendAction, FriendResponse, FriendView } from '../../shared/friends.js'
import { tx } from './db.js'
import { now } from './engine.js'
import { gameplayName, type PlayerAlias } from './rankings.js'
import { playerFor } from './accountStore.js'
import { startFriendMatch } from './service.js'

const lifetime = 10 * 60_000
const presence = 10_000
type Room = {
  token: string
  quiz: ActiveQuiz
  host: string
  guest: string | null
  host_lang: Lang
  guest_lang: Lang | null
  host_seen: string
  guest_seen: string | null
  expires_at: string
  revision: number
  match_id: string | null
}

export function parseFriend(body: string): FriendAction | undefined {
  let a
  try {
    a = JSON.parse(body)
  } catch {
    return
  }
  const language = a?.lang === 'en' || a?.lang === 'hi'
  if (a?.type === 'create' && isQuiz(a.quiz) && language)
    return { type: 'create', lang: a.lang, quiz: a.quiz }
  if (typeof a?.token !== 'string' || !/^[a-zA-Z0-9_-]{32}$/.test(a.token)) return
  if (a.type === 'accept' && language) return { type: 'accept', token: a.token, lang: a.lang }
  if (a.type === 'start' && Number.isSafeInteger(a.revision) && a.revision >= 0)
    return { type: 'start', token: a.token, revision: a.revision }
  if (a.type === 'status' || a.type === 'cancel' || a.type === 'leave')
    return { type: a.type, token: a.token }
}

const present = (seen: string | null, time: number) => Number(seen) > time - presence
function roleOf(room: Room, id: string): FriendView['role'] {
  return room.host === id ? 'host' : room.guest === id ? 'guest' : 'visitor'
}

async function describe(db: PoolClient, room: Room, id: string, time: number): Promise<FriendResponse> {
  const { rows } = await db.query<{ id: string } & PlayerAlias>(
    'select id,player_number,username,guest_alias from championship.guests where id in ($1,$2)',
    [room.host, room.guest],
  )
  const names = new Map(rows.map((p) => [p.id, gameplayName(p)]))
  const hostOnline = present(room.host_seen, time)
  const guestOnline = present(room.guest_seen, time)
  return {
    friend: {
      token: room.token,
      role: roleOf(room, id),
      quiz: room.quiz,
      revision: room.revision,
      phase: room.match_id ? 'started' : hostOnline && guestOnline ? 'ready' : 'waiting',
      host: names.get(room.host)!,
      guest: room.guest ? names.get(room.guest) : undefined,
      hostOnline,
      guestOnline,
      expiresAt: Number(room.expires_at),
    },
  }
}

export async function playFriend(id: string, a: FriendAction, key: string): Promise<FriendResponse> {
  return tx<FriendResponse>(async (db) => {
    // Lock players before invitations, always in id order. Public play takes
    // the same guest lock before retiring an invite. Recheck the guest and
    // revision after locking so a host never starts with a substitute player.
    const ids = [id]
    if (a.type === 'start') {
      const {
        rows: [current],
      } = await db.query<{ guest: string | null }>(
        'select guest from championship.friend_rooms where token=$1 and host=$2',
        [a.token, id],
      )
      if (current?.guest) ids.push(current.guest)
    }
    const { rows: players } = await db.query<{
      id: string
      queued_at: string | null
      match_id: string | null
      cooldown: string
    }>(
      'select id,queued_at,match_id,cooldown from championship.guests where id=any($1::uuid[]) order by id for update',
      [ids],
    )
    const me = players.find((p) => p.id === id)
    if (!me || (await playerFor(key, db)) !== id) return { error: 'session' }
    const managing = a.type === 'create' || a.type === 'accept'
    const { rows: rooms } = await db.query<Room>(
      `select * from championship.friend_rooms where token=$1 or ($2 and (host=$3 or guest=$3))
       order by token for update`,
      [a.type === 'create' ? null : a.token, managing, id],
    )
    const time = now()
    if (managing) {
      if (me.match_id || me.queued_at) return { error: 'busy' }
      if (+me.cooldown > time) return { error: 'cooldown' }
    }
    if (a.type === 'create') {
      const prior = rooms.find(
        (r) => r.host === id && !r.match_id && +r.expires_at > time && r.quiz === a.quiz,
      )
      if (prior) {
        const {
          rows: [room],
        } = await db.query<Room>(
          'update championship.friend_rooms set host_seen=$2,host_lang=$3 where token=$1 returning *',
          [prior.token, time, a.lang],
        )
        return describe(db, room, id, time)
      }
      await db.query('delete from championship.friend_rooms where host=$1 or guest=$1', [id])
      const {
        rows: [room],
      } = await db.query<Room>(
        `insert into championship.friend_rooms(token,quiz,host,host_lang,host_seen,expires_at)
         values($1,$2,$3,$4,$5,$6) returning *`,
        [randomBytes(24).toString('base64url'), a.quiz, id, a.lang, time, time + lifetime],
      )
      return describe(db, room, id, time)
    }
    const room = rooms.find((r) => r.token === a.token)
    if (!room || +room.expires_at <= time) return { error: 'closed' }
    const role = roleOf(room, id)
    if (room.match_id) {
      if (role === 'visitor' || me.match_id !== room.match_id) return { error: 'closed' }
      return describe(db, room, id, time)
    }
    if (role === 'visitor' && room.guest) return { error: 'full' }

    switch (a.type) {
      case 'cancel':
        if (role !== 'host') return { error: 'forbidden' }
        await db.query('delete from championship.friend_rooms where token=$1', [a.token])
        return {}
      case 'leave':
        if (role !== 'guest') return { error: 'forbidden' }
        await db.query(
          `update championship.friend_rooms set guest=null,guest_lang=null,guest_seen=null,
           revision=revision+1 where token=$1`,
          [a.token],
        )
        return {}
      case 'accept': {
        if (role === 'host') return { error: 'forbidden' }
        if (!present(room.host_seen, time)) return { error: 'offline' }
        // Do not silently abandon another active lobby in a different tab.
        const other = rooms.find((r) => r.token !== a.token)
        if (other) {
          const seen = other.host === id ? other.host_seen : other.guest_seen
          if (!other.match_id && +other.expires_at > time && present(seen, time)) return { error: 'busy' }
          await db.query('delete from championship.friend_rooms where token=$1', [other.token])
        }
        const {
          rows: [accepted],
        } = await db.query<Room>(
          `update championship.friend_rooms set guest=$2,guest_lang=$3,guest_seen=$4,
           revision=revision+case when guest is null then 1 else 0 end where token=$1 returning *`,
          [a.token, id, a.lang, time],
        )
        return describe(db, accepted, id, time)
      }
      case 'status': {
        if (role === 'visitor') return describe(db, room, id, time)
        const field = role === 'host' ? 'host_seen' : 'guest_seen'
        await db.query(`update championship.friend_rooms set ${field}=$2 where token=$1`, [a.token, time])
        room[field] = String(time)
        return describe(db, room, id, time)
      }
      case 'start':
        if (role !== 'host') return { error: 'forbidden' }
        if (!room.guest || !room.guest_lang || room.guest !== ids[1] || room.revision !== a.revision)
          return { error: 'stale' }
        if (!present(room.guest_seen, time) || !present(room.host_seen, time)) return { error: 'offline' }
        if (players.length !== 2 || players.some((p) => p.match_id || p.queued_at)) return { error: 'busy' }
        if (players.some((p) => +p.cooldown > time)) return { error: 'cooldown' }
        room.match_id = await startFriendMatch(
          db,
          room.quiz,
          room.host,
          room.guest,
          room.host_lang,
          room.guest_lang,
        )
        // Leave enough time for the second client to see a last-second start.
        await db.query(
          'update championship.friend_rooms set match_id=$2,expires_at=greatest(expires_at,$3) where token=$1',
          [room.token, room.match_id, time + 60_000],
        )
        return describe(db, room, id, time)
    }
  })
}
