// One tooltip for the whole app: any element with a `title` gets a dark bubble with an arrow instead of the native one.
// "Label  Kbd" (two spaces) shows the shortcut as a muted keycap. After one tooltip shows, the next ones open at once.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

interface Tip { text: string; x: number; top: number; bottom: number; side: 'top' | 'bottom' }

const DELAY = 450
const WARM_MS = 400
const GAP = 8

export function TooltipLayer() {
  const [tip, setTip] = useState<Tip | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const [shift, setShift] = useState(0)

  useEffect(() => {
    let timer = 0
    let current: HTMLElement | null = null
    let hiddenAt = 0
    let showing = false

    const hide = () => {
      window.clearTimeout(timer)
      if (showing) hiddenAt = Date.now()
      showing = false
      setTip(null)
    }
    const show = (el: HTMLElement) => {
      const text = el.dataset.tip
      if (!text || !el.isConnected) return
      const r = el.getBoundingClientRect()
      showing = true
      setTip({ text, x: r.left + r.width / 2, top: r.top, bottom: r.bottom, side: r.top < 56 ? 'bottom' : 'top' })
    }
    const over = (e: PointerEvent) => {
      if (e.buttons) return
      const el = (e.target as Element | null)?.closest?.('[title], [data-tip]') as HTMLElement | null
      if (el === current) return
      current = el
      window.clearTimeout(timer)
      if (!el) { hide(); return }
      // Take the title over, so the native tooltip does not show too
      const title = el.getAttribute('title')
      if (title !== null) {
        if (title) el.dataset.tip = title
        el.removeAttribute('title')
        if (!el.hasAttribute('aria-label') && title) el.setAttribute('aria-label', title.split('  ')[0])
      }
      const warm = showing || Date.now() - hiddenAt < WARM_MS
      if (showing) { showing = false; hiddenAt = Date.now() }
      setTip(null)
      timer = window.setTimeout(() => show(el), warm ? 0 : DELAY)
    }
    const reset = () => { current = null; hide() }

    window.addEventListener('pointerover', over, true)
    window.addEventListener('pointerdown', reset, true)
    window.addEventListener('wheel', reset, true)
    window.addEventListener('keydown', reset, true)
    window.addEventListener('blur', reset)
    document.documentElement.addEventListener('pointerleave', reset)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('pointerover', over, true)
      window.removeEventListener('pointerdown', reset, true)
      window.removeEventListener('wheel', reset, true)
      window.removeEventListener('keydown', reset, true)
      window.removeEventListener('blur', reset)
      document.documentElement.removeEventListener('pointerleave', reset)
    }
  }, [])

  // Keep the bubble inside the window; the arrow still points at the element
  useLayoutEffect(() => {
    const el = box.current
    if (!el || !tip) { setShift(0); return }
    const w = el.offsetWidth
    const left = tip.x - w / 2
    const right = tip.x + w / 2
    setShift(left < 8 ? 8 - left : right > window.innerWidth - 8 ? window.innerWidth - 8 - right : 0)
  }, [tip])

  if (!tip) return null
  const [label, kbd] = tip.text.split('  ')
  const y = tip.side === 'top' ? tip.top - GAP : tip.bottom + GAP
  return (
    <div className={`tooltip ${tip.side}`} role="tooltip" ref={box}
      style={{ left: tip.x + shift, top: y }}>
      <span className="tooltip-arrow" style={{ marginLeft: -shift }} />
      <span>{label}</span>
      {kbd && <span className="tooltip-kbd">{kbd}</span>}
    </div>
  )
}
