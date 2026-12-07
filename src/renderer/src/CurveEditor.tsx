// Motion curve between two keyframes, edited like Figma's custom bezier easing: drag the two handles, or pick a named curve
import { useRef } from 'react'
import { EASES, easeBezier, easeName, type Bezier, type Ease } from './model'

const W = 208, H = 168, PAD = 16
/** The curve may overshoot (back easings): the graph shows values from -0.4 to 1.4 */
const LO = -0.4, HI = 1.4
const sx = (x: number) => PAD + x * (W - PAD * 2)
const sy = (y: number) => H - PAD - ((y - LO) / (HI - LO)) * (H - PAD * 2)
const r2 = (v: number) => Math.round(v * 100) / 100

interface Props {
  ease: Ease | undefined
  /** `gesture` groups a handle drag into one undo step */
  onChange: (ease: Ease, gesture?: string) => void
  /** Keys after this one: without one the curve has nothing to shape */
  hasNext: boolean
}

export function CurveEditor({ ease, onChange, hasNext }: Props) {
  const svg = useRef<SVGSVGElement>(null)
  const b = easeBezier(ease)
  const name = easeName(ease)

  const drag = (handle: 0 | 1) => (e: React.PointerEvent) => {
    if (e.button !== 0 || !b) return
    e.preventDefault()
    e.stopPropagation()
    const gesture = `g:curve:${Date.now()}`
    const start: Bezier = [...b]
    const move = (ev: PointerEvent) => {
      const r = svg.current!.getBoundingClientRect()
      const x = Math.min(1, Math.max(0, (ev.clientX - r.left - PAD) / (W - PAD * 2)))
      const y = Math.min(HI, Math.max(LO, LO + ((H - PAD - (ev.clientY - r.top)) / (H - PAD * 2)) * (HI - LO)))
      const next: Bezier = [...start]
      next[handle * 2] = r2(x)
      next[handle * 2 + 1] = r2(y)
      onChange(next, gesture)
    }
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const path = b
    ? `M${sx(0)},${sy(0)} C${sx(b[0])},${sy(b[1])} ${sx(b[2])},${sy(b[3])} ${sx(1)},${sy(1)}`
    : `M${sx(0)},${sy(0)} H${sx(1)} V${sy(1)}`

  return (
    <>
      <div className="menu-label curve-title">Motion curve</div>
      <svg ref={svg} className="curve-graph" width={W} height={H} aria-label="Motion curve">
        <rect x={sx(0)} y={sy(1)} width={sx(1) - sx(0)} height={sy(0) - sy(1)} className="curve-box" />
        <line x1={sx(0)} y1={sy(0)} x2={sx(1)} y2={sy(1)} className="curve-diag" />
        {b && <>
          <line x1={sx(0)} y1={sy(0)} x2={sx(b[0])} y2={sy(b[1])} className="curve-arm" />
          <line x1={sx(1)} y1={sy(1)} x2={sx(b[2])} y2={sy(b[3])} className="curve-arm" />
        </>}
        <path d={path} className="curve-line" />
        {b && <>
          <circle cx={sx(b[0])} cy={sy(b[1])} r={5} className="curve-handle" onPointerDown={drag(0)} />
          <circle cx={sx(b[2])} cy={sy(b[3])} r={5} className="curve-handle" onPointerDown={drag(1)} />
        </>}
      </svg>
      <div className="curve-values meta">{b ? b.map((v) => v.toFixed(2)).join(', ') : 'Holds until the next key'}</div>
      {!hasNext && <div className="curve-values meta">Add a key after this one to see the curve</div>}
      <div className="menu-sep" />
      {EASES.map((x) => (
        <button key={x.id} className="menu-item" onClick={() => onChange(x.ease)}>
          <span className="check">{name === x.id ? '✓' : ''}</span>{x.label}
        </button>
      ))}
      <button className="menu-item" disabled={name === 'custom'} onClick={() => onChange(b ? [...b] : [0.42, 0, 0.58, 1])}>
        <span className="check">{name === 'custom' ? '✓' : ''}</span>Custom
      </button>
    </>
  )
}
