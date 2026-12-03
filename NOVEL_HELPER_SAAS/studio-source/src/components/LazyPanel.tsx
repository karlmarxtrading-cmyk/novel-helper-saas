import { Component, useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { useLocale } from '../i18n'

class Boundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? this.props.fallback : this.props.children }
}

/** Publish the resolved module immediately, also when the service worker already has it. */
export function lazyPanel<P extends object>(load: () => Promise<{ default: ComponentType<P> }>) {
  let cached: ComponentType<P> | null = null
  let pending: Promise<void> | null = null
  return function LazyPanel(props: P) {
    const id = useLocale() === 'id'
    const [attempt, retry] = useState(0)
    const [state, setState] = useState<'loading' | 'ready' | 'error'>(cached ? 'ready' : 'loading')
    useEffect(() => {
      if (cached) { setState('ready'); return }
      let mounted = true
      pending ??= load().then(module => { cached = module.default }).finally(() => { pending = null })
      pending.then(() => { if (mounted) setState('ready') }, () => { if (mounted) setState('error') })
      return () => { mounted = false }
    }, [attempt])
    const fallback = <button className="btn" onClick={() => {setState('loading'); retry(n => n + 1)}}>
      {id ? 'Panel gagal dimuat. Coba lagi' : 'Panel unavailable. Retry'}
    </button>
    if (state === 'error') return fallback
    const View = cached
    if (!View) return <p role="status">{id ? 'Memuat…' : 'Loading…'}</p>
    return <Boundary key={attempt} fallback={fallback}><View {...props} /></Boundary>
  }
}
