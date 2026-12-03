import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseMarkdown, setSegmentText } from '../src/document'
import { DEFAULT_SEARCH_OPTIONS, searchDocument, type SearchResults } from '../src/search/search'
import type { WorkerQuery, WorkerReply } from '../src/search/searchWorker'
import { SearchClient } from '../src/search/workerClient'

class TestWorker {
  constructor() {
    TestWorker.instances.push(this)
  }
  static instances: TestWorker[] = []
  messages: WorkerQuery[] = []
  onmessage?: (e: { data: WorkerReply }) => void
  onerror?: () => void
  postMessage(m: WorkerQuery) {
    this.messages.push(m)
  }
  terminate = vi.fn()
}
const doc = parseMarkdown('## Bab 1\n\n' + 'contoh '.repeat(19000) + '\n\n## Bab 2\n\nAkhir.')
afterEach(() => {
  vi.unstubAllGlobals()
  TestWorker.instances = []
})

describe('large manuscript search scheduling', () => {
  it('drops stale generations and sends only the edited segment on the next request', () => {
    vi.stubGlobal('Worker', TestWorker)
    const client = new SearchClient()
    const accepted: SearchResults[] = []
    const ask = (d: typeof doc, q: string) => client.search(d, q, DEFAULT_SEARCH_OPTIONS, (r) => accepted.push(r))
    expect(ask(doc, 'contoh')).toBe(null)
    const worker = TestWorker.instances[0]!
    expect(worker.messages[0]!.changed.length).toBe(doc.segments.length)
    const next = setSegmentText(doc, doc.segments.at(-1)!.id, '## Bab 2\n\nBaharu.')
    ask(next, 'stale')
    ask(next, 'Baharu')
    const old = searchDocument(doc, 'contoh')
    worker.onmessage!({ data: { generation: worker.messages[0]!.generation, results: old } })
    expect(accepted).toEqual([])
    const query = worker.messages[1]!
    expect(query.query).toBe('Baharu')
    expect(query.changed.map((s) => s.id)).toEqual([next.segments.at(-1)!.id])
    const current = searchDocument(next, 'Baharu')
    worker.onmessage!({ data: { generation: query.generation, results: current } })
    expect(accepted).toEqual([current])
    expect(ask(next, '')?.total).toBe(0)
    expect(worker.terminate).toHaveBeenCalledTimes(1)
  })
  it('recovers the current query when the worker cannot load', async () => {
    vi.stubGlobal('Worker', TestWorker)
    const client = new SearchClient()
    const result = new Promise<SearchResults>((resolve) => client.search(doc, 'Akhir', DEFAULT_SEARCH_OPTIONS, resolve))
    TestWorker.instances[0]!.onerror!()
    expect((await result).total).toBe(1)
  })
  it('honours caps when an earlier segment changes the remaining budget', () => {
    const small = parseMarkdown('## Bab 1\n\nnada.\n\n## Bab 2\n\nx x x x')
    expect(searchDocument(small, 'x', DEFAULT_SEARCH_OPTIONS, 2).truncated).toBe(true)
    expect(searchDocument(small, 'x', DEFAULT_SEARCH_OPTIONS, 4).truncated).toBe(false)
    const edited = setSegmentText(small, small.segments[1]!.id, '## Bab 1\n\nx x')
    expect(searchDocument(edited, 'x', DEFAULT_SEARCH_OPTIONS, 3).groups.map((g) => g.hits.length)).toEqual([2, 1])
  })
})
