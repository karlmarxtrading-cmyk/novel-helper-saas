import { uiText } from '../i18n/messages/search-searchWorker'
import type { DocumentMeta, Segment } from '../document/types'
import { searchDocument, type SearchOptions, type SearchResults } from './search'

export interface WorkerQuery {
  generation: number
  order: string[]
  changed: Segment[]
  meta: DocumentMeta
  query: string
  options: SearchOptions
}

export interface WorkerReply {
  generation: number
  results: SearchResults
}

// The worker retains only the current manuscript. Reuse Segment objects for
// unmodified chapters to keep their projection and match caches alive.
let segments = new Map<string, Segment>()
self.onmessage = ({ data }: MessageEvent<WorkerQuery>) => {
  const { changed, order, meta, query, options, generation } = data
  for (const segment of changed) segments.set(segment.id, segment)
  const ordered = order.map((id) => {
    const segment = segments.get(id)
    if (!segment) throw new Error(uiText("searchSegmentUnavailable"))
    return segment
  })
  segments = new Map(ordered.map((s) => [s.id, s]))
  const results = searchDocument({ segments: ordered, meta, savedOrder: [] }, query, options)
  self.postMessage({ generation, results } satisfies WorkerReply)
}
