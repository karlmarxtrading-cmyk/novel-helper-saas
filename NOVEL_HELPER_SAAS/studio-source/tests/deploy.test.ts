import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * The repository must deploy to Cloudflare from a clean checkout: no build
 * output, no generated configuration, nothing but `npm ci` beforehand.
 * These checks pin the pieces that make that true.
 */
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (path: string) => readFileSync(join(root, path), 'utf8')
/** JSON with whole-line comments, which is all wrangler.jsonc uses. */
const jsonc = (path: string) => JSON.parse(read(path).replace(/^\s*\/\/.*$/gm, '')) as Record<string, unknown>

describe('Cloudflare deployment', () => {
  const wrangler = jsonc('wrangler.jsonc') as {
    main?: string
    build?: { command?: string }
    assets?: { directory?: string; not_found_handling?: string; binding?: string }
  }
  const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string>; devDependencies: Record<string, string>; dependencies: Record<string, string> }

  it('the Wrangler configuration is complete on its own — it names the folder to upload', () => {
    // Without `directory`, `wrangler deploy` stops with "assets … missing the required directory".
    expect(wrangler.assets?.directory).toBe('./dist')
    expect(read('vite.config.ts')).toMatch(/outDir: 'dist'/)
  })

  it('`wrangler deploy` builds the site first, so a clean checkout deploys with one command', () => {
    expect(wrangler.build?.command).toBe('npm run build')
    expect(pkg.scripts.build).toContain('vite build')
    expect(pkg.scripts.deploy).toBe('wrangler deploy')
  })

  it('stays a static site: no Worker script, no bindings, no server code', () => {
    expect(wrangler.main).toBeUndefined()
    expect(wrangler.assets?.binding).toBeUndefined()
    expect(Object.keys(wrangler).sort()).toEqual(['$schema', 'assets', 'build', 'compatibility_date', 'name', 'observability'])
    expect(existsSync(join(root, 'functions'))).toBe(false)
  })

  it('nothing in the build depends on a host plugin generating configuration', () => {
    expect(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })).not.toContain('@cloudflare/vite-plugin')
    expect(read('vite.config.ts')).not.toContain('@cloudflare/')
  })

  it('addresses other than "/" get a real 404 page, which ships with the site and obeys the CSP', () => {
    expect(wrangler.assets?.not_found_handling).toBe('404-page')
    const page = read('public/404.html')
    expect(page).toContain('href="/"')
    expect(page).not.toMatch(/<script/i)
    expect(page.match(/(?:src|href)="(?:https?:)?\/\/[^"]*"/g) ?? []).toEqual([])
  })

  it('the response headers file is published with the site', () => {
    expect(read('public/_headers')).toMatch(/^\/\*\n\s+Content-Security-Policy:/m)
  })

  it('pins a Node version Cloudflare’s build image and Vite both accept', () => {
    expect(Number(read('.node-version').trim())).toBeGreaterThanOrEqual(22)
  })
})
