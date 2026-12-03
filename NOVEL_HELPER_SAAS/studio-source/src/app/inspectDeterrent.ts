import { useEffect } from 'react'
import { useWorkspace } from '../workspace/useWorkspace'
export function useInspectDeterrent() {
  const enabled = useWorkspace(s => s.settings.inspectDeterrent)
  useEffect(() => {
    if (!enabled) return
    // Deterrent only, never DRM: the real protection is the server gate. Fail-open: any error lets the key through.
    const keydown = (event: KeyboardEvent) => {
      try {
        if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || !window.getSelection()?.isCollapsed) return
        if (event.composedPath().some(el => el instanceof HTMLElement && (el.isContentEditable || el.matches('.cm-editor, input, textarea, select, dialog, [role="dialog"]')))) return
        if (event.key === 'F12' || ((event.ctrlKey || event.metaKey) && event.shiftKey && ['I','J','C'].includes(event.key.toUpperCase()))) event.preventDefault()
      } catch { /* fail-open */ }
    }
    document.addEventListener('keydown', keydown)
    return () => document.removeEventListener('keydown', keydown)
  }, [enabled])
}
