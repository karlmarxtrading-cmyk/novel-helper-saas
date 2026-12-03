/// <reference types="vitest/config" />
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin, type ResolvedConfig } from 'vite'
import react from '@vitejs/plugin-react'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }

/**
 * Generates dist/sw.js from sw/service-worker.js after the build, injecting
 * the exact list of built files to precache and a content-hash cache name.
 * No Workbox, no runtime dependency. Only the app's own static files are
 * ever cached — manuscripts live in the page's local vault and never pass
 * through the service worker.
 */
function serviceWorkerPlugin(): Plugin {
  let config: ResolvedConfig
  return {
    name: 'novel-helper-service-worker',
    apply: 'build',
    configResolved(c) {
      config = c
    },
    closeBundle() {
      const outDir = resolve(config.root, config.build.outDir)
      const files: string[] = []
      const walk = (dir: string) => {
        for (const name of readdirSync(dir)) {
          const full = join(dir, name)
          if (statSync(full).isDirectory()) walk(full)
          else files.push(relative(outDir, full).split('\\').join('/'))
        }
      }
      walk(outDir)
      // Only the app shell. Host configuration in dist/ (_headers, dotfiles)
      // and the 404 page are not part of it.
      const precache = files
        .filter((f) => f !== 'sw.js' && f !== '404.html' && !f.endsWith('.map') && !f.split('/').some((part) => part.startsWith('_') || part.startsWith('.')))
        .sort()
      const hash = createHash('sha256')
      for (const f of precache) hash.update(f).update(readFileSync(join(outDir, f)))
      const template = readFileSync(resolve(config.root, 'sw/service-worker.js'), 'utf8')
      const sw = template
        .replace('__PRECACHE_MANIFEST__', JSON.stringify(Object.fromEntries(precache.map(f => [f === 'index.html' ? './' : f, createHash('sha256').update(readFileSync(join(outDir, f))).digest('hex')]))))
        .replace('__CACHE_VERSION__', `${pkg.version}-${hash.digest('hex').slice(0, 12)}`)
      writeFileSync(join(outDir, 'sw.js'), sw)
    },
  }
}

/**
 * The Content-Security-Policy travels as a response header (public/_headers).
 * A host or upload route that ignores that file still gets the same policy,
 * from a <meta> tag written into index.html at build time: one policy, two
 * carriers. (Not in development, where Vite needs inline scripts.)
 */
function cspMetaPlugin(): Plugin {
  return {
    name: 'novel-helper-csp-meta',
    apply: 'build',
    transformIndexHtml(html) {
      const headers = readFileSync(new URL('./public/_headers', import.meta.url), 'utf8')
      const csp = /Content-Security-Policy:\s*(.+)/.exec(headers)?.[1]
      if (!csp) throw new Error('public/_headers has no Content-Security-Policy line')
      // frame-ancestors cannot be set from a <meta> tag; the header and X-Frame-Options carry it.
      const content = csp
        .split(';')
        .map((directive) => directive.trim())
        .filter((directive) => directive && !directive.startsWith('frame-ancestors'))
        .join('; ')
      return { html, tags: [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content }, injectTo: 'head-prepend' }] }
    },
  }
}

export default defineConfig({
  // Relative base: works at a domain root (Cloudflare) and in sub-folders.
  base: './',
  plugins: [react(), cspMetaPlugin(), serviceWorkerPlugin()],
  worker: {
    // The Markdown decoder exposes a DOM-free entry via its worker/default
    // export. Vite's browser resolver otherwise picks its document-based entry.
    plugins: () => [{
      name: 'markdown-worker-entities',
      enforce: 'pre',
      resolveId(id) {
        if (id === 'decode-named-character-reference') return fileURLToPath(import.meta.resolve(id))
      },
    }],
  },
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    target: 'es2022',
    // One bundle on purpose: the app is small, has a single screen, and is
    // precached by the service worker after the first visit.
    chunkSizeWarningLimit: 1500,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
})
