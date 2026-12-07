// Renders layers to an image the way the canvas draws them, at the current playhead
import { absRect, adjustFilter, fontFor, hexToRgba, liveAt, maskOf, paintKind, resolveAt, stopsOf, textAnimAt, unitPose, wrapText, type Doc, type Live, type MediaFile, type Paint, type SceneNode } from './model'
import { cropRect, drawBgBlur, keyedCanvas, maskImage } from './effects'
import { BOOL_COMPOSITE, shapeD } from './shapes'

export type ExportFormat = 'png' | 'jpg' | 'video'

/** Where pictures come from while drawing. Without it, videos are taken from the canvas as they are on screen. */
export interface Sources {
  /** Frame time being drawn: clips outside it are skipped, fades apply */
  time: number
  video: (id: string) => HTMLVideoElement | null
  image: (url: string) => Promise<HTMLImageElement | null>
}

export const loadImage = (url: string): Promise<HTMLImageElement | null> =>
  new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = url
  })

export async function drawNode(ctx: CanvasRenderingContext2D, doc: Doc, files: MediaFile[], id: string, ox: number, oy: number, root: boolean, sources?: Sources, asMask = false): Promise<void> {
  const raw = doc.nodes[id]
  if (!raw || !raw.visible || raw.type === 'audio') return
  // Animated size, radius, colors and the like at the time being drawn
  const n = sources ? resolveAt(raw, sources.time - (raw.start ?? 0)) : raw
  // A mask layer is not drawn itself, only through the layers it cuts
  if (n.isMask && !asMask && !root) return
  // Keyframes, animations, transitions and fades at the time being drawn, like the canvas plays them
  const live: Live = sources ? liveAt(doc, n, sources.time) : {
    x: n.x, y: n.y, rot: n.rotation, scale: (n.scale ?? 100) / 100, tx: 0, ty: 0, alpha: n.opacity / 100, blur: 0, clip: null, volume: n.volume, gain: 1, shown: true
  }
  if (!root && (!live.shown || live.alpha <= 0.001)) return
  const x = root ? 0 : ox + live.x
  const y = root ? 0 : oy + live.y
  ctx.save()
  ctx.globalAlpha *= root ? n.opacity / 100 : live.alpha
  if (!root && n.blend && n.blend !== 'normal') ctx.globalCompositeOperation = n.blend
  const rot = root ? 0 : live.rot
  const sc = root ? 1 : live.scale
  const sx = (n.flipX ? -1 : 1) * sc, sy = (n.flipY ? -1 : 1) * sc
  if (rot || sx !== 1 || sy !== 1 || live.tx || live.ty) {
    ctx.translate(x + n.w / 2 + live.tx, y + n.h / 2 + live.ty)
    if (rot) ctx.rotate((rot * Math.PI) / 180)
    ctx.scale(sx, sy)
    ctx.translate(-(x + n.w / 2), -(y + n.h / 2))
  }
  // Wipe and circle transitions show part of the layer
  if (live.clip) {
    ctx.beginPath()
    if (live.clip.kind === 'rect') ctx.rect(x + live.clip.x, y + live.clip.y, live.clip.w, live.clip.h)
    else ctx.arc(x + n.w / 2, y + n.h / 2, Math.max(0, live.clip.r), 0, Math.PI * 2)
    ctx.clip()
  }
  // Shadow and blur apply to this layer's own drawing; children set their own
  const m = ctx.getTransform()
  const px = Math.hypot(m.a, m.b) || 1
  const effects = (extraFilter?: string) => {
    const sh = n.shadow && n.shadow.visible ? n.shadow : null
    if (sh) {
      ctx.shadowColor = hexToRgba(sh.color, sh.opacity)
      ctx.shadowBlur = sh.blur * px
      ctx.shadowOffsetX = sh.x * px
      ctx.shadowOffsetY = sh.y * px
    }
    const f = [n.blur + live.blur > 0.05 ? `blur(${(n.blur + live.blur) * px}px)` : '', extraFilter ?? ''].filter(Boolean).join(' ')
    ctx.filter = f || 'none'
  }
  // A box's shadow alone: the shape is cut out, so the shadow never shows through a see-through fill
  const shadowPass = () => {
    if (!n.shadow?.visible) return
    ctx.save()
    ctx.beginPath()
    ctx.rect(x - 1e5, y - 1e5, 2e5, 2e5)
    outline(0, false)
    ctx.clip('evenodd')
    effects()
    ctx.filter = 'none'
    outline()
    ctx.fillStyle = '#000'
    ctx.fill()
    ctx.restore()
  }
  const noEffects = () => { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0; ctx.filter = 'none' }
  const outline = (inset = 0, fresh = true) => {
    if (fresh) ctx.beginPath()
    if (n.type === 'ellipse') ctx.ellipse(x + n.w / 2, y + n.h / 2, Math.max(0, n.w / 2 - inset), Math.max(0, n.h / 2 - inset), 0, 0, Math.PI * 2)
    else ctx.roundRect(x + inset, y + inset, Math.max(0, n.w - inset * 2), Math.max(0, n.h - inset * 2), Math.max(0, Math.min(n.radius - inset, n.w / 2, n.h / 2)))
  }
  const fill = n.fill && n.fill.visible ? n.fill : null
  const stroke = n.stroke && n.stroke.visible && n.stroke.width > 0 ? n.stroke : null
  // The picture of an image fill, loaded once per export
  const fillImage = fill && paintKind(fill) === 'image' ? await imageOf(files, fill, sources) : null

  if (n.type === 'frame' || n.type === 'rect' || n.type === 'ellipse') {
    if (fill) {
      // The shadow comes from the box: drawn once with a solid shape, then the fill itself on top
      shadowPass()
      ctx.save(); effects(); ctx.shadowColor = 'transparent'; outline(); fillPath(ctx, fill, x, y, n.w, n.h, fillImage); ctx.restore()
    }
    noEffects()
    if (n.type === 'frame') {
      ctx.save()
      if (n.clip) { outline(); ctx.clip() }
      for (const c of n.children) {
        // A video's blurred copy fills the frame behind it
        const k = doc.nodes[c]
        if (k && k.type === 'video' && k.visible && k.bgBlur > 0) {
          const kl = sources ? liveAt(doc, k, sources.time) : null
          const v = sources ? sources.video(c) : document.querySelector<HTMLVideoElement>(`video[data-media-id="${c}"]`)
          if (v && (!kl || kl.shown)) {
            ctx.save()
            ctx.globalAlpha *= kl ? kl.alpha : k.opacity / 100
            // Blurred at a small size and scaled up: the blur hides the low resolution, and it is many times quicker
            const bb = scratchCanvas(`bg:${c}`, 1, 1)
            drawBgBlur(bb, v, n.w, n.h, k.bgBlur)
            ctx.drawImage(bb, x, y, n.w, n.h)
            ctx.restore()
          }
        }
        const mask = k ? maskOf(doc, k) : null
        if (mask && (!sources || liveAt(doc, mask, sources.time).shown)) await drawMasked(ctx, doc, files, c, mask.id, x, y, sources)
        else await drawNode(ctx, doc, files, c, x, y, false, sources)
      }
      ctx.restore()
    }
  } else if (n.type === 'text') {
    const font = fontFor(n)
    const spacing = n.letterSpacing ?? 0
    const lines = wrapText(n.text, font, n.autoWidth ? null : n.w, spacing)
    const lh = n.fontSize * n.lineHeight
    // The box behind the text
    if (n.textBg) {
      const b = n.textBg
      ctx.save()
      effects()
      ctx.fillStyle = hexToRgba(b.color, b.opacity)
      ctx.beginPath()
      ctx.roundRect(x - b.pad, y - b.pad, n.w + b.pad * 2, n.h + b.pad * 2, Math.min(b.radius, (n.w + b.pad * 2) / 2, (n.h + b.pad * 2) / 2))
      ctx.fill()
      ctx.restore()
    }
    ctx.font = font
    ctx.letterSpacing = `${spacing}px`
    ctx.fillStyle = fill ? textStyle(ctx, fill, x, y, n.w, n.h, fillImage) : 'transparent'
    ctx.textBaseline = 'middle'
    const outlineW = stroke ? stroke.width * 2 : 0
    if (stroke) { ctx.strokeStyle = hexToRgba(stroke.color, stroke.opacity); ctx.lineWidth = outlineW; ctx.lineJoin = 'round' }
    const lineX = (line: string) => {
      const w = ctx.measureText(line).width - spacing
      return n.align === 'center' ? x + (n.w - w) / 2 : n.align === 'right' ? x + n.w - w : x
    }
    // Outline under the fill, like paint-order: stroke fill on the canvas
    const put = (text: string, px: number, py: number) => {
      if (stroke) ctx.strokeText(text, px, py)
      ctx.fillText(text, px, py)
    }
    effects()
    ctx.textAlign = 'left'
    const anim = sources ? textAnimAt(n, sources.time) : null
    if (!anim) {
      lines.forEach((line, i) => put(line, lineX(line), y + i * lh + lh / 2))
    } else {
      // Letters and words one at a time, counted the way the canvas counts them
      const words = n.text.split(/\s+/).filter(Boolean)
      const letters = words.reduce((sum, w) => sum + [...w].length, 0)
      let li = 0, wi = -1
      lines.forEach((line, i) => {
        const lx = lineX(line), ly = y + i * lh + lh / 2
        const chars = [...line]
        let prefix = ''
        let inWord = false
        chars.forEach((ch) => {
          const space = /\s/.test(ch)
          if (!space && !inWord) wi++
          inWord = !space
          const cx = lx + ctx.measureText(prefix).width
          prefix += ch
          if (space) return
          const u = anim.kind === 'wordPop' ? unitPose(anim.kind, anim.p, wi, words.length) : unitPose(anim.kind, anim.p, li, letters)
          li++
          if (u.alpha <= 0.001) return
          ctx.save()
          ctx.globalAlpha *= u.alpha
          if (u.scale !== 1) { ctx.translate(cx, ly); ctx.scale(u.scale, u.scale); ctx.translate(-cx, -ly) }
          put(ch, cx, ly + u.dy * n.fontSize)
          ctx.restore()
        })
      })
    }
    noEffects()
  } else if (n.type === 'boolean') {
    // The combined outline as an alpha mask, the group's paint cut to it
    const cv = ctx.canvas
    const mask = boolMask(cv.width, cv.height, ctx.getTransform(), doc, n, x, y)
    const out = document.createElement('canvas')
    out.width = cv.width; out.height = cv.height
    const o = out.getContext('2d')!
    o.setTransform(ctx.getTransform())
    if (fill) { o.beginPath(); o.rect(x, y, n.w, n.h); fillPath(o, fill, x, y, n.w, n.h, fillImage) }
    if (stroke) {
      // Strokes run inside the outline
      o.lineWidth = stroke.width * 2
      o.strokeStyle = hexToRgba(stroke.color, stroke.opacity)
      for (const c of n.children) {
        const k = doc.nodes[c]
        if (!k || !k.visible || k.type === 'boolean') continue
        o.save(); o.translate(x, y); o.stroke(shapePath(k)); o.restore()
      }
    }
    o.setTransform(1, 0, 0, 1, 0, 0)
    o.globalCompositeOperation = 'destination-in'
    o.drawImage(mask, 0, 0)
    effects()
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(out, 0, 0); ctx.restore()
    noEffects()
  } else if (n.type === 'path') {
    if (n.points.length > 1) {
      effects()
      ctx.beginPath()
      n.points.forEach(([px, py], i) => (i ? ctx.lineTo(x + px * n.w, y + py * n.h) : ctx.moveTo(x + px * n.w, y + py * n.h)))
      if (n.closed) {
        ctx.closePath()
        if (fill) { ctx.save(); fillPath(ctx, fill, x, y, n.w, n.h, fillImage); ctx.restore() }
        // fillPath clipped to the shape: draw the outline again for the stroke
        ctx.beginPath()
        n.points.forEach(([px, py], i) => (i ? ctx.lineTo(x + px * n.w, y + py * n.h) : ctx.moveTo(x + px * n.w, y + py * n.h)))
        ctx.closePath()
      }
      if (stroke) {
        ctx.lineWidth = stroke.width
        ctx.lineJoin = 'round'
        ctx.lineCap = 'round'
        ctx.strokeStyle = hexToRgba(stroke.color, stroke.opacity)
        ctx.stroke()
      }
    }
  } else {
    // Video: the frame on screen right now. Image: the file itself.
    const file = files.find((f) => f.id === n.fileId)
    const src: CanvasImageSource | null = n.type === 'video'
      ? sources ? sources.video(id) : document.querySelector<HTMLVideoElement>(`video[data-media-id="${id}"]`)
      : file && !file.missing ? await (sources ? sources.image(file.url) : loadImage(file.url)) : null
    if (src) {
      ctx.save()
      shadowPass()
      outline(); ctx.clip()
      effects(adjustFilter(n.adjust))
      ctx.shadowColor = 'transparent'
      const sw = src instanceof HTMLVideoElement ? src.videoWidth : (src as HTMLImageElement).naturalWidth
      const sh = src instanceof HTMLVideoElement ? src.videoHeight : (src as HTMLImageElement).naturalHeight
      if (sw && sh && !n.chroma && !n.mask) {
        // Straight onto the output: cropped (stretched to the box) or cover-fit, clipped to the box above
        if (n.crop) {
          const [cx, cy, cw, ch] = cropRect(n.crop, sw, sh)
          ctx.drawImage(src, cx, cy, cw, ch, x, y, n.w, n.h)
        } else {
          const k = Math.max(n.w / sw, n.h / sh)
          ctx.drawImage(src, x + (n.w - sw * k) / 2, y + (n.h - sh * k) / 2, sw * k, sh * k)
        }
      } else if (sw && sh) {
        // Keyed or masked: the picture is made on its own canvas first, reused from frame to frame
        const scale = Math.min(4, px)
        const pic = scratchCanvas(id, Math.max(1, Math.round(n.w * scale)), Math.max(1, Math.round(n.h * scale)))
        const pc = pic.getContext('2d')!
        pc.globalCompositeOperation = 'source-over'
        pc.clearRect(0, 0, pic.width, pic.height)
        if (n.chroma) {
          pc.drawImage(keyedCanvas(src as HTMLVideoElement | HTMLImageElement, n.chroma, n.crop), 0, 0, pic.width, pic.height)
        } else if (n.crop) {
          const [cx, cy, cw, ch] = cropRect(n.crop, sw, sh)
          pc.drawImage(src, cx, cy, cw, ch, 0, 0, pic.width, pic.height)
        } else {
          const k = Math.max(pic.width / sw, pic.height / sh)
          pc.drawImage(src, (pic.width - sw * k) / 2, (pic.height - sh * k) / 2, sw * k, sh * k)
        }
        if (n.mask) {
          const m = await maskImage(n.mask, n.w, n.h)
          if (m) { pc.globalCompositeOperation = 'destination-in'; pc.drawImage(m, 0, 0, pic.width, pic.height) }
        }
        ctx.drawImage(pic, x, y, n.w, n.h)
      }
      ctx.restore()
    }
  }

  // Strokes sit inside the layer, like the canvas draws them
  if (stroke && n.type !== 'path' && n.type !== 'text' && n.type !== 'boolean' && !n.mask) {
    outline(stroke.width / 2)
    ctx.lineWidth = stroke.width
    ctx.strokeStyle = hexToRgba(stroke.color, stroke.opacity)
    ctx.stroke()
  }
  ctx.restore()
}

/** A layer drawn on its own sheet, then cut to its mask layer's alpha (destination-in), then laid on the picture */
async function drawMasked(ctx: CanvasRenderingContext2D, doc: Doc, files: MediaFile[], id: string, maskId: string, ox: number, oy: number, sources?: Sources): Promise<void> {
  const sheetOf = async (layer: string, asMask: boolean) => {
    const sheet = scratchCanvas(`sheet:${layer}:${asMask}`, ctx.canvas.width, ctx.canvas.height)
    const sc = sheet.getContext('2d')!
    sc.setTransform(1, 0, 0, 1, 0, 0)
    sc.globalAlpha = 1; sc.globalCompositeOperation = 'source-over'; sc.filter = 'none'
    sc.clearRect(0, 0, sheet.width, sheet.height)
    sc.setTransform(ctx.getTransform())
    await drawNode(sc, doc, files, layer, ox, oy, false, sources, asMask)
    return sheet
  }
  // The mask on a sheet of its own, so every line and outline of it counts at once
  const [sheet, cut] = await Promise.all([sheetOf(id, false), sheetOf(maskId, true)])
  const sc = sheet.getContext('2d')!
  sc.setTransform(1, 0, 0, 1, 0, 0)
  sc.globalCompositeOperation = 'destination-in'
  sc.drawImage(cut, 0, 0)
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.drawImage(sheet, 0, 0)
  ctx.restore()
}

// ---- Paints: one color, gradients and images, drawn the way the canvas shows them with CSS ----

async function imageOf(files: MediaFile[], p: Paint, sources?: Sources): Promise<HTMLImageElement | null> {
  const file = files.find((f) => f.id === p.fileId)
  if (!file || file.missing) return null
  return sources ? sources.image(file.url) : loadImage(file.url)
}

const addStops = (g: CanvasGradient, p: Paint) => {
  for (const s of stopsOf(p)) g.addColorStop(Math.max(0, Math.min(1, s.pos)), hexToRgba(s.color, (s.opacity * p.opacity) / 100))
}

/** CSS linear-gradient geometry: the line through the center long enough to reach the corners */
function linear(ctx: CanvasRenderingContext2D, p: Paint, x: number, y: number, w: number, h: number): CanvasGradient {
  const a = ((p.angle ?? 180) * Math.PI) / 180
  const dx = Math.sin(a), dy = -Math.cos(a)
  const len = Math.abs(w * dx) + Math.abs(h * dy)
  const cx = x + w / 2, cy = y + h / 2
  const g = ctx.createLinearGradient(cx - (dx * len) / 2, cy - (dy * len) / 2, cx + (dx * len) / 2, cy + (dy * len) / 2)
  addStops(g, p)
  return g
}

/** Image placed like CSS cover (fill), contain (fit) or repeated at its own size (tile) */
function imageStyle(ctx: CanvasRenderingContext2D, img: HTMLImageElement, p: Paint, x: number, y: number, w: number, h: number): CanvasPattern | null {
  const pattern = ctx.createPattern(img, (p.fit ?? 'fill') === 'tile' ? 'repeat' : 'no-repeat')
  if (!pattern) return null
  const iw = img.naturalWidth || 1, ih = img.naturalHeight || 1
  if ((p.fit ?? 'fill') === 'tile') { pattern.setTransform(new DOMMatrix().translate(x, y)); return pattern }
  const k = p.fit === 'fit' ? Math.min(w / iw, h / ih) : Math.max(w / iw, h / ih)
  pattern.setTransform(new DOMMatrix().translate(x + (w - iw * k) / 2, y + (h - ih * k) / 2).scale(k))
  return pattern
}

/** Fills the current path with a paint */
/** One working canvas per layer and size, so a video export does not make a new one every frame */
const scratch = new Map<string, HTMLCanvasElement>()
function scratchCanvas(id: string, w: number, h: number): HTMLCanvasElement {
  const key = `${id}:${w}x${h}`
  let c = scratch.get(key)
  if (!c) {
    if (scratch.size > 64) scratch.clear()
    c = document.createElement('canvas')
    c.width = w; c.height = h
    scratch.set(key, c)
  }
  return c
}

/** A shape's outline placed in its boolean group, as a canvas path */
function shapePath(k: SceneNode): Path2D {
  const p = new Path2D()
  let m = new DOMMatrix().translate(k.x, k.y)
  if (k.rotation) m = m.translate(k.w / 2, k.h / 2).rotate(k.rotation).translate(-k.w / 2, -k.h / 2)
  if (k.flipX || k.flipY) m = m.translate(k.flipX ? k.w : 0, k.flipY ? k.h : 0).scale(k.flipX ? -1 : 1, k.flipY ? -1 : 1)
  p.addPath(new Path2D(shapeD(k)), m)
  return p
}

/** A boolean group's combined outline, white where it is filled, on a canvas the size of the output */
function boolMask(w: number, h: number, t: DOMMatrix, doc: Doc, g: SceneNode, x: number, y: number): HTMLCanvasElement {
  const cv = document.createElement('canvas')
  cv.width = w; cv.height = h
  const c = cv.getContext('2d')!
  const op = g.boolOp ?? 'union'
  const kids = g.children.map((id) => doc.nodes[id]).filter((k): k is SceneNode => !!k && k.visible)
  kids.forEach((k, i) => {
    c.globalCompositeOperation = i === 0 ? 'source-over' : BOOL_COMPOSITE[op]
    if (k.type === 'boolean') {
      const inner = boolMask(w, h, t, doc, k, x + k.x, y + k.y)
      c.setTransform(1, 0, 0, 1, 0, 0)
      c.drawImage(inner, 0, 0)
    } else {
      c.setTransform(t)
      c.translate(x, y)
      c.fillStyle = '#fff'
      c.fill(shapePath(k))
    }
  })
  return cv
}

function fillPath(ctx: CanvasRenderingContext2D, p: Paint, x: number, y: number, w: number, h: number, img: HTMLImageElement | null): void {
  ctx.save()
  ctx.clip()
  const k = paintKind(p)
  if (k === 'radial') {
    // Ellipse touching the box's sides, like radial-gradient(50% 50% at center)
    ctx.translate(x + w / 2, y + h / 2)
    ctx.scale(Math.max(w, 1) / 2, Math.max(h, 1) / 2)
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
    addStops(g, p)
    ctx.fillStyle = g
    ctx.fillRect(-1, -1, 2, 2)
  } else if (k === 'image') {
    const pat = img ? imageStyle(ctx, img, p, x, y, w, h) : null
    if (pat) { ctx.globalAlpha *= p.opacity / 100; ctx.fillStyle = pat; ctx.fillRect(x, y, w, h) }
  } else {
    ctx.fillStyle = k === 'linear' ? linear(ctx, p, x, y, w, h) : hexToRgba(p.color, p.opacity)
    ctx.fillRect(x, y, w, h)
  }
  ctx.restore()
}

/** A fill style for text, which cannot be clipped to: radial gradients use a circle */
function textStyle(ctx: CanvasRenderingContext2D, p: Paint, x: number, y: number, w: number, h: number, img: HTMLImageElement | null): string | CanvasGradient | CanvasPattern {
  const k = paintKind(p)
  if (k === 'linear') return linear(ctx, p, x, y, w, h)
  if (k === 'radial') {
    const g = ctx.createRadialGradient(x + w / 2, y + h / 2, 0, x + w / 2, y + h / 2, Math.max(w, h) / 2)
    addStops(g, p)
    return g
  }
  if (k === 'image') return (img && imageStyle(ctx, img, p, x, y, w, h)) || 'transparent'
  return hexToRgba(p.color, p.opacity)
}

function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** A small picture of the first frame as it is on screen now, for the project's card on the home screen */
export async function renderCover(doc: Doc, files: MediaFile[]): Promise<Uint8Array | null> {
  const id = doc.root.find((r) => doc.nodes[r]?.type === 'frame')
  if (!id) return null
  const r = absRect(doc, id)
  if (r.w < 1 || r.h < 1) return null
  const scale = Math.min(1, 720 / Math.max(r.w, r.h))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(r.w * scale))
  canvas.height = Math.max(1, Math.round(r.h * scale))
  const ctx = canvas.getContext('2d')!
  ctx.scale(scale, scale)
  ctx.fillStyle = `#${doc.pageBg}`
  ctx.fillRect(0, 0, r.w, r.h)
  try { await drawNode(ctx, doc, files, id, 0, 0, true) } catch { return null }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82))
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null
}

/** Exports each layer to its own file. Returns the names written. */
export async function exportLayers(doc: Doc, files: MediaFile[], ids: string[], format: ExportFormat, scale: number): Promise<string[]> {
  const out: string[] = []
  for (const id of ids) {
    const n: SceneNode | undefined = doc.nodes[id]
    if (!n || n.type === 'audio') continue
    const r = absRect(doc, id)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(r.w * scale))
    canvas.height = Math.max(1, Math.round(r.h * scale))
    const ctx = canvas.getContext('2d')!
    ctx.scale(scale, scale)
    if (format === 'jpg') { ctx.fillStyle = `#${doc.pageBg}`; ctx.fillRect(0, 0, r.w, r.h) }
    await drawNode(ctx, doc, files, id, 0, 0, true)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, format === 'jpg' ? 'image/jpeg' : 'image/png', 0.92))
    if (!blob) continue
    const name = `${n.name.replace(/[\\/:*?"<>|]/g, '_')}${scale !== 1 ? `@${scale}x` : ''}.${format}`
    download(blob, name)
    out.push(name)
  }
  return out
}
