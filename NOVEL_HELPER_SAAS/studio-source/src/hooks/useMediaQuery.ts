import { useEffect, useState } from 'react'

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(query).matches)
  useEffect(() => {
    if (typeof matchMedia === 'undefined') return
    const mq = matchMedia(query)
    const onChange = () => setMatches(mq.matches)
    onChange()
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [query])
  return matches
}

/** Chapter list and inspector become drawers below this width. */
export const COMPACT_QUERY = '(max-width: 900px)'
/** The inspector alone becomes a drawer below this width (tablet). */
export const MEDIUM_QUERY = '(max-width: 1180px)'
