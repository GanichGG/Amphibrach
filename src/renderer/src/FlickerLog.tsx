// Flicker logger: watches the page for what makes the picture blink and keeps a log to copy.
// It catches layers that unmount and mount again (a blank frame), layers hidden and shown again within a moment,
// video and pictures that load their source again, and frames that took too long to draw.
import { useEffect, useState } from 'react'

export interface FlickerEvent { t: number; kind: 'remount' | 'blink' | 'reload' | 'stall'; what: string; ms?: number }

const KEY = 'amphibrach.flickerLog'
export const flickerLogOn = (): boolean => localStorage.getItem(KEY) === '1'
export const setFlickerLogOn = (on: boolean): void => { if (on) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY) }

/** A short name for an element: its layer id, the clip, or its classes */
const describe = (el: Element): string => {
  const h = el as HTMLElement
  const id = h.dataset?.id ?? h.closest?.('[data-id]')?.getAttribute('data-id')
  const cls = typeof h.className === 'string' ? h.className.split(/\s+/).filter(Boolean).slice(0, 3).join('.') : ''
  return `${h.tagName.toLowerCase()}${cls ? `.${cls}` : ''}${id ? ` [${id}]` : ''}`
}
const hidden = (el: HTMLElement) => el.style.visibility === 'hidden' || el.style.display === 'none' || el.style.opacity === '0'

function startLogger(push: (e: FlickerEvent) => void): () => void {
  const t0 = performance.now()
  const now = () => Math.round(performance.now() - t0)
  const removedAt = new Map<string, number>()
  const hiddenAt = new WeakMap<Element, number>()

  const keyOf = (el: Element): string | null => {
    const h = el as HTMLElement
    if (h.dataset?.id) return `id:${h.dataset.id}:${h.tagName}`
    if (h.tagName === 'VIDEO' || h.tagName === 'IMG' || h.tagName === 'CANVAS') {
      const owner = h.closest('[data-id]')?.getAttribute('data-id')
      return owner ? `${h.tagName}:${owner}` : null
    }
    return null
  }
  const each = (n: Node, fn: (el: Element) => void) => {
    if (!(n instanceof Element)) return
    fn(n)
    n.querySelectorAll('[data-id], video, img, canvas').forEach(fn)
  }

  const mo = new MutationObserver((list) => {
    const t = performance.now()
    for (const m of list) {
      if (m.type === 'childList') {
        m.removedNodes.forEach((n) => each(n, (el) => { const k = keyOf(el); if (k) removedAt.set(k, t) }))
        m.addedNodes.forEach((n) => each(n, (el) => {
          const k = keyOf(el)
          const r = k ? removedAt.get(k) : undefined
          if (k && r !== undefined && t - r < 500) { push({ t: now(), kind: 'remount', what: describe(el), ms: Math.round(t - r) }); removedAt.delete(k) }
        }))
      } else if (m.type === 'attributes') {
        const el = m.target as HTMLElement
        if (m.attributeName === 'src' && (el.tagName === 'VIDEO' || el.tagName === 'IMG') && m.oldValue && m.oldValue !== el.getAttribute('src')) {
          push({ t: now(), kind: 'reload', what: `${describe(el)} ${String(m.oldValue).slice(-40)} → ${String(el.getAttribute('src')).slice(-40)}` })
        } else if (m.attributeName === 'style' && el.closest('.canvas, .timeline-dock')) {
          if (hidden(el)) { if (!hiddenAt.has(el)) hiddenAt.set(el, t) }
          else {
            const h = hiddenAt.get(el)
            if (h !== undefined) { hiddenAt.delete(el); if (t - h < 250) push({ t: now(), kind: 'blink', what: describe(el), ms: Math.round(t - h) }) }
          }
        }
      }
    }
  })
  mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeOldValue: true, attributeFilter: ['src', 'style'] })

  // A frame that took long to draw shows as a stutter or a blank
  let raf = 0, last = performance.now()
  const tick = (t: number) => {
    const gap = t - last
    last = t
    if (gap > 70 && document.visibilityState === 'visible') push({ t: now(), kind: 'stall', what: 'frame drawn late', ms: Math.round(gap) })
    raf = requestAnimationFrame(tick)
  }
  raf = requestAnimationFrame(tick)

  // Video that runs out of data shows its last frame or black
  const onWaiting = (e: Event) => { if (e.target instanceof HTMLVideoElement) push({ t: now(), kind: 'reload', what: `${describe(e.target)} waiting for data` }) }
  document.addEventListener('waiting', onWaiting, true)

  return () => { mo.disconnect(); cancelAnimationFrame(raf); document.removeEventListener('waiting', onWaiting, true) }
}

/** The logger's panel: counts by kind, the latest events, Copy and Clear */
export function FlickerPanel({ onClose }: { onClose: () => void }) {
  const [events, setEvents] = useState<FlickerEvent[]>([])
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    const buf: FlickerEvent[] = []
    let pending = false
    const stop = startLogger((e) => {
      buf.push(e)
      if (buf.length > 1000) buf.splice(0, buf.length - 1000)
      console.warn(`[flicker] ${e.kind} ${e.what}${e.ms !== undefined ? ` ${e.ms} ms` : ''} at ${e.t} ms`)
      // One render per frame at most: the logger must not cause what it looks for
      if (!pending) { pending = true; setTimeout(() => { pending = false; setEvents([...buf]) }, 250) }
    })
    return stop
  }, [])
  const count = (k: FlickerEvent['kind']) => events.filter((e) => e.kind === k).length
  const copy = () => {
    const text = events.map((e) => `${e.t}\t${e.kind}\t${e.ms ?? ''}\t${e.what}`).join('\n')
    void navigator.clipboard.writeText(`amphibrach flicker log, ${events.length} events\nms\tkind\tduration\twhat\n${text}`).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) })
  }
  return (
    <div className="flicker-panel" data-ui onPointerDown={(e) => e.stopPropagation()}>
      <div className="flicker-head">
        <b>Flicker log</b>
        <span className="grow" />
        <button className="link" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
        <button className="link" onClick={() => setEvents([])}>Clear</button>
        <button className="link" onClick={onClose}>Close</button>
      </div>
      <div className="flicker-counts meta">
        <span>Remounts {count('remount')}</span><span>Blinks {count('blink')}</span><span>Reloads {count('reload')}</span><span>Stalls {count('stall')}</span>
      </div>
      <div className="flicker-list">
        {events.slice(-8).reverse().map((e, i) => (
          <div key={`${e.t}-${i}`} className="flicker-row"><span className="meta">{(e.t / 1000).toFixed(1)}s</span><span>{e.kind}</span><span className="grow flicker-what">{e.what}{e.ms !== undefined ? ` · ${e.ms} ms` : ''}</span></div>
        ))}
        {events.length === 0 && <span className="meta">Nothing yet. Work as usual; blinks show up here</span>}
      </div>
    </div>
  )
}
