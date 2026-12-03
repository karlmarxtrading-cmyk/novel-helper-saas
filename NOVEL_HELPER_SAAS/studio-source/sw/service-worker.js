// Static assets only. The page owns manuscripts and the worker never reads their database.
const CACHE_PREFIX = 'novel-helper-shell-' + new URL(self.registration.scope).pathname + '-'
const CACHE_NAME = CACHE_PREFIX + '__CACHE_VERSION__'
const MANIFEST = __PRECACHE_MANIFEST__
const absolute = path => new URL(path, self.registration.scope).href
const assets = new Map(Object.entries(MANIFEST).map(([path, hash]) => [absolute(path), hash]))
const shell = absolute('./')

async function install() {
  const cache = await caches.open(CACHE_NAME)
  try {
    for (const [url, hash] of assets) {
      // SaaS adapter: the studio is served by an entitlement gate that needs the session cookie
      // (same-origin only). The gate answers `private, no-cache`; `private` is fine for this device's
      // own Cache API, `no-store` (what the gate sends with 401/403) is still refused.
      const response = await fetch(new Request(url, {cache: 'reload', priority: 'low', credentials: 'same-origin', redirect: 'error'}))
      if (!response.ok || response.type !== 'basic' || /no-store/i.test(response.headers.get('Cache-Control') || '')) throw Error('Uncacheable asset')
      const bytes = await response.clone().arrayBuffer()
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
      if (Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('') !== hash) throw Error('Build mismatch')
      await cache.put(url, response)
    }
  } catch (error) {
    await caches.delete(CACHE_NAME)
    throw error
  }
}
self.addEventListener('install', event => event.waitUntil(install()))
self.addEventListener('activate', event => event.waitUntil((async () => {
  const clients = await self.clients.matchAll({ includeUncontrolled: true, type: 'window' })
  if (!clients.length) {
    for (const key of await caches.keys()) if (key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME) await caches.delete(key)
  }
  await self.clients.claim()
})()))
self.addEventListener('message', event => {
  if (event.data === 'CHECK_OFFLINE_MANIFEST' && event.ports[0]) {
    event.waitUntil((async () => {
      const cache = await caches.open(CACHE_NAME)
      const keys = new Set((await cache.keys()).map(request => request.url))
      event.ports[0].postMessage({version: CACHE_NAME.slice(CACHE_PREFIX.length), ready: [...assets.keys()].every(url => keys.has(url))})
    })())
    return
  }
  if (event.data !== 'ACTIVATE_WHEN_ALONE' || !event.source || !event.ports[0]) return
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ includeUncontrolled: true, type: 'window' })
    const alone = clients.filter(c => c.url.startsWith(self.registration.scope)).every(c => c.id === event.source.id)
    if (alone) await self.skipWaiting()
    event.ports[0].postMessage(alone)
  })())
})
self.addEventListener('fetch', event => {
  const req = event.request
  if (req.method !== 'GET' || req.cache === 'no-store' || req.headers.has('Authorization')) return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin || url.search) return
  const key = url.href === absolute('index.html') ? shell : url.href
  if (!assets.has(key)) {
    // An older open page may still request a fingerprinted chunk from its own previous build.
    if (req.mode !== 'navigate' && /^assets\/[\w.-]+-[\w-]+\.(js|css)$/.test(url.href.slice(shell.length)) && url.href.startsWith(shell)) {
      event.respondWith((async () => {
        for (const name of await caches.keys()) if (name.startsWith(CACHE_PREFIX)) {
          const hit = await (await caches.open(name)).match(req)
          if (hit) return hit
        }
        return fetch(req)
      })())
    }
    return
  }
  if (req.mode === 'navigate' && key === shell) {
    event.respondWith(navigateThroughGate(req))
    return
  }
  event.respondWith(caches.open(CACHE_NAME).then(async cache => (await cache.match(key)) || fetch(req)))
})

// SaaS adapter: while online, opening the studio always asks the server's entitlement gate first,
// so a warm cache cannot reopen the editor for a session the server now refuses (logged out, Free,
// expired, suspended). A refusal (401/403 or a redirect to login/upgrade) is passed straight to the
// browser. Only when the network is unreachable does the already-downloaded shell open offline —
// bytes already on this device cannot be withdrawn by any server (see the offline policy, D04).
async function navigateThroughGate(req) {
  const cached = await (await caches.open(CACHE_NAME)).match(shell)
  let online
  try {
    // The ORIGINAL navigation request is passed on unchanged: it keeps mode=navigate and
    // redirect=manual, so the gate sees a document navigation and its 302 to /login comes
    // back as an opaque redirect. (Rebuilding it with an init object would follow the 302
    // and return the login page as a 200 that looks like "allowed".)
    online = await Promise.race([
      fetch(req),
      new Promise((_, reject) => setTimeout(() => reject(new Error('gate timeout')), 8000)),
    ])
  } catch {
    return cached || Response.error()
  }
  if (online.type === 'opaqueredirect') return online
  if (online.status === 401) return Response.redirect(new URL('../login', shell).href, 302)
  if (online.status === 403) return Response.redirect(new URL('../account/upgrade?from=studio', shell).href, 302)
  if (online.redirected || (online.status >= 300 && online.status < 400)) return Response.redirect(new URL('../login', shell).href, 302)
  if (!online.ok) return cached || online
  // Allowed: keep serving the shell this worker verified, so updates still wait for the writer.
  return cached || online
}
