import { readdirSync, readFileSync } from 'node:fs'
import pg from 'pg'
import { databaseConfig } from './db.js'
const dir = 'supabase/migrations'
const db = new pg.Client(databaseConfig(process.env.MIGRATION_URL || process.env.DATABASE_URL))
await db.connect()
try {
  await db.query('begin')
  await db.query("select pg_advisory_xact_lock(hashtext('championship-migration'))")
  await db.query(`create schema if not exists championship;
    revoke all on schema championship from public;
    create table if not exists championship.migrations(name text primary key, applied_at timestamptz default now())`)
  for (const name of readdirSync(dir)
    .filter((s) => s.endsWith('.sql'))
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
