import { useLocale } from '../i18n'
import { uiText } from '../i18n/messages/navigator-ChapterNavigator'
import {
  closestCenter,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type Modifier,
} from '@dnd-kit/core'
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { ElementsAccess } from '../inspector/ElementsAccess'
import { Icon } from '../components/Icon'
import { PopupMenu, type MenuAnchor, type MenuItem } from '../components/Menu'
import {
  analyzeNumbering,
  isBlank,
  isSegmentDirty,
  segmentLabel,
  structureIsStale,
  unitNoun,
  unitSegments,
  type MarkdownDocument,
  type Segment,
  type SegmentLabel,
} from '../document'
import { totalWords } from '../stats/documentStats'
import { formatNumber } from '../stats/textStats'
import { workspace } from '../workspace/store'
import { useWorkspace } from '../workspace/useWorkspace'

const verticalOnly: Modifier = ({ transform }) => ({ ...transform, x: 0 })

function menuFor(doc: MarkdownDocument, seg: Segment): MenuItem[] {
  const index = doc.segments.indexOf(seg)
  const isPreamble = seg.kind === 'preamble'
  const first = doc.segments[0]?.kind === 'preamble' ? 1 : 0
  const noun = seg.kind === 'chapter' ? uiText("chapter") : uiText("section")
  if (isPreamble)
    return [{ label: uiText("newChapterAfter"), icon: 'insertBelow', onSelect: () => workspace.openDialog('new-chapter', 1) }]
  return [
    { label: uiText("rename"), icon: 'edit', shortcut: 'F2', disabled: !seg.heading, onSelect: () => workspace.startRename(seg.id) },
    { label: uiText("duplicate"), icon: 'copy', onSelect: () => workspace.duplicate(seg.id) },
    'separator',
    { label: uiText("newBefore", noun), icon: 'insertAbove', onSelect: () => workspace.openDialog('new-chapter', index) },
    { label: uiText("newAfter", noun), icon: 'insertBelow', onSelect: () => workspace.openDialog('new-chapter', index + 1) },
    'separator',
    { label: uiText("moveUp"), icon: 'up', shortcut: 'Alt+↑', disabled: index <= first, onSelect: () => workspace.moveBy(seg.id, -1) },
    { label: uiText("moveDown"), icon: 'down', shortcut: 'Alt+↓', disabled: index >= doc.segments.length - 1, onSelect: () => workspace.moveBy(seg.id, 1) },
    'separator',
    { label: uiText("delete", noun), icon: 'trash', danger: true, onSelect: () => void workspace.confirmDelete(seg.id) },
  ]
}

function RenameInput({ seg, label }: { seg: Segment; label: SegmentLabel }) {
  useLocale()
  const initial = seg.heading?.title ?? label.title
  const [value, setValue] = useState(initial)
  const input = useRef<HTMLInputElement>(null)
  const done = useRef(false)
  useEffect(() => {
    input.current?.focus()
    input.current?.select()
  }, [])
  const commit = () => {
    if (done.current) return
    done.current = true
    workspace.rename(seg.id, value)
  }
  return (
    <input
      ref={input}
      className="nav-rename"
      value={value}
      aria-label={uiText("newTitleFor", label.full)}
      spellCheck={false}
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') commit()
        else if (e.key === 'Escape') {
          done.current = true
          workspace.startRename(null)
        }
      }}
    />
  )
}

interface RowProps {
  doc: MarkdownDocument
  seg: Segment
  active: boolean
  renaming: boolean
  onMenu: (seg: Segment, anchor: MenuAnchor) => void
  sortable: boolean
}

function RowBody({ doc, seg, active, renaming, onMenu, dragHandle }: RowProps & { dragHandle?: React.ReactNode }) {
  useLocale()
  const label = segmentLabel(seg, doc)
  const dirty = isSegmentDirty(seg)
  const title = seg.kind === 'chapter' && seg.heading?.title ? label.title : label.full
  return (
    <>
      {dragHandle}
      <span className="nav-marker" aria-hidden="true">
        {seg.kind === 'chapter' ? label.marker || '·' : seg.kind === 'preamble' ? '' : '§'}
      </span>
      {renaming ? (
        <RenameInput seg={seg} label={label} />
      ) : (
        <button
          type="button"
          className="nav-open"
          aria-current={active ? 'true' : undefined}
          onClick={() => workspace.setActive(seg.id)}
          onDoubleClick={() => seg.heading && workspace.startRename(seg.id)}
          data-seg={seg.id}
          data-tip={label.full}
          data-tip-truncated=""
        >
          <span className="nav-title" data-truncate="">{title}</span>
          <span className="sr-only">
            {label.eyebrow ? `, ${label.eyebrow}` : ''}, {formatNumber(seg.words)} {uiText("words")}{dirty ? uiText("edited") : ''}
          </span>
        </button>
      )}
      {dirty && <span className="nav-dirty" aria-hidden="true" data-tip={uiText("editedSinceLastSave")} />}
      <span className="nav-words" aria-hidden="true">
        {formatNumber(seg.words)}
      </span>
      <button
        type="button"
        className="nav-more icon-btn xs"
        aria-label={uiText("actionsFor", label.full)}
        aria-haspopup="menu"
        onClick={(e) => onMenu(seg, e.currentTarget.getBoundingClientRect())}
      >
        <Icon name="more" size={15} />
      </button>
    </>
  )
}

const SortableRow = memo(function SortableRow(props: RowProps) {
  useLocale()
  const { seg, active, renaming, onMenu } = props
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: seg.id,
    disabled: renaming,
  })
  const { onKeyDown, ...pointerListeners } = (listeners ?? {}) as Record<string, (e: never) => void>
  return (
    <li
      ref={setNodeRef}
      className={`nav-row${active ? ' is-active' : ''}${isDragging ? ' is-dragging' : ''}`}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      onContextMenu={(e) => {
        e.preventDefault()
        onMenu(seg, { x: e.clientX, y: e.clientY })
      }}
      {...pointerListeners}
    >
      <RowBody
        {...props}
        dragHandle={
          <button
            type="button"
            ref={setActivatorNodeRef}
            className="nav-grip"
            {...attributes}
            aria-label={uiText("reorderPressSpaceThenUseTheArrowKeys", segmentLabel(seg, props.doc).full)}
            onKeyDown={onKeyDown as unknown as React.KeyboardEventHandler}
          >
            <Icon name="grip" size={14} />
          </button>
        }
      />
    </li>
  )
})

function StaticRow(props: RowProps) {
  useLocale()
  const { seg, active, onMenu } = props
  return (
    <li
      className={`nav-row is-static${active ? ' is-active' : ''}`}
      onContextMenu={(e) => {
        e.preventDefault()
        onMenu(seg, { x: e.clientX, y: e.clientY })
      }}
    >
      <RowBody {...props} dragHandle={<span className="nav-grip is-placeholder" aria-hidden="true" />} />
    </li>
  )
}

/** Left sidebar: the manuscript's chapters, with drag-and-drop reordering. */
export function ChapterNavigator() {
  useLocale()
  const doc = useWorkspace((s) => s.doc)
  const activeId = useWorkspace((s) => s.activeId)
  const renamingId = useWorkspace((s) => s.ui.renamingId)
  const [menu, setMenu] = useState<{ seg: Segment; anchor: MenuAnchor } | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const listRef = useRef<HTMLOListElement>(null)

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 260, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const preamble = doc?.segments[0]?.kind === 'preamble' ? doc.segments[0] : null
  const showPreamble = !!preamble && (!isBlank(preamble) || preamble.id === activeId)
  const sortable = useMemo(() => (doc ? doc.segments.filter((s) => s.kind !== 'preamble') : []), [doc])
  const ids = useMemo(() => sortable.map((s) => s.id), [sortable])
  const numbering = useMemo(() => (doc ? analyzeNumbering(doc) : null), [doc])
  const stale = useMemo(() => !!doc && structureIsStale(doc, activeId), [doc, activeId])
  const onMenu = useMemo(() => (seg: Segment, anchor: MenuAnchor) => setMenu({ seg, anchor }), [])

  // Keep the active chapter in view when it changes from elsewhere (search, palette, next/previous).
  useEffect(() => {
    if (!activeId) return
    listRef.current?.querySelector(`[data-seg="${activeId}"]`)?.closest('li')?.scrollIntoView({ block: 'nearest' })
  }, [activeId])

  if (!doc) return null
  const units = unitSegments(doc)
  const dragging = dragId ? sortable.find((s) => s.id === dragId) : null

  const onDragEnd = (event: DragEndEvent) => {
    setDragId(null)
    const { active, over } = event
    if (!over || active.id === over.id) return
    const to = doc.segments.findIndex((s) => s.id === over.id)
    if (to !== -1) workspace.move(String(active.id), to)
  }

  const onListKey = (e: React.KeyboardEvent) => {
    const target = e.target as HTMLElement
    if (!target.classList.contains('nav-open')) return
    const rows = Array.from(listRef.current?.querySelectorAll<HTMLElement>('.nav-open') ?? [])
    const i = rows.indexOf(target)
    const id = target.dataset.seg!
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault()
      workspace.moveBy(id, e.key === 'ArrowUp' ? -1 : 1)
      requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>(`[data-seg="${id}"]`)?.focus())
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      rows[i + (e.key === 'ArrowDown' ? 1 : -1)]?.focus()
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      rows[e.key === 'Home' ? 0 : rows.length - 1]?.focus()
    } else if (e.key === 'F2') {
      e.preventDefault()
      workspace.startRename(id)
    } else if (e.key === 'Delete' || (e.key === 'Backspace' && (e.metaKey || e.ctrlKey))) {
      e.preventDefault()
      void workspace.confirmDelete(id)
    } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
      e.preventDefault()
      const seg = doc.segments.find((s) => s.id === id)
      if (seg) setMenu({ seg, anchor: target.getBoundingClientRect() })
    }
  }

  return (
    <nav className="navigator" aria-label={uiText("chapters")}>
      <header className="nav-head">
        <div className="nav-file" data-tip={doc.meta.fileName} data-tip-truncated="">
          {doc.meta.fileName}
        </div>
        <div className="nav-summary">
          {formatNumber(units.length)} {unitNoun(doc, units.length)} · {formatNumber(totalWords(doc))} {uiText("words")}</div>
      </header>

      <ElementsAccess />
      <div className="nav-scroll">
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          modifiers={[verticalOnly]}
          onDragStart={(e) => setDragId(String(e.active.id))}
          onDragEnd={onDragEnd}
          onDragCancel={() => setDragId(null)}
          accessibility={{
            announcements: {
              onDragStart: ({ active }) => uiText("pickedUp", segmentLabel(doc.segments.find((s) => s.id === active.id)!, doc).full),
              onDragOver: ({ over }) => (over ? uiText("overPositionOf", ids.indexOf(String(over.id)) + 1, ids.length) : ''),
              onDragEnd: ({ over }) => (over ? uiText("droppedAtPositionOf", ids.indexOf(String(over.id)) + 1, ids.length) : uiText("dropped")),
              onDragCancel: () => uiText("reorderingCancelled"),
            },
          }}
        >
          <ol className="nav-list" ref={listRef} onKeyDown={onListKey}>
            {showPreamble && preamble && (
              <StaticRow doc={doc} seg={preamble} active={preamble.id === activeId} renaming={false} onMenu={onMenu} sortable={false} />
            )}
            <SortableContext items={ids} strategy={verticalListSortingStrategy}>
              {sortable.map((seg) => (
                <SortableRow
                  key={seg.id}
                  doc={doc}
                  seg={seg}
                  active={seg.id === activeId}
                  renaming={seg.id === renamingId}
                  onMenu={onMenu}
                  sortable
                />
              ))}
            </SortableContext>
          </ol>
          <DragOverlay dropAnimation={{ duration: 160, easing: 'cubic-bezier(0.2, 0, 0, 1)' }}>
            {dragging ? (
              <div className="nav-row nav-ghost">
                <span className="nav-grip"><Icon name="grip" size={14} /></span>
                <span className="nav-marker">{segmentLabel(dragging, doc).marker}</span>
                <span className="nav-title">{dragging.heading?.title ? segmentLabel(dragging, doc).title : segmentLabel(dragging, doc).full}</span>
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>

        {sortable.length === 0 && <p className="nav-empty">{uiText("noChaptersYet")}</p>}
      </div>

      {stale && (
        <div className="nav-notice" role="status">
          <Icon name="list" size={15} />
          <span>{uiText("newChapterHeadingsWereTypedInThis")} {doc.meta.structure === 'chapters' ? uiText("chapter") : uiText("document")}.</span>
          <button type="button" className="link-btn" onClick={() => workspace.refreshStructure()}>{uiText("updateList")}</button>
        </div>
      )}

      {numbering && !numbering.consistent && (
        <div className="nav-notice" role="status">
          <Icon name="hash" size={15} />
          <span>
            {numbering.duplicates.length
              ? uiText("chapterAppearsMoreThanOnce", numbering.duplicates.join(', '))
              : uiText("chapterNumbersAreOutOfOrder")}
          </span>
          <button type="button" className="link-btn" onClick={() => workspace.renumber()}>{uiText("renumber")}</button>
        </div>
      )}

      <footer className="nav-foot">
        <button type="button" className="btn btn-quiet btn-block" onClick={() => workspace.openDialog('new-chapter')}>
          <Icon name="plus" size={15} /> {doc.meta.structure === 'chapters' ? uiText("newChapterAction") : uiText("newSectionAction")}
        </button>
      </footer>

      {menu && (
        <PopupMenu
          anchor={menu.anchor}
          items={menuFor(doc, menu.seg)}
          label={uiText("actionsFor", segmentLabel(menu.seg, doc).full)}
          align="end"
          onClose={() => setMenu(null)}
        />
      )}
    </nav>
  )
}
