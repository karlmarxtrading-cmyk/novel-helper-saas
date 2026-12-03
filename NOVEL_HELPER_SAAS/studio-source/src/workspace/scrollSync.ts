import type { EditorView } from '@codemirror/view'
import { blockIndexForLine, collectBlocks, topWithin, type BlockRef } from '../reader/domLines'

/**
 * Keeps the source editor and the rendered preview at the same place in the
 * text. Each top-level block in the preview knows its source line; positions
 * between blocks are interpolated. Only the pane the user is actually driving
 * (pointer, wheel, touch or keyboard) moves the other one, so the two never
 * chase each other.
 */
export class ScrollSync {
  driver: 'editor' | 'preview' = 'editor'
  private blocks: BlockRef[] | null = null
  private tops: number[] = []

  /** Call when the preview's content changes; block positions are re-measured lazily. */
  invalidate() {
    this.blocks = null
  }

  private measure(preview: HTMLElement) {
    if (!this.blocks) {
      this.blocks = collectBlocks(preview)
      this.tops = this.blocks.map((b) => topWithin(b.el, preview))
    }
    return this.blocks
  }

  fromEditor(view: EditorView, preview: HTMLElement) {
    if (this.driver !== 'editor') return
    const blocks = this.measure(preview)
    const scroller = view.scrollDOM
    const maxEditor = scroller.scrollHeight - scroller.clientHeight
    const maxPreview = preview.scrollHeight - preview.clientHeight
    if (maxEditor <= 0 || maxPreview <= 0) return
    // Snap the ends so both panes reach the very top and bottom together.
    if (scroller.scrollTop <= 1) return void (preview.scrollTop = 0)
    if (scroller.scrollTop >= maxEditor - 1) return void (preview.scrollTop = maxPreview)
    if (!blocks.length) return void (preview.scrollTop = (scroller.scrollTop / maxEditor) * maxPreview)

    const block = view.lineBlockAtHeight(scroller.scrollTop)
    const lineNumber = view.state.doc.lineAt(block.from).number
    const within = block.height > 0 ? Math.min(1, Math.max(0, (scroller.scrollTop - block.top) / block.height)) : 0
    const line = lineNumber + within

    const i = blockIndexForLine(blocks, lineNumber)
    const a = blocks[i]!
    if (a.line > line) {
      // Above the first block (the chapter opener).
      preview.scrollTop = (line / a.line) * this.tops[i]!
      return
    }
    const b = blocks[i + 1]
    const yA = this.tops[i]!
    const yB = b ? this.tops[i + 1]! : preview.scrollHeight
    const lineB = b ? b.line : view.state.doc.lines + 1
    const t = lineB > a.line ? Math.min(1, (line - a.line) / (lineB - a.line)) : 0
    preview.scrollTop = yA + t * (yB - yA) - 12
  }

  fromPreview(preview: HTMLElement, view: EditorView) {
    if (this.driver !== 'preview') return
    const blocks = this.measure(preview)
    const scroller = view.scrollDOM
    const maxEditor = scroller.scrollHeight - scroller.clientHeight
    const maxPreview = preview.scrollHeight - preview.clientHeight
    if (maxEditor <= 0 || maxPreview <= 0) return
    if (preview.scrollTop <= 1) return void (scroller.scrollTop = 0)
    if (preview.scrollTop >= maxPreview - 1) return void (scroller.scrollTop = maxEditor)
    if (!blocks.length) return void (scroller.scrollTop = (preview.scrollTop / maxPreview) * maxEditor)

    const y = preview.scrollTop + 12
    let lo = 0
    let hi = this.tops.length - 1
    let i = -1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (this.tops[mid]! <= y) {
        i = mid
        lo = mid + 1
      } else hi = mid - 1
    }
    const doc = view.state.doc
    let line: number
    if (i === -1) {
      line = 1 + (y / Math.max(1, this.tops[0]!)) * (blocks[0]!.line - 1)
    } else {
      const a = blocks[i]!
      const b = blocks[i + 1]
      const yB = b ? this.tops[i + 1]! : preview.scrollHeight
      const lineB = b ? b.line : doc.lines + 1
      const t = yB > this.tops[i]! ? Math.min(1, (y - this.tops[i]!) / (yB - this.tops[i]!)) : 0
      line = a.line + t * (lineB - a.line)
    }
    const whole = Math.min(doc.lines, Math.max(1, Math.floor(line)))
    const block = view.lineBlockAt(doc.line(whole).from)
    scroller.scrollTop = block.top + (line - whole) * block.height
  }
}
