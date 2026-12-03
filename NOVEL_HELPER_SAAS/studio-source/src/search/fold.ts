/**
 * Fold text for matching: lower-case, strip accents and unify typographic
 * punctuation, keeping a strict 1:1 mapping of UTF-16 code units so match
 * offsets map straight back to the original string.
 */
const SPECIAL: Record<string, string> = {
  '‘': "'", '’': "'", '‚': "'", '‛': "'", '“': '"', '”': '"', '„': '"',
  '–': '-', '—': '-', '−': '-', ' ': ' ', ' ': ' ', ' ': ' ',
}
const cache = new Map<string, string>()

function foldChar(ch: string): string {
  let out = cache.get(ch)
  if (out === undefined) {
    const special = SPECIAL[ch]
    if (special !== undefined) out = special
    else {
      const base = ch.normalize('NFD')[0] ?? ch
      const lower = base.toLowerCase()
      out = lower.length === 1 ? lower : base
    }
    cache.set(ch, out)
  }
  return out
}

export function fold(s: string): string {
  let out = ''
  let runStart = 0
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i)
    if (code < 128 && (code < 65 || code > 90)) continue // ASCII that is already folded
    out += s.slice(runStart, i) + (code < 128 ? String.fromCharCode(code + 32) : foldChar(s[i]!))
    runStart = i + 1
  }
  return runStart === 0 ? s : out + s.slice(runStart)
}

/** Subsequence score for quick-jump lists. Higher is better; -1 means no match. */
export function fuzzyScore(query: string, text: string): number {
  const q = fold(query).replace(/\s+/g, '')
  if (!q) return 0
  const t = fold(text)
  const phrase = fold(query).trim()
  const direct = t.indexOf(phrase)
  if (direct !== -1) {
    // A match at the start of a word ("board" in "Forbidden Board Game")
    // outranks one buried inside a word ("board" in "Keyboard").
    const atWordStart = direct === 0 || /[\s\-—_.:(]/.test(t[direct - 1]!)
    return (atWordStart ? 1200 : 800) - direct * 0.5 - (t.length - q.length) * 0.01
  }
  let score = 0
  let ti = 0
  let streak = 0
  for (let qi = 0; qi < q.length; qi++) {
    const found = t.indexOf(q[qi]!, ti)
    if (found === -1) return -1
    const boundary = found === 0 || /[\s\-—_.:]/.test(t[found - 1]!)
    streak = found === ti ? streak + 1 : 0
    score += 10 + streak * 6 + (boundary ? 12 : 0) - Math.min(8, found - ti)
    ti = found + 1
  }
  return score - t.length * 0.01
}
