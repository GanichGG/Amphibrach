// Fill picker in Figma's shape: solid, linear and radial gradients, image. A saturation and brightness
// square, hue and opacity sliders, hex, eyedropper and the colors already used in the document.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Segmented } from './ui'
import { createPortal } from 'react-dom'
import { Minus, Pipette, Plus, RotateCw90, Swap, X, PaintSolid, PaintLinear, PaintRadial, PaintImage, type IconProps } from './icons'
import { colorAt, gradientCss, hexToRgba, paintKind, rawStops, type GradientStop, type ImageFit, type MediaFile, type Paint, type PaintKind } from './model'

// ---- color math ----
interface Hsv { h: number; s: number; v: number }
export function hexToHsv(hex: string): Hsv {
  const n = parseInt(hex.padEnd(6, '0').slice(0, 6), 16)
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min
  let h = 0
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return { h: (h * 60 + 360) % 360, s: max ? d / max : 0, v: max }
}
export function hsvToHex({ h, s, v }: Hsv): string {
  const f = (k: number) => { const x = (k + h / 60) % 6; return v - v * s * Math.max(0, Math.min(x, 4 - x, 1)) }
  return [f(5), f(3), f(1)].map((c) => Math.round(c * 255).toString(16).padStart(2, '0')).join('').toUpperCase()
}
const clean = (t: string): string | null => {
  const v = t.replace('#', '').trim()
  if (/^[0-9a-f]{3}$/i.test(v)) return v.split('').map((c) => c + c).join('').toUpperCase()
  if (/^[0-9a-f]{6}$/i.test(v)) return v.toUpperCase()
  return null
}
const clamp01 = (v: number) => Math.max(0, Math.min(1, v))

/** Drags on an element, reporting the pointer as 0..1 within it */
function useDrag(onMove: (x: number, y: number) => void, onEnd?: () => void) {
  return (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    const el = e.currentTarget
    const at = (ev: PointerEvent | React.PointerEvent) => {
      const r = el.getBoundingClientRect()
      onMove(clamp01((ev.clientX - r.left) / r.width), clamp01((ev.clientY - r.top) / r.height))
    }
    at(e)
    const move = (ev: PointerEvent) => at(ev)
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); onEnd?.() }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
}

/** A text field that keeps what is typed until Enter or leaving the field */
function Draft({ value, onCommit, className, lead, suffix, label }: { value: string; onCommit: (text: string) => void; className: string; lead?: string; suffix?: string; label: string }) {
  const [d, setD] = useState<string | null>(null)
  return (
    <label className={className}>
      {lead && <span className="lead">{lead}</span>}
      <input aria-label={label} value={d ?? value} onFocus={(e) => { setD(value); e.currentTarget.select() }} onChange={(e) => setD(e.target.value)}
        onBlur={() => { if (d !== null && d !== value) onCommit(d); setD(null) }}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
      {suffix && <span className="suffix">{suffix}</span>}
    </label>
  )
}

const CHECKER = 'repeating-conic-gradient(#555 0 25%, #333 0 50%) 0 0 / 8px 8px'

interface Props {
  paint: Paint
  kinds: PaintKind[]
  anchor: DOMRect
  files?: MediaFile[]
  /** Solid colors already used in the document */
  docColors?: string[]
  onChange: (p: Paint) => void
  onClose: () => void
  onImportImage?: (file: File) => Promise<string | null>
}

const KIND_INFO: Record<PaintKind, { label: string; Icon: React.ComponentType<IconProps> }> = {
  solid: { label: 'Solid', Icon: PaintSolid },
  linear: { label: 'Linear', Icon: PaintLinear },
  radial: { label: 'Radial', Icon: PaintRadial },
  image: { label: 'Image', Icon: PaintImage }
}

export function ColorPicker({ paint, kinds, anchor, files = [], docColors = [], onChange, onClose, onImportImage }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const [stopIdx, setStopIdx] = useState(0)
  const [hexDraft, setHexDraft] = useState<string | null>(null)
  const [opDraft, setOpDraft] = useState<string | null>(null)
  const hueRef = useRef(0)
  const fileInput = useRef<HTMLInputElement>(null)
  const kind = paintKind(paint)
  const gradient = kind === 'linear' || kind === 'radial'
  const stops = gradient ? rawStops(paint) : []
  const sel = Math.min(stopIdx, Math.max(0, stops.length - 1))

  // The color the square and sliders edit: the solid color, or the selected gradient stop
  const active = gradient ? stops[sel] : { color: paint.color, opacity: paint.opacity }
  const hsv = hexToHsv(active.color)
  if (hsv.s > 0 && hsv.v > 0) hueRef.current = hsv.h
  const hue = hsv.s > 0 && hsv.v > 0 ? hsv.h : hueRef.current

  const setActive = (color: string, opacity: number) => {
    if (gradient) {
      const next = stops.map((s, i) => (i === sel ? { ...s, color, opacity } : s))
      onChange({ ...paint, stops: next })
    } else onChange({ ...paint, color, opacity })
  }
  const setStops = (next: GradientStop[], select?: number) => {
    onChange({ ...paint, stops: next })
    if (select !== undefined) setStopIdx(select)
  }

  // Opens beside the panel, like Figma: to the left of the row, kept on screen
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const w = el.offsetWidth, h = el.offsetHeight
    let left = anchor.left - w - 16
    if (left < 8) left = Math.min(window.innerWidth - w - 8, anchor.right + 8)
    const top = Math.max(8, Math.min(window.innerHeight - h - 8, anchor.top - 48))
    setPos({ left, top })
  }, [anchor, kind])

  // Outside click and Esc close; Delete removes the selected gradient stop
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as Element
      if (box.current?.contains(t) || t.closest?.('[data-picker-anchor]')) return
      onClose()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose() }
      const typing = (e.target as Element)?.closest?.('input')
      if (!typing && gradient && (e.key === 'Delete' || e.key === 'Backspace') && stops.length > 2) {
        e.stopImmediatePropagation(); e.preventDefault()
        setStops(stops.filter((_, i) => i !== sel), Math.max(0, sel - 1))
      }
    }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('keydown', key, true)
    return () => { window.removeEventListener('pointerdown', down, true); window.removeEventListener('keydown', key, true) }
  })

  const switchKind = (k: PaintKind) => {
    if (k === kind) return
    if (k === 'solid') onChange({ ...paint, kind: 'solid' })
    else if (k === 'image') {
      const first = files.find((f) => f.kind === 'image' && !f.missing)
      onChange({ ...paint, kind: 'image', fileId: paint.fileId ?? first?.id ?? null, fit: paint.fit ?? 'fill' })
    } else onChange({ ...paint, kind: k, stops: rawStops(paint), angle: paint.angle ?? 180 })
    setStopIdx(0)
  }

  const svDrag = useDrag((x, y) => setActive(hsvToHex({ h: hue, s: x, v: 1 - y }), active.opacity))
  const hueDrag = useDrag((x) => { hueRef.current = x * 360; setActive(hsvToHex({ h: x * 360, s: hsv.s || (hsv.v ? 0 : 1), v: hsv.v || 1 }), active.opacity) })
  const alphaDrag = useDrag((x) => setActive(active.color, Math.round(x * 100)))

  // Gradient bar: click to add a stop, drag a stop to move it
  const bar = useRef<HTMLDivElement>(null)
  const dragStop = (index: number, list: GradientStop[]) => (e: React.PointerEvent) => {
    e.stopPropagation()
    e.preventDefault()
    setStopIdx(index)
    const move = (ev: PointerEvent) => {
      const r = bar.current!.getBoundingClientRect()
      const p = Math.round(clamp01((ev.clientX - r.left) / r.width) * 1000) / 1000
      onChange({ ...paint, stops: list.map((s, i) => (i === index ? { ...s, pos: p } : s)) })
    }
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  const addStop = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    const r = bar.current!.getBoundingClientRect()
    const p = Math.round(clamp01((e.clientX - r.left) / r.width) * 1000) / 1000
    const next = [...stops, { pos: p, ...colorAt(stops, p) }]
    onChange({ ...paint, stops: next })
    dragStop(next.length - 1, next)(e)
  }

  // A new stop in the middle of the widest gap, in the gradient's own color there
  const addStopInGap = () => {
    const sorted = [...stops].sort((a, b) => a.pos - b.pos)
    let at = 0.5, gap = -1
    for (let i = 0; i < sorted.length - 1; i++) {
      const g = sorted[i + 1].pos - sorted[i].pos
      if (g > gap) { gap = g; at = (sorted[i].pos + sorted[i + 1].pos) / 2 }
    }
    if (sorted[0].pos > gap) at = sorted[0].pos / 2
    const p = Math.round(at * 1000) / 1000
    setStops([...stops, { pos: p, ...colorAt(stops, p) }], stops.length)
  }

  const pickFromScreen = async () => {
    const Dropper = (window as unknown as { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper
    if (!Dropper) return
    try {
      const { sRGBHex } = await new Dropper().open()
      const hex = clean(sRGBHex)
      if (hex) setActive(hex, active.opacity)
    } catch { /* closed with Esc */ }
  }

  const images = files.filter((f) => f.kind === 'image')
  const swatch = (c: string, o = 100) => `linear-gradient(${hexToRgba(c, o)}, ${hexToRgba(c, o)}), ${CHECKER}`

  return createPortal(
    <div ref={box} className="picker" data-ui role="dialog" aria-label="Fill"
      style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: 0 }}
      onPointerDown={(e) => e.stopPropagation()} onContextMenu={(e) => e.preventDefault()}>
      <div className="picker-head">
        <div className="picker-kinds" role="tablist">
          {kinds.map((k) => {
            const { label, Icon } = KIND_INFO[k]
            return (
              <button key={k} role="tab" aria-selected={k === kind} className={`picker-kind${k === kind ? ' on' : ''}`} title={label} aria-label={label} onClick={() => switchKind(k)}>
                <Icon size={16} />
              </button>
            )
          })}
        </div>
        <span className="grow" />
        <button className="icon-btn" aria-label="Close" title="Close  Esc" onClick={onClose}><X size={16} /></button>
      </div>

      {gradient && (
        <div className="picker-gradient">
          <div className="picker-bar" ref={bar} onPointerDown={addStop} title="Click to add a stop"
            style={{ background: `${gradientCss({ ...paint, kind: 'linear', angle: 90, opacity: 100 })}, ${CHECKER}` }}>
            {stops.map((s, i) => (
              <span key={i} className={`picker-stop${i === sel ? ' on' : ''}`} style={{ left: `${s.pos * 100}%` }}
                onPointerDown={dragStop(i, stops)}>
                <span style={{ background: swatch(s.color, s.opacity) }} />
              </span>
            ))}
          </div>
          <div className="picker-row">
            <span className="meta">{kind === 'linear' ? 'Angle' : 'Radial'}</span>
            <span className="grow" />
            {kind === 'linear' && (
              <label className="field picker-angle" title="Angle">
                <input value={Math.round(paint.angle ?? 180)} onChange={(e) => { const v = Number(e.target.value); if (!Number.isNaN(v)) onChange({ ...paint, angle: ((v % 360) + 360) % 360 }) }} />
                <span className="suffix">°</span>
              </label>
            )}
            {kind === 'linear' && <button className="icon-btn" aria-label="Rotate 90°" title="Rotate 90°" onClick={() => onChange({ ...paint, angle: ((paint.angle ?? 180) + 90) % 360 })}><RotateCw90 size={16} /></button>}
            <button className="icon-btn" aria-label="Flip" title="Flip the gradient" onClick={() => setStops(stops.map((s) => ({ ...s, pos: 1 - s.pos })))}><Swap size={16} /></button>
          </div>
          <div className="picker-stops">
            <div className="picker-row">
              <span className="meta">Stops</span>
              <span className="grow" />
              <button className="icon-btn" aria-label="Add stop" title="Add stop" onClick={addStopInGap}><Plus size={16} /></button>
            </div>
            {stops.map((_, i) => i).sort((a, b) => stops[a].pos - stops[b].pos).map((i) => {
              const st = stops[i]
              const update = (change: Partial<GradientStop>) => setStops(stops.map((x, j) => (j === i ? { ...x, ...change } : x)), i)
              return (
                <div key={i} className={`picker-stop-row${i === sel ? ' on' : ''}`} onPointerDown={() => setStopIdx(i)}>
                  <Draft className="field stop-pos" label="Position" value={String(Math.round(st.pos * 100))} suffix="%"
                    onCommit={(t) => { const v = Number(t.replace('%', '')); if (!Number.isNaN(v)) update({ pos: clamp01(v / 100) }) }} />
                  <span className="stop-swatch" style={{ background: swatch(st.color, st.opacity) }} />
                  <Draft className="field stop-hex" label="Color" value={st.color} onCommit={(t) => { const v = clean(t); if (v) update({ color: v }) }} />
                  <Draft className="field stop-op" label="Opacity" value={String(st.opacity)} suffix="%"
                    onCommit={(t) => { const v = Number(t.replace('%', '')); if (!Number.isNaN(v)) update({ opacity: Math.max(0, Math.min(100, Math.round(v))) }) }} />
                  <button className="icon-btn" aria-label="Remove stop" title="Remove stop  Del" disabled={stops.length <= 2}
                    onClick={(e) => { e.stopPropagation(); setStops(stops.filter((_, j) => j !== i), Math.max(0, Math.min(sel, stops.length - 2))) }}><Minus size={16} /></button>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {kind === 'image' ? (
        <div className="picker-images">
          <div className="picker-grid">
            {images.map((f) => (
              <button key={f.id} className={`picker-tile${paint.fileId === f.id ? ' on' : ''}`} title={f.name} aria-label={f.name}
                onClick={() => onChange({ ...paint, fileId: f.id })}>
                {!f.missing && <img src={f.url} alt="" draggable={false} />}
              </button>
            ))}
            {onImportImage && (
              <button className="picker-tile add" title="Import image" aria-label="Import image" onClick={() => fileInput.current?.click()}>
                <Plus size={16} />
              </button>
            )}
          </div>
          {images.length === 0 && <div className="meta hint">No images in the project yet: import one</div>}
          <input ref={fileInput} type="file" accept="image/*" hidden onChange={async (e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f && onImportImage) { const id = await onImportImage(f); if (id) onChange({ ...paint, kind: 'image', fileId: id }) }
          }} />
          <Segmented<ImageFit> label="Image fit" value={paint.fit ?? 'fill'} onChange={(fit) => onChange({ ...paint, fit })}
            options={[{ value: 'fill', label: 'Fill' }, { value: 'fit', label: 'Fit' }, { value: 'tile', label: 'Tile' }]} />
        </div>
      ) : (
        <>
          <div className="picker-sv" onPointerDown={svDrag} style={{ background: `hsl(${hue} 100% 50%)` }}>
            <span className="picker-thumb" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: `#${active.color}` }} />
          </div>
          <div className="picker-sliders">
            <button className="icon-btn" aria-label="Pick a color from the screen" title="Pick from screen" onClick={() => void pickFromScreen()}><Pipette size={16} /></button>
            <div className="picker-tracks">
              <div className="picker-track hue" onPointerDown={hueDrag} aria-label="Hue">
                <span className="picker-knob" style={{ left: `${(hue / 360) * 100}%`, background: `hsl(${hue} 100% 50%)` }} />
              </div>
              <div className="picker-track" onPointerDown={alphaDrag} aria-label="Opacity"
                style={{ background: `linear-gradient(90deg, ${hexToRgba(active.color, 0)}, ${hexToRgba(active.color, 100)}), ${CHECKER}` }}>
                <span className="picker-knob" style={{ left: `${active.opacity}%`, background: swatch(active.color, active.opacity) }} />
              </div>
            </div>
          </div>
          <div className="picker-row">
            <label className="field picker-hex">
              <span className="lead">#</span>
              <input value={hexDraft ?? active.color} onFocus={(e) => { setHexDraft(active.color); e.currentTarget.select() }}
                onChange={(e) => setHexDraft(e.target.value)}
                onBlur={() => { const v = hexDraft === null ? null : clean(hexDraft); if (v) setActive(v, active.opacity); setHexDraft(null) }}
                onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
            </label>
            <label className="field picker-op">
              <input value={opDraft ?? String(active.opacity)} onFocus={(e) => { setOpDraft(String(active.opacity)); e.currentTarget.select() }}
                onChange={(e) => setOpDraft(e.target.value)}
                onBlur={() => { const v = Number(opDraft); if (opDraft !== null && !Number.isNaN(v)) setActive(active.color, Math.max(0, Math.min(100, Math.round(v)))); setOpDraft(null) }}
                onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
              <span className="suffix">%</span>
            </label>
          </div>
        </>
      )}

      {kind === 'image' && (
        <div className="picker-row">
          <span className="meta">Opacity</span>
          <span className="grow" />
          <label className="field picker-op">
            <input value={opDraft ?? String(paint.opacity)} onFocus={(e) => { setOpDraft(String(paint.opacity)); e.currentTarget.select() }}
              onChange={(e) => setOpDraft(e.target.value)}
              onBlur={() => { const v = Number(opDraft); if (opDraft !== null && !Number.isNaN(v)) onChange({ ...paint, opacity: Math.max(0, Math.min(100, Math.round(v))) }); setOpDraft(null) }}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
            <span className="suffix">%</span>
          </label>
        </div>
      )}

      {kind !== 'image' && docColors.length > 0 && (
        <div className="picker-doc">
          <span className="meta">On this page</span>
          <div className="picker-swatches">
            {docColors.slice(0, 16).map((c) => (
              <button key={c} className="picker-swatch" title={`#${c}`} aria-label={`#${c}`} style={{ background: `#${c}` }}
                onClick={() => setActive(c, active.opacity)} />
            ))}
          </div>
        </div>
      )}
    </div>,
    document.body
  )
}
