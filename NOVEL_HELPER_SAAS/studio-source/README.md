# Novel Helper 3.1.0

This release adds Indonesian and English, fifteen optional Novel Elements notebooks, explicit conflict decisions, revision-checked local writes, and SHA-256 verified offline assets. Use a full `.novelproject` v2 backup for notes, revisions and links. A Markdown export contains the manuscript. The release audit and deployment guide are in the enclosing distribution.

A private, **local-first Markdown novel studio** for one person.

Open a `.md` manuscript — or start a blank one — read it like a book, edit it as Markdown, and
keep writing tomorrow exactly where you stopped today.

- **Local autosave.** Check the device status before closing. Writes can fail if permission, storage or quota is unavailable. The app offers recovery and export options.
- **You can go back.** Snapshots are taken automatically; any earlier version can be compared and restored.
- **The file is still yours.** Markdown stays the master format: lossless, portable, readable anywhere.
- **Nothing leaves the device.** No account, no backend, no cloud, no analytics, no AI. The browser downloads versioned app assets and checks for updates. Manuscripts, notes and backups stay on the device.

```
MARKDOWN FILE   the portable master copy — on your disk, written when you Save
LOCAL VAULT     the working copy on this device — written continuously
SNAPSHOTS       earlier versions, kept in the vault — the time machine
```

---

## Run it

Use Node.js 22.12 or newer on the 22.x line, or Node.js 24.x. The release was built on Node.js 22.23.5.

```bash
npm ci             # clean install from package-lock.json (never copy node_modules between machines)
npm run dev        # development server at http://localhost:5173
npm run build      # type-check, then build static files into dist/
npm run serve      # serve dist/ at http://localhost:4179 with the production response headers
npm test           # unit tests (Vitest)
npm run typecheck  # TypeScript only
npm run test:e2e   # browser acceptance tests (Playwright; see "Tests")
```

`dist/` is plain static HTML/CSS/JS plus a manifest and a service worker. Host it anywhere, or just
run `npm run serve` on your own machine. Nothing needs Node.js after the build, and the build is the
same for every host — there is no host-specific plugin in it.

`node_modules/` contains platform-specific binaries (the bundler, the Workers runtime). It is not
part of the source: always install with `npm ci` on the machine that will run it.

---

## Deploy to Cloudflare

Novel Helper is a static site: no Worker script, no bindings, no server code. `wrangler.jsonc` is
complete on its own — it names the folder to upload (`./dist`) and tells Wrangler to build it first —
so a clean checkout deploys with one command. Pick whichever route you use:

**1. From your computer (Workers static assets)**

```bash
npm ci
npx wrangler login   # once
npm run deploy       # = wrangler deploy: builds dist/, then uploads it
```

**2. From a Git repository (Workers Builds)** — connect the repository in the Cloudflare dashboard
(*Workers & Pages → Create → Import a repository*) and keep the defaults:

| Setting | Value |
| --- | --- |
| Build command | *(empty)* — or `npm run build` |
| Deploy command | `npx wrangler deploy` |

**3. Cloudflare Pages (Git)**

| Setting | Value |
| --- | --- |
| Framework preset | None |
| Build command | `npm run build` |
| Build output directory | `dist` |

**4. Drag and drop (Cloudflare Drop, or a Pages direct upload)** — these routes take a folder or
a zip of *finished* static files and run no build. Run `npm ci && npm run build`, then upload the
*contents* of `dist/` (so that `index.html` is at the top level of what you upload). Do not upload
the source folder or a zip of it: its `index.html` only works after the build.

What Cloudflare serves, on every route: the files in `dist/`, the response headers in
`dist/_headers` (the Content-Security-Policy among them), and `dist/404.html` for any address other
than the app itself. `.node-version` pins Node 22 for Cloudflare's build image.

`npm run preview` runs the same thing locally in Cloudflare's runtime (`wrangler dev`).

If a deploy fails:

- *"The `assets` property … is missing the required `directory` property"* — an old
  `wrangler.jsonc` is in use; the one in this repository has `"directory": "./dist"`.
- *"tsc: not found" / "vite: not found"* — dependencies are not installed. Run `npm ci` first (Cloudflare's
  Git builds do this for you).
- *A blank page, or "no index.html", after uploading by hand* — the source (or a zip of it) was
  uploaded instead of the contents of `dist/`.

---

## Where your work lives

| | What it is | When it is written |
| --- | --- | --- |
| **Local vault** | The working copy, in this browser's on-device storage (IndexedDB). Also holds snapshots, notes and where you were. | Continuously: ~0.7 s after you stop typing, at least every 4 s while you type, and immediately when the tab is hidden or closed. |
| **Markdown file** | Your own `.md` file on disk. The portable master copy. | Only when you Save (`Ctrl/⌘+S`). |
| **Snapshots** | Full earlier versions of the manuscript, inside the vault. | Every 5 minutes while the text changes, and before every operation that removes or rearranges text. |

The header shows two separate, honest states instead of one vague "Saved":

**On this device**

| State | Meaning |
| --- | --- |
| **Saving locally…** | Your latest keystrokes are on their way into the vault. |
| **Safe locally** | Everything typed so far is stored on this device. |
| **Local save failed** | The browser refused the write (usually: out of space). A warning stays up, the browser asks before you leave the page, and the app keeps retrying. |
| **Not stored on this device** | This browser offers no usable on-device storage (see *Fallbacks*). |

**External file**

| State | Meaning |
| --- | --- |
| **File synced** | The linked file on disk holds exactly this text. |
| **Unsynced changes** | The file is behind the working copy. Save writes the changes to it. |
| **No file yet** | The manuscript exists only in the vault. Save creates a file. |
| **Copy downloaded** / **Matches opened file** | In browsers that cannot write files in place: a copy was downloaded (or the file was opened) and nothing has changed since. A download is never called "saved" or "synced". |
| **Permission required** | A file is linked, but the browser wants to be asked again before it is touched. Click to allow. |
| **File changed outside** | Another program changed the file since the last sync. Nothing was overwritten; click to review. |

### Coming back

- **Reload or reopen after a normal exit** → straight back into the manuscript: same chapter, same
  mode, same scroll and cursor position, same theme and layout.
- **After a crash, a killed tab or a power cut** → the manuscript is restored from the vault. If it
  held changes that are not in the external file, the home screen says so first:

  > **BLACKOUT.md** — Recovered from 10:17
  > *Resume recovered version · Open original file · Discard recovery*

  Whichever you choose, the recovered version stays in Revision History. The external file is never
  written without you asking.
- **Close Manuscript** returns to the home screen, where every manuscript on this device is listed
  with its word count, when it was edited, and both states above.

### Revision history (`Ctrl/⌘+Shift+H`)

Snapshots are taken:

- every 5 minutes while the text is changing ("Autosave"), and when a manuscript is closed;
- when a file is opened, saved, or a copy is downloaded;
- **before** deleting a chapter, reordering chapters (one snapshot per burst), renumbering,
  replace-all, converting line endings, restoring a snapshot, loading the external file, and
  discarding a recovery;
- on demand (*Take a Snapshot Now*).

Each snapshot shows when and why it was taken, its word and chapter count, and can be **compared
with now** (a paragraph-level diff), **restored**, or **downloaded** as Markdown. Restoring first
snapshots the current text, so it can always be undone. Identical text is never stored twice.

Retention: every snapshot from the last 2 hours, one per hour for 2 days, one per day for 30 days;
named checkpoints for 90 days; at most 150 per manuscript. The text last synced with the external
file is never pruned.

### The external file, and conflicts

Working copy and file can drift apart in three ways, and each is handled differently:

| | Situation | What happens |
| --- | --- | --- |
| **A** | Only the working copy changed | Normal. The file is "behind"; Save updates it. |
| **B** | Only the file changed (another editor, a sync tool) | Reported ("File changed outside"). One click takes the file's version; the previous local text is snapshotted first. |
| **C** | Both changed | **Never resolved silently.** A dialog offers *Keep Local · Load External · Save Local as New Copy · Compare*. Whatever is about to be replaced is stored in Revision History first — including the file's own contents before Save overwrites them. |

A file that was merely touched (new timestamp, same contents) is not a conflict: contents are
compared, not just modification times. The file is checked when a manuscript is opened, whenever the
window regains focus, and before every Save.

### What local storage cannot do — honestly

- It belongs to **this browser on this device**. It is erased if you clear this site's data or your
  browsing data, and it does not exist in private windows or on your other devices.
- The app asks the browser for *persistent* storage (protection from automatic clean-up when the
  device runs low on space). Browsers may refuse; the app works the same and says so under
  *Storage & privacy*. Safari may also remove data of sites that have not been visited for a while
  unless the app is installed to the Dock/Home Screen.
- Once the browser has deleted it, Novel Helper cannot bring it back.

The copy that is truly yours is a **Markdown file** you saved, or a **Novel Helper backup**. Keep one
somewhere other than this browser.

### Backup (`.novelproject`)

*Export Novel Helper Backup* writes one portable file with the manuscript, every snapshot, your notes
and your workspace state. It is an ordinary ZIP — rename it to `.zip` and `manuscript.md` is right
there, readable without the app:

```
manifest.json          format, date, integrity checksum
manuscript.md          the manuscript, byte for byte
notes.json             your notes
workspace.json         where you were; preferences
revisions/index.json   snapshot metadata
revisions/0001.md …    the snapshots
```

*Import Novel Helper Backup* (or drop the file on the window) rebuilds the project as a new library
entry — nothing existing is replaced. The file is validated strictly (structure, sizes, checksums,
UTF-8) and treated as untrusted data.

### Browser support and fallbacks

| Browser | Local vault | External file |
| --- | --- | --- |
| Chrome, Edge, Brave, Opera, Arc (desktop) | Yes | Opens with a file handle; `Ctrl/⌘+S` writes in place. The link is remembered across sessions; the browser may ask for permission again. |
| Firefox, Safari, mobile browsers | Yes | No in-place writing: Save downloads a fresh copy ("Copy downloaded"). |
| Any browser with storage blocked (some private modes, strict settings) | **No** — falls back to memory | As above. The app says "Not stored on this device", asks before a manuscript is replaced, and the browser warns before the page is left. |

Only one tab may have a given manuscript open at a time (Web Locks), so two windows can never
overwrite each other's working copy.

---

## What it does

- **Read** — a designed reading surface: measured column, book-style chapter openers, section
  headings, blockquotes, scene breaks, reading progress, previous/next chapter. No Markdown syntax in sight.
- **Edit** — a CodeMirror 6 Markdown source editor: syntax highlighting, real undo/redo per chapter,
  find & replace, optional line numbers and wrapping, cursor and selection statistics, Markdown shortcuts.
- **Split** — source and rendered preview side by side, adjustable divider, synchronised scrolling.
- **Chapters** — navigator with word counts and edited markers; drag-and-drop reordering; rename
  (F2 or double-click), duplicate, insert before/after, delete. Reordering never renumbers by
  itself — an explicit **Renumber** action appears when numbers are out of order.
- **Outline / Info / Search / Notes** panel — `###` sections of the current chapter, statistics and
  storage facts, manuscript-wide search, and your notebook.
- **Replace across the manuscript, with preview** — every match is listed with what it would become;
  untick the ones to leave alone. Matches that reach across Markdown formatting start unticked. A
  snapshot is taken before anything changes.
- **Notes** — Character Bible, Locations, Timeline, Themes & Philosophy, Chapter Notes (tied to the
  open chapter), Continuity Notes, To-do, Research Notes. Typed by you, stored in the vault beside
  the manuscript, **never written into the Markdown file**.
- **Library** — the home screen: *Continue writing*, recent manuscripts, open, start new, import backup.
- **Command palette** (`Ctrl/⌘+K`), focus mode, light and dark themes, typography controls,
  document statistics, full keyboard access, phone and tablet layouts.

Remembered on this device: theme, reading and editor typography, line wrapping and numbers, panel
widths and visibility, focus mode, the inspector tab; and per manuscript: mode, open chapter, reading
position per chapter, cursor and scroll position in the editor.

---

## Privacy

> Your manuscripts stay on this device unless you explicitly export them.

- The app is static files. There is no server component and no API.
- Manuscript text exists in: the local vault on this device, the Markdown files you save, and the
  backups you export. Nowhere else.
- **Zero manuscript network traffic.** No `fetch`, XHR, beacon, WebSocket or remote URL appears
  anywhere in the source; a strict Content-Security-Policy (`public/_headers`: `default-src 'self'`,
  `connect-src 'self'`, `form-action 'none'`) forbids talking to any other origin even if one did.
  The build also writes the same policy into `index.html`, so it holds on hosts that ignore that file.
- No analytics, telemetry, error tracking, trackers, web fonts, CDNs or AI services. Host-side
  request logging (`observability` in `wrangler.jsonc`) is switched off.
- Manuscript text is never put in a URL, query string, cookie or `sessionStorage`. `localStorage`
  holds only preferences and a session marker — plus, for the instant a page is closing, the last
  unsaved keystrokes, removed again as soon as the vault has them.
- The service worker caches **application assets only** so the app opens offline; it never sees
  manuscript content and never opens the vault.
- Images referenced by a manuscript are shown as placeholders rather than fetched, and raw HTML in a
  manuscript is never executed (`react-markdown` + `rehype-sanitize`, `skipHtml`).

These guarantees are tested: `tests/privacy.test.ts` audits the source (network APIs nowhere; storage
APIs only inside `src/vault/`) and runs a whole writing session with every network API
booby-trapped; `e2e/persistence.spec.ts` (TEST 10) asserts in a real browser that writing, saving,
replacing, snapshotting and exporting make no request at all.

---

## The document model

```
MarkdownDocument
├── meta            file name, line-ending convention, BOM, structure, notices
├── segments[]      ordered, each one a verbatim slice of the file
│     preamble      everything before the first chapter ("Front Matter"); always first, may be empty
│     chapter       starts at a "## Chapter N — Title" heading
│     section       any other part at chapter level (e.g. "## Epilog", "# Part Two")
└── savedOrder      segment order as of the last sync with the external file
```

Each segment keeps `raw` (its exact current Markdown), `savedRaw` (its text as of the last sync),
a parsed `heading`, its `origin` range in the opened file, and an `id`. Segments are immutable;
editing a chapter replaces one segment object and leaves all the others untouched. See `src/document/`.

### Chapter parsing (`src/document/parse.ts`, `headings.ts`)

1. One pass over the lines finds every real ATX heading. Lines inside fenced code blocks
   (`` ``` `` / `~~~`), YAML front matter and block HTML comments are never headings.
2. Headings whose text starts with a chapter keyword are chapter headings — case-insensitive
   `Chapter` / `Bab` (also `Kapitel`, `Chapitre`, `Capítulo`), followed by a number written as digits,
   Roman numerals or words, then an optional separator (`—`, `–`, `-`, `:`, `.`) and title.
3. The heading level most chapter headings use becomes the chapter level. A chapter runs from its
   heading to just before the next heading at that level or above. Deeper headings are part of the
   chapter and feed the outline.
4. Everything before the first chapter is the front matter. Non-chapter headings at chapter level
   become their own unnumbered sections.
5. **Fallbacks.** No chapter headings → sections are inferred from `##`, then `#`, headings. Still
   nothing → the whole file opens as one document. A file is never refused because of its structure.

### Lossless round trip (`src/document/serialize.ts`)

Saving concatenates the segments' `raw` strings. Parsing only ever *slices* the file, so for an
unedited manuscript `export(import(source)) === source`, byte for byte. There is no AST and no
re-generation.

- Editing a chapter replaces that segment's `raw` and nothing else.
- Rename and Renumber replace only the title/number characters inside the heading line.
- Reorder, duplicate and delete move or copy whole segments. Where two segments meet that were not
  neighbours in the file, a missing blank line is *supplied* between them (never removed).
- **Line endings** (LF/CRLF) are detected. Untouched segments keep their exact bytes — even in a
  file with mixed endings. Converting is an explicit command.
- **Encoding** is UTF-8, decoded strictly. A UTF-8 BOM is preserved.

**The vault does not weaken any of this.** It stores the segment model itself — `raw`, `savedRaw`,
order, original adjacency — not a re-serialized string, so a manuscript that went through a reload
or a crash still saves byte-identically. See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

---

## Tests

```bash
npm test
```

Vitest unit tests (`tests/`) cover the parser, lossless serialization, every chapter operation and its
undo, line endings, encoding, search, statistics, file open/save, and:

- `vault.test.ts` — the storage contract against **both** implementations (real IndexedDB code on
  `fake-indexeddb`, and the memory fallback): atomic autosaves, incremental writes, quota errors.
- `persistence.test.ts` — the acceptance scenarios at store level, with reloads and crashes simulated.
- `backup.test.ts` — ZIP round trip, tamper/zip-bomb/path-traversal rejection, untrusted-field handling.
- `revisions.test.ts` — the retention policy and the diff.
- `privacy.test.ts` — the static and runtime privacy audit.
- `robustness.test.ts` — things that happen at the same time: double clicks, two switches at once,
  a save overtaken by opening another manuscript, notes while storage is failing.
- `deploy.test.ts` — the Cloudflare configuration deploys from a clean checkout.

```bash
npx playwright install chromium   # once
npm run test:e2e
```

Playwright (`e2e/`) builds the app, serves it with the production CSP, and drives the real thing in
Chromium. `e2e/persistence.spec.ts` is the acceptance list:

| | Scenario |
| --- | --- |
| TEST 1 | Blank manuscript → type → reload → content returns exactly |
| TEST 2 | Open Markdown → edit → no external save → reload → local version is there, file untouched |
| TEST 3 | Open → edit → external save → reload → local and external synced |
| TEST 4 | Edit → **tab crash** → reopen → recovery offer; resume / discard both keep the text in history. Also: the **whole browser process is crashed** and relaunched; and typing in the last instant before a reload |
| TEST 5 | Delete chapter → revision created → restore after a reload → chapter returns exactly |
| TEST 6 | Reorder chapters → reload → order persists |
| TEST 7 | Theme and workspace preferences → reload → persist (theme applied before first paint) |
| TEST 8 | Reading position → reload → restored |
| TEST 9 | External file changes outside the app → detected → no silent overwrite → Compare → Keep Local archives the file's version |
| TEST 10 | A whole writing session → zero network requests |
| TEST 11 | Untouched Markdown opened and saved is byte-identical, also after a reload (BOM, CRLF, mixed endings, no final newline) |
| TEST 12 | Download fallback says "Copy downloaded", never "synced" |
| TEST 13 | Storage quota error → visible warning, never a false "Safe locally"; recovers by itself |
| TEST 14 | IndexedDB unavailable → memory fallback, clearly communicated |

File handles in these tests are real `FileSystemFileHandle`s (from the browser's origin-private file
system, since a native file dialog cannot be automated), so in-place saving, handle persistence in
IndexedDB and change detection run on the browser's real implementation.

**The acceptance manuscript.** `tests/manuscript.test.ts` and the e2e suite run against a generated
stand-in with the same structure as the real novel **and**, when present, against the real file:

```
tests/fixtures/ARTIFICIAL_SUPERINTELLIGENCE_BLACKOUT_PRODUCTION_READY(3).md
```

(or point `NOVEL_HELPER_MANUSCRIPT` at it). Tests only ever read that file; they never write to it.

---

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| `Ctrl/⌘ + O` | Open Markdown |
| `Ctrl/⌘ + S` | Save to the Markdown file |
| `Ctrl/⌘ + Shift + S` | Save As / Export |
| `Ctrl/⌘ + Shift + H` | Revision history |
| `Ctrl/⌘ + K` | Command palette |
| `Ctrl/⌘ + F` | Find in the current chapter |
| `Ctrl/⌘ + Shift + F` | Search the entire manuscript (and replace, with preview) |
| `Ctrl/⌘ + 1` / `2` / `3` | Read / Edit / Split (`Alt + 1/2/3` where the browser keeps these for tabs) |
| `Ctrl/⌘ + Shift + P` | Focus mode (`Ctrl/⌘ + .` also works; `Esc` leaves) |
| `Ctrl/⌘ + Alt + ↓ / ↑` | Next / previous chapter (`N` / `P` while reading) |
| `Ctrl/⌘ + \` | Chapter sidebar |
| `Ctrl/⌘ + Shift + O` | Outline |
| `Ctrl/⌘ + Alt + =` / `-` | Larger / smaller text |
| `F2`, `Alt + ↑/↓`, `Delete` | In the sidebar: rename, move, delete the focused chapter |
| `Ctrl/⌘ + Z` / `Shift + Z` | Undo / redo — typing inside the editor, chapter changes elsewhere |
| `Ctrl/⌘ + B` / `I` / `E` | Bold / italic / inline code in the editor |
| `Ctrl/⌘ + /` | Show all shortcuts |

---

## Project structure

```
src/
  document/     the model: types, line scanner, heading parser, chapter parser, lossless
                serializer, reversible mutations, session undo/redo, outline
  vault/        LOCAL PERSISTENCE — the only code that touches browser storage:
                IndexedDB vault, memory fallback, document ↔ record mapping, checksum,
                snapshot retention, tab locks, backup format (ZIP), preferences / session
                marker / tail journal (localStorage)
  file/         open (picker, drop, OS launch), strict UTF-8 decoding, save (file handle /
                download), permission checks, readable errors
  workspace/    the store, in four layers —
                  vaultStore.ts    state · local autosave · snapshots · notes
                  libraryStore.ts  startup · library · projects · recovery · backup
                  fileStore.ts     open · save · external changes · conflicts
                  store.ts         navigation · chapter structure · search & replace · UI
                — plus status derivation, preferences, layout, header, status bar, centre pane
  revisions/    paragraph-level diff and its view
  search/       folding, the Markdown → prose projection, manuscript search, replace planning
  stats/        word/character/paragraph counts, document statistics
  navigator/    chapter sidebar (drag-and-drop, inline rename, context menu)
  editor/       CodeMirror 6 setup, Markdown commands, per-chapter editor state and positions
  reader/       Markdown → React rendering pipeline, chunking, reading surface, find-in-page
  inspector/    Outline, Info, Search and Notes panels
  dialogs/      command palette, new chapter, statistics, shortcuts, revision history,
                replace preview, rename, storage & privacy
  components/   Dialog, Menu, Popover, Tooltip, toasts / choices / comparison, icons, key hints
  landing/      the home screen and library
  app/          command registry, global shortcuts, time formatting
  styles/       design tokens (light/dark), base, components, workspace, reader, editor, vault
sw/             service-worker template (the build injects the precache list)
scripts/        serve-dist.mjs — static server that applies dist/_headers
public/         manifest, icons, theme-init.js, _headers, 404.html
docs/           ARCHITECTURE.md — the persistence design
tests/          Vitest unit tests and fixtures
e2e/            Playwright acceptance tests
```

## Dependencies

Runtime: React 19, CodeMirror 6 (`@codemirror/*`, `@lezer/highlight`), `react-markdown` +
`remark-gfm` + `rehype-sanitize`, and `@dnd-kit/*` for drag-and-drop. **Persistence added no runtime
dependency** — the vault, the ZIP format and the diff are a few hundred lines of plain TypeScript on
browser APIs. No database client, auth, cloud, analytics or AI package.

Development: Vite, TypeScript, Vitest, Playwright, `fake-indexeddb` (unit tests of the vault only),
and Wrangler for deployment.
