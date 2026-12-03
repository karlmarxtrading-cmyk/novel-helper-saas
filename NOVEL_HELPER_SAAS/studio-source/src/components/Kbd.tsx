import { isApplePlatform } from '../file/capabilities'

const APPLE: Record<string, string> = { Mod: '⌘', Shift: '⇧', Alt: '⌥', Ctrl: '⌃', Enter: '↩', Esc: 'esc' }
const OTHER: Record<string, string> = { Mod: 'Ctrl', Enter: 'Enter' }

/** "Mod+Shift+F" → ["⌘", "⇧", "F"] on Apple platforms, ["Ctrl", "Shift", "F"] elsewhere. */
export function shortcutParts(combo: string): string[] {
  const table = isApplePlatform() ? APPLE : OTHER
  return combo.split('+').map((part) => table[part] ?? part)
}

export function shortcutText(combo: string): string {
  return shortcutParts(combo).join(isApplePlatform() ? '' : '+')
}

/** Renders a keyboard shortcut such as "Mod+Shift+F" for the current platform. */
export function Kbd({ combo }: { combo: string }) {
  return (
    <span className="kbd-combo" aria-label={shortcutText(combo)}>
      {shortcutParts(combo).map((part, i) => (
        <kbd key={i}>{part}</kbd>
      ))}
    </span>
  )
}
