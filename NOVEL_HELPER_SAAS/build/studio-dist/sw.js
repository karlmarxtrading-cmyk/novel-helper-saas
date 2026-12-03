// Static assets only. The page owns manuscripts and the worker never reads their database.
const CACHE_PREFIX = 'novel-helper-shell-' + new URL(self.registration.scope).pathname + '-'
const CACHE_NAME = CACHE_PREFIX + '3.1.0-6470911c190a'
const MANIFEST = {"assets/MarkdownView-DH6bGy5Q.js":"0d71dbd8f69a3a79abc01cdddf3ef4a49a9e5357937656b9f9f90db94d4debf3","assets/NotesPanel-iAC-VZ35.js":"cfc11fdc96715eb891ae9bd8ce0cb4458f8adc0490f6f7341ccf1e473501599d","assets/index-C6PpFhzH.css":"84022b46dbe1e50055fa9ab2b45684f7e1523b00e76e56527cb33f3bff605d5f","assets/index-CKxk0Pmd.js":"fe8b1df0182cbd3dbccbdac272d469e293d22c84614f9b6bed193dd814d99073","assets/previewWorker-sdnd1zxa.js":"d0cd23aa19356f979e00486a7297035e4d93d58f59a810026c30c050961a60bd","assets/searchWorker-D46m1jHt.js":"2dd42d21f759308afdee35e9354090983e00c7c2b03895c23e9b3a11dafe8474","icons/icon-192.png":"503e2e83928519c41fb87d5ef6a9cf523765ba2cb1ee09cbf46943ecb453f6de","icons/icon-512.png":"85cbe9f14fadfc15420906b20b4551bc97c91cec43c61080bd20a2a8760e14df","icons/icon-maskable-512.png":"422faaf3383680d154b66d5f4938fde0e0b1a4b6f7be27c0a77f4e72c331a7e1","icons/icon.svg":"7f323fcaa6975c47555b1c081c536607eefe378f8c0093e9d24b2a98bcfc1fd9","./":"719ce21bc536f4ce69e78b31b002662977e7cf610e8c6ce8852da2ac4aabb992","manifest.webmanifest":"0c4368b65d0e4392091010285468e21c62266713d10ef71608d2ad589be8a055","theme-init.js":"cf81092bd504b179a47969da73ee4220da30b47c337be496465fb49bda6d1aa6"}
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
