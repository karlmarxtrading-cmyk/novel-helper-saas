/**
 * Feature detection for direct file access. Chromium-based browsers can write
 * back to the opened file; everywhere else saving falls back to a download.
 */
export function canPickWithHandle(): boolean {
  return typeof window !== 'undefined' && typeof window.showOpenFilePicker === 'function'
}

export function canPickSaveLocation(): boolean {
  return typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function'
}

/** True on platforms where the primary modifier is ⌘ rather than Ctrl. */
export function isApplePlatform(): boolean {
  if (typeof navigator === 'undefined') return false
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent)
}
