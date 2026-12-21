import { readdirSync, readFileSync } from 'node:fs'
import pg from 'pg'
import { databaseConfig } from './db.js'
const dir = 'supabase/migrations'
const url = process.env.MIGRATION_URL || process.env.DATABASE_URL
if (url && !['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname))
  throw Error('Use the Supabase CLI to preview and apply hosted migrations')
const db = new pg.Client(databaseConfig(url))
await db.connect()
try {
  await db.query('begin')
  await db.query("select pg_advisory_xact_lock(hashtext('championship-migration'))")
  // This runner is for local Postgres. Supabase tracks its own migration history.
  if (!(await db.query("select to_regnamespace('championship') as schema")).rows[0].schema) {
    await db.query('create schema championship; revoke all on schema championship from public')
  }
  await db.query(
    `create table if not exists championship.migrations(name text primary key, applied_at timestamptz default now())`,
  )
  for (const name of readdirSync(dir)
    .filter((s) => /^\d+_championship(?:_\w+)?\.sql$/.test(s))
    .sort()) {
    if ((await db.query('select 1 from championship.migrations where name=$1', [name])).rowCount) continue
    await db.query(readFileSync(dir + '/' + name, 'utf8'))
    await db.query('insert into championship.migrations(name) values($1)', [name])
    console.log('Applied', name)
  }
  await db.query('commit')
} finally {
  await db.end()
}
