import { setTimeout as delay } from 'node:timers/promises'
import { once } from 'node:events'
import type { WebSocket } from 'ws'
import { quizzes, type Action, type Message } from '../shared/game.js'
import { fixture, login, connect } from '../tests/fixture.js'

const count = Number(process.argv[2] || 1000)
if (!Number.isInteger(count) || count < 2 || count > 10000 || count % 2)
  throw Error('Pass an even number between 2 and 10000')
const { ports, stop, db } = await fixture()
const sockets: WebSocket[] = []
const latency: number[] = [],
  queue: number[] = [],
  lag: number[] = []
let failed = 0,
  played = 0,
  answers = 0,
  finishing = false
const started = Date.now()
function stats(a: number[]) {
  if (!a.length) return null
  a.sort((x, y) => x - y)
  return {
    n: a.length,
    p50: a[Math.floor(a.length * 0.5)],
    p95: a[Math.floor(a.length * 0.95)],
    p99: a[Math.floor(a.length * 0.99)],
    max: a.at(-1),
  }
}
const pulse = setInterval(() => {
  for (const socket of active) if (socket.readyState === 1) socket.send('{"type":"pulse"}')
}, 6000)
const active = new Set<WebSocket>()
const go: (() => void)[] = []
const timers = new Set<NodeJS.Timeout>()
async function spawnPlayer(i: number) {
  const quiz = quizzes[Math.floor(i / 2) % quizzes.length]
  const port = ports[i % ports.length]
  const socket = connect(port, await login(port))
  sockets.push(socket)
  const send = (a: Action) => socket.send(JSON.stringify(a))
  let current = -1,
    sent = 0,
    enqueued = 0,
    expected = 0,
    ended = false
  function error(s: string) {
    if (ended || finishing) return
    ended = true
    if (failed++ < 4) console.error(s)
    active.delete(socket)
  }
  socket.on('error', (e) => error(e.message))
  socket.on('close', (code) => error('closed ' + code))
  socket.on('message', (data) => {
    const { view: v, error: e } = JSON.parse(data.toString()) as Message
    if (e) return error(e)
    if (!v || !('id' in v)) return
    if (v.quiz !== quiz || v.category !== (quiz === 'sprint' || quiz === 'maths' ? 'maths' : 'gk'))
      return error('wrong quiz')
    if (v.sprint && sent && (v.round > current || v.sprint.paused || v.phase === 'done')) {
      latency.push(Date.now() - sent)
      sent = 0
    }
    if (v.phase === 'paired') {
      queue.push(Date.now() - enqueued)
      send({ type: 'ready', id: v.id })
    } else if (v.phase === 'round' && v.round !== current) {
      if (expected) lag.push(Date.now() - expected)
      current = v.round
      const humanDelay = count > 2000 ? 2000 + Math.random() * 6000 : 600 + Math.random() * 1700
      const wait = Math.max(0, v.starts - Date.now()) + humanDelay
      if (v.sprint && Date.now() + wait >= v.due - 250) return
      const t = setTimeout(() => {
        timers.delete(t)
        sent = Date.now()
        answers++
        send({ type: 'answer', id: v.id, choice: i % 4, round: current })
      }, wait)
      timers.add(t)
    } else if (v.phase === 'aborted') error('aborted')
    else if (v.phase === 'done') {
      if (v.reason !== 'ranked') error('unexpected reason ' + v.reason)
      else if (!v.profile || v.profile.played !== 1 || v.profile.totalPoints !== v.earnedPoints)
        error('unexpected profile')
      else {
        ended = true
        played++
        active.delete(socket)
      }
    } else if (!v.sprint && (v.phase === 'reveal' || (v.phase === 'round' && v.choice !== null))) {
      if (sent) latency.push(Date.now() - sent)
      sent = 0
      if (v.phase === 'reveal') expected = v.due
    }
  })
  await once(socket, 'open')
  go[i] = () => {
    enqueued = Date.now()
    active.add(socket)
    send({ type: 'join', lang: i % 2 ? 'hi' : 'en', mode: 'live', quiz })
  }
}
try {
  for (let i = 0; i < count; i += 50) {
    await Promise.all(Array.from({ length: Math.min(count - i, 50) }, (_, n) => spawnPlayer(i + n)))
    await delay(30)
  }
  console.log('Connected', sockets.length, 'clients to two game processes in', Date.now() - started, 'ms')
  for (let i = 0; i < count; i += 50) {
    for (const begin of go.slice(i, i + 50)) begin()
    await delay(count > 2000 ? 200 : 100)
  }
  const limit = Date.now() + 95000
  while (played + failed < count && Date.now() < limit) {
    await delay(1000)
    if (Math.floor((Date.now() - started) / 1000) % 10 === 0)
      console.log({ pairedPlayers: queue.length, played, failed, answers })
  }
  const result = await db.query(
    'select count(*)::int players,count(distinct match_id)::int matches from championship.results where ranked',
  )
  console.log(
    JSON.stringify(
      {
        connections: count,
        elapsedMs: Date.now() - started,
        played,
        failed,
        acksMs: stats(latency),
        matchFoundMs: stats(queue),
        afterRevealMs: stats(lag),
        ranked: result.rows[0],
      },
      null,
      2,
    ),
  )
  if (
    played !== count ||
    failed ||
    latency.length !== answers ||
    answers < 5 * count ||
    result.rows[0].players !== count
  )
    process.exitCode = 1
} finally {
  finishing = true
  clearInterval(pulse)
  timers.forEach((t) => clearTimeout(t))
  sockets.forEach((s) => s.terminate())
  await stop()
}
