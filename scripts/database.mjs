import { existsSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
const local = resolve('.local')
const dir = resolve(local, 'pg')
const bin =
  process.env.PG_BIN ||
  (existsSync('/opt/homebrew/opt/postgresql@17/bin/pg_ctl') ? '/opt/homebrew/opt/postgresql@17/bin/' : '')
const run = (cmd, args) => execFileSync(bin + cmd, args, { stdio: 'inherit' })
if (process.argv[2] === 'stop') {
  run('pg_ctl', ['-D', dir, 'stop'])
} else {
  mkdirSync(local, { recursive: true, mode: 0o700 })
  if (!existsSync(dir + '/PG_VERSION'))
    run('initdb', [
      '-D',
      dir,
      '--no-locale',
      '-E',
      'UTF8',
      '-U',
      'quiz',
      '--auth-local=trust',
      '--auth-host=reject',
    ])
  if (!existsSync(dir + '/postmaster.pid')) {
    // This development cluster is only accessible via a private Unix socket.
    run('pg_ctl', ['-D', dir, '-l', local + '/postgres.log', '-o', `-k "${local}" -h '' -p 55438`, 'start'])
  }
}
