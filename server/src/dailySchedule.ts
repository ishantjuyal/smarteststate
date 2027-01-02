import type { PoolClient } from 'pg'
import { bollywood } from './bollywood.js'
import { calendar, now } from './engine.js'
import { tx } from './db.js'
import { approvedDaily, completeEditions, dailyDeck, releasedFilms, type Card } from './questions.js'

const reserveDays = 7
const dayMs = 86_400_000

// All replicas and the first-start recovery path take this lock before reading
// inventory. A second worker sees the entire committed schedule, including
// future reservations. No player, answer or score is needed to build an edition.
export async function prepareEditions(db: PoolClient, day: string, ahead = reserveDays) {
  await db.query("select pg_advisory_xact_lock(hashtext('championship.daily_editions'))")
  const { rows } = await db.query<{ day: string; id: string; stem: string }>(
    `select day::text, card->>'id' as id, card#>>'{en,stem}' as stem
     from championship.daily_editions cross join lateral jsonb_array_elements(deck) card`,
  )
  const saved = new Set(rows.map((row) => row.day))
  const used = new Set(rows.map((row) => row.id))
  const normalize = (s: string) =>
    s
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '')
  const prompts = new Set(rows.filter((row) => row.stem).map((row) => normalize(row.stem)))
  const stock = approvedDaily.filter((f) => !used.has(f.id) && !prompts.has(normalize(f.stem)))
  const dates: string[] = []
  const decks: Card[][] = []
  const midnight = Date.parse(day + 'T00:00:00+05:30')
  for (let offset = 0; offset <= ahead; offset++) {
    const date = calendar(midnight + offset * dayMs).day
    if (saved.has(date)) continue
    const cards = dailyDeck(used, stock)
    if (!cards) break
    for (const card of cards) used.add(card.id)
    dates.push(date)
    decks.push(cards)
    saved.add(date)
  }
  if (dates.length) {
    await db.query(
      `insert into championship.daily_editions (day,deck)
       select * from unnest($1::date[], $2::jsonb[]) on conflict(day) do nothing`,
      [dates, decks.map((cards) => JSON.stringify(cards))],
    )
  }
  const closed = new Set(rows.filter((r) => r.day < day).map((r) => r.id))
  // A legacy edition can still contain questions from the original match pool.
  const reserved = new Set(rows.filter((r) => r.day >= day).map((r) => r.id))
  const spareDays = completeEditions(stock.filter((f) => !used.has(f.id)))
  return { dates, closed, reserved, ready: saved.has(day), spareDays }
}

// A restart picks up any missed rollover. Dates are selected by the server,
// never from client-supplied dates. Only publish a cache after its commit.
let lastDay: string | undefined
let unavailableDay: string | undefined
export function dailyUnavailable(day: string) {
  return unavailableDay === day
}

let films = bollywood
export function matchFilms() {
  return films
}

export async function runDailyJob() {
  const { day } = calendar(now())
  if (lastDay === day) return
  const { dates, closed, reserved, spareDays, ready } = await tx((db) => prepareEditions(db, day))
  films = releasedFilms(closed, reserved)
  unavailableDay = ready ? undefined : day
  lastDay = day
  console.info('Big Ten schedule', { day, prepared: dates.length, spareDays, matchQuestions: films.length })
  if (!ready || spareDays < reserveDays)
    console.warn('Big Ten needs fresh questions', { day, ready, spareDays })
}

// The first player can recover a missing edition even during worker downtime.
// Always read back the saved shuffle, including after a concurrent insert.
export async function edition(db: PoolClient, day: string) {
  const read = async () =>
    (await db.query<{ deck: Card[] }>('select deck from championship.daily_editions where day=$1', [day]))
      .rows[0]?.deck
  const saved = await read()
  if (saved || dailyUnavailable(day)) return saved
  const { ready } = await prepareEditions(db, day, 0)
  return ready ? read() : undefined
}
