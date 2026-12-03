import { useEffect, useState } from 'react'
import { useLocale } from '../i18n'
import { workspace } from '../workspace/store'

function ready(value: boolean) {
  document.documentElement.dataset.offlineReady = String(value)
  window.dispatchEvent(new Event('novel-offline-state'))
}
export function OfflineIndicator() {
  const id = useLocale() === 'id'
  const [installed, setInstalled] = useState(document.documentElement.dataset.offlineReady === 'true')
  useEffect(() => {
    const sync = () => setInstalled(document.documentElement.dataset.offlineReady === 'true')
    window.addEventListener('novel-offline-state', sync)
    sync()
    return () => window.removeEventListener('novel-offline-state', sync)
  }, [])
  return <p role="status">{installed ? (id ? 'Semua fitur siap digunakan offline.' : 'All features are ready offline.') : (id ? 'Kesiapan offline penuh belum terverifikasi.' : 'Full offline availability has not been verified yet.')}</p>
}
export function OfflineStatus() {
  const id = useLocale() === 'id'
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null)
  const [notice, setNotice] = useState<'busy' | 'storage' | null>(null)
  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator) || !window.isSecureContext) return
    let mounted = true
    const register = async () => {
      try {
        const reg = await navigator.serviceWorker.register('./sw.js', {scope:'./', updateViaCache:'none'})
        const update = () => { if (mounted && reg.waiting && reg.active) setWaiting(reg.waiting) }
        update()
        const watch = () => reg.installing?.addEventListener('statechange', update)
        reg.addEventListener('updatefound', watch)
        watch()
        const active = (await navigator.serviceWorker.ready).active
        if (mounted && active) {
          const channel = new MessageChannel()
          const timeout = window.setTimeout(() => channel.port1.close(), 4000)
          channel.port1.onmessage = e => {
            clearTimeout(timeout)
            channel.port1.close()
            if (mounted) ready(e.data?.ready === true && String(e.data.version).startsWith(__APP_VERSION__ + '-'))
          }
          active.postMessage('CHECK_OFFLINE_MANIFEST', [channel.port2])
        }
      } catch { if (mounted) ready(false) }
    }
    if (document.readyState === 'complete') void register()
    else window.addEventListener('load', register, {once:true})
    return () => { mounted = false; window.removeEventListener('load', register) }
  }, [])
  if (!waiting) return null
  async function apply(worker: ServiceWorker) {
    const safe = async () => (await workspace.flushLocal()) && !workspace.getState().local.pending && !workspace.wouldLoseWorkOnExit()
    if (!await safe()) { setNotice('storage'); return }
    const channel = new MessageChannel()
    channel.port1.onmessage = async e => {
      channel.port1.close()
      if (!e.data) { setNotice('busy'); return }
      // Only this explicit gesture can reload. Check again if edits arrived during activation.
      const finish = async () => {
        if (worker.state !== 'activated') return
        worker.removeEventListener('statechange', finish)
        if (await safe()) window.location.reload()
        else setNotice('storage')
      }
      worker.addEventListener('statechange', finish)
      await finish()
    }
    worker.postMessage('ACTIVATE_WHEN_ALONE', [channel.port2])
  }
  return <aside className="update-notice" role="status">
    <span>{notice === 'busy' ? (id ? 'Tutup tab Novel Helper lain untuk memperbarui.' : 'Close other Novel Helper tabs to update.') : notice === 'storage' ? (id ? 'Cadangkan proyek sebelum memuat ulang.' : 'Back up your project before reloading.') : (id ? 'Pembaruan tersedia.' : 'An update is available.')}</span>
    <button className="link-btn" onClick={() => void apply(waiting)}>{id ? 'Simpan dan muat ulang' : 'Save and reload'}</button>
    <button className="link-btn" onClick={() => setWaiting(null)}>{id ? 'Nanti' : 'Later'}</button>
  </aside>
}
