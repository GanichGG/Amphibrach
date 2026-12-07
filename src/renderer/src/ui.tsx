import { CaretDown, Check, Eye, EyeSlash, Minus } from './icons'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { paintCss, paintKind, type MediaFile, type Paint, type PaintKind } from './model'
import { ColorPicker } from './ColorPicker'

export function Section({ title, actions, children }: { title: string; actions?: ReactNode; children?: ReactNode }) {
  return (
    <section className="section" style={children ? undefined : { paddingBottom: 12 }}>
      <div className="section-head">
        <span className="section-title">{title}</span>
        {actions}
      </div>
      {children}
    </section>
  )
}

export function IconButton({ label, onClick, on, children, disabled }: { label: string; onClick?: (e: React.MouseEvent) => void; on?: boolean; children: ReactNode; disabled?: boolean }) {
  return (
    <button className={`icon-btn${on ? ' on' : ''}`} aria-label={label} title={label} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  )
}

export interface Option<T> { value: T; label: string; kbd?: string; disabled?: boolean }

/** Field-styled dropdown with an app menu (native selects do not match the dark UI).
 * The menu lives above the whole window, so a panel's scroll area never cuts it off. */
export function Dropdown<T>({ icon, label, value, display, options, onChange, width, title }: {
  icon?: ReactNode
  label?: string
  value: T
  display?: string
  options: (Option<T> | 'sep')[]
  onChange: (value: T) => void
  width?: number
  title?: string
}) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ left: number; top: number; minWidth: number } | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => {
      const t = e.target as Node
      if (!ref.current?.contains(t) && !menu.current?.contains(t)) setOpen(false)
    }
    // Capture, so Esc closes only the menu and does not also clear the selection
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); setOpen(false) } }
    const lost = () => setOpen(false)
    window.addEventListener('pointerdown', close, true)
    window.addEventListener('keydown', esc, true)
    window.addEventListener('resize', lost)
    return () => { window.removeEventListener('pointerdown', close, true); window.removeEventListener('keydown', esc, true); window.removeEventListener('resize', lost) }
  }, [open])

  // Below the field, or above it when there is no room; kept inside the window
  useLayoutEffect(() => {
    if (!open) { setPos(null); return }
    const r = ref.current!.getBoundingClientRect()
    const m = menu.current!
    const w = Math.max(m.offsetWidth, r.width), h = m.offsetHeight
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left))
    const below = r.bottom + 4
    const top = below + h > window.innerHeight - 8 && r.top - 4 - h > 8 ? r.top - 4 - h : Math.max(8, Math.min(below, window.innerHeight - h - 8))
    setPos({ left, top, minWidth: r.width })
  }, [open])

  const current = options.find((o): o is Option<T> => o !== 'sep' && o.value === value)
  return (
    <div className="dropdown" ref={ref} style={width ? { width } : undefined}>
      <button className={`field select${open ? ' open' : ''}`} onClick={() => setOpen(!open)} title={title}>
        {icon && <span className="select-icon">{icon}</span>}
        {label && <span className="meta">{label}</span>}
        <span className="value">{display ?? current?.label ?? ''}</span>
        <CaretDown size={12} color="var(--muted)" />
      </button>
      {open && createPortal(
        <div ref={menu} className="menu menu-pop" data-ui role="listbox"
          style={pos ? { left: pos.left, top: pos.top, minWidth: pos.minWidth } : { left: -9999, top: 0 }}
          onPointerDown={(e) => e.stopPropagation()}>
          {options.map((o, i) => o === 'sep' ? <div key={i} className="menu-sep" /> : (
            <button key={i} role="option" aria-selected={o.value === value} className="menu-item" disabled={o.disabled} onClick={() => { setOpen(false); onChange(o.value) }}>
              <span className="check">{o.value === value && <Check size={12} />}</span>
              <span className="menu-label">{o.label}</span>{o.kbd && <span className="kbd">{o.kbd}</span>}
            </button>
          ))}
        </div>,
        document.body
      )}
    </div>
  )
}

/** A checkbox with its label; the whole row toggles it */
export function Checkbox({ checked, onChange, label, mixed, title }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; mixed?: boolean; title?: string }) {
  return (
    <button className="check-row" role="checkbox" aria-checked={mixed ? 'mixed' : checked} title={title} onClick={() => onChange(mixed ? true : !checked)}>
      <span className={`checkbox${checked || mixed ? ' on' : ''}`}>{mixed ? <Minus size={10} /> : checked && <Check size={10} />}</span>
      <span className="check-label">{label}</span>
    </button>
  )
}

/**
 * Segmented control: a light pill slides to the chosen option, squashing a little on the way
 * and landing with a small overshoot.
 */
export function Segmented<T extends string>({ options, value, onChange, label, size = 'md' }: {
  options: { value: T; label: ReactNode; title?: string }[]
  value: T
  onChange: (v: T) => void
  label?: string
  size?: 'sm' | 'md'
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [hl, setHl] = useState<{ x: number; w: number } | null>(null)
  const keys = options.map((o) => o.value).join('|')
  useLayoutEffect(() => {
    const measure = () => {
      const b = ref.current?.querySelector<HTMLElement>(`[data-value="${CSS.escape(value)}"]`)
      if (b) setHl({ x: b.offsetLeft, w: b.offsetWidth })
    }
    measure()
    const ro = new ResizeObserver(measure)
    if (ref.current) ro.observe(ref.current)
    return () => ro.disconnect()
  }, [value, keys])
  return (
    <div className={`segc segc-${size}`} ref={ref} role="tablist" aria-label={label}>
      {hl && <span className="segc-hl" style={{ transform: `translateX(${hl.x}px)`, width: hl.w }} />}
      {options.map((o) => (
        <button key={o.value} data-value={o.value} role="tab" aria-selected={o.value === value} title={o.title}
          onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  )
}

const cleanHex = (t: string): string | null => {
  const v = t.replace('#', '').trim()
  if (/^[0-9a-f]{3}$/i.test(v)) return v.split('').map((c) => c + c).join('').toUpperCase()
  if (/^[0-9a-f]{6}$/i.test(v)) return v.toUpperCase()
  return null
}

/** Swatch (opens the fill picker), hex or the fill's kind, opacity, visibility and remove */
export function PaintRow({ paint, onChange, onRemove, kinds = ['solid'], files, docColors, onImportImage }: {
  paint: Paint
  onChange: (p: Paint) => void
  onRemove?: () => void
  /** Which fills the picker offers; strokes and the page take one color */
  kinds?: PaintKind[]
  files?: MediaFile[]
  docColors?: string[]
  onImportImage?: (file: File) => Promise<string | null>
}) {
  const [hex, setHex] = useState<string | null>(null)
  const [op, setOp] = useState<string | null>(null)
  const [anchor, setAnchor] = useState<DOMRect | null>(null)
  const row = useRef<HTMLDivElement>(null)
  const kind = paintKind(paint)
  const file = kind === 'image' ? files?.find((f) => f.id === paint.fileId) : undefined
  const preview = paintCss({ ...paint, visible: true }, file && !file.missing ? file.url : undefined)
  const toggle = () => setAnchor(anchor ? null : row.current!.getBoundingClientRect())
  return (
    <div className="paint-row" ref={row}>
      <div className={`field paint${paint.visible ? '' : ' off'}`}>
        <button className={`swatch${anchor ? ' open' : ''}`} aria-label="Edit fill" data-picker-anchor onClick={toggle}
          style={{ background: `${kind === 'solid' ? `linear-gradient(${preview}, ${preview})` : preview}, repeating-conic-gradient(#555 0 25%, #333 0 50%) 0 0 / 6px 6px` }} />
        {kind === 'solid' ? (
          <input className="hex" value={hex ?? paint.color} onFocus={(e) => { setHex(paint.color); e.currentTarget.select() }}
            onChange={(e) => setHex(e.target.value)}
            onBlur={() => { const v = hex === null ? null : cleanHex(hex); if (v) onChange({ ...paint, color: v }); setHex(null) }}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur() }} />
        ) : (
          <button className="hex paint-kind" data-picker-anchor onClick={toggle}>
            {kind === 'linear' ? 'Linear' : kind === 'radial' ? 'Radial' : file ? file.name : 'Image'}
          </button>
        )}
        <input className="opacity" value={op ?? String(paint.opacity)} onFocus={(e) => { setOp(String(paint.opacity)); e.currentTarget.select() }}
          onChange={(e) => setOp(e.target.value)}
          onBlur={() => { const v = Number(op); if (op !== null && !Number.isNaN(v)) onChange({ ...paint, opacity: Math.max(0, Math.min(100, Math.round(v))) }); setOp(null) }}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur() }} />
        <span className="suffix">%</span>
      </div>
      <IconButton label={paint.visible ? 'Hide' : 'Show'} onClick={() => onChange({ ...paint, visible: !paint.visible })}>
        {paint.visible ? <Eye size={16} /> : <EyeSlash size={16} />}
      </IconButton>
      {onRemove && <IconButton label="Remove" onClick={onRemove}><Minus size={16} /></IconButton>}
      {anchor && (
        <ColorPicker paint={paint} kinds={kinds} anchor={anchor} files={files} docColors={docColors}
          onChange={onChange} onClose={() => setAnchor(null)} onImportImage={onImportImage} />
      )}
    </div>
  )
}
