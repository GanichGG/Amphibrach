// Point editing of a path on the canvas, like Figma's vector edit mode.
// Drag a point to move it, double-click a segment to add one, Delete removes the selected point; Esc or Enter finishes.
import { useEffect, useRef, useState } from 'react'
import type { SceneNode } from './model'
import type { View } from './Canvas'
import { fitPoints } from './shapes'

interface Props {
  node: SceneNode
  /** The parent's top-left corner in the world */
  origin: { x: number; y: number }
  view: View
  onChange: (change: Partial<SceneNode>, gesture?: string) => void
  onExit: () => void
}

export function PointsTool({ node, origin, view, onChange, onExit }: Props) {
  const z = view.zoom
  const [active, setActive] = useState<number | null>(null)
  // Points in the parent's space
  const pts = node.points.map(([px, py]) => [node.x + px * node.w, node.y + py * node.h] as [number, number])
  const scr = (p: [number, number]) => [(origin.x + p[0]) * z + view.x, (origin.y + p[1]) * z + view.y] as [number, number]
  const world = (cx: number, cy: number, el: Element) => {
    const r = el.closest('.canvas-overlay')!.getBoundingClientRect()
    return [(cx - r.left - view.x) / z - origin.x, (cy - r.top - view.y) / z - origin.y] as [number, number]
  }

  const live = useRef({ node, active, onChange, onExit })
  live.current = { node, active, onChange, onExit }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const { node: n, active: a } = live.current
      if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); live.current.onExit(); return }
      if ((e.key === 'Delete' || e.key === 'Backspace') && a !== null) {
        e.preventDefault(); e.stopImmediatePropagation()
        if (n.points.length <= (n.closed ? 3 : 2)) return
        const abs = n.points.map(([px, py]) => [n.x + px * n.w, n.y + py * n.h] as [number, number]).filter((_, i) => i !== a)
        live.current.onChange(fitPoints(abs))
        setActive(null)
      }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [])

  const drag = (i: number) => (e: React.PointerEvent) => {
    if (e.button !== 0) return
    e.stopPropagation()
    setActive(i)
    const el = e.currentTarget
    const start = pts.map((p) => [...p] as [number, number])
    const s0 = world(e.clientX, e.clientY, el)
    const gesture = `g:points:${node.id}:${Date.now()}`
    const move = (ev: PointerEvent) => {
      const p = world(ev.clientX, ev.clientY, el)
      const next = start.map((q) => [...q] as [number, number])
      let nx = start[i][0] + p[0] - s0[0], ny = start[i][1] + p[1] - s0[1]
      // Shift keeps the point on a straight line from where it started
      if (ev.shiftKey) { if (Math.abs(nx - start[i][0]) > Math.abs(ny - start[i][1])) ny = start[i][1]; else nx = start[i][0] }
      next[i] = [nx, ny]
      onChange(fitPoints(next), gesture)
    }
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const segs = pts.map((p, i) => [p, pts[(i + 1) % pts.length]] as const).slice(0, node.closed ? pts.length : pts.length - 1)
  /** Double-click on a segment puts a new point there */
  const add = (i: number) => (e: React.MouseEvent) => {
    e.stopPropagation()
    const p = world(e.clientX, e.clientY, e.currentTarget)
    const next = [...pts]
    next.splice(i + 1, 0, p)
    onChange(fitPoints(next))
    setActive(i + 1)
  }

  return (
    <div className="points-layer" onPointerDown={(e) => { if (e.button === 0 && e.target === e.currentTarget) { e.stopPropagation(); onExit() } }}>
      <svg className="points-svg">
        {segs.map(([a, b], i) => {
          const [x1, y1] = scr(a), [x2, y2] = scr(b)
          return (
            <g key={i}>
              <line x1={x1} y1={y1} x2={x2} y2={y2} className="points-seg" />
              <line x1={x1} y1={y1} x2={x2} y2={y2} className="points-hit" onDoubleClick={add(i)} onPointerDown={(e) => e.stopPropagation()} />
            </g>
          )
        })}
        {pts.map((p, i) => {
          const [x, y] = scr(p)
          return <circle key={i} cx={x} cy={y} r={4.5} className={`points-dot${active === i ? ' on' : ''}`} onPointerDown={drag(i)} />
        })}
      </svg>
    </div>
  )
}
