// Progress of an MP4 export: frames done, time left, Cancel; then Show in folder or the error
import { useEffect } from 'react'
import { Check, FilmIcon, Folder, X } from './icons'
import type { ExportProgress } from './exportVideo'

interface Props {
  job: { name: string; progress: ExportProgress | null; path?: string; error?: string }
  onCancel: () => void
  onReveal: () => void
  onClose: () => void
}

const clock = (s: number): string => {
  const v = Math.max(0, Math.round(s))
  return v >= 60 ? `${Math.floor(v / 60)} min ${String(v % 60).padStart(2, '0')} s` : `${v} s`
}

export function ExportDialog({ job, onCancel, onReveal, onClose }: Props) {
  const done = !!job.path
  const failed = !!job.error
  const running = !done && !failed
  const p = job.progress
  const share = p ? p.frame / p.total : 0
  const elapsed = p ? (performance.now() - p.startedAt) / 1000 : 0
  const left = p && p.frame > 5 ? (elapsed / p.frame) * (p.total - p.frame) : null

  // Esc cancels while running and closes after
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopImmediatePropagation()
      if (running) onCancel()
      else onClose()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [running, onCancel, onClose])

  return (
    <div className="modal-scrim" data-ui>
      <div className="modal export-dialog" role="dialog" aria-label="Export video">
        <div className="export-head">
          <span className={`export-badge${done ? ' done' : failed ? ' failed' : ''}`}>
            {done ? <Check size={16} /> : failed ? <X size={16} /> : <FilmIcon size={16} />}
          </span>
          <div className="export-title">
            <b>{done ? 'Video exported' : failed ? 'Export failed' : `Exporting ${job.name}`}</b>
            <span className="meta">
              {done ? job.path : failed ? job.error : !p ? 'Preparing…' : `Frame ${p.frame} of ${p.total}${left !== null ? ` · about ${clock(left)} left` : ''}`}
            </span>
          </div>
        </div>
        {running && (
          <div className="export-bar" aria-label="Progress" aria-valuenow={Math.round(share * 100)} role="progressbar">
            <span style={{ width: `${share * 100}%` }} />
          </div>
        )}
        <div className="export-actions">
          {running && <span className="meta export-pct">{Math.round(share * 100)}%</span>}
          <span className="grow" />
          {running && <button className="button-secondary" onClick={onCancel}>Cancel</button>}
          {done && <button className="button-secondary" onClick={onReveal}><Folder size={16} /> Show in folder</button>}
          {!running && <button className="button-primary" onClick={onClose}>{done ? 'Done' : 'Close'}</button>}
        </div>
      </div>
    </div>
  )
}
