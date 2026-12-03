import { useEffect } from 'react'
import { isApplePlatform } from '../file/capabilities'
import { workspace } from '../workspace/store'
import { findInChapter } from './commands'

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
}

/**
 * Global keyboard shortcuts. Only combinations with the platform's primary
 * modifier are intercepted, and only the ones listed here — everything else
 * (copy, paste, browser navigation, the editor's own keys) is left alone.
 */
export function useShortcuts() {
  useEffect(() => {
    const apple = isApplePlatform()

    const onKeyDown = (e: KeyboardEvent) => {
      const mod = apple ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey
      const state = workspace.getState()
      const hasDoc = !!state.doc
      const modalOpen = !!document.querySelector('dialog[open]')
      const run = (fn: () => void) => {
        e.preventDefault()
        e.stopPropagation()
        fn()
      }

      // Alt+1/2/3 mirrors Mod+1/2/3 for browsers that keep those for tabs.
      if (e.altKey && !mod && !e.shiftKey && hasDoc && !modalOpen && /^Digit[123]$/.test(e.code)) {
        return run(() => workspace.setMode((['read', 'edit', 'split'] as const)[Number(e.code.slice(5)) - 1]!))
      }
      if (!mod) return
      const key = e.key.toLowerCase()

      if (key === 'k' && !e.shiftKey && !e.altKey) {
        return run(() => workspace.openDialog(state.ui.dialog === 'palette' ? null : 'palette'))
      }
      if (modalOpen) return

      if (e.altKey) {
        if (hasDoc && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) return run(() => void workspace.step(e.key === 'ArrowDown' ? 1 : -1))
        // Text size uses Mod+Alt so the browser's own zoom (Mod + / −) keeps working.
        if (hasDoc && e.code === 'Equal') return run(() => workspace.bumpFontSize(1))
        if (hasDoc && e.code === 'Minus') return run(() => workspace.bumpFontSize(-1))
        return
      }

      if (e.shiftKey) {
        if (key === 's' && hasDoc) return run(() => void workspace.saveAs())
        if (key === 'f' && hasDoc) return run(() => workspace.openSearch())
        if (key === 'p' && hasDoc) return run(() => workspace.setFocusMode(!state.ui.focusMode))
        if (key === 'o' && hasDoc) return run(() => workspace.toggleInspector('outline'))
        if (key === 'h' && hasDoc) return run(() => workspace.openDialog('history'))
        if (key === 'z' && hasDoc && !isTyping(e.target)) return run(() => workspace.redo())
        return
      }

      switch (key) {
        case 'o':
          return run(() => void workspace.openWithPicker())
        case 's':
          return hasDoc ? run(() => void workspace.save()) : e.preventDefault()
        case 'f':
          return hasDoc ? run(findInChapter) : undefined
        case '1':
        case '2':
        case '3':
          return hasDoc ? run(() => workspace.setMode((['read', 'edit', 'split'] as const)[Number(key) - 1]!)) : undefined
        case '\\':
          return hasDoc ? run(() => workspace.toggleSidebar()) : undefined
        case '.':
          return hasDoc ? run(() => workspace.setFocusMode(!state.ui.focusMode)) : undefined
        case '/':
          return run(() => workspace.openDialog('shortcuts'))
        case 'z':
          return hasDoc && !isTyping(e.target) ? run(() => workspace.undo()) : undefined
        case 'y':
          return hasDoc && !isTyping(e.target) ? run(() => workspace.redo()) : undefined
      }
    }

    // Esc runs last (bubble phase), after menus, dialogs, the editor's search
    // panel and the find bar have had their chance to use it.
    const onEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog[open]')) return
      const { ui } = workspace.getState()
      if (ui.renamingId) workspace.startRename(null)
      else if (ui.drawer === 'inspector') workspace.closeInspector()
      else if (ui.drawer !== 'none') workspace.setDrawer('none')
      else if (ui.findOpen) workspace.setFindOpen(false)
      else if (ui.focusMode) workspace.setFocusMode(false)
      else if (e.target instanceof Element && e.target.closest('.inspector')) workspace.closeInspector()
    }

    // Plain keys for reading: n / p move between chapters when nothing is being typed.
    const onReadingKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return
      const state = workspace.getState()
      if (!state.doc || state.mode !== 'read' || document.querySelector('dialog[open]')) return
      if (e.key === 'n' || e.key === ']') workspace.step(1)
      else if (e.key === 'p' || e.key === '[') workspace.step(-1)
    }

    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keydown', onEscape)
    window.addEventListener('keydown', onReadingKey)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('keydown', onEscape)
      window.removeEventListener('keydown', onReadingKey)
    }
  }, [])
}
