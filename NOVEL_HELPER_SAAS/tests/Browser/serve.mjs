// Starts PHP's built-in server for the E2E instance (Laravel's own router script).
import { spawn } from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'
import { pipeline } from 'node:stream'
import { SMTPServer } from 'smtp-server'
import { ROOT, PORT, DATA, SMTP_PORT, MAILBOX, env } from './env.mjs'

// Deliver verification and reset links only to a temporary loopback inbox.
fs.mkdirSync(DATA, {recursive:true})
fs.writeFileSync(MAILBOX, '', {mode:0o600})
const inbox = new SMTPServer({
  disabledCommands: ['AUTH', 'STARTTLS'],
  authOptional: true,
  onRcptTo(address, session, callback) {
    callback(/@e2e\.test$/i.test(address.address) ? null : new Error('Only E2E recipients are accepted'))
  },
  onData(stream, session, callback) {
    pipeline(stream, fs.createWriteStream(MAILBOX, {flags:'a'}), callback)
  },
})
await new Promise((resolve, reject) => {
  inbox.once('error', reject)
  inbox.listen(SMTP_PORT, '127.0.0.1', resolve)
})
const router = path.join(ROOT, 'vendor', 'laravel', 'framework', 'src', 'Illuminate', 'Foundation', 'resources', 'server.php')
const child = spawn(process.env.PHP_BINARY || 'php', ['-S', `127.0.0.1:${PORT}`, router], {
  cwd: path.join(ROOT, 'public'),
  env: { ...process.env, ...env, PHP_CLI_SERVER_WORKERS: '4' },
  stdio: ['ignore', 'ignore', 'inherit'],
})
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { child.kill(); process.exit(0) })
child.on('exit', (code) => process.exit(code ?? 0))
