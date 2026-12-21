import pg from 'pg'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

if (existsSync('.env')) process.loadEnvFile()
export const prod = process.env.NODE_ENV === 'production'
export function databaseConfig(url = process.env.DATABASE_URL): pg.ClientConfig {
  if (!url) {
    if (prod) throw Error('DATABASE_URL required')
    return { host: resolve('.local'), port: 55438, user: 'quiz', database: 'postgres' }
  }
  const target = new URL(url)
  if (target.port === '6543') throw Error('Use direct Postgres or a session pooler on 5432 for LISTEN')
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(target.hostname)
  if (!local) {
    const ca =
      process.env.DATABASE_CA_PEM?.replace(/\\n/g, '\n') ||
      (process.env.DATABASE_CA_PATH ? readFileSync(process.env.DATABASE_CA_PATH, 'utf8') : undefined)
    for (const key of ['ssl', 'sslmode', 'sslrootcert', 'sslcert', 'sslkey']) target.searchParams.delete(key)
    return {
      connectionString: target.href,
      ssl: {
        rejectUnauthorized: true,
        ...(ca ? { ca } : {}),
      },
    }
  }
  return { connectionString: url }
}
export const config = {
  ...databaseConfig(),
  connectionTimeoutMillis: 5000,
  keepAlive: true,
  application_name: 'smartest-state',
}
const max = Number(process.env.DB_POOL_SIZE || 8)
if (!Number.isInteger(max) || max < 1) throw Error('DB_POOL_SIZE must be a positive integer')
export const pool = new pg.Pool({ ...config, max, idleTimeoutMillis: 30000 })
pool.on('error', (e) => console.error('Pool connection lost', e.message))
export async function tx<T>(work: (db: pg.PoolClient) => Promise<T>) {
  const db = await pool.connect()
  try {
    await db.query('begin')
    const result = await work(db)
    await db.query('commit')
    return result
  } catch (e) {
    await db.query('rollback').catch(() => {})
    throw e
  } finally {
    db.release()
  }
}
