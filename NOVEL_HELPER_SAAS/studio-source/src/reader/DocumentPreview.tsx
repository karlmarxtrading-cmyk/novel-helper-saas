import { useLocale } from '../i18n'
import type { Root } from 'hast'
import { memo, startTransition, useEffect, useRef, useState } from 'react'
import Markdown, { type Components } from 'react-markdown'

/** Feed a sanitized group back through the reader's usual URL transform,
 * skipHtml and component mapping without parsing the chapter a second time. */
export const PreparedBlocks = memo(function PreparedBlocks({ group, components }: { group: Root; components: Components }) {
  return <Markdown skipHtml components={components} rehypePlugins={[() => () => group]} />
})

interface Result {
  generation: number
  groups: Root[]
}

/** Only mounted for large chapters with document-scoped definitions. */
export function DocumentPreview({
  text,
  startLine,
  components,
  onComplete,
  fallback,
}: {
  text: string
  startLine: number
  components: Components
  onComplete?: () => void
  fallback: React.ReactNode
}) {
  const locale = useLocale()
  const [result, setResult] = useState<(Result & { text: string }) | null>(null)
  const [all, setAll] = useState(-1)
  const [failed, setFailed] = useState(false)
  const generation = useRef(0)
  const worker = useRef<Worker | null>(null)
  const pending = useRef<{ generation: number; text: string } | null>(null)
  const busy = useRef(false)
  const sentText = useRef('')

  useEffect(() => {
    const run = () => {
      const job = pending.current
      if (!job || busy.current || !worker.current) return
      pending.current = null
      busy.current = true
      sentText.current = job.text
      worker.current.postMessage(job)
    }
    try {
      worker.current = new Worker(new URL('./previewWorker.ts', import.meta.url), { type: 'module' })
      worker.current.onmessage = ({ data }: MessageEvent<Result>) => {
        busy.current = false
        if (data.generation === generation.current) setResult({ ...data, text: sentText.current })
        try {
          run()
        } catch {
          setFailed(true)
        }
      }
      worker.current.onerror = worker.current.onmessageerror = () => setFailed(true)
    } catch {
      setFailed(true)
    }
    return () => {
      worker.current?.terminate()
      worker.current = null
      busy.current = false
      pending.current = null
    }
  }, [])

  useEffect(() => {
    const job = { generation: ++generation.current, text, locale }
    if (!worker.current || failed) return
    if (busy.current) {
      pending.current = job
      return
    }
    busy.current = true
    sentText.current = job.text
    try {
      worker.current.postMessage(job)
    } catch {
      setFailed(true)
    }
  }, [text, failed, locale])

  useEffect(() => {
    if (failed) {
      worker.current?.terminate()
      worker.current = null
    }
  }, [failed])
  // Paint the first group before mounting the rest as interruptible React work.
  useEffect(() => {
    if (result) startTransition(() => setAll(result.generation))
  }, [result])
  const complete = !!result && result.generation === all && result.text === text
  useEffect(() => {
    if (failed || complete) onComplete?.()
  }, [failed, complete, onComplete])
  if (failed) return fallback
  return (
    <div className="md-chunk" data-start={startLine} aria-busy={!complete}>
      {result &&
        (all === result.generation ? result.groups : result.groups.slice(0, 1)).map((group, i) => (
          <PreparedBlocks key={i} group={group} components={components} />
        ))}
    </div>
  )
}
