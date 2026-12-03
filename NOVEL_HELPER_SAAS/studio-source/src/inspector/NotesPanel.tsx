import { useEffect, useMemo, useState } from 'react'
import { Icon } from '../components/Icon'
import { findSegment, segmentLabel } from '../document'
import { type NoteCategory, type NoteRecord } from '../vault/types'
import { workspace } from '../workspace/store'
import { useWorkspace } from '../workspace/useWorkspace'

import { useLocale } from '../i18n'
import guides from './element-guides.json'

function NoteCard({ note, open, onToggle }: { note: NoteRecord; open: boolean; onToggle: () => void }) {
  const locale = useLocale()
  const id = locale === 'id'
  const category = guides.find(c => c.id === note.category)!
  const doc = useWorkspace(s => s.doc)
  const all = useWorkspace(s => s.notes)
  const [guideOpen, setGuideOpen] = useState(false)
  const chapters = useMemo(() => open && guideOpen ? doc?.segments.filter(s => s.kind !== 'preamble') ?? [] : [], [doc, open, guideOpen])
  const linkedChapter = note.chapter && doc && findSegment(doc, note.chapter.segmentId)
  const linkedLabel = linkedChapter && doc ? segmentLabel(linkedChapter, doc).full : note.chapter?.label
  const missing = note.chapter && !linkedChapter
  const links = note.links ?? []
  const isTodo = note.category === 'todo'
  const heading = note.title.trim() || (id ? 'Tanpa judul' : 'Untitled entry')
  return (
    <li className={`note${open ? ' is-open' : ''}${note.done ? ' is-done' : ''}`}>
      <div className="note-head">
        {isTodo && (
          <input
            type="checkbox"
            className="note-check"
            checked={note.done}
            aria-label={`${heading} — ${id ? 'selesai' : 'done'}`}
            onChange={(e) => workspace.updateNote(note.id, { done: e.target.checked })}
          />
        )}
        <button type="button" className="note-toggle" aria-expanded={open} onClick={onToggle}>
          <span className="note-title">{heading}</span>
          {note.chapter && note.category === 'chapter' && <span className="note-chapter">{linkedLabel}{missing && (id ? ' · Bab tidak ditemukan' : ' · Chapter not found')}</span>}
          {!open && note.body.trim() && <span className="note-preview">{note.body.trim().split('\n')[0]!.slice(0, 120)}</span>}
        </button>
      </div>
      {open && (
        <div className="note-body">
          <input
            className="note-input"
            value={note.title}
            placeholder={id ? 'Nama atau judul' : 'Name or title'}
            aria-label={id ? 'Judul' : 'Title'}
            autoComplete="off"
            onChange={(e) => workspace.updateNote(note.id, { title: e.target.value })}
          />
          <textarea
            className="note-text"
            value={note.body}
            rows={isTodo ? 3 : 7}
            placeholder={id ? 'Keterangan bebas…' : 'Free-form description…'}
            aria-label={id ? 'Catatan' : 'Note'}
            onChange={(e) => workspace.updateNote(note.id, { body: e.target.value })}
          />
          <details className="note-guide" open={guideOpen} onToggle={e => setGuideOpen(e.currentTarget.open)}>
            <summary>{id ? 'Panduan Keterangan' : 'Description guide'}</summary>
            {guideOpen && <><p>{category.optionalGuide[locale]}</p>
            <label>{id ? 'Bab terkait' : 'Linked chapter'}
              <select value={missing ? '__missing' : note.chapter?.segmentId ?? ''} onChange={e => {
                const seg = chapters.find(s => s.id === e.target.value)
                workspace.updateNote(note.id, {chapter: seg && doc ? {segmentId: seg.id, label: segmentLabel(seg, doc).full} : null})
              }}>
                <option value="">{id ? 'Tanpa rujukan' : 'No reference'}</option>
                {missing && <option value="__missing">{note.chapter!.label} · {id ? 'Tidak ditemukan' : 'Not found'}</option>}
                {chapters.map(s => <option key={s.id} value={s.id}>{segmentLabel(s, doc!).full}</option>)}
              </select>
            </label>
            <label>{id ? 'Tautkan elemen' : 'Link an element'}
              <select value="" onChange={e => { if (e.target.value) workspace.updateNote(note.id, {links: [...links, e.target.value]}) }}>
                <option value="">{id ? 'Pilih elemen…' : 'Choose an entry…'}</option>
                {all.filter(n => n.id !== note.id && !links.includes(n.id)).map(n => <option key={n.id} value={n.id}>{n.title || (id ? 'Tanpa judul' : 'Untitled entry')}</option>)}
              </select>
            </label>
            {links.map(key => <button className="link-btn" key={key} type="button" onClick={() => workspace.updateNote(note.id, {links: links.filter(k => k !== key)})}>
              {id ? 'Lepas' : 'Unlink'} · {all.find(n => n.id === key)?.title ?? (id ? 'Tidak ditemukan' : 'Not found')}
            </button>)}
            </>}
          </details>
          <div className="note-actions">
            <button type="button" className="link-btn note-delete" onClick={() => workspace.deleteNote(note.id)}>
              {id ? 'Hapus' : 'Delete'}
            </button>
          </div>
        </div>
      )}
    </li>
  )
}

/**
 * The writer's own workspace: characters, places, timeline, themes, notes per
 * chapter, continuity, to-do and research. Typed by hand, stored on this
 * device beside the manuscript, and never written into the Markdown file.
 */
export function NotesPanel() {
  const locale = useLocale()
  const id = locale === 'id'
  const projectId = useWorkspace(s => s.project?.id)
  const status = useWorkspace(s => s.notesStatus)
  useEffect(() => { void workspace.ensureNotes() }, [projectId])
  const notes = useWorkspace((s) => s.notes)
  const doc = useWorkspace((s) => s.doc)
  const activeId = useWorkspace((s) => s.activeId)
  const [shown, setShown] = useState(60)
  const [category, setCategory] = useState<NoteCategory>('characters')
  const [openId, setOpenId] = useState<string | null>(null)

  const segment = doc ? findSegment(doc, activeId) : undefined
  const chapterLabel = doc && segment ? segmentLabel(segment, doc).full : ''
  const counts = useMemo(() => {
    const map = new Map<NoteCategory, number>()
    for (const n of notes) map.set(n.category, (map.get(n.category) ?? 0) + (n.category === 'todo' && n.done ? 0 : 1))
    return map
  }, [notes])

  const inCategory = notes.filter((n) => n.category === category)
  // Chapter notes follow the open chapter: by its stable identity, including after a v2 restore.
  const belongs = (n: NoteRecord) => !!n.chapter && (n.chapter.segmentId === activeId)
  const visible =
    category === 'chapter' ? [...inCategory.filter(belongs), ...inCategory.filter((n) => !belongs(n))] : category === 'todo' ? [...inCategory.filter((n) => !n.done), ...inCategory.filter((n) => n.done)] : inCategory
  const displayed = visible.slice(0, shown)
  const selected = openId && !displayed.some(n => n.id === openId) && visible.find(n => n.id === openId)
  if (selected) displayed.push(selected)
  const meta = guides.find((c) => c.id === category)!

  const add = () => {
    const note = workspace.addNote(category, category === 'chapter' && segment ? { chapter: { segmentId: segment.id, label: chapterLabel } } : {})
    if (note) setOpenId(note.id)
  }

  if (!doc) return null
  if (status === 'error') return <button className="btn" onClick={() => void workspace.ensureNotes()}>{id ? 'Gagal membaca catatan. Coba lagi' : 'Notes could not be read. Retry'}</button>
  if (status !== 'ready') return <p role="status">{id ? 'Memuat catatan…' : 'Loading notes…'}</p>
  return (
    <div className="notes">
      <div className="notes-head">
        <label className="sr-only" htmlFor="notes-category">
          {id ? 'Buku catatan' : 'Notebook'}
        </label>
        <select id="notes-category" className="notes-select" value={category} onChange={(e) => { setCategory(e.target.value as NoteCategory); setOpenId(null); setShown(60) }}>
          {guides.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label[locale]}
              {counts.get(c.id as NoteCategory) ? ` (${counts.get(c.id as NoteCategory)})` : ''}
            </option>
          ))}
        </select>
        <button type="button" className="btn btn-sm" onClick={add}>
          <Icon name="plus" size={14} /> {id ? 'Tambah' : 'New'}
        </button>
      </div>

      {category === 'chapter' && chapterLabel && <p className="notes-context">{id ? 'Catatan untuk' : 'Notes for'} <strong>{chapterLabel}</strong> {id ? 'ditampilkan dahulu.' : 'come first.'}</p>}

      {visible.length === 0 ? (
        <p className="panel-empty">
          {id ? `Belum ada catatan untuk ${meta.label.id}. Catatan tersimpan di perangkat ini dan ikut dalam cadangan proyek.` : `No entries for ${meta.label.en} yet. Notes stay on this device and travel with your project backup.`}
        </p>
      ) : (
        <ul className="notes-list">
          {displayed.map((note) => (
            <NoteCard key={note.id} note={note} open={note.id === openId} onToggle={() => setOpenId(note.id === openId ? null : note.id)} />
          ))}
          {shown < visible.length && <li><button type="button" className="link-btn" onClick={() => setShown(shown + 60)}>
            {id ? 'Tampilkan lebih banyak' : 'Show more'} ({visible.length - shown})
          </button></li>}
        </ul>
      )}
    </div>
  )
}
