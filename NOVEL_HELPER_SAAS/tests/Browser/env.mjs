// Environment for the E2E portal instance. Synthetic payment data only; never a real account.
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
export const PORT = Number(process.env.E2E_PORT || 8765)
export const BASE = `http://127.0.0.1:${PORT}`
export const DATA = path.join(ROOT, 'storage', 'e2e')
export const DB = path.join(DATA, 'e2e.sqlite')
export const MAILBOX = path.join(DATA, 'mailbox.eml')
export const SMTP_PORT = PORT + 1
export const STATE = path.join(DATA, 'state.json')
export const LOG = path.join(ROOT, 'storage', 'logs', 'laravel.log')

export const env = {
  APP_ENV: 'local',
  APP_DEBUG: 'false',
  APP_URL: BASE,
  // Fixed, public E2E-only key (32 bytes). Not used anywhere else.
  APP_KEY: 'base64:' + Buffer.from('e2e-only-key-not-a-secret-32byte').toString('base64'),
  APP_LOCALE: 'id',
  DB_CONNECTION: 'sqlite',
  DB_DATABASE: DB,
  SESSION_DRIVER: 'database',
  SESSION_SECURE_COOKIE: 'false',
  CACHE_STORE: 'database',
  QUEUE_CONNECTION: 'sync',
  MAIL_MAILER: 'smtp',
  MAIL_HOST: '127.0.0.1',
  MAIL_PORT: String(SMTP_PORT),
  MAIL_URL: `smtp://127.0.0.1:${SMTP_PORT}`,
  MAIL_USERNAME: '',
  MAIL_PASSWORD: '',
  MAIL_FROM_ADDRESS: 'test@novel-helper.invalid',
  LOG_CHANNEL: 'single',
  TRUSTED_HOSTS: '',
  PAYMENTS_ENABLED: 'true',
  PAYMENT_PROFILE: 'SYNTHETIC_TEST',
  PREMIUM_PLAN_VERSION: 'e2e-1',
  PREMIUM_DURATION_DAYS: '30', // E2E fixture only — NOT a product decision (D01 is open)
  PAYMENT_POLICY_VERSION: 'e2e-draft',
  STUDIO_DIST_PATH: path.join(ROOT, 'studio-dist'),
}
