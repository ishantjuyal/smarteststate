import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { sessionAuth } from '../server/src/auth.js'
import { OnlinePlayers } from '../server/src/online.js'
import { onlineWindowSeconds } from '../shared/game.js'

const auth = sessionAuth('online-test')
const t = 1800000000000
const ttl = onlineWindowSeconds * 1000

test('Online sessions deduplicate tabs and replicas, expire, and ignore late updates', () => {
  const one = new OnlinePlayers()
  const two = new OnlinePlayers()
  const guest = randomUUID()
  const a = auth.onlineKey(guest)
  const b = auth.onlineKey(randomUUID())
  assert.equal(one.visit(a, t), 1)
  assert.equal(one.visit(auth.onlineKey(guest), t + 1), 1)
  const updates = one.batches(t + 5)
  assert.equal(updates.length, 1)
  assert.equal(updates[0].includes(guest), false)
  assert.equal(JSON.parse(updates[0]).length, 1)
  two.receive(updates[0], t + 10)
  assert.deepEqual(two.batches(t + 11), []) // no rebroadcast
  assert.equal(two.visit(b, t + 12), 2)
  assert.equal(two.visit(a, t + 8000), 2)
  two.receive(updates[0], t + 9000)
  two.batches(t + ttl + 2000)
  assert.equal(two.visit(a, t + ttl + 2001), 1)
  two.batches(t + 3 * ttl)
  two.receive(updates[0], t + 3 * ttl + 1)
  assert.equal(two.visit(b, t + 3 * ttl + 2), 1)
})

test('A burst of online players shares bounded notifications across replicas', () => {
  const one = new OnlinePlayers()
  const two = new OnlinePlayers()
  for (let i = 0; i < 10000; i++) one.visit(auth.onlineKey(String(i)), t)
  for (const payload of one.batches(t + 1)) {
    assert.ok(Buffer.byteLength(payload) < 8000)
    two.receive(payload, t + 2)
  }
  assert.equal(two.visit(auth.onlineKey('0'), t + 3), 10000)
})
