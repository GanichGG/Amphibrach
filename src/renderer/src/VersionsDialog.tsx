// Autosaved versions of projects: a copy every minute while you work; pick one to open it
import { useEffect, useState } from 'react'
import { projectApi } from './media'

interface Item { file: string; name: string; time: number; size: number }

interface Props {
  onOpen: (data: string) => void
  onClose: () => void
}

const when = (t: number): string => {
  const d = new Date(t)
  const today = new Date().toDateString() === d.toDateString()
  return today ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

export function VersionsDialog({ onOpen, onClose }: Props) {
  const [items, setItems] = useState<Item[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [picked, setPicked] = useState<string | null>(null)

  useEffect(() => {
    void projectApi()?.versions?.().then((r) => { if (r.ok) setItems(r.items); else setError(r.error ?? 'Could not read versions') })
  }, [])
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose() } }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [onClose])

  const open = async () => {
    if (!picked) return
    const r = await projectApi()?.readVersion?.(picked)
    if (r?.ok) onOpen(r.data)
    else setError(r?.error ?? 'Could not open this version')
  }

  return (
    <div className="modal-scrim" data-ui onPointerDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal versions-dialog" role="dialog" aria-label="Versions">
        <b>Autosaved versions</b>
        <span className="meta">A copy of the project is kept every minute while you edit. Opening one replaces the open project; the current one stays in this list.</span>
        <div className="versions-list">
          {items === null && !error && <span className="meta">Loading…</span>}
          {items?.length === 0 && <span className="meta">No versions yet</span>}
          {items?.map((it) => (
            <button key={it.file} className={`versions-row${picked === it.file ? ' on' : ''}`} onClick={() => setPicked(it.file)} onDoubleClick={() => { setPicked(it.file); void open() }}>
              <span className="grow">{it.name}</span>
              <span className="meta">{when(it.time)} · {Math.max(1, Math.round(it.size / 1024))} KB</span>
            </button>
          ))}
        </div>
        {error && <span className="meta versions-error">{error}</span>}
        <div className="export-actions">
          <span className="grow" />
          <button className="button-secondary" onClick={onClose}>Cancel</button>
          <button className="button-primary" disabled={!picked} onClick={() => void open()}>Open version</button>
        </div>
      </div>
    </div>
  )
}
