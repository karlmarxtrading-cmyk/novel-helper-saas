import type { MarkdownDocument, Segment } from '../document/types'
import { EMPTY_RESULTS, searchDocument, type SearchOptions, type SearchResults } from './search'
import type { WorkerQuery, WorkerReply } from './searchWorker'

type Job = {
  doc: MarkdownDocument
  query: string
  options: SearchOptions
  generation: number
  deliver: (results: SearchResults) => void
}

/** Small chapters keep synchronous navigation. Long manuscripts send only
 * changed segments to a worker, created by the first active query. */
export class SearchClient {
  private worker: Worker | null = null
  private generation = 0
  private busy = false
  private latest: Job | null = null
  private sent = new Map<string, Segment>()
  private failed = false
  private fallback: ReturnType<typeof setTimeout> | undefined

  stop() {
    ++this.generation
    this.worker?.terminate()
    this.worker = null
    this.sent.clear()
    this.latest = null
    this.busy = false
    clearTimeout(this.fallback)
  }

  search(doc: MarkdownDocument, query: string, options: SearchOptions, deliver: Job['deliver']): SearchResults | null {
    if (!query.trim()) {
      this.stop()
      return EMPTY_RESULTS
    }
    if (typeof Worker === 'undefined' || doc.segments.reduce((n, s) => n + s.raw.length, 0) < 120_000) {
      this.stop()
      return searchDocument(doc, query, options)
    }
    this.latest = { doc, query, options, generation: ++this.generation, deliver }
    this.pump()
    return null
  }

  private pump() {
    if (this.busy || !this.latest) return
    const job = this.latest
    if (this.failed) {
      clearTimeout(this.fallback)
      this.fallback = setTimeout(() => {
        if (job.generation === this.generation) job.deliver(searchDocument(job.doc, job.query, job.options))
      }, 0)
      return
    }
    try {
      if (!this.worker) {
        this.worker = new Worker(new URL('./searchWorker.ts', import.meta.url), { type: 'module' })
        this.worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
          this.busy = false
          if (data.generation === this.generation && this.latest) this.latest.deliver(data.results)
          else this.pump()
        }
        this.worker.onerror = this.fail
        this.worker.onmessageerror = this.fail
      }
      const next = new Map(job.doc.segments.map((s) => [s.id, s]))
      const changed = job.doc.segments.filter((s) => this.sent.get(s.id) !== s).map((s) => ({ ...s, savedRaw: null, origin: null }))
      this.worker.postMessage({
        generation: job.generation,
        query: job.query,
        options: job.options,
        meta: job.doc.meta,
        order: [...next.keys()],
        changed,
      } satisfies WorkerQuery)
      this.sent = next
      this.busy = true
    } catch {
      this.fail()
    }
  }

  private fail = () => {
    this.worker?.terminate()
    this.worker = null
    this.sent.clear()
    this.busy = false
    this.failed = true
    this.pump()
  }
}
