/**
 * Two tiny unified plugins. Types are kept structural so no extra type
 * packages are needed.
 */
interface Node {
  type: string
  value?: string
  tagName?: string
  children?: Node[]
  properties?: Record<string, unknown>
  position?: { start: { line: number } }
}

/**
 * Raw HTML in the manuscript is never rendered. The one harmless exception
 * authors rely on is "<br>", which becomes a real line break; everything else
 * (including comments) is dropped by `skipHtml`.
 */
export function remarkBreakTags() {
  const walk = (node: Node) => {
    if (!node.children) return
    for (const child of node.children) {
      if (child.type === 'html' && /^<br\s*\/?>$/i.test(child.value ?? '')) {
        child.type = 'break'
        delete child.value
      } else walk(child)
    }
  }
  return (tree: Node) => walk(tree)
}

/**
 * Stamp each top-level block with the source line it came from
 * (`data-l`, relative to its chunk). Scroll sync, outline jumps and search
 * jumps all use this to find their place in the rendered text.
 */
export function rehypeSourceLines() {
  return (tree: Node) => {
    for (const child of tree.children ?? []) {
      if (child.type === 'element' && child.position) {
        child.properties = { ...child.properties, 'data-l': child.position.start.line }
      }
    }
  }
}
