import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import pg from 'pg'
import { resolve } from 'node:path'
import { WebSocket } from 'ws'
import { setTimeout as delay } from 'node:timers/promises'

export const origin = 'http://127.0.0.1:5173'
// Always use a new, isolated database on the project's local socket. No arbitrary load target.
export async function fixture(browserOrigin = origin, gatewaySecret = '') {
  const database = 'test_' + randomBytes(8).toString('hex')
  const host = resolve('.local')
  const admin = new pg.Client({ host, port: 55438, database: 'postgres', user: 'quiz' })
  await admin.connect()
  await admin.query('create database ' + database)
  // The split-host suite runs the compiled Railway service using the same limited
  // database permissions as a new Supabase project, with a disposable role name.
  const role = gatewaySecret ? 'pilot_' + randomBytes(8).toString('hex') : 'quiz'
  const url = 'postgresql://' + role + '@localhost:55438/' + database + '?host=' + encodeURIComponent(host)
  const env = {
    ...process.env,
    NODE_ENV: 'test',
    GATEWAY_SECRET: gatewaySecret,
    RAILWAY_ENVIRONMENT_ID: gatewaySecret ? 'test' : '',
    GEO_PROVIDER: 'cloudflare',
    SESSION_LIMIT: '50000',
    DATABASE_URL: url,
    MIGRATION_URL: 'postgresql://quiz@localhost:55438/' + database + '?host=' + encodeURIComponent(host),
    APP_ORIGIN: browserOrigin,
    HOST: '127.0.0.1',
    DB_POOL_SIZE: '8',
    SESSION_SECRET: randomBytes(32).toString('hex'),
  }
  const command = (name: string) =>
    gatewaySecret
      ? ['server/dist/server/src/' + name + '.js']
      : ['--import', 'tsx', 'server/src/' + name + '.ts']
  const db = new pg.Pool({ connectionString: url, max: 3 })
  const ports = [19471, 19472]
  const start = (port: number) =>
    spawn(process.execPath, command('main'), {
      env: { ...env, PORT: String(port) },
      stdio: 'inherit',
    })
  const procs: ReturnType<typeof start>[] = []
  async function stop() {
    await Promise.all(
      procs.map(async (p) => {
        if (p.exitCode == null && p.signalCode == null) {
          const end = once(p, 'exit')
          p.kill()
          await end
        }
      }),
    )
    await db.end()
    await admin.query('drop database ' + database + ' with (force)')
    if (gatewaySecret) await admin.query('drop role if exists ' + role)
    await admin.end()
  }
  try {
    execFileSync(process.execPath, command('migrate'), { env, stdio: 'inherit' })
    if (gatewaySecret) {
      // The app login is granted access only after the owner has initialized the tables.
      execFileSync(process.execPath, command('migrate'), { env, stdio: 'inherit' })
      const bootstrap = new pg.Client({ host, port: 55438, database, user: 'quiz' })
      await bootstrap.connect()
      try {
        await bootstrap.query('create role ' + role + ' login noinherit')
        await bootstrap.query(readFileSync('deploy/grants.sql', 'utf8').replace(/\bstate_game\b/g, role))
      } finally {
        await bootstrap.end()
      }
    }
    await Promise.all(
      ports.map(async (port) => {
        const p = start(port)
        procs.push(p)
        for (let i = 0; i < 100; i++) {
          await delay(80)
          if (p.exitCode !== null) throw Error('Backend exited')
          if (
            await fetch('http://127.0.0.1:' + port + '/api/health')
              .then((r) => r.ok)
              .catch(() => false)
          )
            return
        }
        throw Error('Server startup timeout')
      }),
    )
    return { db, ports, stop }
  } catch (e) {
    await stop()
    throw e
  }
}

export async function login(port: number) {
  const r = await fetch('http://127.0.0.1:' + port + '/api/session')
  if (!r.ok) throw Error('HTTP ' + r.status)
  return r.headers.get('set-cookie')!.split(';')[0]
}
export function connect(port: number, cookie: string) {
  return new WebSocket('ws://127.0.0.1:' + port + '/api/play', {
    origin,
    headers: { cookie },
    perMessageDeflate: false,
  })
}
