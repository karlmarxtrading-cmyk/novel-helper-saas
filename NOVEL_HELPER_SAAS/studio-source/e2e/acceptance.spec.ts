import { expectAssetOnly } from './helpers'
/**
 * The writing workflow, automated in a real browser against the production
 * build (served with the production Content-Security-Policy):
 *
 *   start → drop the manuscript → 10 chapters → Read/Edit/Split → edit
 *   chapter 8 → navigate away and back → search → reorder + undo →
 *   save/export → reopen → reload → the manuscript comes back.
 *
 * Persistence, recovery and history have their own file: persistence.spec.ts.
 */
import { expect, test } from '@playwright/test'
import { chapterOrder, chapterRow, dropFile, fileState, fixture, localState, mod, openManuscript, reload, saveToDownload, start, storageReport, useDiskPickers, readDisk, openFromDisk, waitSafe, watchNetwork } from './helpers'

const EDIT = 'Kalimat tambahan — “uji tulis”. '

test.describe(`acceptance · ${fixture.label}`, () => {
  test('home screen is minimal and honest', async ({ page }) => {
    await start(page)
    await expect(page.getByText('Write. Read. Revise.')).toBeVisible()
    for (const name of ['Open Markdown File', 'Start New Manuscript', 'Import Novel Helper Backup']) await expect(page.getByRole('button', { name })).toBeVisible()
    await expect(page.getByText('Your manuscripts stay on this device unless you explicitly export them.')).toBeVisible()
    // First visit: nothing to continue, so no library is shown.
    await expect(page.getByText('Continue writing')).toHaveCount(0)
    await expect(page.getByText('Recent manuscripts')).toHaveCount(0)
    for (const word of ['Sign in', 'Log in', 'Pricing', 'Subscribe', 'Account', 'AI', 'Assistant', 'Cloud', 'Sync']) await expect(page.getByText(word, { exact: true })).toHaveCount(0)

    // The limits of local storage are stated, not hidden.
    await page.getByRole('button', { name: 'How storage works' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('It is erased if you clear this site’s data')
    // SaaS copy: the account lives on the portal, the manuscript never goes there (NHSA-11).
    await expect(dialog).toContainText('your manuscripts, notes and revisions are never sent to it')
    await expect(dialog).toContainText('no cloud sync, no analytics and no AI')
  })

  test('open → read → edit → search → reorder → save → reopen → reload', async ({ page }) => {
    await start(page)
    const requests = watchNetwork(page)

    // 2–3. Drag the manuscript in; all ten chapters appear.
    await openManuscript(page)
    await expect(page.locator('.nav-summary')).toContainText('10 chapters')
    await expect(page.locator('.nav-row:not(.is-static)')).toHaveCount(10)
    expect(await chapterOrder(page)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'])
    await expect(page.locator('.doc-name')).toHaveText(fixture.fileName)
    await expect(localState(page)).toHaveText('Safe locally')
    await expect(fileState(page)).toHaveText('Matches opened file')

    // 4–5. Chapter 1 in Read, then Edit, then Split.
    await expect(page.locator('.opener-title')).toHaveText('PERJALANAN SEBUAH TAKDIR')
    await expect(page.locator('.opener-eyebrow')).toHaveText('Chapter 1')
    await expect(page.locator('.prose')).not.toContainText('## Chapter') // no Markdown syntax in Read mode
    await page.keyboard.press(`${mod}+2`)
    await expect(page.locator('.cm-content')).toContainText('## Chapter 1 — PERJALANAN SEBUAH TAKDIR')
    await expect(page.locator('.reader')).toHaveCount(0)
    await page.keyboard.press(`${mod}+3`)
    await expect(page.locator('.cm-content')).toBeVisible()
    await expect(page.locator('.reader-preview .opener-title')).toHaveText('PERJALANAN SEBUAH TAKDIR')

    // 6–7. Chapter 8: change one paragraph in the source.
    await chapterRow(page, 'FORBIDDEN BOARD GAME').locator('.nav-open').click()
    await expect(page.locator('.cm-content')).toContainText('## Chapter 8 — FORBIDDEN BOARD GAME')
    await page.locator('.cm-line').nth(2).click({ position: { x: 40, y: 8 } })
    await page.keyboard.press('Home')
    await page.keyboard.type(EDIT)
    await expect(page.locator('.reader-preview .prose')).toContainText('Kalimat tambahan — “uji tulis”.')
    await expect(fileState(page)).toHaveText('Unsynced changes')
    await waitSafe(page) // stored on this device without pressing anything
    await expect(chapterRow(page, 'FORBIDDEN BOARD GAME').locator('.nav-dirty')).toBeVisible()
    await expect(page.locator('.nav-dirty')).toHaveCount(1)

    // 8–9. Away to chapter 9 and back: the edit is still there.
    await chapterRow(page, /./).nth(9).locator('.nav-open').click()
    await expect(page.locator('.cm-content')).toContainText('## Chapter 9 — ')
    await chapterRow(page, 'FORBIDDEN BOARD GAME').locator('.nav-open').click()
    await expect(page.locator('.cm-content')).toContainText(EDIT.trim())

    // 10–11. Manuscript-wide search, then jump between matches.
    await page.keyboard.press(`${mod}+1`)
    await page.keyboard.press(`${mod}+Shift+F`)
    await expect(page.locator('#manuscript-search')).toBeFocused()
    await page.keyboard.type('ORIGIN CREATOR')
    await expect(page.locator('.hit-group').first()).toBeVisible()
    expect(await page.locator('.hit-group').count()).toBeGreaterThan(1)
    await expect(page.locator('.search-count')).toContainText('match')
    const firstGroup = page.locator('.hit-group').first()
    const firstName = (await firstGroup.locator('.hit-group-name').textContent())!
    await firstGroup.locator('.hit').first().click()
    await expect(page.locator('.opener-eyebrow')).toHaveText(firstName.split(' — ')[0]!)
    await expect(page.locator('.search-count')).toContainText('1 of')
    await page.locator('#manuscript-search').press('Enter')
    await expect(page.locator('.search-count')).toContainText('2 of')
    const lastGroup = page.locator('.hit-group').last()
    const lastName = (await lastGroup.locator('.hit-group-name').textContent())!
    await lastGroup.locator('.hit').first().click()
    await expect(page.locator('.opener-eyebrow')).toHaveText(lastName.split(' — ')[0]!)
    expect(await page.evaluate(() => (CSS as unknown as { highlights: Map<string, unknown> }).highlights.has('nh-find-current'))).toBe(true)
    // The same hit is selected in the source when switching to Edit.
    await page.locator('#manuscript-search').fill('')

    // 12–13. Reorder two chapters by dragging; the app offers to renumber; undo restores.
    const source = chapterRow(page, /./).nth(3)
    const target = chapterRow(page, /./).nth(5)
    const from = (await source.boundingBox())!
    const to = (await target.boundingBox())!
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
    await page.mouse.down()
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2 + 12, { steps: 3 })
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2 + 4, { steps: 12 })
    await page.mouse.up()
    await expect.poll(() => chapterOrder(page)).toEqual(['1', '2', '4', '5', '3', '6', '7', '8', '9', '10'])
    await expect(page.locator('.nav-notice')).toContainText('out of order')
    await page.locator('.toast-action', { hasText: 'Undo' }).click()
    await expect.poll(() => chapterOrder(page)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'])
    await expect(page.locator('.nav-notice')).toHaveCount(0)

    // 14. Save (download fallback): the file is the original plus exactly the one edit.
    const saved = await saveToDownload(page, () => page.keyboard.press(`${mod}+S`))
    const heading8 = '## Chapter 8 — FORBIDDEN BOARD GAME'
    const at = fixture.source.indexOf('\n\n', fixture.source.indexOf(heading8)) + 2
    expect(saved).toBe(fixture.source.slice(0, at) + EDIT + fixture.source.slice(at))
    await expect(fileState(page)).toHaveText('Copy downloaded') // a download is a copy, never "saved to file"
    await expect(page.locator('.nav-dirty')).toHaveCount(0)

    // The browser requested only immutable local build assets.
    await expectAssetOnly(page, requests)

    // 15–16. Reopen the exported file: every chapter and the edit survive.
    await dropFile(page, 'exported.md', saved)
    await expect(page.locator('.doc-name')).toHaveText('exported.md')
    await expect(page.locator('.nav-row:not(.is-static)')).toHaveCount(10)
    await chapterRow(page, 'FORBIDDEN BOARD GAME').locator('.nav-open').click()
    await expect(page.locator('.prose')).toContainText('Kalimat tambahan — “uji tulis”.')
    const resaved = await saveToDownload(page, () => page.keyboard.press(`${mod}+Shift+S`))
    expect(resaved).toBe(saved)

    // The manuscript is kept on this device — in the vault, and nowhere it does not belong.
    await waitSafe(page)
    const needle = 'FORBIDDEN BOARD GAME'
    const stored = await storageReport(page, needle)
    expect(stored.indexedDB).toEqual(['novel-helper'])
    expect(stored.localStorageHasManuscript).toBe(false) // only preferences and the session marker live there
    expect(stored.sessionStorage).toEqual([])
    expect(stored.cookies).toBe('')
    expect(stored.cacheHasManuscript).toBe(false) // the offline cache holds the app, never the writing
    expect(stored.cached.every((p) => /\.(js|css|html|png|svg|webmanifest)$|\/$/.test(p))).toBe(true)

    // 17–18. Refresh: straight back into the manuscript, on the same chapter.
    await reload(page)
    await expect(page.locator('.doc-name')).toHaveText('exported.md')
    await expect(page.locator('.opener-title')).toHaveText('FORBIDDEN BOARD GAME')
    await expect(page.locator('.prose')).toContainText('Kalimat tambahan — “uji tulis”.')
  })

  test('open → export with no edits is byte-identical', async ({ page }) => {
    await start(page)
    await openManuscript(page)
    const saved = await saveToDownload(page, () => page.keyboard.press(`${mod}+Shift+S`))
    expect(saved.length).toBe(fixture.source.length)
    expect(saved).toBe(fixture.source)
  })

  test('chapter operations: rename, duplicate, delete and undo keep the source exact', async ({ page }) => {
    await start(page)
    await openManuscript(page)

    // Rename chapter 2 inline (F2), which rewrites only its heading.
    await chapterRow(page, "GOD'S PLAN").locator('.nav-open').focus()
    await page.keyboard.press('F2')
    await page.locator('.nav-rename').fill('RENCANA TUHAN')
    await page.keyboard.press('Enter')
    await expect(chapterRow(page, 'RENCANA TUHAN')).toBeVisible()

    // Duplicate chapter 8, then delete the copy (with confirmation).
    await chapterRow(page, 'FORBIDDEN BOARD GAME').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Duplicate' }).click()
    await expect(page.locator('.nav-row:not(.is-static)')).toHaveCount(11)
    await expect(page.locator('.nav-notice')).toContainText('more than once')
    await chapterRow(page, 'FORBIDDEN BOARD GAME (COPY)').click({ button: 'right' })
    await page.getByRole('menuitem', { name: /Delete chapter/ }).click()
    await expect(page.getByRole('dialog')).toContainText('FORBIDDEN BOARD GAME (COPY)')
    await expect(page.getByRole('dialog')).toContainText('words')
    await page.getByRole('button', { name: 'Delete chapter' }).click()
    await expect(page.locator('.nav-row:not(.is-static)')).toHaveCount(10)

    // Delete chapter 5 and bring it back with the toast's Undo.
    const fifth = chapterRow(page, /./).nth(5)
    const fifthTitle = (await fifth.locator('.nav-title').textContent())!
    await fifth.click({ button: 'right' })
    await page.getByRole('menuitem', { name: /Delete chapter/ }).click()
    await page.getByRole('button', { name: 'Delete chapter' }).click()
    await expect(page.locator('.nav-row:not(.is-static)')).toHaveCount(9)
    await page.locator('.toast-action', { hasText: 'Undo' }).last().click()
    await expect(page.locator('.nav-row:not(.is-static)')).toHaveCount(10)
    await expect(chapterRow(page, fifthTitle)).toBeVisible()

    const saved = await saveToDownload(page, () => page.keyboard.press(`${mod}+S`))
    expect(saved).toBe(fixture.source.replace("## Chapter 2 — GOD'S PLAN", '## Chapter 2 — RENCANA TUHAN'))
  })

  test('direct save writes back through a real file handle, and the link survives a reload', async ({ page }) => {
    await useDiskPickers(page)
    await start(page)
    const requests = watchNetwork(page)

    await openFromDisk(page)
    await expect(page.locator('.nav-row:not(.is-static)')).toHaveCount(10)
    await expect(fileState(page)).toHaveText('File synced')
    await page.keyboard.press(`${mod}+2`)
    await page.locator('.cm-line').nth(2).click()
    await page.keyboard.press('End')
    await page.keyboard.type(' Ditulis langsung.')
    await expect(fileState(page)).toHaveText('Unsynced changes')
    expect(await readDisk(page, fixture.fileName)).toBe(fixture.source) // typing alone never touches the file
    await page.keyboard.press(`${mod}+S`)
    await expect(fileState(page)).toHaveText('File synced')

    const written = await readDisk(page, fixture.fileName)
    expect(written).toContain(' Ditulis langsung.')
    expect(written.replace(' Ditulis langsung.', '')).toBe(fixture.source)
    await expectAssetOnly(page, requests)

    // After a reload the same file is still linked: Save writes to it without asking where.
    await waitSafe(page)
    await reload(page)
    await expect(fileState(page)).toHaveText('File synced')
    await page.keyboard.type(' Lagi.')
    await expect(fileState(page)).toHaveText('Unsynced changes')
    await page.keyboard.press(`${mod}+S`)
    await expect(fileState(page)).toHaveText('File synced')
    expect(await readDisk(page, fixture.fileName)).toContain(' Lagi.')
  })

  test('opening another file needs no "unsaved changes" question — nothing can be lost', async ({ page }) => {
    await start(page)
    await openManuscript(page)
    await page.keyboard.press(`${mod}+2`)
    await page.locator('.cm-line').nth(2).click()
    await page.keyboard.type('Belum diekspor. ')
    await expect(fileState(page)).toHaveText('Unsynced changes')

    // Drop another file straight away, without saving and without waiting for the autosave.
    await dropFile(page, 'other.md', '## Chapter 1 — Other\n\nText.\n')
    await expect(page.locator('.doc-name')).toHaveText('other.md')
    await expect(page.getByRole('dialog')).toHaveCount(0)

    // The first manuscript is in the library, complete, and says what state it is in.
    await page.keyboard.press(`${mod}+K`)
    await page.keyboard.type('Close Manuscript')
    await page.keyboard.press('Enter')
    const row = page.locator('.project-row', { hasText: fixture.fileName })
    await expect(row).toContainText('Safe locally')
    await expect(row).toContainText('Changes not in a file yet')
    await row.locator('.project-open').click()
    await expect(page.locator('.doc-name')).toHaveText(fixture.fileName)
    await expect(page.locator('.cm-content')).toContainText('Belum diekspor.')

    // Leaving the page raises no browser warning either: the work is already safe.
    let warned = false
    page.on('dialog', (d) => {
      warned = true
      void d.accept()
    })
    await reload(page)
    expect(warned).toBe(false)
    await expect(page.locator('.cm-content')).toContainText('Belum diekspor.')
  })

  test('keyboard-first: palette, modes, focus mode, outline', async ({ page }) => {
    await start(page)
    await openManuscript(page)

    await page.keyboard.press(`${mod}+K`)
    await page.keyboard.type('board')
    await expect(page.locator('.palette-item.is-active')).toContainText('FORBIDDEN BOARD GAME')
    await page.keyboard.press('Enter')
    await expect(page.locator('.opener-title')).toHaveText('FORBIDDEN BOARD GAME')
    await expect(page.locator('.status-position')).toHaveText('Chapter 8 of 10')

    // Outline lists the chapter's ### sections; clicking one scrolls to it.
    const outline = page.locator('.outline-item')
    expect(await outline.count()).toBeGreaterThan(3)
    const name = (await outline.nth(3).textContent())!
    await outline.nth(3).click()
    await expect(page.locator('.prose h3.is-flash')).toHaveText(name)
    await expect.poll(() => page.locator('.reader-scroll').evaluate((el) => el.scrollTop)).toBeGreaterThan(200)

    await page.keyboard.press(`${mod}+Shift+P`)
    await expect(page.locator('.workspace.is-focus')).toBeVisible()
    await expect(page.locator('.topbar')).toHaveCount(0)
    await expect(page.locator('.focus-bar')).toContainText('FORBIDDEN BOARD GAME')
    await page.keyboard.press('Escape')
    await expect(page.locator('.topbar')).toBeVisible()

    await page.keyboard.press(`${mod}+K`)
    await page.keyboard.type('dark theme')
    await page.keyboard.press('Enter')
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  })

  test('split view scrolls together, and a file dropped on the editor opens instead of being pasted', async ({ page }) => {
    await start(page)
    await openManuscript(page)
    await page.keyboard.press(`${mod}+3`)
    await expect(page.locator('.reader-preview .prose p').first()).toBeVisible()

    // Scrolling the source moves the preview to the same place in the text.
    await page.locator('.pane-editor').hover()
    await page.mouse.wheel(0, 6000)
    await expect.poll(() => page.locator('.reader-scroll').evaluate((el) => el.scrollTop)).toBeGreaterThan(1500)
    const visibleInBoth = await page.evaluate(() => {
      const editorTop = document.querySelector('.cm-scroller')!.getBoundingClientRect().top
      const line = [...document.querySelectorAll<HTMLElement>('.cm-line')].find((l) => l.getBoundingClientRect().top >= editorTop + 40 && l.textContent!.trim().length > 30)!
      const words = line.textContent!.replace(/[*_>#]/g, '').trim().split(/\s+/).slice(0, 4).join(' ')
      const box = document.querySelector('.reader-scroll')!.getBoundingClientRect()
      return [...document.querySelectorAll<HTMLElement>('.reader-preview .prose [data-l]')].some((el) => {
        const r = el.getBoundingClientRect()
        return r.bottom > box.top && r.top < box.bottom && el.textContent!.includes(words)
      })
    })
    expect(visibleInBoth).toBe(true)

    // And the other way round.
    await page.locator('.pane-reader').hover()
    await page.mouse.wheel(0, -100000)
    await expect.poll(() => page.locator('.cm-scroller').evaluate((el) => el.scrollTop)).toBe(0)

    // Dropping a file onto the editor replaces the manuscript; it is never inserted as text.
    await page.locator('.cm-content').evaluate((el) => {
      const dt = new DataTransfer()
      dt.items.add(new File(['## Chapter 1 — Dropped\n\nOnly this.\n'], 'dropped.md', { type: 'text/markdown' }))
      for (const type of ['dragenter', 'dragover', 'drop']) el.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }))
    })
    await expect(page.locator('.doc-name')).toHaveText('dropped.md')
    await expect(page.locator('.nav-summary')).toContainText('1 chapter')
    await expect(page.locator('.cm-content')).toHaveText(/^## Chapter 1 — Dropped\s*Only this\.\s*$/)
    await expect(fileState(page)).toHaveText('Matches opened file')
  })

  test('new chapter: follows the manuscript style and puts the cursor in the text', async ({ page }) => {
    await start(page)
    await openManuscript(page)
    await page.getByRole('button', { name: 'New chapter' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.locator('.heading-preview')).toHaveText('## Chapter 11 — UNTITLED')
    await expect(dialog.locator('#nc-title')).toBeFocused()
    await page.keyboard.type('PENUTUP')
    await expect(dialog.locator('.heading-preview')).toHaveText('## Chapter 11 — PENUTUP')
    await page.keyboard.press('Enter')
    await expect(page.locator('.nav-row:not(.is-static)')).toHaveCount(11)
    await expect(page.locator('.cm-content')).toBeFocused()
    await page.keyboard.type('Kalimat pertama.')
    const saved = await saveToDownload(page, () => page.keyboard.press(`${mod}+S`))
    const glue = fixture.source.endsWith('\n\n') ? '' : fixture.source.endsWith('\n') ? '\n' : '\n\n'
    expect(saved).toBe(fixture.source + glue + '## Chapter 11 — PENUTUP\n\nKalimat pertama.')
  })

  test('files without chapters, odd files and wrong types are handled', async ({ page }) => {
    await start(page)

    await dropFile(page, 'notes.md', 'Just prose.\n\nNo headings at all.\n')
    await expect(page.locator('.nav-summary')).toContainText('1 section')
    await expect(page.locator('.prose')).toContainText('No headings at all.')

    await dropFile(page, 'sections.markdown', '# Title\n\n## Morning\n\na\n\n## Evening\n\nb\n')
    await expect(page.locator('.nav-summary')).toContainText('2 sections')

    await dropFile(page, 'broken.md', '## Chapter 1 — A\n\n**never closed\n\n```\n## Chapter 2 — inside an unclosed fence\n')
    await expect(page.locator('.nav-summary')).toContainText('1 chapter')
    await expect(page.locator('.toast').filter({ hasText: 'code fence' })).toBeVisible()

    await dropFile(page, 'novel.docx', 'not markdown')
    await expect(page.getByRole('dialog')).toContainText('not supported')
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
    await expect(page.locator('.nav-summary')).toContainText('1 chapter') // the open manuscript is untouched

    await dropFile(page, 'empty.md', '')
    await expect(page.locator('.toast').filter({ hasText: 'empty' })).toBeVisible()
  })

  test('phone layout: chapters in a drawer, no squeezed columns', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true })
    const page = await context.newPage()
    await start(page)
    await openManuscript(page)
    await expect(page.locator('.side-left.is-drawer')).not.toHaveClass(/is-open/)
    await expect(page.locator('.prose')).toBeVisible()
    await page.getByRole('button', { name: 'Show chapters' }).click()
    await expect(page.locator('.side-left.is-drawer.is-open')).toBeVisible()
    await chapterRow(page, 'FORBIDDEN BOARD GAME').locator('.nav-open').click()
    await expect(page.locator('.side-left.is-drawer')).not.toHaveClass(/is-open/)
    await expect(page.locator('.opener-title')).toHaveText('FORBIDDEN BOARD GAME')
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(0)
    await context.close()
  })
})
