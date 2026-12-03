/**
 * The privacy promise:
 *
 *   The browser MAY keep the manuscript on this device.
 *   The manuscript is NEVER sent off this device.
 *
 * Checked two ways:
 *  1. statically — no source file mentions a network API, and storage APIs
 *     appear only inside src/vault/;
 *  2. at runtime — a full writing session (open, edit, autosave, snapshot,
 *     save, backup) runs with every network API booby-trapped.
 * (The same promise is checked in a real browser by e2e/persistence.spec.ts, TEST 10.)
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { chapterSegments, segmentText } from '../src/document'
import { externalStatusOf, localStatusOf } from '../src/workspace/store'
import { buildStandInManuscript } from './fixtures/standIn'
import { boot, durableVault, fakeHandle, FakeStorage, picked, settle, stubBrowser } from './helpers/env'

const root = fileURLToPath(new URL('..', import.meta.url))

function filesUnder(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) filesUnder(full, out)
    else out.push(full)
  }
  return out
}

/** Source text with comments removed, so prose about what the app does NOT do is ignored. */
function code(path: string): string {
  return readFileSync(path, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1')
}

const rel = (path: string) => path.slice(root.length).split('\\').join('/')

describe('static audit of the application source', () => {
  const sources = filesUnder(join(root, 'src')).filter((f) => /\.(ts|tsx|css)$/.test(f))
  const offenders = (pattern: RegExp, allowed: (path: string) => boolean = () => false) =>
    sources.filter((f) => !allowed(rel(f)) && pattern.test(code(f))).map(rel)

  it('has source files to audit', () => {
    expect(sources.length).toBeGreaterThan(60)
  })

  it.each([
    ['fetch', /\bfetch\s*\(/],
    ['XMLHttpRequest', /\bXMLHttpRequest\b/],
    ['sendBeacon', /\bsendBeacon\b/],
    ['WebSocket / EventSource / WebRTC / WebTransport', /\b(WebSocket|EventSource|RTCPeerConnection|WebTransport)\b/],
    ['importScripts / dynamic remote import', /\bimportScripts\b|import\(\s*['"`]https?:/],
    ['remote URLs', /https?:\/\//],
    ['CSS @import / remote fonts', /@import|@font-face|url\(\s*['"]?https?:/],
    ['form posts and navigations that could carry text', /\.submit\(\)|location\.(href|assign|replace)\s*[=(]|window\.open\(/],
  ])('never reaches the network: %s', (_name, pattern) => {
    expect(offenders(pattern)).toEqual([])
  })

  it('keeps on-device storage in one place: IndexedDB only inside src/vault/', () => {
    expect(offenders(/\bindexedDB\b|\bIDB[A-Z]\w+/, (p) => p.startsWith('src/vault/'))).toEqual([])
  })

  it('touches localStorage only in src/vault/localPrefs.ts', () => {
    expect(offenders(/\blocalStorage\b/, (p) => p === 'src/vault/localPrefs.ts')).toEqual([])
  })

  it.each([
    ['sessionStorage', /\bsessionStorage\b/],
    ['cookies', /document\.cookie|cookieStore/],
    ['Cache Storage', /\bcaches\s*\./],
  ])('never uses %s', (_name, pattern) => {
    expect(offenders(pattern)).toEqual([])
  })

  it('never puts manuscript text in a URL', () => {
    // The only URLs the app creates are object URLs for downloads.
    expect(offenders(/history\.(pushState|replaceState)|location\.(hash|search)\s*=|new URLSearchParams/)).toEqual([])
    expect(offenders(/URL\.createObjectURL/, (p) => p === 'src/file/save.ts')).toEqual([])
  })

  it('the pre-paint theme script only reads a preference', () => {
    const script = code(join(root, 'public/theme-init.js'))
    expect(script).toMatch(/localStorage\.getItem\('novel-helper:prefs'\)/)
    expect(script).not.toMatch(/setItem|fetch|XMLHttpRequest|https?:|import/)
  })

  it('declares only the editor, UI, and local Markdown rendering dependencies', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { dependencies: Record<string, string>; devDependencies: Record<string, string> }
    expect(Object.keys(pkg.dependencies).sort()).toEqual([
      '@codemirror/commands',
      '@codemirror/lang-markdown',
      '@codemirror/language',
      '@codemirror/search',
      '@codemirror/state',
      '@codemirror/view',
      '@dnd-kit/core',
      '@dnd-kit/sortable',
      '@dnd-kit/utilities',
      '@lezer/highlight',
      'react',
      'react-dom',
      'react-markdown',
      'rehype-sanitize',
      'remark-gfm',
      'remark-parse',
      'remark-rehype',
      'unified',
    ])
    const names = [...Object.keys(pkg.dependencies), ...Object.keys(pkg.devDependencies)]
    const banned =
      /^(firebase|@firebase|@supabase|@clerk|auth0|@auth0|next-auth|prisma|@prisma|pg|mysql|mongodb|redis|openai|@anthropic-ai|@google\/generative-ai|@google\/genai|langchain|@langchain|cohere|replicate|@huggingface|@xenova|@tensorflow|onnxruntime|posthog|@sentry|mixpanel|@amplitude|logrocket|@datadog|@vercel\/analytics|plausible)/
    expect(names.filter((n) => banned.test(n))).toEqual([])
  })

  it('the page itself loads nothing from another origin', () => {
    const html = readFileSync(join(root, 'index.html'), 'utf8')
    expect(html.match(/(?:src|href)="(?:https?:)?\/\/[^"]*"/g) ?? []).toEqual([])
  })

  it('the service worker only caches the app shell from its own origin, and never opens the vault', () => {
    const sw = code(join(root, 'sw/service-worker.js'))
    expect(sw).toContain('url.origin !== self.location.origin')
    expect(sw).toContain("event.data !== 'ACTIVATE_WHEN_ALONE'")
    expect(sw).toContain("if (!assets.has(key))")
    expect(sw).toContain("digest('SHA-256'")
    expect(sw).toContain("req.method !== 'GET'")
    expect(sw).not.toMatch(/indexedDB|addEventListener\('sync'|BackgroundFetch|importScripts/)
  })

  it('ships a Content-Security-Policy that forbids talking to any other origin', () => {
    const headers = readFileSync(join(root, 'public/_headers'), 'utf8')
    const csp = /Content-Security-Policy: (.+)/.exec(headers)![1]!
    const directive = (name: string) => csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(`${name} `))
    expect(directive('default-src')).toBe("default-src 'self'")
    expect(directive('connect-src')).toBe("connect-src 'self'")
    expect(directive('script-src')).toBe("script-src 'self'")
    expect(directive('form-action')).toBe("form-action 'none'")
    expect(directive('object-src')).toBe("object-src 'none'")
    expect(csp).not.toMatch(/https?:|\*|unsafe-eval/)
    expect(headers).toMatch(/Referrer-Policy: no-referrer/)
  })

  it('asks the host for no request logging or tracing', () => {
    const wrangler = code(join(root, 'wrangler.jsonc'))
    expect(JSON.parse(wrangler)).toMatchObject({ observability: { enabled: false } })
  })
})

describe('a whole writing session with the network booby-trapped', () => {
  const touched: string[] = []
  const saved: Record<string, PropertyDescriptor | undefined> = {}
  const trap = (name: string) =>
    new Proxy(function () {}, {
      get: (_t, prop) => {
        touched.push(`${name}.${String(prop)}`)
        throw new Error(`${name} must not be used`)
      },
      apply: () => {
        touched.push(`${name}()`)
        throw new Error(`${name} must not be called`)
      },
      construct: () => {
        touched.push(`new ${name}`)
        throw new Error(`${name} must not be constructed`)
      },
    })
  const names = ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'RTCPeerConnection', 'sessionStorage', 'caches']
  let storage: FakeStorage

  beforeEach(() => {
    touched.length = 0
    for (const name of names) {
      saved[name] = Object.getOwnPropertyDescriptor(globalThis, name)
      Object.defineProperty(globalThis, name, { value: trap(name), configurable: true, writable: true })
    }
    storage = stubBrowser()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    for (const name of names) {
      const d = saved[name]
      if (d) Object.defineProperty(globalThis, name, d)
      else delete (globalThis as Record<string, unknown>)[name]
    }
  })

  it('keeps the manuscript in exactly two places — the local vault and the chosen file', async () => {
    const source = buildStandInManuscript()
    const needle = 'Paragraf rahasia yang tidak boleh keluar.'
    const vault = durableVault()
    const { handle, disk } = fakeHandle('novel.md', source)

    const store = await boot(vault)
    expect(await store.openPicked(picked('novel.md', source, handle))).toBe(true)
    const doc = store.getState().doc!
    expect(chapterSegments(doc)).toHaveLength(10)
    expect(externalStatusOf(store.getState())).toBe('synced')

    const ch8 = chapterSegments(doc)[7]!
    store.editText(ch8.id, segmentText(ch8) + needle + '\n')
    await settle(store)
    expect(localStatusOf(store.getState())).toBe('safe')
    expect(externalStatusOf(store.getState())).toBe('unsynced')

    store.setSearch('ORIGIN CREATOR')
    expect(store.getState().search.results.total).toBeGreaterThan(1)
    await store.snapshot('manual', 'Manual snapshot')
    store.addNote('research', { title: 'Sumber', body: 'Catatan pribadi.' })
    store.secure('hidden')
    await settle(store)

    expect(await store.save()).toBe(true)
    expect(externalStatusOf(store.getState())).toBe('synced')
    expect(disk.writes).toHaveLength(1)
    expect(disk.writes[0]!.replace(needle + '\n', '')).toBe(source)
    await settle(store)

    // Where the text is: the vault…
    const stored = (await vault.loadProject(store.getState().project!.id))!
    expect(stored.segments.some((s) => s.raw.includes(needle))).toBe(true)
    // …and not in the small synchronous storage (preferences, session marker; the tail journal is gone once the vault has the text).
    expect(storage.keys().sort()).toEqual(['novel-helper:prefs', 'novel-helper:session'].filter((k) => storage.getItem(k) !== null))
    for (const key of storage.keys()) expect(storage.getItem(key)).not.toContain('rahasia')

    // And nothing ever went near the network.
    expect(touched).toEqual([])
  })
})
