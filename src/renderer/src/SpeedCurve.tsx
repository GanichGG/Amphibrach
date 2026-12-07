// Speed ramp of a clip, edited the way CapCut's speed curve is: points along the source, dragged up for faster and down for slower
import { useRef, useState } from 'react'
import { SPEED_MAX, SPEED_MIN, speedAt } from './model'

const W = 232, H = 112, PAD_X = 8, PAD_Y = 10
const L0 = Math.log(SPEED_MIN), L1 = Math.log(SPEED_MAX)
const sx = (p: number) => PAD_X + p * (W - PAD_X * 2)
/** Speed on a log scale, so 0.5× sits as far below 1× as 2× sits above */
const sy = (v: number) => H - PAD_Y - ((Math.log(v) - L0) / (L1 - L0)) * (H - PAD_Y * 2)
const fromY = (y: number) => Math.exp(L0 + ((H - PAD_Y - y) / (H - PAD_Y * 2)) * (L1 - L0))
const r2 = (v: number) => Math.round(v * 100) / 100
const fmt = (v: number) => `${v >= 10 ? Math.round(v) : v.toFixed(1).replace(/\.0$/, '')}×`

interface Props {
  points: [number, number][]
  /** Where the playhead is along the source, 0..1, or null outside the clip */
  at: number | null
  /** `gesture` groups a drag into one undo step */
  onChange: (points: [number, number][], gesture?: string) => void
}

export function SpeedCurve({ points, at, onChange }: Props) {
  const svg = useRef<SVGSVGElement>(null)
  const [active, setActive] = useState<number | null>(null)

  const local = (e: { clientX: number; clientY: number }) => {
    const r = svg.current!.getBoundingClientRect()
    return { p: Math.min(1, Math.max(0, (e.clientX - r.left - PAD_X) / (W - PAD_X * 2))), v: Math.min(SPEED_MAX, Math.max(SPEED_MIN, fromY(e.clientY - r.top))) }
  }

  const drag = (i: number) => (e: React.PointerEvent) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const gesture = `g:speed:${Date.now()}`
    const start = points.map((q) => [...q] as [number, number])
    setActive(i)
    const move = (ev: PointerEvent) => {
      const { p, v } = local(ev)
      const next = start.map((q) => [...q] as [number, number])
      // The first and last points stay at the clip's ends; the rest keep their order
      const lo = i === 0 ? 0 : start[i - 1][0] + 0.02, hi = i === start.length - 1 ? 1 : start[i + 1][0] - 0.02
      next[i] = [i === 0 ? 0 : i === start.length - 1 ? 1 : r2(Math.min(hi, Math.max(lo, p)) * 100) / 100, ev.shiftKey ? 1 : r2(v)]
      onChange(next, gesture)
    }
    const up = () => { setActive(null); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  /** Double-click on the line adds a point there */
  const add = (e: React.MouseEvent) => {
    const { p } = local(e)
    if (points.some(([q]) => Math.abs(q - p) < 0.03)) return
    const v = r2(speedAt(points, p))
    onChange([...points, [r2(p * 100) / 100, v] as [number, number]].sort((a, b) => a[0] - b[0]))
  }
  const remove = (i: number) => (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (i === 0 || i === points.length - 1) return
    onChange(points.filter((_, j) => j !== i))
  }

  const steps = 64
  const line = Array.from({ length: steps + 1 }, (_, k) => {
    const p = k / steps
    return `${k ? 'L' : 'M'}${sx(p).toFixed(1)},${sy(speedAt(points, p)).toFixed(1)}`
  }).join(' ')
  const shown = active !== null ? points[active] : null

  return (
    <div className="speed-curve">
      <svg ref={svg} className="curve-graph" width={W} height={H} onDoubleClick={add} aria-label="Speed curve">
        <rect x={sx(0)} y={PAD_Y} width={sx(1) - sx(0)} height={H - PAD_Y * 2} className="curve-box" />
        {[0.5, 2, 5].map((v) => <line key={v} x1={sx(0)} x2={sx(1)} y1={sy(v)} y2={sy(v)} className="speed-grid" />)}
        <line x1={sx(0)} x2={sx(1)} y1={sy(1)} y2={sy(1)} className="curve-diag" />
        <text x={sx(0) + 4} y={sy(1) - 4} className="speed-label">1×</text>
        <text x={sx(0) + 4} y={PAD_Y + 10} className="speed-label">{fmt(SPEED_MAX)}</text>
        <text x={sx(0) + 4} y={H - PAD_Y - 4} className="speed-label">{fmt(SPEED_MIN)}</text>
        {at !== null && <line x1={sx(at)} x2={sx(at)} y1={PAD_Y} y2={H - PAD_Y} className="speed-playhead" />}
        <path d={line} className="curve-line" />
        {points.map(([p, v], i) => (
          <circle key={i} cx={sx(p)} cy={sy(v)} r={5} className="curve-handle" onPointerDown={drag(i)} onDoubleClick={remove(i)} onContextMenu={remove(i)}>
            <title>{`${fmt(v)}${i > 0 && i < points.length - 1 ? ' · double-click to remove' : ''}`}</title>
          </circle>
        ))}
      </svg>
      <div className="curve-values meta">{shown ? fmt(shown[1]) : 'Double-click the line to add a point · Shift snaps to 1×'}</div>
    </div>
  )
}
