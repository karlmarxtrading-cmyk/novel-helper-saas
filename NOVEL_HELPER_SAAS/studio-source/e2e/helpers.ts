import { readFile } from 'node:fs/promises'
import { expect, type BrowserContext, type Page } from '@playwright/test'
import { manuscriptFixtures } from '../tests/fixtures/manuscript'

/** The real acceptance manuscript when present, otherwise the generated stand-in. */
export const fixture = manuscriptFixtures().at(-1)!

export const mod = process.platform === 'darwin' ? 'Meta' : 'Control'

export interface SeenRequest {
  method: string
  url: string
  body: string | null
}

/** Record every request the page makes from now on (blob: and data: URLs are local, not network). */
export function watchNetwork(page: Page): SeenRequest[] {
  const requests: SeenRequest[] = []
  page.on('request', (r) => {
    if (!/^(blob|data):/.test(r.url())) requests.push({ method: r.method(), url: r.url(), body: r.postData() })
  })
  return requests
}

/** Load the app for the first time in this browser profile and wait until the offline cache has installed. */
export async function start(page: Page) {
  await page.goto('./')
  await expect(page.getByRole('heading', { name: 'Novel Helper' })).toBeVisible()
  await page.evaluate(async () => {
    if ('serviceWorker' in navigator) await navigator.serviceWorker.ready
  })
}

/** Reload the page and wait for startup to finish — in the workspace or on the home screen, whichever it is. */
export async function reload(page: Page) {
  await page.reload()
  await expect(page.locator('.workspace, .landing')).toBeVisible()
}

/** Simulate dragging a file from the desktop onto the window. (No file handle: like Firefox or Safari.) */
export async function dropFile(page: Page, name: string, text: string) {
  await page.evaluate(
    ({ name, text }) => {
      const dt = new DataTransfer()
      dt.items.add(new File([text], name, { type: 'text/markdown' }))
      for (const type of ['dragenter', 'dragover', 'drop'])
        window.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }))
    },
    { name, text },
  )
}

export async function openManuscript(page: Page, name = fixture.fileName, text = fixture.source) {
  await dropFile(page, name, text)
  await expect(page.locator('.workspace')).toBeVisible()
  await expect(page.locator('.doc-name')).toHaveText(name)
}

export const chapterRow = (page: Page, title: string | RegExp) => page.locator('.nav-row', { has: page.locator('.nav-title', { hasText: title }) })

export async function chapterOrder(page: Page): Promise<string[]> {
  return page.locator('.nav-row:not(.is-static) .nav-marker').allTextContents()
}

/** The two status pills in the header: is it stored on this device, and is the external file up to date. */
export const localState = (page: Page) => page.locator('.topbar .save-state.is-local, .focus-bar .save-state.is-local')
export const fileState = (page: Page) => page.locator('.topbar .save-state.is-file, .focus-bar .save-state.is-file')

/** Wait until everything typed so far has reached the on-device vault. */
export async function waitSafe(page: Page) {
  await expect(localState(page)).toHaveText('Safe locally')
}

/** Put the cursor at the start of the first paragraph of the open chapter (source editor). */
export async function typeInChapter(page: Page, text: string) {
  await page.locator('.cm-line').nth(2).click({ position: { x: 40, y: 8 } })
  await page.keyboard.press('Home')
  await page.keyboard.type(text)
}

/** Force the download fallback (as in Firefox/Safari) and capture what an action produces. */
export async function captureDownload(page: Page, trigger: () => Promise<unknown>): Promise<{ name: string; bytes: Buffer }> {
  await page.evaluate(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker
  })
  const [download] = await Promise.all([page.waitForEvent('download'), trigger()])
  return { name: download.suggestedFilename(), bytes: await readFile(await download.path()) }
}

export async function saveToDownload(page: Page, trigger: () => Promise<unknown>): Promise<string> {
  const { bytes } = await captureDownload(page, trigger)
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
}

/** The working copy exactly as it would be written to a file, taken through "Download a Markdown Copy". */
export async function exportedText(page: Page): Promise<string> {
  return saveToDownload(page, async () => {
    await page.keyboard.press(`${mod}+K`)
    await page.keyboard.type('Download a Markdown Copy')
    await page.keyboard.press('Enter')
  })
}

export async function runCommand(page: Page, name: string) {
  await page.keyboard.press(`${mod}+K`)
  await page.keyboard.type(name)
  await page.keyboard.press('Enter')
}

// ─── Real file handles, without a native file dialog ────────────────────────
//
// The system file picker cannot be driven from a test. The browser's
// origin-private file system gives the same kind of object the picker would —
// a genuine FileSystemFileHandle that can be written in place, compared with
// isSameEntry, and stored in IndexedDB — so the pickers are pointed at it.
// Everything downstream (permission, in-place save, change detection, handle
// persistence across reloads) is the browser's real implementation.

/** Make the open/save pickers hand out files from the origin-private file system. Call before the first navigation. */
export async function useDiskPickers(target: Page | BrowserContext) {
  await target.addInitScript(() => {
    const dir = () => navigator.storage.getDirectory()
    const state = window as unknown as { __pick?: string; __saveAs?: string }
    Object.assign(window, {
      showOpenFilePicker: async () => {
        if (!state.__pick) throw new DOMException('cancelled', 'AbortError')
        return [await (await dir()).getFileHandle(state.__pick)]
      },
      showSaveFilePicker: async (options?: { suggestedName?: string }) => (await dir()).getFileHandle(state.__saveAs ?? options?.suggestedName ?? 'Untitled.md', { create: true }),
    })
  })
}

/** Write a file "on disk" — as another program would. */
export async function writeDisk(page: Page, name: string, text: string) {
  await page.evaluate(
    async ({ name, text }) => {
      const handle = await (await navigator.storage.getDirectory()).getFileHandle(name, { create: true })
      const writable = await handle.createWritable()
      await writable.write(new Blob([text], { type: 'text/markdown' }))
      await writable.close()
    },
    { name, text },
  )
}

export async function readDisk(page: Page, name: string): Promise<string> {
  return page.evaluate(async (name) => {
    const file = await (await (await navigator.storage.getDirectory()).getFileHandle(name)).getFile()
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer())
  }, name)
}

/** Put a file on disk and open it with Ctrl/⌘+O, as a writer would from the file dialog. */
export async function openFromDisk(page: Page, name = fixture.fileName, text = fixture.source) {
  await writeDisk(page, name, text)
  await page.evaluate((name) => void ((window as unknown as { __pick: string }).__pick = name), name)
  await page.keyboard.press(`${mod}+O`)
  await expect(page.locator('.workspace')).toBeVisible()
  await expect(page.locator('.doc-name')).toHaveText(name)
}

/** What the browser has stored for this origin, by kind. */
export async function storageReport(page: Page, needle: string) {
  return page.evaluate(async (needle) => {
    const cached: string[] = []
    let cacheHasManuscript = false
    for (const key of await caches.keys()) {
      const cache = await caches.open(key)
      for (const request of await cache.keys()) {
        cached.push(new URL(request.url).pathname)
        const body = await (await cache.match(request))!.clone().text()
        if (body.includes(needle)) cacheHasManuscript = true
      }
    }
    const local: Record<string, string> = {}
    for (let i = 0; i < localStorage.length; i++) local[localStorage.key(i)!] = localStorage.getItem(localStorage.key(i)!)!
    return {
      localStorageKeys: Object.keys(local).sort(),
      localStorageHasManuscript: Object.values(local).some((v) => v.includes(needle)),
      sessionStorage: Object.keys(sessionStorage),
      indexedDB: (await indexedDB.databases()).map((d) => d.name),
      cookies: document.cookie,
      cached,
      cacheHasManuscript,
    }
  }, needle)
}

/** Drop a binary file (a backup) onto the window. */
export async function dropBytes(page: Page, name: string, bytes: Buffer) {
  await page.evaluate(
    ({ name, data }) => {
      const dt = new DataTransfer()
      dt.items.add(new File([new Uint8Array(data)], name, { type: 'application/zip' }))
      for (const type of ['dragenter', 'dragover', 'drop'])
        window.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }))
    },
    { name, data: [...bytes] },
  )
}

/** The tab dies without any goodbye — no pagehide, no beforeunload, nothing gets a last chance to save. */
export async function crashTab(page: Page) {
  const cdp = await page.context().newCDPSession(page)
  const crashed = new Promise<void>((resolve) => page.once('crash', () => resolve()))
  void cdp.send('Page.crash').catch(() => undefined)
  await crashed
}

/** Lazy chunks may be fetched by the browser. Only an exact local build asset may be requested. */
export async function expectAssetOnly(page: Page, requests: SeenRequest[]) {
  const allowed = await page.evaluate(async () => {
    const urls = []
    for (const key of await caches.keys()) {
      for (const req of await (await caches.open(key)).keys()) urls.push(req.url)
    }
    return urls
  })
  for (const r of requests) {
    expect(r.method).toBe('GET')
    expect(r.body).toBeNull()
    expect(allowed).toContain(r.url)
    expect(new URL(r.url).search).toBe('')
  }
}
