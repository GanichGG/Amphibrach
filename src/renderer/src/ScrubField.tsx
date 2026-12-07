import { useEffect, useRef, useState, type ReactNode } from 'react'

interface Props {
  /** Icon or short text label; dragging it left/right with LMB changes the value */
  lead: ReactNode
  /** null shows "Mixed" (several selected layers with different values) */
  value: number | null
  onChange: (value: number) => void
  step?: number
  min?: number
  max?: number
  /** Turns the number into the text shown in the field */
  format?: (value: number) => string
  /** Turns typed text back into a number; return null to reject */
  parse?: (text: string) => number | null
  suffix?: string
  disabled?: boolean
  title?: string
  /** Keyframe diamond: 'off' (not animated), 'between' (animated, no key here), 'on' (a key at the playhead) */
  keyState?: 'off' | 'between' | 'on'
  onKey?: () => void
}

const clamp = (v: number, min = -Infinity, max = Infinity): number => Math.min(max, Math.max(min, v))
const round = (v: number, step: number): number => {
  const decimals = (String(step).split('.')[1] ?? '').length
  return Number((Math.round(v / step) * step).toFixed(decimals))
}
/** A number, or simple math like Figma takes: 1920/2, 100+24, (8+4)*3 */
const defaultParse = (t: string): number | null => {
  const text = t.replace(/,/g, '.').replace(/−/g, '-').replace(/×/g, '*').replace(/[^\d.+\-*/() ]/g, '').trim()
  if (!text) return null
  const plain = Number(text)
  if (!Number.isNaN(plain)) return plain
  return calc(text.replace(/ /g, ''))
}

/** Reads + - * / and brackets with the usual precedence; null when the text is not a whole expression */
function calc(src: string): number | null {
  let i = 0
  const num = (): number | null => {
    if (src[i] === '(') { i++; const v = sum(); if (src[i] !== ')' || v === null) return null; i++; return v }
    if (src[i] === '-') { i++; const v = num(); return v === null ? null : -v }
    if (src[i] === '+') { i++; return num() }
    const m = /^\d*\.?\d+|^\d+\.?/.exec(src.slice(i))
    if (!m) return null
    i += m[0].length
    return Number(m[0])
  }
  const product = (): number | null => {
    let v = num()
    while (v !== null && (src[i] === '*' || src[i] === '/')) {
      const op = src[i++]
      const r = num()
      if (r === null) return null
      v = op === '*' ? v * r : v / r
    }
    return v
  }
  const sum = (): number | null => {
    let v = product()
    while (v !== null && (src[i] === '+' || src[i] === '-')) {
      const op = src[i++]
      const r = product()
      if (r === null) return null
      v = op === '+' ? v + r : v - r
    }
    return v
  }
  const v = sum()
  return v !== null && i === src.length && Number.isFinite(v) ? v : null
}

export function ScrubField({ lead, value, onChange, step = 1, min, max, format, parse, suffix, disabled, title, keyState, onKey }: Props) {
  const show = (v: number | null) => (v === null ? '' : (format ?? String)(v))
  const [draft, setDraft] = useState<string | null>(null)
  const drag = useRef<{ startX: number; startValue: number } | null>(null)

  useEffect(() => () => { document.body.style.removeProperty('cursor') }, [])

  const onPointerDown = (e: React.PointerEvent<HTMLSpanElement>) => {
    if (e.button !== 0 || disabled) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { startX: e.clientX, startValue: value ?? 0 }
    document.body.style.cursor = 'ew-resize'
  }

  const onPointerMove = (e: React.PointerEvent<HTMLSpanElement>) => {
    if (!drag.current) return
    // Shift = 10x faster and lands on round tens, Alt = 10x finer
    const mult = e.shiftKey ? 10 : e.altKey ? 0.1 : 1
    const dx = e.clientX - drag.current.startX
    if (dx === 0) return
    onChange(clamp(round(drag.current.startValue + dx * step * mult, step * (e.altKey ? 0.1 : e.shiftKey ? 10 : 1)), min, max))
  }

  const endDrag = () => {
    drag.current = null
    document.body.style.removeProperty('cursor')
  }

  // Reads the text in the box itself, so a value typed and committed in one quick motion is never lost
  const commit = (e: React.FocusEvent<HTMLInputElement>) => {
    const text = e.currentTarget.value
    if (draft === null && text === show(value)) return
    const parsed = (parse ?? defaultParse)(text)
    if (parsed !== null && !Number.isNaN(parsed) && parsed !== value) onChange(clamp(parsed, min, max))
    setDraft(null)
  }

  const isText = typeof lead === 'string'

  return (
    <div className={`field${disabled ? ' disabled' : ''}`} title={title}>
      <span
        className={isText ? 'lead text' : 'lead'}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        {lead}
      </span>
      <input
        value={draft ?? show(value)}
        placeholder={value === null ? 'Mixed' : undefined}
        disabled={disabled}
        onFocus={(e) => { setDraft(show(value)); e.currentTarget.select() }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') { setDraft(null); e.currentTarget.blur() }
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            const delta = (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1)
            const next = clamp(round((value ?? 0) + delta, step), min, max)
            onChange(next)
            setDraft(show(next))
          }
        }}
      />
      {suffix && <span className="suffix">{suffix}</span>}
      {onKey && (
        <button type="button" className={`key-btn ${keyState ?? 'off'}`} aria-label={keyState === 'on' ? 'Remove keyframe' : 'Add keyframe'}
          onPointerDown={(e) => e.preventDefault()} onClick={onKey}>
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden><path d="M5 0.8 9.2 5 5 9.2 0.8 5Z" /></svg>
        </button>
      )}
    </div>
  )
}
