import { spawn, execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
if (existsSync('.env')) process.loadEnvFile()
if (!process.env.DATABASE_URL) {
  execFileSync(process.execPath, ['scripts/database.mjs', 'start'], { stdio: 'inherit' })
  execFileSync('npm', ['run', 'db:migrate'], { stdio: 'inherit' })
}
const children = ['dev:api', 'dev:web'].map((script) =>
  spawn('npm', ['run', script], { stdio: 'inherit', detached: true }),
)
let stopping = false
function stop(code) {
  if (stopping) return
  stopping = true
  for (const child of children)
    if (child.pid && child.exitCode == null) {
      try {
        process.kill(-child.pid, 'SIGTERM')
      } catch {}
    }
  process.exitCode = code
}
children.forEach((child) => child.once('exit', (code) => stop(code ?? 1)))
process.on('SIGINT', () => stop(0))
process.on('SIGTERM', () => stop(0))
