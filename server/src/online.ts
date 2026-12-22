import { onlineWindowSeconds } from '../../shared/game.js'

const windowMs = onlineWindowSeconds * 1000

// Site visits are independent of game heartbeats. Browsing the site in a
// second tab must never keep an abandoned queue or match alive.
export class OnlinePlayers {
  private seen = new Map<string, number>()
  private pending = new Map<string, number>()

  visit(key: string, time: number) {
    this.seen.set(key, time)
    this.pending.set(key, time)
    return this.seen.size
  }

  // Once per second, expire old sessions and share only local changes. Batches
  // of 150 timestamped keys stay below the PostgreSQL NOTIFY payload limit.
  batches(time: number) {
    for (const [key, last] of this.seen) {
      if (last <= time - windowMs) {
        this.seen.delete(key)
        this.pending.delete(key)
      }
    }
    const updates = [...this.pending]
    this.pending.clear()
    const batches: string[] = []
    for (let i = 0; i < updates.length; i += 150) {
      batches.push(JSON.stringify(updates.slice(i, i + 150)))
    }
    return batches
  }

  receive(payload: string, time: number) {
    for (const [key, last] of JSON.parse(payload)) {
      if (typeof key !== 'string' || !/^[\w-]{22}$/.test(key) || !Number.isSafeInteger(last)) continue
      const stamp = Math.min(last, time)
      if (stamp > time - windowMs && stamp > (this.seen.get(key) ?? 0)) this.seen.set(key, stamp)
    }
  }
}
