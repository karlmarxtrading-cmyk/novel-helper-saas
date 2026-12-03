import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

/**
 * SaaS adapter for the service worker (NHSA-03/NHSA-04/NHSA-12), exercised as
 * real code in a sandbox: install with the session cookie, refuse no-store,
 * and send studio navigations through the server gate while online.
 */
const root = join(__dirname, '..')
const scope = 'https://portal.test/studio/'
const shellBytes = new TextEncoder().encode('<!doctype html><title>shell</title>')
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')

function loadWorker(fetchImpl: (req: Request) => Promise<Response>) {
  const template = readFileSync(join(root, 'sw/service-worker.js'), 'utf8')
  const code = template
    .replace('__PRECACHE_MANIFEST__', JSON.stringify({ './': sha(shellBytes) }))
    .replace('__CACHE_VERSION__', '3.1.0-test')
  const stores = new Map<string, Map<string, Response>>()
  const caches = {
    open: async (name: string) => {
      if (!stores.has(name)) stores.set(name, new Map())
      const store = stores.get(name)!
      return {
        put: async (url: string, res: Response) => void store.set(typeof url === 'string' ? url : (url as Request).url, res),
        match: async (key: string | Request) => store.get(typeof key === 'string' ? key : key.url)?.clone(),
        keys: async () => [...store.keys()].map((url) => new Request(url)),
      }
    },
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  }
  const listeners: Record<string, (e: unknown) => void> = {}
  const requests: Request[] = []
  const self = {
    registration: { scope },
    location: { origin: 'https://portal.test' },
    addEventListener: (type: string, fn: (e: unknown) => void) => void (listeners[type] = fn),
    clients: { matchAll: async () => [], claim: async () => undefined },
    skipWaiting: async () => undefined,
  }
  const trackedFetch = (input: Request, init?: RequestInit) => {
    // A navigation request cannot be constructed in tests; it is modelled by a plain object with its url.
    const modelled = input as unknown as { url: string; redirect?: RequestRedirect }
    const req = input instanceof Request ? new Request(input, init) : new Request(typeof input === 'string' ? input : modelled.url, init ?? (modelled.redirect ? { redirect: modelled.redirect } : undefined))
    requests.push(req)
    return fetchImpl(req)
  }
  runInNewContext(code, { self, caches, fetch: trackedFetch, Request, Response, URL, crypto: globalThis.crypto, Map, Uint8Array, Array, Object, Error, AbortController, setTimeout, clearTimeout })
  const install = async () => {
    let done!: Promise<unknown>
    listeners.install!({ waitUntil: (p: Promise<unknown>) => (done = p) })
    return done
  }
  const navigate = async (url = scope) => {
    let answer: Promise<Response> | undefined
    const request = { url, method: 'GET', mode: 'navigate', cache: 'default', headers: new Headers(), redirect: 'manual' } as unknown as Request
    listeners.fetch!({ request, respondWith: (p: Promise<Response>) => (answer = p) })
    return answer
  }
  return { install, navigate, requests, stores }
}

const ok = (headers: Record<string, string> = { 'Cache-Control': 'private, no-cache' }) =>
  Object.defineProperty(new Response(shellBytes, { status: 200, headers }), 'type', { value: 'basic' })

describe('service worker SaaS adapter', () => {
  it('installs with the session cookie (same-origin) and accepts the gate\'s private responses', async () => {
    const w = loadWorker(async () => ok())
    await w.install()
    expect(w.requests[0]!.credentials).toBe('same-origin')
    expect(w.requests[0]!.redirect).toBe('error')
    expect([...w.stores.values()][0]!.size).toBe(1)
  })

  it('refuses to cache a no-store answer (what the gate sends with 401/403)', async () => {
    const w = loadWorker(async () => ok({ 'Cache-Control': 'no-store, private' }))
    await expect(w.install()).rejects.toThrow('Uncacheable asset')
  })

  it('refuses a denied install: nothing premium is cached', async () => {
    const w = loadWorker(async () => new Response('Premium required', { status: 403, headers: { 'Cache-Control': 'no-store' } }))
    await expect(w.install()).rejects.toThrow()
    expect([...w.stores.values()].every((s) => s.size === 0)).toBe(true)
  })

  it('online: a server refusal wins over the warm cache', async () => {
    let deny = false
    const w = loadWorker(async () => (deny ? new Response('Premium required', { status: 403, headers: { 'Cache-Control': 'no-store' } }) : ok()))
    await w.install()
    deny = true
    const res = await w.navigate()
    // Never the cached shell: a redirect to the portal's upgrade page (401 → login, likewise).
    expect(res!.status).toBe(302)
    expect(res!.headers.get('Location')).toBe('https://portal.test/account/upgrade?from=studio')
    expect(await res!.text()).not.toContain('PREMIUM')
  })

  it('online: a redirect to login/upgrade is passed to the browser', async () => {
    let deny = false
    const redirect = Object.defineProperty(new Response(null, { status: 200 }), 'type', { value: 'opaqueredirect' })
    const w = loadWorker(async () => (deny ? redirect : ok()))
    await w.install()
    deny = true
    expect((await w.navigate())!.type).toBe('opaqueredirect')
  })

  it('online: the gate request does not follow redirects (a followed 302 to /login must never look allowed)', async () => {
    let deny = false
    const w = loadWorker(async (req) => {
      if (!deny) return ok()
      // What a real browser does: with redirect 'follow' the 302 becomes a 200 login page.
      if (req.redirect !== 'manual') return Object.defineProperties(new Response('<form action="/login">', { status: 200 }), { redirected: { value: true }, url: { value: 'https://portal.test/login' } })
      return Object.defineProperty(new Response(null, { status: 200 }), 'type', { value: 'opaqueredirect' })
    })
    await w.install()
    deny = true
    const res = await w.navigate()
    expect(w.requests.at(-1)!.redirect).toBe('manual')
    expect(res!.type).toBe('opaqueredirect')
    expect(await res!.text()).not.toContain('PREMIUM')
  })

  it('online and allowed: serves the verified cached shell (updates still wait for the writer)', async () => {
    const w = loadWorker(async () => ok())
    await w.install()
    const res = await w.navigate()
    expect(res!.status).toBe(200)
    expect(await res!.text()).toContain('shell')
    expect(w.requests.at(-1)!.url).toBe(scope)
  })

  it('offline: the already-downloaded shell still opens (bytes on the device cannot be withdrawn)', async () => {
    let offline = false
    const w = loadWorker(async () => {
      if (offline) throw new TypeError('Failed to fetch')
      return ok()
    })
    await w.install()
    offline = true
    const res = await w.navigate()
    expect(res!.status).toBe(200)
  })

  it('a server error (5xx) falls back to the cached shell instead of locking the writer out', async () => {
    let fail = false
    const w = loadWorker(async () => (fail ? new Response('down', { status: 503 }) : ok()))
    await w.install()
    fail = true
    expect((await w.navigate())!.status).toBe(200)
  })
})

describe('SaaS copy and guard defaults', () => {
  it('the storage dialog no longer claims there is no account, and still says the manuscript stays local', () => {
    const text = readFileSync(join(root, 'src/i18n/messages/dialogs-StorageDialog.ts'), 'utf8')
    expect(text).not.toMatch(/There is no account, no server/)
    expect(text).toMatch(/never sent to it/)
    expect(text).toMatch(/tidak pernah dikirim ke sana/)
  })

  it('the inspection deterrent is on by default and fails open', () => {
    expect(readFileSync(join(root, 'src/workspace/prefs.ts'), 'utf8')).toMatch(/inspectDeterrent: true/)
    expect(readFileSync(join(root, 'src/app/inspectDeterrent.ts'), 'utf8')).toMatch(/fail-open/)
  })
})
