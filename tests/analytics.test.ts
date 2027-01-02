import test from 'node:test'
import assert from 'node:assert/strict'
import { acquisition, type Play, type Track } from '../web/src/analytics.js'
import { createGameAnalytics } from '../web/src/gameAnalytics.js'
import type { MatchView, View } from '../shared/game.js'

test('Acquisition distinguishes websites, shared links, campaigns and unknown sources', () => {
  const url = new URL('https://quiz.test/?ref=match&quiz=gk&utm_medium=social&gclid=private')
  assert.deepEqual(acquisition(url, 'https://news.example.org/a?query=private'), {
    source: 'match_share',
    referring_domain: 'news.example.org',
    is_match_link: true,
    utm_medium: 'social',
  })
  url.search = '?utm_source=club&utm_campaign=player%40example.org'
  assert.deepEqual(acquisition(url, ''), {
    source: 'club',
    referring_domain: 'direct_or_unknown',
    is_match_link: false,
    utm_source: 'club',
  })
  url.search = ''
  assert.equal(acquisition(url, 'https://blog.test/path').source, 'blog.test')
  for (const referrer of ['', 'bad url', 'https://quiz.test/', 'file:///somewhere'])
    assert.equal(acquisition(url, referrer).source, 'direct_or_unknown')
})

const live: Play = {
  quiz: 'maths',
  language: 'hi',
  mode: 'live',
  entry_point: 'home',
  is_open_match: false,
}
const home: View = {
  phase: 'home',
  season: 'week',
  profile: { account: 'guest', name: 'private-user', played: 0, totalPoints: 0, wins: 0, losses: 0, draws: 0 },
}
const queue: View = { ...home, phase: 'queue', quiz: 'maths', since: 1000 }
const game: MatchView = {
  id: 'internal-match-id',
  quiz: 'maths',
  mode: 'live',
  phase: 'round',
  category: 'maths',
  round: 0,
  starts: 2000,
  due: 27000,
  elapsed: 0,
  duration: 25000,
  lang: 'hi',
  season: 'week',
  players: ['private-user', 'private-opponent'],
  scores: [],
  choice: null,
  question: { stem: 'private', options: [] },
}
function harness() {
  const events: { name: string; props: Record<string, unknown> }[] = []
  const track: Track = (name, props) => events.push({ name, props })
  const values = new Map<string, string>()
  const load = () =>
    createGameAnalytics(track, {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
      removeItem: (key) => values.delete(key),
    })
  return { tracker: load(), load, events, names: () => events.map((e) => e.name) }
}

test('Instant pairing, repeated sync, refresh and Back home count one complete attempt', () => {
  const { tracker, load, events, names } = harness()
  tracker.play({ ...live, is_open_match: true })
  tracker.receive({ view: { ...game, phase: 'paired' }, now: 1100 })
  tracker.receive({ view: game, now: 2000 })
  const next = load()
  next.receive({ view: game, now: 2100 })
  const result = { ...game, phase: 'done', verdict: 'win', elapsed: 52000 } as const
  next.receive({ view: result, now: 54000 })
  load().receive({ view: result, now: 55000 })
  next.sent({ type: 'cancel' }, result)
  next.receive({ view: home, now: 56000 })
  assert.deepEqual(names(), ['play_clicked', 'search_started', 'match_started', 'match_completed'])
  assert.equal(events[1].props.is_queued, false)
  assert.equal(events[3].props.duration_ms, 52000)
  assert.equal(new Set(events.map((e) => e.props.attempt_id)).size, 1)
  assert.doesNotMatch(JSON.stringify(events), /internal-match-id|private|question|choice/)
})

test('Failed joins, a stale opening and a confirmed cancellation', () => {
  const { tracker, load, events, names } = harness()
  tracker.play({ ...live, is_open_match: true })
  tracker.receive({ error: 'filled', view: home, now: 900 })
  tracker.play(live)
  tracker.receive({ view: queue, now: 1000 })
  const restored = load()
  restored.receive({ view: queue, now: 2000 })
  restored.play({ ...live, quiz: 'gk', entry_point: 'queue', is_open_match: true })
  restored.receive({ error: 'filled', view: queue, now: 5100 })
  restored.sent({ type: 'cancel' }, queue)
  assert.deepEqual(names(), ['play_clicked', 'play_clicked', 'search_started', 'play_clicked'])
  restored.receive({ view: home, now: 5700 })
  assert.deepEqual(names().slice(4), ['search_cancelled'])
  assert.equal(events[4].props.wait_ms, 4700)
  assert.equal(events[4].props.attempt_id, events[2].props.attempt_id)
})

test('An automatic bot game completes the live search attempt without a second click or a cancellation', () => {
  const { tracker, load, events, names } = harness()
  tracker.play(live)
  tracker.receive({ view: queue, now: 1100 })
  const restored = load()
  restored.receive({ view: queue, now: 8000 })
  const bot = { ...game, mode: 'bot' } as const
  restored.receive({ view: { ...bot, phase: 'paired' }, now: 16100 })
  restored.receive({ view: bot, now: 16500 })
  const next = load()
  next.receive({ view: bot, now: 18000 })
  next.receive({ view: { ...bot, phase: 'done', verdict: 'win', elapsed: 42000 }, now: 58500 })
  assert.deepEqual(names(), ['play_clicked', 'search_started', 'match_started', 'match_completed'])
  assert.equal(new Set(events.map((e) => e.props.attempt_id)).size, 1)
  assert.equal(events[1].props.is_queued, true)
  for (const { props } of events.slice(2)) {
    assert.equal(props.mode, 'bot')
    assert.equal(props.entry_point, 'queue')
    assert.equal(props.is_open_match, false)
    assert.equal(props.wait_ms, 15100)
  }
})

test('Queue offers preserve the original search and report the actual match when pairing races a tap', () => {
  for (const outcome of ['alternate', 'original'] as const) {
    const { tracker, events, names } = harness()
    tracker.play(live)
    tracker.receive({ view: queue, now: 1100 })
    const alternate = outcome === 'alternate'
    tracker.play({ ...live, entry_point: 'queue', quiz: 'sprint', is_open_match: true })
    const actual: MatchView = {
      ...game,
      quiz: alternate ? 'sprint' : 'maths',
    }
    tracker.receive({ view: actual, now: 6000 })
    if (!alternate) tracker.sent({ type: 'leave', id: game.id }, actual)
    tracker.receive({ view: { ...actual, phase: 'aborted' }, now: 6200 })
    assert.deepEqual(names(), [
      'play_clicked',
      'search_started',
      'play_clicked',
      'match_started',
      'match_aborted',
    ])
    assert.equal(events[3].props.entry_point, outcome === 'original' ? 'home' : 'queue')
    assert.equal(events[3].props.mode, actual.mode)
    assert.equal(events[3].props.quiz, actual.quiz)
    assert.equal(events[3].props.starting_quiz, 'maths')
    assert.equal(events[3].props.wait_ms, 5000)
    assert.equal(events[4].props.leave_requested, !alternate)
    assert.equal(events[4].props.had_started, true)
    assert.equal(new Set(events.map((e) => e.props.attempt_id)).size, 1)
  }
})

test('A late cancellation and pairing timeout do not look like a voluntary exit or a played match', () => {
  const { tracker, events, names } = harness()
  tracker.play(live)
  tracker.receive({ view: queue, now: 1100 })
  tracker.sent({ type: 'cancel' }, queue)
  tracker.receive({ view: { ...game, phase: 'paired' }, now: 2000 })
  tracker.receive({ view: { ...game, phase: 'aborted' }, now: 14000 })
  assert.deepEqual(names(), ['play_clicked', 'search_started', 'match_aborted'])
  assert.equal(events[2].props.had_started, false)
  assert.equal(events[2].props.leave_requested, false)
})

test('Resuming a daily quiz preserves its own attempt while the player completes a bot match', () => {
  const { tracker, load, events, names } = harness()
  tracker.dailyEvent('2026-12-26', 'en')
  tracker.dailyEvent('2026-12-26', 'en', { started: true })
  tracker.play({ ...live, mode: 'bot', quiz: 'bollywood' })
  const bot = { ...game, quiz: 'bollywood', mode: 'bot' } as const
  tracker.receive({ now: 2000, view: bot })
  tracker.receive({ now: 30000, view: { ...bot, phase: 'done', earnedPoints: 15, verdict: 'win' } })
  const restored = load()
  restored.dailyEvent('2026-12-26', 'en', {})
  restored.dailyEvent('2026-12-26', 'en', { completed: true, duration: 67000 })
  restored.dailyEvent('2026-12-26', 'en', {})
  assert.deepEqual(names(), [
    'play_clicked',
    'match_started',
    'play_clicked',
    'match_started',
    'match_completed',
    'match_completed',
  ])
  assert.equal(events[0].props.attempt_id, events[5].props.attempt_id)
  assert.notEqual(events[2].props.attempt_id, events[5].props.attempt_id)
  assert.equal(events[4].props.quiz, 'bollywood')
  assert.equal(events[5].props.mode, 'daily')
  for (const i of [0, 1, 5]) {
    assert.equal(events[i].props.quiz, 'bollywood')
    if (i) assert.equal(events[i].props.starting_quiz, 'bollywood')
  }
  assert.doesNotMatch(JSON.stringify(events), /private-|needs_team|earnedPoints|2026-12-26/)
})

test('An India daily that was already locked retains its quiz across the switch', () => {
  const { tracker, events } = harness()
  tracker.dailyEvent('2026-12-26', 'en', undefined, 'gk')
  tracker.dailyEvent('2026-12-26', 'en', { quiz: 'gk', started: true })
  tracker.dailyEvent('2026-12-26', 'en', { quiz: 'gk', completed: true, duration: 40000 })
  assert.deepEqual(
    events.map((e) => e.props.quiz),
    ['gk', 'gk', 'gk'],
  )
  assert.equal(events[2].props.starting_quiz, 'gk')
})

test('Private matches use the play funnel without public search events or private data', () => {
  const { tracker, names, events } = harness()
  tracker.play({ ...live, entry_point: 'friend' })
  tracker.receive({ view: { ...game, friend: true, phase: 'paired' }, now: 1020 })
  tracker.receive({ view: { ...game, friend: true }, now: 2000 })
  tracker.receive({
    view: { ...game, friend: true, phase: 'done', elapsed: 40000, verdict: 'draw' },
    now: 42000,
  })
  assert.deepEqual(names(), ['play_clicked', 'match_started', 'match_completed'])
  for (const { props } of events) {
    assert.equal(props.entry_point, 'friend')
    assert.equal(props.mode, 'live')
    assert.equal(props.attempt_id, events[0].props.attempt_id)
    assert.ok(!('wait_ms' in props))
    assert.doesNotMatch(JSON.stringify(props), /private-|internal-match|token|password|username/)
  }
})

test('A private rematch survives a reload without counting the previous result or a public search', () => {
  const { tracker, load, events, names } = harness()
  const selection = { ...live, entry_point: 'friend' } as const
  const result = { ...game, friend: true, phase: 'done' } as const
  const waiting = { ...result, rematch: { status: 'waiting', until: 120000 } } as const
  tracker.play(selection)
  tracker.sent({ type: 'rematch', id: result.id }, result)
  tracker.receive({ view: waiting, now: 1000 })
  tracker.sent({ type: 'cancelRematch', id: result.id }, waiting)
  tracker.receive({ view: { ...result, rematch: { status: 'open', until: 120000 } }, now: 2000 })
  tracker.play(selection)
  tracker.sent({ type: 'rematch', id: result.id }, result)
  tracker.receive({ view: waiting, now: 3000 })
  const restored = load()
  restored.receive({ view: waiting, now: 4000 })
  const next = { ...game, id: 'private-rematch', friend: true }
  restored.receive({ view: { ...next, phase: 'paired' }, now: 5000 })
  restored.receive({ view: next, now: 6000 })
  restored.receive({ view: { ...next, phase: 'done' }, now: 46000 })
  assert.deepEqual(names(), ['play_clicked', 'play_clicked', 'match_started', 'match_completed'])
  assert.notEqual(events[0].props.attempt_id, events[1].props.attempt_id)
  for (const { props } of events.slice(1)) {
    assert.equal(props.attempt_id, events[1].props.attempt_id)
    assert.equal(props.entry_point, 'friend')
    assert.equal(props.is_open_match, false)
    assert.ok(!('wait_ms' in props))
    assert.doesNotMatch(JSON.stringify(props), /private-|internal-match/)
  }
})
