#!/usr/bin/env node
/**
 * A tiny static server for dist/ — used by the end-to-end tests and handy for
 * a local look at the production build (`npm run serve`).
 *
 * Unlike `vite preview`, it applies the response headers from dist/_headers,
 * so the app is exercised under the same Content-Security-Policy it ships
 * with. It serves files and nothing else: no proxying, no logging of content.
 */
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { extname, join, normalize, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('../dist', import.meta.url)))
const port = Number(process.argv[2] ?? process.env.PORT ?? 4179)

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
}

/** Parse Cloudflare's _headers format: a path pattern line, then indented "Name: value" lines. */
async function loadHeaderRules() {
  const rules = []
  let current = null
  let text = ''
  try {
    text = await readFile(join(root, '_headers'), 'utf8')
  } catch {
    return rules
  }
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue
    if (/^\s/.test(line)) {
      const at = line.indexOf(':')
      if (current && at !== -1) current.headers.push([line.slice(0, at).trim(), line.slice(at + 1).trim()])
    } else {
      const pattern = line.trim()
      const source = pattern.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')
      current = { test: new RegExp(`^${source}$`), headers: [] }
      rules.push(current)
    }
  }
  return rules
}

const rules = await loadHeaderRules()

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405).end()
      return
    }
    let path = decodeURIComponent(url.pathname)
    if (path.endsWith('/')) path += 'index.html'
    let file = normalize(join(root, path))
    if (file !== root && !file.startsWith(root + sep)) {
      res.writeHead(403).end()
      return
    }
    // Hosting configuration is not part of the site.
    const hidden = path.split('/').some((part) => part.startsWith('.') || part === '_headers')
    const exists = !hidden && (await stat(file).then((s) => s.isFile(), () => false))
    // The app is one page at "/": anything else is the 404 page, as on Cloudflare.
    const status = exists ? 200 : 404
    if (!exists) file = join(root, '404.html')
    const headers = { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }
    for (const rule of rules) if (rule.test.test(url.pathname) || rule.test.test(path)) for (const [name, value] of rule.headers) headers[name] = value
    const body = await readFile(file)
    res.writeHead(status, headers)
    res.end(req.method === 'HEAD' ? undefined : body)
  } catch {
    res.writeHead(500, { 'Content-Type': 'text/plain' }).end('Server error')
  }
})

server.listen(port, '127.0.0.1', () => {
  console.log(`Novel Helper (dist/) at http://localhost:${port}/`)
})
