// Smooth canvas zoom: the view glides to its target instead of jumping, so the eye can follow where it went.
// Wheel zoom eases toward a target zoom around a fixed screen point; fit and zoom commands tween the whole view.
import type { View } from './Canvas'

export const MIN_ZOOM = 0.02
export const MAX_ZOOM = 8
const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z))

type Mode =
  | { kind: 'zoom'; zoom: number; ax: number; ay: number }
  | { kind: 'tween'; from: View; to: View; cx: number; cy: number; t0: number; ms: number }

export interface SmoothView {
  /** Zoom by a factor around a screen point; quick repeats add up */
  zoomAt: (factor: number, ax: number, ay: number) => void
  /** Zoom to a level around a screen point */
  zoomTo: (zoom: number, ax: number, ay: number) => void
  /** Glide the whole view to another one; (cx, cy) is the screen point the move is measured around */
  to: (view: View, cx: number, cy: number, ms?: number) => void
  /** Stop gliding where the view is now (a pan or a jump takes over) */
  stop: () => void
}

export function createSmoothView(get: () => View, set: (v: View) => void): SmoothView {
  let raf = 0
  let mode: Mode | null = null
  /** The view this animation last set: React may not have rendered it yet */
  let cur: View | null = null

  const stop = () => { if (raf) cancelAnimationFrame(raf); raf = 0; mode = null; cur = null }

  const frame = (now: number) => {
    raf = 0
    const m = mode
    if (!m) return
    const v = cur ?? get()
    let next: View
    let done = false
    if (m.kind === 'zoom') {
      const gap = Math.log(m.zoom / v.zoom)
      // Ease in log space: zooming in and out take the same time
      const zoom = Math.abs(gap) < 0.003 ? m.zoom : v.zoom * Math.exp(gap * 0.3)
      const k = zoom / v.zoom
      next = { zoom, x: m.ax - (m.ax - v.x) * k, y: m.ay - (m.ay - v.y) * k }
      done = zoom === m.zoom
    } else {
      const p = Math.min(1, (now - m.t0) / m.ms)
      const s = 1 - Math.pow(1 - p, 3)
      const zoom = Math.exp(Math.log(m.from.zoom) + (Math.log(m.to.zoom) - Math.log(m.from.zoom)) * s)
      // The world point under (cx, cy) slides from where it was to where it will be
      const w0x = (m.cx - m.from.x) / m.from.zoom, w0y = (m.cy - m.from.y) / m.from.zoom
      const w1x = (m.cx - m.to.x) / m.to.zoom, w1y = (m.cy - m.to.y) / m.to.zoom
      const wx = w0x + (w1x - w0x) * s, wy = w0y + (w1y - w0y) * s
      next = p >= 1 ? m.to : { zoom, x: m.cx - wx * zoom, y: m.cy - wy * zoom }
      done = p >= 1
    }
    cur = next
    set(next)
    if (done) { mode = null; cur = null } else raf = requestAnimationFrame(frame)
  }
  const run = () => { if (!raf) raf = requestAnimationFrame(frame) }

  return {
    zoomAt(factor, ax, ay) {
      const base = mode?.kind === 'zoom' ? mode.zoom : (cur ?? get()).zoom
      if (mode?.kind === 'tween') { cur = cur ?? get(); mode = null }
      mode = { kind: 'zoom', zoom: clampZoom(base * factor), ax, ay }
      run()
    },
    zoomTo(zoom, ax, ay) {
      if (mode?.kind === 'tween') mode = null
      mode = { kind: 'zoom', zoom: clampZoom(zoom), ax, ay }
      run()
    },
    to(view, cx, cy, ms = 280) {
      const from = cur ?? get()
      mode = { kind: 'tween', from, to: view, cx, cy, t0: performance.now(), ms }
      run()
    },
    stop
  }
}
