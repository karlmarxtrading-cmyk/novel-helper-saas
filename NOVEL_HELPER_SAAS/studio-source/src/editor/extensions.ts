import { codeMirrorPhrases } from '../i18n/editor'
import { getLocale } from '../i18n'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { markdown, markdownKeymap, markdownLanguage } from '@codemirror/lang-markdown'
import { syntaxHighlighting } from '@codemirror/language'
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search'
import { Compartment, EditorState, RangeSetBuilder, StateEffect, StateField, type Extension } from '@codemirror/state'
import {
  Decoration,
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  placeholder,
  type DecorationSet,
} from '@codemirror/view'
import { tagHighlighter, tags as t } from '@lezer/highlight'
import {
  insertSceneBreak,
  toggleBold,
  toggleCode,
  toggleItalic,
  toggleQuote,
  toggleSectionHeading,
} from './markdownCommands'

/** Markdown tokens → CSS classes. Colours live in CSS variables, so themes switch without touching the editor. */
const markdownHighlighter = tagHighlighter([
  { tag: t.heading1, class: 'md-h md-h1' },
  { tag: t.heading2, class: 'md-h md-h2' },
  { tag: t.heading3, class: 'md-h md-h3' },
  { tag: [t.heading4, t.heading5, t.heading6], class: 'md-h md-h4' },
  { tag: t.emphasis, class: 'md-em' },
  { tag: t.strong, class: 'md-strong' },
  { tag: t.strikethrough, class: 'md-strike' },
  { tag: t.quote, class: 'md-quote' },
  { tag: t.monospace, class: 'md-code' },
  { tag: t.link, class: 'md-link' },
  { tag: t.url, class: 'md-url' },
  { tag: t.contentSeparator, class: 'md-hr' },
  { tag: [t.processingInstruction, t.meta], class: 'md-mark' },
  { tag: t.escape, class: 'md-mark' },
  { tag: t.comment, class: 'md-comment' },
  { tag: t.list, class: 'md-list' },
])

// ─── Search-hit highlights (from the manuscript-wide search) ────────────────

export interface HitRange {
  from: number
  to: number
}

export const setHits = StateEffect.define<{ hits: readonly HitRange[]; current: HitRange | null }>()

const hitMark = Decoration.mark({ class: 'cm-hit' })
const currentHitMark = Decoration.mark({ class: 'cm-hit cm-hit-current' })

const hitField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (!effect.is(setHits)) continue
      const builder = new RangeSetBuilder<Decoration>()
      const max = tr.newDoc.length
      for (const hit of effect.value.hits) {
        if (hit.from >= hit.to || hit.to > max) continue
        const isCurrent = effect.value.current?.from === hit.from && effect.value.current.to === hit.to
        builder.add(hit.from, hit.to, isCurrent ? currentHitMark : hitMark)
      }
      return builder.finish()
    }
    return tr.docChanged ? value.map(tr.changes) : value
  },
  provide: (field) => EditorView.decorations.from(field),
})

// ─── Reconfigurable options ─────────────────────────────────────────────────

export const languageCompartment = new Compartment()
export function editorLanguage(): Extension {
  const id = getLocale() === 'id'
  return [EditorState.phrases.of(id ? codeMirrorPhrases : {}), placeholder(id ? 'Mulai menulis…' : 'Start writing…'),
    EditorView.contentAttributes.of({
      spellcheck: 'true',
      autocorrect: 'on',
      autocapitalize: 'sentences',
      'aria-label': id ? 'Sumber Markdown untuk bab ini' : 'Markdown source for this chapter',
    })]
}
export const wrapCompartment = new Compartment()
export const gutterCompartment = new Compartment()

export const wrapExtension = (on: boolean): Extension => (on ? EditorView.lineWrapping : [])
export const gutterExtension = (on: boolean): Extension => (on ? [lineNumbers(), highlightActiveLineGutter()] : [])

export interface EditorOptions {
  lineWrap: boolean
  lineNumbers: boolean
}

/**
 * Everything the Markdown source editor is made of. One set of extensions is
 * shared by every chapter; each chapter gets its own EditorState (and therefore
 * its own undo history) built from it.
 */
export function editorExtensions(options: EditorOptions, listeners: Extension): Extension {
  return [
    history({ minDepth: 500 }),
    drawSelection(),
    dropCursor(),
    EditorState.allowMultipleSelections.of(true),
    EditorState.tabSize.of(4),
    markdown({ base: markdownLanguage, addKeymap: false }),
    syntaxHighlighting(markdownHighlighter),
    highlightActiveLine(),
    highlightSelectionMatches({ minSelectionLength: 3 }),
    search({ top: true }),
    hitField,
    wrapCompartment.of(wrapExtension(options.lineWrap)),
    gutterCompartment.of(gutterExtension(options.lineNumbers)),
    languageCompartment.of(editorLanguage()),
    keymap.of([
      { key: 'Mod-b', run: toggleBold },
      { key: 'Mod-i', run: toggleItalic },
      { key: 'Mod-e', run: toggleCode },
      { key: "Mod-'", run: toggleQuote },
      { key: 'Mod-Alt-3', run: toggleSectionHeading },
      { key: 'Mod-Shift-Enter', run: insertSceneBreak },
      ...markdownKeymap,
      ...searchKeymap,
      ...historyKeymap,
      ...defaultKeymap,
    ]),
    listeners,
  ]
}
