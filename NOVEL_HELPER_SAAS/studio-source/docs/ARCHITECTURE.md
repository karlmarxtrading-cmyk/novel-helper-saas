# Persistence architecture

## Release 3.1.0

The original architecture described below underpins the revised file and vault flows. A save verifies decoded bytes even at equal timestamps and rechecks during the write. IndexedDB commits check the expected revision. Notes load when the inspector opens. Full backups merge stored and pending notes and preserve stable chapter IDs. The interface uses two local language catalogs. Preview, Notes and workers load on demand. The service worker verifies an explicit asset manifest, keeps the previous cache while clients are using it, and only reloads after the writer accepts an update.

Novel Helper 3 replaced one assumption — *privacy means the browser remembers nothing* — with
another: **the browser may keep the manuscript on this device; it may never send it anywhere.**

This document describes how that is built, and why.

```
        ┌──────────────── on this device ────────────────┐        ┌──── yours ────┐
typing ─►  editor ─► store (memory) ─► LOCAL VAULT        │  Save  │ MARKDOWN FILE │
        │                              ├─ working copy ───┼───────►│ (portable     │
        │                              ├─ SNAPSHOTS       │◄───────┤  master copy) │
        │                              └─ notes, position │  Open  └───────────────┘
        └──────────────────────────────────────────────────┘
```

| | Role | Written |
| --- | --- | --- |
| **Markdown file** | Portable master copy, owned by the writer | Only on Save |
| **Local vault** | Safety net and workspace memory | Continuously |
| **Snapshots** | Version history | Periodically, and before destructive changes |

Local autosave and external save are two different things and are never conflated — not in the
code, and not in the status shown to the writer.

---

## 1. What changed, and what did not

**Before (v2).** The only copy of the manuscript was `WorkspaceStore.state` in memory. The file
handle lived in a private field for the life of the tab. The single safeguard was `beforeunload`.
Tests asserted that browser storage stayed empty.

**After (v3).**

- `src/vault/` is new: the only code that touches browser storage.
- `src/workspace/store.ts` became four layered files; the editing layer is the old store, almost unchanged.
- **Untouched:** the document model (`src/document/`), parser, lossless serializer, reversible
  mutations, CodeMirror editor, reader and sanitizer, search, CSP, service worker, shortcuts.
- **No runtime dependency was added.**

---

## 2. Data model

One IndexedDB database, `novel-helper`, version 1. (`src/vault/types.ts`, `idbVault.ts`)

| Store | Key | Holds |
| --- | --- | --- |
| `projects` | `id` | **Project** — title, created / edited / last opened, word and chapter counts, `unsynced`, and the per-project workspace (mode, open chapter, reading and cursor positions). Small; rewritten often. |
| `manuscripts` | `projectId` | **Manuscript** manifest — `seq`, document meta (file name, line endings, BOM, structure), segment `order`, `savedOrder`, word count. |
| `segments` | `[projectId, id]` | One record per chapter/section: `raw`, `savedRaw`, `kind`, `origin`, `originalNextId`. |
| `bindings` | `projectId` | **ExternalFileBinding** — `kind` (`handle` / `download`), the `FileSystemFileHandle` where the browser can store one, file name, `lastKnownModified`, `lastKnownHash`, `lastSyncedAt`, `lastSyncAction`. |
| `recovery` | `projectId` | **RecoveryState** — `dirty`, `lastAutosaveAt`, `recoveredAt`, `sessionOpen`. |
| `revisions` | `id` (index `projectId`) | **Revision** metadata — time, reason, label, checksum, word and chapter counts, size. |
| `revisionBodies` | `id` (index `projectId`) | The snapshot text. Separate, so listing history never loads megabytes. |
| `notes` | `id` (index `projectId`) | **ProjectNotes** — category, title, body, done, chapter reference. |

`localStorage` (`src/vault/localPrefs.ts`) holds three small things that must be readable or
writable *synchronously*:

| Key | Holds | Why synchronous |
| --- | --- | --- |
| `novel-helper:prefs` | **WorkspacePreferences** — theme, typography, panel layout, last mode | Read before first paint (no flash of the wrong theme or layout). |
| `novel-helper:session` | Which project is open, whether the page left cleanly, the last workspace position | Written inside `pagehide`, where asynchronous writes are not guaranteed to finish. |
| `novel-helper:tail:<project>` | The last not-yet-stored autosave delta | Same reason — see §4. Removed as soon as the vault has it. |

### Why segments, not one string

The manuscript is stored as its **segment model**, not as serialized Markdown. Three consequences:

1. **Autosave is incremental.** Segments are immutable objects; an edit replaces exactly one. The
   autosave diffs by object identity and writes only the changed chapters plus a small manifest —
   typing in chapter 8 of an 80,000-word novel writes one chapter, not the book.
2. **"What differs from the file" survives a restart.** `savedRaw` and `savedOrder` are stored, so
   after a reload the app still knows which chapters are ahead of the external file.
3. **Byte-exact saving survives a restart.** The joins between untouched chapters depend on
   `originalNextId`; storing it means a manuscript that went through a crash still serializes to
   exactly the same bytes, and undoing a reorder still restores the original spacing.

Snapshots, by contrast, are full Markdown text: simple, self-contained, restorable by a plain parse.

---

## 3. Autosave

(`src/workspace/vaultStore.ts`)

```
keystroke ─► editor (220 ms) ─► store.editText ─► state.doc changes
                                                   │
                         status: "Saving locally…" ◄┘  (from the first keystroke)
                                                   │ debounce 700 ms, at most 4 s
                                                   ▼
                              diff by segment identity ─► VaultDelta
                                                   │
                         one IndexedDB transaction, durability "strict":
                         put changed segments · delete removed · manifest · project · recovery
                                                   │
                              status: "Safe locally" ◄┘  (only after the transaction committed)
```

- **Honest status.** "Safe locally" is derived from `state.doc === persistedDoc`, where
  `persistedDoc` is updated only after the transaction's `complete` event. It cannot be shown early.
- **Atomic.** One transaction per autosave: a failure (quota, crash mid-write) leaves the previous
  state fully intact, never half of the new one.
- **Durable.** Manuscript writes use `durability: 'strict'` — committed means flushed to disk, not
  just to the browser's buffers. This is what survives a hard browser crash or a power cut.
- **Serialized.** Writes run one at a time through a promise chain; the delta is computed when the
  write *starts*, against what the vault actually holds.
- **Failures are loud.** A rejected write sets "Local save failed", raises a toast that stays, arms
  the browser's leave-page warning, and retries every 15 s and on the next edit.
- **Workspace position** (open chapter, mode, scroll, cursor) is written the same way, debounced,
  as a small project-record update.
- **Notes ride along.** A changed or deleted note is marked dirty and written by the same autosave.
  The status is "Saving locally…" until the vault has it, a failed note write is a failed local
  save (shown, retried), and a manuscript whose notes could not be stored is not put away without
  asking — with a backup offered, since no Markdown file can hold notes.

---

## 4. Lifecycle: the last second

Regular autosave leaves a window of about a second. Three mechanisms close it:

1. **`visibilitychange → hidden` and `pagehide`** flush immediately. (`beforeunload` is not used for
   saving: it does not fire reliably, and never on mobile. It is only the warning of last resort.)
2. **The tail journal.** An IndexedDB write started while a page is being torn down may not finish.
   So in those events the pending delta is *also* written synchronously to `localStorage`. On the
   next start it is applied if the vault's `seq` shows the write did not land, and discarded
   otherwise. The sequence check (`baseSeq ≤ stored.seq < delta.seq`) makes it idempotent and
   prevents an old journal from ever being applied on top of newer work.
3. **Leaving a project in the app** (opening another, closing) waits for the final write. If that
   write fails, the project is *not* left — it stays open, with the reason shown.

### Clean exit or crash?

| Signal | Stored in | Meaning |
| --- | --- | --- |
| Session marker, `clean: true` | `localStorage`, written in `pagehide` | The page said goodbye. |
| Session marker, `clean: false` | `localStorage`, written on open / when visible | The page vanished mid-session. |
| `recovery.sessionOpen` | IndexedDB, strict | Durable fallback: a dying *browser* may never flush `localStorage`, but the vault still knows which manuscript was open. Cleared only by a deliberate Close. |

At startup (`libraryStore.ts → start`):

```
project was open last time?
├─ no  ──────────────────────────────► home screen
├─ open in another tab right now ────► home screen
├─ clean exit ───────────────────────► resume silently
└─ interrupted
   ├─ nothing the external file lacks ► resume + "Restored after an unexpected close"
   └─ unsynced changes + a linked file ► RECOVERY OFFER on the home screen:
                                          Resume recovered version · Open original file · Discard recovery
```

The offer appears only when there is a real decision to make. All three answers keep the recovered
text in Revision History; none writes the external file.

---

## 5. Snapshots

(`vaultStore.ts → snapshot`, `src/vault/retention.ts`)

- **Captured synchronously.** `snapshot()` serializes the document before returning, so calling it
  on the line before a destructive change records the state *before* the change, regardless of
  when the write completes.
- **Deduplicated.** Each snapshot carries a checksum. A periodic snapshot identical to the newest
  one is skipped; a named checkpoint identical to the newest one renames it instead of storing the
  text twice.
- **Guards.** Operations that *replace* the working copy (restore, load external, discard recovery,
  replace-all) await their guarding snapshot first, re-snapshot if anything was typed meanwhile, and
  **do not proceed if it could not be stored**. Likewise "Keep Local" will not overwrite a changed
  external file unless that file's contents were stored first.
- **Retention** is a pure function: everything from the last 2 h, hourly for 2 days, daily for 30
  days, named checkpoints for 90 days, at most 150, never the text last synced with the file.

---

## 6. The external file

(`src/workspace/fileStore.ts`)

**Identity.** Which library project does an opened file belong to? The same file on disk when the
browser can tell (`handle.isSameEntry`). Otherwise the most recent project linked to a file of the
same name — and in that case the app does not assume the file is newer (see below).

**Handle persistence.** `FileSystemFileHandle` is structured-cloneable and is stored in `bindings`.
Permission is *not* assumed to persist: it is queried on open; if the browser answers "prompt" the
status is "Permission required" and the next Save (a user gesture) requests it.

**Change detection.** `lastModified` is a cheap first check; a difference is confirmed by comparing
content checksums, so a touched-but-unchanged file is not a conflict.

**Reconciliation** (`reconcile`) is the single place where a working copy meets a version of its file:

| State | Condition | Outcome |
| --- | --- | --- |
| identical | same checksum | Adopt as synced. |
| **A** | only local changed | Nothing to do. On an explicit *open* of that file: ask which to use. |
| **B** | only the file changed | Load it (working copy snapshotted first). If the file was matched by name only and is not newer than the last sync: ask, it may be an older copy. |
| **C** | both changed | Ask: Keep Local · Load External · Save Local as New Copy (or *Open as Separate Manuscript*) · Compare. |

No branch overwrites anything silently, and every branch that replaces text snapshots it first.

**Downloads are copies.** Where files cannot be written in place, Save downloads a copy. The binding
records `kind: 'download'`; the status reads "Copy downloaded" and never "synced" or "saved to file".

---

## 7. One manuscript, one tab

Two tabs writing the same working copy would overwrite each other. A tab holds a Web Lock
(`novel-helper:project:<id>`) on the manuscript it has open (`src/vault/locks.ts`). A second tab
sees "open in another tab" and cannot open, rename or remove it. The browser releases the lock when
a tab closes or crashes. Startup waits briefly for the lock, so a reload gets it back from its own
previous page.

### One switch at a time, inside a tab

Opening, creating, closing and removing a manuscript all end the same way: put the open one away
(flush, closing snapshot, release the lock), then install the next. That pair runs through a single
queue (`LibraryStore.exclusive` / `switchProject`), so two switches never interleave — a double
click or a second shortcut while a long manuscript is still being put away cannot make one act on
a project the other has already replaced. Opens are also ordered by request (`openChain`), and two
requests for the same manuscript are one open.

Saving to a file re-checks, after every pause (permission prompt, reading the file, the picker),
that the manuscript it started with is still the open one. If not, nothing is written: a file is
only ever written with its own manuscript.

---

## 8. Fallbacks

| Missing | Behaviour |
| --- | --- |
| IndexedDB (blocked, disabled, some private modes) | `MemoryVault` — same contract, no durability. Status "Not stored on this device"; a warning on the home screen; the old "Unsaved changes" question and `beforeunload` warning come back, because here they are true. |
| Persistent storage (`navigator.storage.persist()` denied or unsupported) | No functional change. Reported under *Storage & privacy*, with a way to ask again. |
| File System Access API | Save downloads a copy; state B is reconciled when the file is opened again. |
| `localStorage` | Preferences are not remembered; no tail journal; crash detection relies on `sessionOpen`, treated as a normal resume. |
| Web Locks | No cross-tab guard. |
| `CompressionStream` | Backups are stored uncompressed. |

---

## 9. Store layering

```
VaultStore        state · editor bridge · local autosave · lifecycle · snapshots · notes
  └ LibraryStore  startup · library · project life cycle · recovery · backup
      └ FileStore open · save · external changes · reconciliation
          └ WorkspaceStore   navigation · chapter structure · search & replace · UI   ← what the UI imports
```

Each layer may call the ones below it. The few calls that go *up* (the vault layer offering "Save
to file" when local storage fails; the library layer opening a picked file during recovery) are
declared `abstract` where they are needed, so the direction stays visible.

Pure logic lives outside the store, where it is tested on its own: status derivation
(`workspace/status.ts`), preferences (`workspace/prefs.ts`), replace planning (`search/replace.ts`),
retention (`vault/retention.ts`), diff (`revisions/diff.ts`), document ↔ records
(`vault/documentRecords.ts`), backup format (`vault/backup.ts`, `vault/zip.ts`).

---

## 10. Privacy invariants (enforced by tests)

1. No network API appears anywhere in `src/` (`tests/privacy.test.ts`, static).
2. IndexedDB is referenced only in `src/vault/`; `localStorage` only in `src/vault/localPrefs.ts`.
3. No `sessionStorage`, cookies or Cache Storage; no manuscript text in URLs.
4. A full writing session runs with `fetch`, XHR, WebSocket, EventSource and WebRTC booby-trapped.
5. In a real browser, a session of writing, saving, replacing, snapshotting and exporting makes
   zero requests (`e2e/persistence.spec.ts`, TEST 10).
6. The shipped CSP forbids every other origin; host request logging is off. The policy is sent as
   a response header (`public/_headers`) and written into `index.html` as a `<meta>` tag at build
   time, so it also holds on a host or upload route that ignores the headers file.

---

## 11. Deployment

The app is static files in `dist/`; there is no Worker script. The build is the same for every
host — no host plugin takes part in it.

- `wrangler.jsonc` is complete on its own: `assets.directory` names `./dist`, and `build.command`
  makes `wrangler deploy` build first. A clean checkout therefore deploys with one command, and
  nothing depends on configuration generated by an earlier build. (`tests/deploy.test.ts` pins this.)
- `not_found_handling: "404-page"`: the app is one page at `/`. Any other address gets
  `dist/404.html`. The service worker follows the same rule — only a navigation to the scope root is
  answered with, or stored as, the app shell — so a 404 can never become the offline app.
- `dist/_headers` carries the CSP and cache rules on Cloudflare (Workers static assets and Pages).
- For upload-a-folder routes there is nothing to configure: the contents of `dist/` are the site.

---

## 12. Known limits

- **Browser storage is not an archive.** Clearing site data deletes the vault. The app says so and
  offers backups; it cannot prevent it.
- **Checksums are fingerprints, not cryptography.** A 64-bit non-cryptographic hash decides
  "same text or not". A collision would have to happen between two versions of the same manuscript.
- **Snapshots are full copies.** 150 snapshots of a 500 KB novel is about 75 MB. Storing deltas or
  compressing bodies is a possible later optimisation.
- **Name-based identity is a heuristic** in browsers without file handles: two different books
  called `draft.md` are treated as one until the writer chooses *Open as Separate Manuscript*.
- **Editor undo history is per session.** Across sessions, Revision History is the way back.
- **No encryption at rest.** The vault is as private as the browser profile it lives in.
