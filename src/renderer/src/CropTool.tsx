// Crop on the canvas, as Figma crops an image: the layer's box is the crop, the dim picture around it is what was cut off.
// Edges and corners move the crop; dragging inside slides the picture under it. Esc, Enter or a click outside finishes.
import { useEffect, useRef, useState } from 'react'
import type { Crop, MediaFile, SceneNode } from './model'
import type { View } from './Canvas'

type Edge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'
const EDGES: Edge[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
const CURSOR: Record<Edge, string> = { n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', ne: 'nesw-resize', sw: 'nesw-resize', nw: 'nwse-resize', se: 'nwse-resize' }

/** The crop that shows a picture the way cover-fit shows it in a box of this shape */
export function coverCrop(src: { w: number; h: number }, w: number, h: number): Crop {
  const a = src.w / src.h, b = w / h
  return a > b ? { l: (1 - b / a) / 2, r: (1 - b / a) / 2, t: 0, b: 0 } : { l: 0, r: 0, t: (1 - a / b) / 2, b: (1 - a / b) / 2 }
}

export interface CropChange { x: number; y: number; w: number; h: number; crop: Crop }

interface Props {
  node: SceneNode
  /** The parent's top-left corner in the world */
  origin: { x: number; y: number }
  view: View
  file: MediaFile | undefined
  onChange: (change: CropChange, gesture: string) => void
  onExit: () => void
}

export function CropTool({ node, origin, view, file, onChange, onExit }: Props) {
  const z = view.zoom
  const c: Crop = node.crop ?? (file?.width && file.height ? coverCrop({ w: file.width, h: file.height }, node.w, node.h) : { l: 0, t: 0, r: 0, b: 0 })
  // The whole picture in the world: the crop box plus what is cut off around it
  const fw = node.w / Math.max(0.01, 1 - c.l - c.r)
  const fh = node.h / Math.max(0.01, 1 - c.t - c.b)
  const full = { x: origin.x + node.x - c.l * fw, y: origin.y + node.y - c.t * fh, w: fw, h: fh }
  const box = { x: origin.x + node.x, y: origin.y + node.y, w: node.w, h: node.h }
  const scr = (r: typeof box) => ({ left: r.x * z + view.x, top: r.y * z + view.y, width: r.w * z, height: r.h * z })

  // The picture under the crop: the image file, or the video's frame at the moment crop mode opened
  const [ghost, setGhost] = useState<string | null>(null)
  useEffect(() => {
    if (node.type === 'image') { setGhost(file && !file.missing ? file.url : null); return }
    const v = document.querySelector<HTMLVideoElement>(`video[data-media-id="${node.id}"]`)
    if (!v || !v.videoWidth) return
    const cv = document.createElement('canvas')
    cv.width = Math.min(1600, v.videoWidth); cv.height = Math.round((cv.width * v.videoHeight) / v.videoWidth)
    cv.getContext('2d')!.drawImage(v, 0, 0, cv.width, cv.height)
    try { setGhost(cv.toDataURL('image/jpeg', 0.8)) } catch { setGhost(null) }
  }, [node.id, node.type, file])

  const onExitRef = useRef(onExit)
  onExitRef.current = onExit
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); onExitRef.current() }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [])

  const drag = useRef<{ edge: Edge | 'move'; sx: number; sy: number; n: SceneNode; c: Crop; fw: number; fh: number; key: string } | null>(null)
  const start = (edge: Edge | 'move') => (e: React.PointerEvent) => {
    if (e.button !== 0) return
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { edge, sx: e.clientX, sy: e.clientY, n: node, c, fw, fh, key: `g:crop:${node.id}:${Date.now()}` }
  }
  const move = (e: React.PointerEvent) => {
    const g = drag.current
    if (!g) return
    const dx = (e.clientX - g.sx) / z, dy = (e.clientY - g.sy) / z
    const { n, c: c0, fw: W, fh: H } = g
    let { x, y, w, h } = n
    let { l, t, r, b } = c0
    const min = Math.max(4, 8 / z)
    if (g.edge === 'move') {
      // The picture slides under the crop; the crop stays where it is
      const sl = l + r, st = t + b
      l = Math.min(sl, Math.max(0, l - dx / W)); r = sl - l
      t = Math.min(st, Math.max(0, t - dy / H)); b = st - t
    } else {
      if (g.edge.includes('e')) { const d = Math.max(min - n.w, Math.min(r * W, dx)); w = n.w + d; r = r - d / W }
      if (g.edge.includes('w')) { const d = Math.max(-l * W, Math.min(n.w - min, dx)); x = n.x + d; w = n.w - d; l = l + d / W }
      if (g.edge.includes('s')) { const d = Math.max(min - n.h, Math.min(b * H, dy)); h = n.h + d; b = b - d / H }
      if (g.edge.includes('n')) { const d = Math.max(-t * H, Math.min(n.h - min, dy)); y = n.y + d; h = n.h - d; t = t + d / H }
    }
    const k = (v: number) => Math.max(0, Math.round(v * 10000) / 10000)
    onChange({ x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100, w: Math.round(w * 100) / 100, h: Math.round(h * 100) / 100, crop: { l: k(l), t: k(t), r: k(r), b: k(b) } }, g.key)
  }
  const end = () => { drag.current = null }

  const f = scr(full), bx = scr(box)
  // The picture shows dim outside the crop only
  const hole = `path(evenodd, "M0 0 H${f.width} V${f.height} H0 Z M${bx.left - f.left} ${bx.top - f.top} h${bx.width} v${bx.height} h${-bx.width} Z")`

  return (
    <div className="crop-layer" onPointerDown={(e) => { if (e.button === 0) { e.stopPropagation(); onExit() } }}>
      <div className="crop-full" style={{ ...f, clipPath: hole }}>
        {ghost && <img src={ghost} alt="" draggable={false} />}
      </div>
      <div className="crop-full-edge" style={f} />
      <div className="sel crop-box" style={bx} onPointerDown={start('move')} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
        <div className="sel-box" />
        {EDGES.map((h) => (
          <div key={h} className={`handle h-${h}${h.length === 1 ? ' edge' : ''}`} style={{ cursor: CURSOR[h] }}
            onPointerDown={start(h)} onPointerMove={move} onPointerUp={end} onPointerCancel={end} />
        ))}
      </div>
    </div>
  )
}
