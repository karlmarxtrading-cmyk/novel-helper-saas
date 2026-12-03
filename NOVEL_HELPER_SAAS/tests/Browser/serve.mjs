// Starts PHP's built-in server for the E2E instance (Laravel's own router script).
import { spawn } from 'node:child_process'
import path from 'node:path'
import { ROOT, PORT, env } from './env.mjs'

const router = path.join(ROOT, 'vendor', 'laravel', 'framework', 'src', 'Illuminate', 'Foundation', 'resources', 'server.php')
const child = spawn(process.env.PHP_BINARY || 'php', ['-S', `127.0.0.1:${PORT}`, router], {
  cwd: path.join(ROOT, 'public'),
  env: { ...process.env, ...env, PHP_CLI_SERVER_WORKERS: '4' },
  stdio: ['ignore', 'ignore', 'inherit'],
})
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { child.kill(); process.exit(0) })
child.on('exit', (code) => process.exit(code ?? 0))
