// Fresh, isolated E2E database (storage/e2e only), migrations, and the first Owner via the real command.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { ROOT, DATA, DB, STATE, env } from './env.mjs'

export default async function globalSetup() {
  fs.mkdirSync(DATA, { recursive: true })
  for (const f of [DB, DB + '-wal', DB + '-shm', STATE]) fs.rmSync(f, { force: true })
  fs.writeFileSync(DB, '')
  const run = (args) => execFileSync(process.env.PHP_BINARY || 'php', ['artisan', ...args, '--no-ansi'], { cwd: ROOT, env: { ...process.env, ...env }, encoding: 'utf8' })
  run(['migrate', '--force', '--no-interaction'])
  const out = run(['owner:bootstrap', 'owner@e2e.test', '--name=E2E Owner'])
  const lines = out.split(/\r?\n/).map((l) => l.trim())
  const temp = lines[lines.findIndex((l) => l.startsWith('Temporary password')) + 1]
  if (!temp || temp.length < 12) throw new Error('owner:bootstrap did not print a temporary password:\n' + out)
  fs.writeFileSync(STATE, JSON.stringify({ ownerTemp: temp }))
}
