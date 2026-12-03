import { expectAssetOnly } from './helpers'
/**
 * The persistence acceptance tests, in a real browser, against the production
 * build: the local vault is the browser's real IndexedDB, file handles are
 * real FileSystemFileHandles, reloads are real reloads and crashes are real
 * crashes.
 *
 * TEST 1–14 are the acceptance list from the product brief; the last test is
 * its "definition of done" scenario end to end.
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, expect, test, type Page } from '@playwright/test'
import {
  captureDownload,
  chapterOrder,
  chapterRow,
  crashTab,
  dropBytes,
  dropFile,
  exportedText,
  fileState,
  fixture,
  localState,
  mod,
  openFromDisk,
  openManuscript,
  readDisk,
  reload,
  runCommand,
  start,
  typeInChapter,
  useDiskPickers,
  waitSafe,
  watchNetwork,
  writeDisk,
} from './helpers'

const EDIT = 'Kalimat pemulihan — “uji”. '
const editorText = (page: Page) => page.locator('.cm-content')

/** Open the manuscript's chapter 8 in the source editor and type at the start of its first paragraph. */
async function editChapter8(page: Page, text = EDIT) {
  await chapterRow(page, 'FORBIDDEN BOARD GAME').locator('.nav-open').click()
  await page.keyboard.press(`${mod}+2`)
  await expect(editorText(page)).toContainText('## Chapter 8 — FORBIDDEN BOARD GAME')
  await typeInChapter(page, text)
}

const withEdit = (source: string, text = EDIT) => {
  const at = source.indexOf('\n\n', source.indexOf('## Chapter 8 — FORBIDDEN BOARD GAME')) + 2
  return source.slice(0, at) + text + source.slice(at)
}

test.describe('persistence acceptance', () => {
  test('TEST 1 · blank manuscript → type → reload → content returns exactly', async ({ page }) => {
    await start(page)
    await page.getByRole('button', { name: 'Start New Manuscript' }).click()
    await expect(page.locator('.doc-name')).toHaveText('Untitled Manuscript')
    await expect(localState(page)).toHaveText('Safe locally') // it exists on this device before the first character
    await expect(fileState(page)).toHaveText('No file yet')
    await expect(editorText(page)).toBeFocused()

    const typed = '## Chapter 1 — AWAL\n\nKalimat pertama — “uji”.\n\nParagraf kedua, dengan   spasi   ganda.'
    await page.keyboard.insertText(typed)
    await expect(localState(page)).toHaveText('Saving locally…')
    await waitSafe(page)

    await reload(page)
    await expect(page.locator('.doc-name')).toHaveText('Untitled Manuscript')
    await expect(page.locator('.cm-line').first()).toHaveText('## Chapter 1 — AWAL')
    expect(await exportedText(page)).toBe(typed)

    await expect(fileState(page)).toHaveText('Copy downloaded') // (that export was a download — and is called one)

    // And it is in the library, by name, if the writer closes it.
    await runCommand(page, 'Close Manuscript')
    await expect(page.getByRole('heading', { name: 'Continue writing' })).toBeVisible()
    await expect(page.locator('.project-card')).toContainText('Untitled Manuscript')
    await expect(page.locator('.project-card')).toContainText('11 words')
    await expect(page.locator('.project-card')).toContainText('Safe locally')
    await expect(page.locator('.project-card')).toContainText('Copy downloaded')
  })

  test('TEST 2 · open Markdown → edit → no external save → reload → the local version is there', async ({ page }) => {
    await useDiskPickers(page)
    await start(page)
    await openFromDisk(page)
    await editChapter8(page)
    await waitSafe(page)
    await expect(fileState(page)).toHaveText('Unsynced changes')

    await reload(page)
    await expect(page.locator('.doc-name')).toHaveText(fixture.fileName)
    await expect(editorText(page)).toContainText(EDIT.trim()) // same chapter, same mode, the edit intact
    await expect(fileState(page)).toHaveText('Unsynced changes')
    await expect(page.locator('.nav-dirty')).toHaveCount(1) // it still knows which chapter differs from the file
    expect(await exportedText(page)).toBe(withEdit(fixture.source))
    expect(await readDisk(page, fixture.fileName)).toBe(fixture.source) // the file was never touched
  })

  test('TEST 3 · open → edit → external save → reload → local and external are synced', async ({ page }) => {
    await useDiskPickers(page)
    await start(page)
    await openFromDisk(page)
    await editChapter8(page)
    await page.keyboard.press(`${mod}+S`)
    await expect(fileState(page)).toHaveText('File synced')
    await waitSafe(page)
    expect(await readDisk(page, fixture.fileName)).toBe(withEdit(fixture.source))

    await reload(page)
    await expect(fileState(page)).toHaveText('File synced')
    await expect(localState(page)).toHaveText('Safe locally')
    await expect(page.locator('.nav-dirty')).toHaveCount(0)
    await runCommand(page, 'Close Manuscript')
    await expect(page.locator('.project-card')).toContainText('File synced')
  })

  test('TEST 4 · edit → the tab crashes → reopen → recovered, with a clear choice', async ({ context, page }) => {
    await useDiskPickers(context)
    await start(page)
    await openFromDisk(page)
    await editChapter8(page)
    await waitSafe(page)
    await crashTab(page)

    const again = await context.newPage()
    await again.goto('./')
    const card = again.locator('.recovery-card')
    await expect(card).toContainText(fixture.fileName)
    await expect(card).toContainText(/Recovered from \d{1,2}[:.]\d{2}/)
    for (const name of ['Resume recovered version', 'Open original file', 'Discard recovery']) await expect(card.getByRole('button', { name })).toBeVisible()
    expect(await readDisk(again, fixture.fileName)).toBe(fixture.source) // nothing was written to the file on its own

    await card.getByRole('button', { name: 'Resume recovered version' }).click()
    await expect(editorText(again)).toContainText(EDIT.trim())
    await expect(fileState(again)).toHaveText('Unsynced changes')
    expect(await exportedText(again)).toBe(withEdit(fixture.source))
    expect(await readDisk(again, fixture.fileName)).toBe(fixture.source)
  })

  test('TEST 4b · "Discard recovery" and "Open original file" both keep the recovered text in history', async ({ context, page }) => {
    await useDiskPickers(context)
    await start(page)
    await openFromDisk(page)
    await editChapter8(page)
    await waitSafe(page)
    await crashTab(page)

    const again = await context.newPage()
    await again.goto('./')
    await again.locator('.recovery-card').getByRole('button', { name: 'Discard recovery' }).click()
    await expect(again.locator('.workspace')).toBeVisible()
    await expect(fileState(again)).toHaveText('File synced')
    expect(await exportedText(again)).toBe(fixture.source)
    await again.keyboard.press(`${mod}+Shift+H`)
    const history = again.getByRole('dialog')
    await history.getByRole('option', { name: /Recovered version \(discarded\)/ }).click()
    await history.getByRole('button', { name: 'Compare with now' }).click()
    await expect(history.locator('.diff')).toContainText(EDIT.trim())
  })

  test('TEST 4c · the whole browser is killed → relaunch → the latest autosave is there', async ({ baseURL }, testInfo) => {
    test.skip(!!process.env.NOVEL_HELPER_SKIP_BROWSER_KILL, 'browser-kill test disabled')
    const profile = await mkdtemp(join(tmpdir(), 'novel-helper-profile-'))
    const launch = () =>
      chromium.launchPersistentContext(profile, {
        baseURL,
        viewport: { width: 1440, height: 900 },
        ...(process.env.NOVEL_HELPER_CHROMIUM ? { executablePath: process.env.NOVEL_HELPER_CHROMIUM } : {}),
      })
    try {
      let context = await launch()
      let page = context.pages()[0] ?? (await context.newPage())
      await start(page)
      await page.getByRole('button', { name: 'Start New Manuscript' }).click()
      await expect(page.locator('.cm-content')).toBeFocused()
      const typed = '## Chapter 1 — SEBELUM MATI\n\nSemua ini diketik tanpa pernah menekan Save.'
      await page.keyboard.insertText(typed)
      await expect(localState(page)).toHaveText('Saving locally…')
      await waitSafe(page)

      // No close, no pagehide: the browser process is gone from one instant to the next.
      const cdp = await context.newCDPSession(page)
      const gone = new Promise<void>((resolve) => context.once('close', () => resolve()))
      void cdp.send('Browser.crash').catch(() => undefined)
      await Promise.race([gone, new Promise((r) => setTimeout(r, 8000))])
      await context.close().catch(() => undefined)

      context = await launch()
      page = context.pages()[0] ?? (await context.newPage())
      await page.goto('./')
      // The vault recorded which manuscript was open — durably, unlike the lighter storage a dying browser may lose —
      // so the app goes straight back to it and says what happened.
      await expect(page.locator('.workspace')).toBeVisible()
      await expect(page.locator('.toast').filter({ hasText: 'Restored after an unexpected close' })).toBeVisible()
      await expect(page.locator('.doc-name')).toHaveText('Untitled Manuscript')
      await expect(page.locator('.cm-line').first()).toHaveText('## Chapter 1 — SEBELUM MATI')
      expect(await exportedText(page)).toBe(typed)
      await context.close()
    } finally {
      await rm(profile, { recursive: true, force: true }).catch(() => undefined)
    }
    testInfo.annotations.push({ type: 'note', description: 'browser process crashed via CDP Browser.crash' })
  })

  test('TEST 4d · typing in the last instant before a reload is not lost', async ({ page }) => {
    await start(page)
    await openManuscript(page)
    await editChapter8(page, 'Diketik tepat sebelum halaman ditutup. ')
    // No waiting: the autosave timer has not fired, the editor has not even reported the text yet.
    await reload(page)
    await expect(editorText(page)).toContainText('Diketik tepat sebelum halaman ditutup.')
  })

  test('TEST 5 · delete chapter → revision created → restore → the chapter returns exactly', async ({ page }) => {
    await start(page)
    await openManuscript(page)
    const fifth = chapterRow(page, /./).nth(5)
    const title = (await fifth.locator('.nav-title').textContent())!
    await fifth.click({ button: 'right' })
    await page.getByRole('menuitem', { name: /Delete chapter/ }).click()
    await expect(page.getByRole('dialog')).toContainText('A snapshot is taken first')
    await page.getByRole('button', { name: 'Delete chapter' }).click()
    await expect(page.locator('.nav-row:not(.is-static)')).toHaveCount(9)
    await waitSafe(page)

    // Not with the toast's Undo, and not in the same session: after a reload, from Revision History.
    await reload(page)
    await expect(page.locator('.nav-row:not(.is-static)')).toHaveCount(9)
    await page.keyboard.press(`${mod}+Shift+H`)
    const history = page.getByRole('dialog')
    await expect(history).toContainText('Revision history')
    await history.getByRole('option', { name: /Before deleting Chapter 5/ }).click()
    await expect(history.locator('.history-title')).toContainText('Before deleting Chapter 5')
    await expect(history.locator('.history-meta')).toContainText('10') // metadata preview: ten chapters back then
    await history.getByRole('button', { name: 'Restore this version' }).click()

    await expect(page.locator('.nav-row:not(.is-static)')).toHaveCount(10)
    await expect(chapterRow(page, title)).toBeVisible()
    expect(await exportedText(page)).toBe(fixture.source)
    // Restoring is itself a revision, so it can be undone.
    await page.keyboard.press(`${mod}+Shift+H`)
    await expect(page.getByRole('dialog').getByRole('option', { name: /Before restoring/ })).toBeVisible()
  })

  test('TEST 6 · reorder chapters → reload → the order persists', async ({ page }) => {
    await start(page)
    await openManuscript(page)
    await chapterRow(page, /./).nth(3).locator('.nav-open').focus() // chapter 3
    await page.keyboard.press('Alt+ArrowDown')
    await page.keyboard.press('Alt+ArrowDown')
    await expect.poll(() => chapterOrder(page)).toEqual(['1', '2', '4', '5', '3', '6', '7', '8', '9', '10'])
    await waitSafe(page)
    const moved = await exportedText(page)

    await reload(page)
    expect(await chapterOrder(page)).toEqual(['1', '2', '4', '5', '3', '6', '7', '8', '9', '10'])
    expect(await exportedText(page)).toBe(moved)
    // One snapshot guards the order from before the burst of moves.
    await page.keyboard.press(`${mod}+Shift+H`)
    await expect(page.getByRole('dialog').getByRole('option', { name: /Before reordering chapters/ })).toHaveCount(1)
  })

  test('TEST 7 · theme and workspace preferences → reload → they persist', async ({ page }) => {
    await start(page)
    await openManuscript(page)
    await runCommand(page, 'dark theme')
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await page.keyboard.press(`${mod}+Alt+Equal`)
    await page.keyboard.press(`${mod}+Alt+Equal`)
    await runCommand(page, 'Turn Line Wrapping Off')
    await page.keyboard.press(`${mod}+\\`) // hide the chapter sidebar
    await expect(page.locator('.side-left')).not.toHaveClass(/is-open/)
    await page.getByRole('tab', { name: 'Info' }).click()
    await chapterRowHidden(page)
    await page.keyboard.press(`${mod}+3`)
    await expect(page.locator('.center.mode-split')).toBeVisible()
    const size = await page.locator('.pane-reader').evaluate((el) => getComputedStyle(el).getPropertyValue('--reader-size'))
    expect(size.trim()).toBe('21px')

    // The theme is in place before the application script runs: no flash of the wrong theme.
    // ("interactive" is reached after the HTML is parsed and before module scripts execute.)
    await page.addInitScript(() => {
      document.addEventListener('readystatechange', () => {
        if (document.readyState === 'interactive') (window as unknown as { __themeBeforeApp?: string }).__themeBeforeApp = document.documentElement.dataset.theme
      })
    })
    await reload(page)
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    expect(await page.evaluate(() => (window as unknown as { __themeBeforeApp?: string }).__themeBeforeApp)).toBe('dark')
    await expect(page.locator('.center.mode-split')).toBeVisible()
    await expect(page.locator('.side-left')).not.toHaveClass(/is-open/)
    await expect(page.getByRole('tab', { name: 'Info' })).toHaveAttribute('aria-selected', 'true')
    expect((await page.locator('.pane-reader').evaluate((el) => getComputedStyle(el).getPropertyValue('--reader-size'))).trim()).toBe('21px')
    await expect(page.locator('.cm-lineWrapping')).toHaveCount(0)
  })

  test('TEST 8 · reading position → reload → restored', async ({ page }) => {
    await start(page)
    await openManuscript(page)
    await chapterRow(page, 'FORBIDDEN BOARD GAME').locator('.nav-open').click()
    const scroller = page.locator('.reader-scroll')
    await expect(page.locator('.opener-title')).toHaveText('FORBIDDEN BOARD GAME')
    await scroller.evaluate((el) => el.scrollTo({ top: 4200 }))
    await expect(page.locator('.status-progress')).not.toContainText('0%')
    const before = await scroller.evaluate((el) => el.scrollTop)
    expect(before).toBeGreaterThan(4000)

    await reload(page)
    await expect(page.locator('.opener-title')).toHaveText('FORBIDDEN BOARD GAME')
    await expect.poll(() => page.locator('.reader-scroll').evaluate((el) => el.scrollTop)).toBeGreaterThan(before - 60)
    expect(await page.locator('.reader-scroll').evaluate((el) => el.scrollTop)).toBeLessThan(before + 60)
  })

  test('TEST 9 · the external file changes outside the app → conflict detected → no silent overwrite', async ({ page }) => {
    await useDiskPickers(page)
    await start(page)
    await openFromDisk(page)
    await editChapter8(page)
    await waitSafe(page)
    const theirs = fixture.source.replace('## Chapter 2 — GOD\'S PLAN', '## Chapter 2 — DIUBAH DI LUAR')
    await writeDisk(page, fixture.fileName, theirs) // another program saves the file

    // Coming back to the window is enough for the app to notice.
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(fileState(page)).toHaveText('File changed outside')
    await expect(page.locator('.toast').filter({ hasText: 'changed outside Novel Helper' })).toBeVisible()
    expect(await readDisk(page, fixture.fileName)).toBe(theirs)

    // Save does not write. It asks.
    await page.keyboard.press(`${mod}+S`)
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('The local working copy and the external file both changed.')
    for (const name of ['Keep Local', 'Load External', 'Save Local as New Copy', 'Compare']) await expect(dialog.getByRole('button', { name })).toBeVisible()
    expect(await readDisk(page, fixture.fileName)).toBe(theirs)

    // Compare shows what differs, with the same decisions underneath.
    await dialog.getByRole('button', { name: 'Compare' }).click()
    const comparison = page.getByRole('dialog')
    await expect(comparison.locator('.diff')).toContainText('DIUBAH DI LUAR')
    await expect(comparison.locator('.diff')).toContainText(EDIT.trim())
    await comparison.getByRole('button', { name: 'Close' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
    await expect(fileState(page)).toHaveText('File changed outside')
    expect(await readDisk(page, fixture.fileName)).toBe(theirs) // still untouched after backing out

    // Keep Local: the file's version goes into history first, then the working copy is written.
    await page.keyboard.press(`${mod}+S`)
    await page.getByRole('dialog').getByRole('button', { name: 'Keep Local' }).click()
    await expect(fileState(page)).toHaveText('File synced')
    expect(await readDisk(page, fixture.fileName)).toBe(withEdit(fixture.source))
    await page.keyboard.press(`${mod}+Shift+H`)
    await page.getByRole('dialog').getByRole('option', { name: /External file version/ }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Compare with now' }).click()
    await expect(page.getByRole('dialog').locator('.diff')).toContainText('DIUBAH DI LUAR')
  })

  test('TEST 9b · only the file changed → Load External is one click, and the old local text is kept', async ({ page }) => {
    await useDiskPickers(page)
    await start(page)
    await openFromDisk(page)
    const theirs = fixture.source.replace('PERJALANAN SEBUAH TAKDIR', 'JUDUL BARU DARI LUAR')
    await writeDisk(page, fixture.fileName, theirs)
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(fileState(page)).toHaveText('File changed outside')
    await expect(page.locator('.opener-title')).toHaveText('PERJALANAN SEBUAH TAKDIR') // reported, not applied
    await fileState(page).click()
    await expect(page.locator('.opener-title')).toHaveText('JUDUL BARU DARI LUAR')
    await expect(fileState(page)).toHaveText('File synced')
    await page.keyboard.press(`${mod}+Shift+H`)
    await expect(page.getByRole('dialog').getByRole('option', { name: /Before loading the external file/ })).toBeVisible()
  })

  test('TEST 10 · all manuscript operations → zero manuscript network requests', async ({ page, baseURL }) => {
    await useDiskPickers(page)
    await start(page)
    const requests = watchNetwork(page)
    const origin = new URL(baseURL!).origin

    await openFromDisk(page)
    await editChapter8(page, 'RAHASIA-NASKAH-7731 ')
    await waitSafe(page)
    await runCommand(page, 'Take a Snapshot Now')
    await page.keyboard.press(`${mod}+Shift+F`)
    await page.keyboard.type('ORIGIN CREATOR')
    await page.getByRole('button', { name: 'Replace', exact: true }).click()
    await page.getByLabel('Replace with').fill('PENCIPTA')
    await page.getByRole('button', { name: 'Preview…' }).click()
    await page.getByRole('dialog').getByRole('button', { name: /^Replace \d/ }).click()
    await page.getByRole('tab', { name: 'Notes' }).click()
    await page.getByRole('button', { name: 'New', exact: true }).click()
    await page.locator('.note-input').fill('Catatan RAHASIA-NASKAH-7731')
    await chapterRow(page, /./).nth(2).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Duplicate' }).click()
    await page.keyboard.press(`${mod}+S`)
    await expect(fileState(page)).toHaveText('File synced')
    await captureDownload(page, () => runCommand(page, 'Export Novel Helper Backup'))
    await page.keyboard.press(`${mod}+Shift+H`)
    await page.getByRole('dialog').getByRole('option').last().click()
    await page.getByRole('dialog').getByRole('button', { name: 'Restore this version' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await waitSafe(page)

    // A whole session of writing, saving, replacing, snapshotting and exporting: not one request.
    await expectAssetOnly(page, requests)

    // A reload fetches the application itself, from this origin, and nothing else — never with a body, never carrying text.
    await reload(page)
    await waitSafe(page)
    expect(requests.length).toBeGreaterThan(0)
    for (const r of requests) {
      expect(r.method).toBe('GET')
      expect(r.body).toBeNull()
      expect(new URL(r.url).origin).toBe(origin)
      expect(new URL(r.url).search).toBe('')
      expect(new URL(r.url).pathname).toMatch(/^\/$|\.(js|css|png|svg|webmanifest)$/)
      expect(decodeURIComponent(r.url)).not.toContain('RAHASIA')
    }
  })

  test('TEST 11 · untouched Markdown opened and saved is byte-identical — also after a reload', async ({ page }) => {
    await useDiskPickers(page)
    await start(page)
    const tricky = '\uFEFF# Judul\r\n\r\n## Chapter 1 — A\r\n\r\nteks  \r\n\r\n\r\n## Chapter 2 — B\n\ncampur\takhiran \n\n---\n\n## Chapter 3 — C\n\ntanpa baris akhir'
    await openFromDisk(page, 'rumit.md', tricky)
    await expect(page.locator('.nav-row:not(.is-static)')).toHaveCount(3)
    await waitSafe(page)
    await reload(page)
    await expect(fileState(page)).toHaveText('File synced')

    expect(await exportedText(page)).toBe(tricky)
    await page.evaluate(() => void ((window as unknown as { __saveAs: string }).__saveAs = 'salinan.md'))
    await page.evaluate(() => void Object.assign(window, { __restoreSavePicker: true }))
    await page.reload() // bring the save picker back (exportedText removed it for the download)
    await expect(page.locator('.workspace')).toBeVisible()
    await page.evaluate(() => void ((window as unknown as { __saveAs: string }).__saveAs = 'salinan.md'))
    await page.keyboard.press(`${mod}+Shift+S`)
    await expect(page.locator('.doc-name')).toHaveText('salinan.md')
    expect(await readDisk(page, 'salinan.md')).toBe(tricky)
    expect(await readDisk(page, 'rumit.md')).toBe(tricky)
  })

  test('TEST 12 · the download fallback says "Copy downloaded" and never claims a sync', async ({ page }) => {
    await start(page)
    await openManuscript(page) // dropped without a handle: this browser session cannot write the file in place
    await editChapter8(page)
    await expect(fileState(page)).toHaveText('Unsynced changes')
    await expect(fileState(page)).toHaveAttribute('aria-label', /Save downloads an updated copy/)

    const { name } = await captureDownload(page, () => page.keyboard.press(`${mod}+S`))
    expect(name).toBe(fixture.fileName)
    await expect(fileState(page)).toHaveText('Copy downloaded')
    const toast = page.locator('.toast').filter({ hasText: 'Copy downloaded' })
    await expect(toast).toContainText('This is a copy')
    await expect(page.getByText(/File synced|Saved to file|Saved as/)).toHaveCount(0)

    // Further typing is "not in a file", not "unsaved": it is safe locally all the same.
    await page.keyboard.type('Lagi. ')
    await expect(fileState(page)).toHaveText('Unsynced changes')
    await waitSafe(page)
    await page.getByRole('tab', { name: 'Info' }).click()
    await expect(page.locator('.info')).toContainText('There are changes that are not in any file yet.')
  })

  test('TEST 13 · local storage quota error → a meaningful warning, never a false "Safe locally"', async ({ page }) => {
    await page.addInitScript(() => {
      const put = IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put = function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
        if ((window as unknown as { __diskFull?: boolean }).__diskFull && this.name === 'manuscripts') throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
        return put.call(this, value, key)
      } as typeof put
    })
    await start(page)
    await openManuscript(page)
    await waitSafe(page)
    await page.evaluate(() => void ((window as unknown as { __diskFull: boolean }).__diskFull = true))

    await editChapter8(page, 'Tidak muat di disk. ')
    await expect(localState(page)).toHaveText('Local save failed')
    await expect(localState(page)).toHaveAttribute('aria-label', /refused to store more data/)
    const warning = page.locator('.toast-error')
    await expect(warning).toContainText('This device is out of storage space')
    await expect(warning.getByRole('button', { name: 'Download a copy' })).toBeVisible()
    await expect(page.getByText('Safe locally')).toHaveCount(0)

    // Leaving now WOULD lose the last sentence, so the browser's own warning is armed.
    const leave = page.waitForEvent('dialog')
    await page.evaluate(() => void setTimeout(() => location.reload(), 0))
    const prompt = await leave
    expect(prompt.type()).toBe('beforeunload')
    await prompt.dismiss()
    await expect(editorText(page)).toContainText('Tidak muat di disk.')

    // Space comes back; the next keystroke stores everything, including what failed before.
    await page.evaluate(() => void ((window as unknown as { __diskFull: boolean }).__diskFull = false))
    await page.keyboard.type('x')
    await waitSafe(page)
    await reload(page)
    await expect(editorText(page)).toContainText('Tidak muat di disk.')
  })

  test('TEST 14 · IndexedDB unavailable → graceful fallback, clearly communicated', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'indexedDB', { get: () => undefined, configurable: true })
    })
    await start(page)
    await expect(page.locator('.landing-warning')).toContainText('This browser is not storing work on this device.')
    await openManuscript(page)
    await expect(localState(page)).toHaveText('Not stored on this device')
    await editChapter8(page)
    await expect(localState(page)).toHaveText('Not stored on this device') // never "Safe locally"
    await expect(page.getByText('Safe locally')).toHaveCount(0)

    // Replacing the manuscript asks first, because here it really would be lost.
    await dropFile(page, 'other.md', '## Chapter 1 — Other\n\nText.\n')
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('Unsaved changes')
    await expect(dialog).toContainText('this browser is not storing work on this device')
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.locator('.doc-name')).toHaveText(fixture.fileName)

    // And so does leaving the page.
    const leave = page.waitForEvent('dialog')
    await page.evaluate(() => void setTimeout(() => location.reload(), 0))
    const prompt = await leave
    expect(prompt.type()).toBe('beforeunload')
    await prompt.dismiss()

    // Saving still works, and the app says truthfully what happened.
    await captureDownload(page, () => page.keyboard.press(`${mod}+S`))
    await expect(fileState(page)).toHaveText('Copy downloaded')
  })
})

/** The sidebar is hidden; nothing to assert beyond that it stays out of the way. */
async function chapterRowHidden(page: Page) {
  await expect(page.locator('.side-left')).toHaveAttribute('inert', '')
}

test.describe('the rest of the local-first workflow', () => {
  test('definition of done: write, restructure, force-close without exporting, reopen — everything is back', async ({ context, page }) => {
    await start(page)
    const requests = watchNetwork(page)

    // Create a manuscript and write several paragraphs.
    await page.getByRole('button', { name: 'Start New Manuscript' }).click()
    await expect(page.locator('.cm-content')).toBeFocused()
    await page.keyboard.insertText(
      '## Chapter 1 — PEMBUKA\n\nParagraf satu.\n\nParagraf dua.\n\n## Chapter 2 — TENGAH\n\nParagraf tiga.\n\n## Chapter 3 — PENUTUP\n\nParagraf empat.\n',
    )
    await page.getByRole('button', { name: 'Update list' }).click()
    await expect(page.locator('.nav-row:not(.is-static)')).toHaveCount(3)

    // Make chapter changes: rename one, move one, delete one.
    await chapterRow(page, 'TENGAH').locator('.nav-open').focus()
    await page.keyboard.press('F2')
    await page.locator('.nav-rename').fill('PUSAT')
    await page.keyboard.press('Enter')
    await chapterRow(page, 'PENUTUP').locator('.nav-open').focus()
    await page.keyboard.press('Alt+ArrowUp')
    await chapterRow(page, 'PEMBUKA').click({ button: 'right' })
    await page.getByRole('menuitem', { name: /Delete chapter/ }).click()
    await page.getByRole('button', { name: 'Delete chapter' }).click()
    await expect(page.locator('.nav-title')).toHaveText(['PENUTUP', 'PUSAT'])

    // Workspace preferences.
    await runCommand(page, 'dark theme')
    await chapterRow(page, 'PUSAT').locator('.nav-open').click()
    await page.keyboard.press(`${mod}+3`)
    await waitSafe(page)
    const expected = '## Chapter 3 — PENUTUP\n\nParagraf empat.\n\n## Chapter 2 — PUSAT\n\nParagraf tiga.\n\n'
    await expectAssetOnly(page, requests)

    // Force-close: no export, no Save, no goodbye.
    await crashTab(page)

    // Reopen Novel Helper.
    const again = await context.newPage()
    const after = watchNetwork(again)
    await again.goto('./')
    await expect(again.locator('.workspace')).toBeVisible() // the manuscript returns
    await expect(again.locator('.doc-name')).toHaveText('Untitled Manuscript')
    await expect(again.locator('.nav-title')).toHaveText(['PENUTUP', 'PUSAT']) // chapter state returns
    await expect(again.locator('.nav-row.is-active .nav-title')).toHaveText('PUSAT') // on the chapter that was open
    await expect(again.locator('html')).toHaveAttribute('data-theme', 'dark') // preferences return
    await expect(again.locator('.center.mode-split')).toBeVisible()
    await expect(localState(again)).toHaveText('Safe locally')
    expect(await exportedText(again)).toBe(expected) // the latest local autosave is present, exactly

    // The writer can inspect and restore a previous revision.
    await again.keyboard.press(`${mod}+Shift+H`)
    const history = again.getByRole('dialog')
    await history.getByRole('option', { name: /Before deleting Chapter 1/ }).click()
    await expect(history.locator('.history-meta')).toContainText('3')
    await history.getByRole('button', { name: 'Compare with now' }).click()
    await expect(history.locator('.diff')).toContainText('## Chapter 1 — PEMBUKA')
    await history.getByRole('button', { name: 'Restore this version' }).click()
    await expect(again.locator('.nav-title')).toHaveText(['PEMBUKA', 'PENUTUP', 'PUSAT'])

    // And no manuscript content was sent to the network: the only requests are the app's own files.
    for (const r of after) {
      expect(r.method).toBe('GET')
      expect(r.body).toBeNull()
      expect(new URL(r.url).pathname).toMatch(/^\/$|\.(js|css|png|svg|webmanifest)$/)
    }
  })

  test('backup: export → remove from this device → import → manuscript, history and notes are rebuilt', async ({ page }) => {
    await start(page)
    await openManuscript(page)
    await editChapter8(page)
    await chapterRow(page, /./).nth(2).click({ button: 'right' })
    await page.getByRole('menuitem', { name: /Delete chapter/ }).click()
    await page.getByRole('button', { name: 'Delete chapter' }).click()
    await page.getByRole('tab', { name: 'Notes' }).click()
    await page.getByRole('button', { name: 'New', exact: true }).click()
    await page.locator('.note-input').fill('Lina')
    await page.locator('.note-text').fill('Guru TK. Tidak pernah berkedip.')
    await page.locator('#notes-category').selectOption('todo')
    await page.getByRole('button', { name: 'New', exact: true }).click()
    await page.locator('.note-input').fill('Periksa kesinambungan bab 4')
    await waitSafe(page)
    const text = await exportedText(page)

    const backup = await captureDownload(page, () => runCommand(page, 'Export Novel Helper Backup'))
    expect(backup.name).toMatch(/^stand-in \d{4}-\d{2}-\d{2}\.novelproject$|\.novelproject$/)
    expect(backup.bytes.subarray(0, 2).toString('latin1')).toBe('PK') // an ordinary zip: the Markdown inside is reachable without the app
    await expect(page.locator('.toast').filter({ hasText: 'Backup downloaded' })).toBeVisible()

    // Remove the manuscript from this device entirely.
    await runCommand(page, 'Close Manuscript')
    await page.locator('.project-more').first().click()
    await page.getByRole('menuitem', { name: 'Remove from this device…' }).click()
    await expect(page.getByRole('dialog')).toContainText('revision history and notes')
    await page.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true }).click()
    await expect(page.getByText('Continue writing')).toHaveCount(0)

    // Bring it back from the backup file alone.
    await dropBytes(page, backup.name, backup.bytes)
    await expect(page.locator('.workspace')).toBeVisible()
    await expect(page.locator('.toast').filter({ hasText: 'Backup imported' })).toBeVisible()
    await expect(fileState(page)).toHaveText('No file yet')
    expect(await exportedText(page)).toBe(text)
    await page.getByRole('tab', { name: 'Notes' }).click()
    await expect(page.locator('.note-title')).toHaveText(['Lina'])
    await page.locator('#notes-category').selectOption('todo')
    await expect(page.locator('.note-title')).toHaveText(['Periksa kesinambungan bab 4'])
    await page.keyboard.press(`${mod}+Shift+H`)
    const history = page.getByRole('dialog')
    await expect(history.getByRole('option', { name: /Before deleting Chapter 2/ })).toBeVisible()
    await history.getByRole('option', { name: /Before deleting Chapter 2/ }).click()
    await history.getByRole('button', { name: 'Restore this version' }).click()
    await expect(page.locator('.nav-row:not(.is-static)')).toHaveCount(10)
  })

  test('a damaged or foreign backup is refused with an explanation, and changes nothing', async ({ page }) => {
    await start(page)
    await dropBytes(page, 'rusak.novelproject', Buffer.from('this is not a zip archive at all'))
    await expect(page.getByRole('dialog')).toContainText('not a valid Novel Helper backup')
    await page.getByRole('dialog').getByRole('button', { name: 'OK' }).click()
    await expect(page.locator('.landing')).toBeVisible()
    await expect(page.getByText('Continue writing')).toHaveCount(0)
  })

  test('replace across the manuscript: preview every match, deselect some, apply, undo from history', async ({ page }) => {
    await start(page)
    await openManuscript(page, 'ganti.md', '## Chapter 1 — A\n\nLina tiba. **Lina** pergi. Li*na* ragu.\n\n## Chapter 2 — B\n\nLina lagi. Bukan Linawati.\n')
    await page.keyboard.press(`${mod}+Shift+F`)
    await page.keyboard.type('Lina')
    await page.getByRole('button', { name: 'Whole words only' }).click()
    await page.getByRole('button', { name: 'Replace', exact: true }).click()
    await page.getByLabel('Replace with').fill('Rani')
    await page.getByRole('button', { name: 'Preview…' }).click()

    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('4 matches in 2 parts')
    await expect(dialog.locator('.replace-count')).toHaveText('3 of 4 selected') // the match that crosses formatting starts unticked
    await expect(dialog.locator('.replace-match.is-risky')).toContainText('contains formatting')
    await dialog.locator('.replace-match').nth(0).locator('input').uncheck()
    await expect(dialog.locator('.replace-count')).toHaveText('2 of 4 selected')
    await dialog.getByRole('button', { name: 'Replace 2 selected' }).click()
    await expect(page.locator('.toast').filter({ hasText: 'Replaced 2 occurrences' })).toBeVisible()

    expect(await exportedText(page)).toBe('## Chapter 1 — A\n\nLina tiba. **Rani** pergi. Li*na* ragu.\n\n## Chapter 2 — B\n\nRani lagi. Bukan Linawati.\n')
    await page.keyboard.press(`${mod}+Shift+H`)
    await page.getByRole('dialog').getByRole('option', { name: /Before replacing “Lina” with “Rani”/ }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Restore this version' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect(await exportedText(page)).toBe('## Chapter 1 — A\n\nLina tiba. **Lina** pergi. Li*na* ragu.\n\n## Chapter 2 — B\n\nLina lagi. Bukan Linawati.\n')
  })

  test('one manuscript, one tab: a second tab cannot open it and overwrite the first', async ({ context, page }) => {
    await start(page)
    await openManuscript(page)
    await waitSafe(page)

    const second = await context.newPage()
    await second.goto('./')
    await expect(second.locator('.landing')).toBeVisible() // it does not barge into the open manuscript
    await second.locator('.project-open').first().click()
    await expect(second.getByRole('dialog')).toContainText('This manuscript is open in another tab')
    await second.getByRole('dialog').getByRole('button', { name: 'OK' }).click()
    await expect(second.locator('.workspace')).toHaveCount(0)

    // Once the first tab lets go, the second can have it.
    await runCommand(page, 'Close Manuscript')
    await expect(page.locator('.landing')).toBeVisible()
    await second.locator('.project-open').first().click()
    await expect(second.locator('.workspace')).toBeVisible()
  })

  test('offline: the app starts and the manuscript is there with no network at all', async ({ context, page }) => {
    await start(page) // the offline cache is installed
    await openManuscript(page)
    await editChapter8(page)
    await waitSafe(page)

    await context.setOffline(true)
    await reload(page)
    await expect(page.locator('.workspace')).toBeVisible()
    await expect(editorText(page)).toContainText(EDIT.trim())
    // Writing goes on without a network, and is kept.
    await typeInChapter(page, 'Tanpa jaringan. ')
    await waitSafe(page)
    await reload(page)
    await expect(editorText(page)).toContainText('Tanpa jaringan.')
    await context.setOffline(false)
  })

  test('any address other than the app’s own gets a real 404 page — and never replaces the offline app', async ({ context, page }) => {
    await start(page)
    await openManuscript(page)
    await waitSafe(page)

    const response = await page.goto('./bukan/halaman')
    expect(response!.status()).toBe(404)
    await expect(page.getByRole('heading', { name: 'There is no page here' })).toBeVisible()
    await page.getByRole('link', { name: 'Open Novel Helper' }).click()
    await expect(page.locator('.workspace')).toBeVisible() // back in the app, manuscript resumed

    // The detour did not poison the offline cache: without a network the app still starts.
    await context.setOffline(true)
    await reload(page)
    await expect(page.locator('.workspace')).toBeVisible()
    await expect(page.locator('.doc-name')).toHaveText(fixture.fileName)
    await context.setOffline(false)
  })

  test('the security policy ships inside the page too, for hosts that ignore the headers file', async ({ page }) => {
    await start(page)
    const meta = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content')
    const header = (await page.request.get('./')).headers()['content-security-policy']!
    const withoutFraming = header.split(';').map((d) => d.trim()).filter((d) => d && !d.startsWith('frame-ancestors')).join('; ')
    expect(meta).toBe(withoutFraming)
    expect(meta).toContain("connect-src 'self'")
  })

  test('double clicks do not confuse it: one open, one new manuscript, no false "open in another tab"', async ({ page }) => {
    await start(page)
    await openManuscript(page)
    await waitSafe(page)
    await runCommand(page, 'Close Manuscript')
    await expect(page.locator('.landing')).toBeVisible()

    await page.locator('.project-open').first().dblclick()
    await expect(page.locator('.workspace')).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.locator('.doc-name')).toHaveText(fixture.fileName)

    await runCommand(page, 'Close Manuscript')
    await page.getByRole('button', { name: 'Start New Manuscript' }).dblclick()
    await expect(page.locator('.workspace')).toBeVisible()
    await waitSafe(page)
    await runCommand(page, 'Close Manuscript')
    // The untouched blank manuscript left nothing behind; the novel is the only entry.
    await expect(page.locator('.project-open')).toHaveCount(1)
    await expect(page.locator('.project-card')).toContainText(fixture.fileName.replace(/\.md$/, ''))
  })

  test('reopening the same file with newer local work asks which version to use', async ({ page }) => {
    await useDiskPickers(page)
    await start(page)
    await openFromDisk(page)
    await editChapter8(page)
    await waitSafe(page)
    await runCommand(page, 'Close Manuscript')
    await expect(page.locator('.project-card')).toContainText('File has unsynced changes')

    // Open the very same file again through the file dialog.
    await page.keyboard.press(`${mod}+O`)
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('The local copy is newer than this file')
    await dialog.getByRole('button', { name: 'Keep Local' }).click()
    await expect(editorText(page)).toContainText(EDIT.trim())
    await runCommand(page, 'Close Manuscript')
    await expect(page.locator('.project-open')).toHaveCount(1) // still one library entry, not a duplicate
  })
})
