// Picture effects shared by the canvas preview and the export: chroma key, masks, blurred background
import { fontFor, paintKind, stopsOf, wrapText, type Chroma, type Crop, type Mask, type SceneNode } from './model'

const rgb = (hex: string): [number, number, number] => {
  const v = parseInt(hex.slice(0, 6).padEnd(6, '0'), 16)
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255]
}

/** Source rectangle of a cropped picture */
export function cropRect(c: Crop | null, sw: number, sh: number): [number, number, number, number] {
  if (!c) return [0, 0, sw, sh]
  return [c.l * sw, c.t * sh, Math.max(1, (1 - c.l - c.r) * sw), Math.max(1, (1 - c.t - c.b) * sh)]
}

/**
 * Removes the key color: pixels close to it in color (not brightness) become clear.
 * Similarity sets how far the clear area reaches, smoothness how soft its edge is; spill takes the key color off what stays.
 */
export function chromaKey(data: Uint8ClampedArray, c: Chroma): void {
  const [kr, kg, kb] = rgb(c.color)
  // Chroma of the key: its color with the grey taken out
  const km = (kr + kg + kb) / 3
  const Kr = kr - km, Kg = kg - km, Kb = kb - km
  const kl = Math.hypot(Kr, Kg, Kb) || 1
  const nr = Kr / kl, ng = Kg / kl, nb = Kb / kl
  const th = (c.similarity / 100) * 0.95
  const soft = Math.max(0.01, (c.smooth / 100) * 0.6)
  const spill = c.spill / 100
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2]
    const m = (r + g + b) / 3
    const pr = r - m, pg = g - m, pb = b - m
    // 0 on the key color, about 1 for greys and other colors
    const dist = Math.hypot(pr - Kr, pg - Kg, pb - Kb) / kl
    const k = Math.min(1, Math.max(0, (dist - th) / soft))
    data[i + 3] = Math.round(data[i + 3] * k)
    if (spill > 0 && k > 0) {
      const along = pr * nr + pg * ng + pb * nb
      if (along > 0) {
        const s = along * spill
        data[i] = r - s * nr; data[i + 1] = g - s * ng; data[i + 2] = b - s * nb
      }
    }
  }
}

let scratch: HTMLCanvasElement | null = null

/** Draws a video through the chroma key onto a canvas, at most `maxW` pixels wide */
export function drawKeyed(out: HTMLCanvasElement, v: HTMLVideoElement | HTMLCanvasElement, c: Chroma, crop: Crop | null, maxW = Infinity): void {
  const sw = v instanceof HTMLVideoElement ? v.videoWidth : v.width
  const sh = v instanceof HTMLVideoElement ? v.videoHeight : v.height
  const [x, y, w, h] = cropRect(crop, sw, sh)
  const k = Math.min(1, maxW / w)
  const W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(h * k))
  if (out.width !== W) out.width = W
  if (out.height !== H) out.height = H
  const ctx = out.getContext('2d', { willReadFrequently: true })!
  ctx.clearRect(0, 0, W, H)
  ctx.drawImage(v, x, y, w, h, 0, 0, W, H)
  const img = ctx.getImageData(0, 0, W, H)
  chromaKey(img.data, c)
  ctx.putImageData(img, 0, 0)
}

/** A keyed copy of a picture, for the export */
export function keyedCanvas(src: CanvasImageSource & (HTMLVideoElement | HTMLImageElement), c: Chroma, crop: Crop | null): HTMLCanvasElement {
  scratch ??= document.createElement('canvas')
  const out = document.createElement('canvas')
  if (src instanceof HTMLVideoElement) drawKeyed(out, src, c, crop)
  else {
    scratch.width = src.naturalWidth; scratch.height = src.naturalHeight
    scratch.getContext('2d')!.drawImage(src, 0, 0)
    drawKeyed(out, scratch, c, crop)
  }
  return out
}

/** The video scaled to cover the frame and blurred, drawn at most `maxW` wide (the blur hides the low resolution) */
export function drawBgBlur(out: HTMLCanvasElement, v: HTMLVideoElement, fw: number, fh: number, blur: number, maxW = 480): void {
  const k = Math.min(1, maxW / fw)
  const W = Math.max(1, Math.round(fw * k)), H = Math.max(1, Math.round(fh * k))
  if (out.width !== W) out.width = W
  if (out.height !== H) out.height = H
  const ctx = out.getContext('2d')!
  paintBgBlur(ctx, v, 0, 0, W, H, blur * k)
}

/** Cover-fit blurred picture into a box; edges stay solid because the picture is drawn a little larger */
export function paintBgBlur(ctx: CanvasRenderingContext2D, v: HTMLVideoElement, x: number, y: number, w: number, h: number, blur: number): void {
  const sw = v.videoWidth, sh = v.videoHeight
  if (!sw || !sh) return
  const k = Math.max(w / sw, h / sh) * 1.1
  ctx.save()
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip()
  ctx.filter = `blur(${blur}px)`
  ctx.drawImage(v, x + (w - sw * k) / 2, y + (h - sh * k) / 2, sw * k, sh * k)
  ctx.restore()
}

/** A mask as an SVG image the size of the layer: white shows, clear hides */
export function maskSvg(m: Mask, w: number, h: number): string {
  const cx = m.x * w, cy = m.y * h
  const mw = Math.max(1, m.w * w), mh = Math.max(1, m.h * h)
  const big = (w + h) * 4
  const f = (m.feather / 100) * Math.min(w, h) * 0.25
  let shape: string
  switch (m.kind) {
    case 'circle': shape = `<ellipse cx="${cx}" cy="${cy}" rx="${mw / 2}" ry="${mh / 2}"/>`; break
    case 'rect': shape = `<rect x="${cx - mw / 2}" y="${cy - mh / 2}" width="${mw}" height="${mh}" rx="${Math.min(mw, mh) * 0.08}"/>`; break
    // Everything on one side of a line through the center
    case 'linear': shape = `<rect x="${cx - big}" y="${cy}" width="${big * 2}" height="${big}"/>`; break
    // A band of the mask's height through the center
    default: shape = `<rect x="${cx - big}" y="${cy - mh / 2}" width="${big * 2}" height="${mh}"/>`
  }
  const filter = f > 0.1 ? `<filter id="f" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${f}"/></filter>` : ''
  const g = `<g transform="rotate(${m.angle} ${cx} ${cy})" fill="${m.invert ? 'black' : 'white'}"${filter ? ' filter="url(#f)"' : ''}>${shape}</g>`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><defs>${filter}</defs>${m.invert ? `<rect width="${w}" height="${h}" fill="white"/>` : ''}${g}</svg>`
}

export const maskUrl = (m: Mask, w: number, h: number): string => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(maskSvg(m, w, h))}`

const maskCache = new Map<string, Promise<HTMLImageElement | null>>()
/** The mask as a loaded image, for drawing in the export */
export function maskImage(m: Mask, w: number, h: number): Promise<HTMLImageElement | null> {
  const url = maskUrl(m, w, h)
  if (!maskCache.has(url)) {
    if (maskCache.size > 200) maskCache.clear()
    maskCache.set(url, new Promise((resolve) => {
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = () => resolve(null)
      img.src = url
    }))
  }
  return maskCache.get(url)!
}

// ---- A layer used as a mask (Figma's "Use as mask") ----

/** Where and how a mask layer stands at a moment: its keyframed place, turn, size and opacity */
export interface MaskPose { x: number; y: number; rot: number; scale: number; tx: number; ty: number; alpha: number }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** The box the mask covers in its parent, after turning and scaling */
export function maskBox(m: SceneNode, p: MaskPose): { x: number; y: number; w: number; h: number } {
  const cx = p.x + m.w / 2 + p.tx, cy = p.y + m.h / 2 + p.ty
  const a = (p.rot * Math.PI) / 180
  const hw = (m.w * Math.abs(p.scale)) / 2, hh = (m.h * Math.abs(p.scale)) / 2
  const ex = Math.abs(Math.cos(a)) * hw + Math.abs(Math.sin(a)) * hh
  const ey = Math.abs(Math.sin(a)) * hw + Math.abs(Math.cos(a)) * hh
  // Room for the outline and text that runs past its box
  const pad = (m.stroke?.visible ? m.stroke.width : 0) + (m.type === 'text' ? m.fontSize : 0) + 2
  return { x: Math.floor(cx - ex - pad), y: Math.floor(cy - ey - pad), w: Math.ceil(ex * 2 + pad * 2), h: Math.ceil(ey * 2 + pad * 2) }
}

/** The mask layer drawn white over `box` of its parent, as an SVG for CSS mask-image: its fill's alpha shows, the rest hides */
export function layerMaskSvg(m: SceneNode, p: MaskPose, box: { x: number; y: number; w: number; h: number }): string {
  const fill = m.fill && m.fill.visible ? m.fill : null
  const kind = fill ? paintKind(fill) : null
  let defs = ''
  let paint = 'none'
  if (fill && (kind === 'linear' || kind === 'radial')) {
    const stops = stopsOf(fill).map((s) => `<stop offset="${s.pos}" stop-color="white" stop-opacity="${(s.opacity * fill.opacity) / 10000}"/>`).join('')
    if (kind === 'radial') defs = `<radialGradient id="g" cx="0.5" cy="0.5" r="0.5">${stops}</radialGradient>`
    else {
      const a = ((fill.angle ?? 180) * Math.PI) / 180
      const dx = Math.sin(a) / 2, dy = -Math.cos(a) / 2
      defs = `<linearGradient id="g" x1="${0.5 - dx}" y1="${0.5 - dy}" x2="${0.5 + dx}" y2="${0.5 + dy}">${stops}</linearGradient>`
    }
    paint = 'url(#g)'
  } else if (fill) paint = `rgba(255,255,255,${kind === 'image' ? 1 : fill.opacity / 100})`
  const s = m.stroke && m.stroke.visible && m.stroke.width > 0 ? m.stroke : null
  const strokeAttr = s ? ` stroke="rgba(255,255,255,${s.opacity / 100})" stroke-width="${s.width}"` : ''
  const x = p.x, y = p.y
  let shape: string
  if (m.type === 'ellipse') shape = `<ellipse cx="${x + m.w / 2}" cy="${y + m.h / 2}" rx="${m.w / 2}" ry="${m.h / 2}" fill="${paint}"${strokeAttr}/>`
  else if (m.type === 'path') {
    const pts = m.points.map(([px, py]) => `${x + px * m.w},${y + py * m.h}`).join(' ')
    shape = m.closed ? `<polygon points="${pts}" fill="${paint}"${strokeAttr} stroke-linejoin="round"/>` : `<polyline points="${pts}" fill="none"${strokeAttr} stroke-linejoin="round" stroke-linecap="round"/>`
  } else if (m.type === 'text') {
    const lines = wrapText(m.text, fontFor(m), m.autoWidth ? null : m.w, m.letterSpacing ?? 0)
    const lh = m.fontSize * m.lineHeight
    const anchor = m.align === 'center' ? 'middle' : m.align === 'right' ? 'end' : 'start'
    const tx = m.align === 'center' ? x + m.w / 2 : m.align === 'right' ? x + m.w : x
    const family = (m.fontFamily || 'Inter Variable').replace(/"/g, '')
    shape = `<text font-family="${esc(family)}, Inter, sans-serif" font-size="${m.fontSize}" font-weight="${m.fontWeight}" letter-spacing="${m.letterSpacing ?? 0}" text-anchor="${anchor}" dominant-baseline="central" fill="${paint === 'none' ? 'white' : paint}"${strokeAttr} paint-order="stroke" xml:space="preserve">`
      + lines.map((l, i) => `<tspan x="${tx}" y="${y + i * lh + lh / 2}">${esc(l) || ' '}</tspan>`).join('') + '</text>'
  } else shape = `<rect x="${x}" y="${y}" width="${m.w}" height="${m.h}" rx="${Math.min(m.radius, m.w / 2, m.h / 2)}" fill="${paint === 'none' ? 'white' : paint}"${strokeAttr}/>`
  const cx = x + m.w / 2, cy = y + m.h / 2
  const sx = (m.flipX ? -1 : 1) * p.scale, sy = (m.flipY ? -1 : 1) * p.scale
  const g = `<g opacity="${p.alpha}" transform="translate(${cx + p.tx} ${cy + p.ty}) rotate(${p.rot}) scale(${sx} ${sy}) translate(${-cx} ${-cy})">${shape}</g>`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${box.w}" height="${box.h}" viewBox="${box.x} ${box.y} ${box.w} ${box.h}"><defs>${defs}</defs>${g}</svg>`
}

export const layerMaskUrl = (m: SceneNode, p: MaskPose, box: { x: number; y: number; w: number; h: number }): string =>
  `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(layerMaskSvg(m, p, box))}")`
