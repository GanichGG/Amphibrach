// MP4 export of a frame: draws every frame to a canvas exactly like the image export does,
// and hands the pixels to ffmpeg in the desktop app, which also mixes the sound.
import { drawNode, loadImage, type Sources } from './export'
import { mediaApi, mediaUrl } from './media'
import { ancestors, dbToGain, descendants, frameDuration, keyTimes, liveAt, nodeDuration, propAt, srcAt, transAt, type Doc, type MediaFile, type SceneNode } from './model'

export type VideoQuality = 'high' | 'standard' | 'small'
export type VideoCodec = 'h264' | 'hevc' | 'av1' | 'vp9' | 'prores' | 'gif' | 'mp3' | 'wav'
export interface VideoSettings { codec: VideoCodec; fps: number; quality: VideoQuality; /** False leaves the sound out of a video */ audio?: boolean }

/** What each export format is, for the menu and the dialog */
export const FORMATS: Record<VideoCodec, { label: string; ext: string; video: boolean; audio: boolean; quality: boolean; hint: string }> = {
  h264: { label: 'MP4 · H.264', ext: 'mp4', video: true, audio: true, quality: true, hint: 'Plays everywhere' },
  hevc: { label: 'MP4 · H.265', ext: 'mp4', video: true, audio: true, quality: true, hint: 'Half the size of H.264, slower to make' },
  av1: { label: 'MP4 · AV1', ext: 'mp4', video: true, audio: true, quality: true, hint: 'Smallest file, newest players only' },
  vp9: { label: 'WebM · VP9', ext: 'webm', video: true, audio: true, quality: true, hint: 'For the web, sound in Opus' },
  prores: { label: 'MOV · ProRes 422 HQ', ext: 'mov', video: true, audio: true, quality: false, hint: 'For editing in other apps: large files' },
  gif: { label: 'GIF', ext: 'gif', video: true, audio: false, quality: false, hint: 'Animation without sound' },
  mp3: { label: 'MP3 · sound only', ext: 'mp3', video: false, audio: true, quality: false, hint: 'The mixed sound, 256 kbps' },
  wav: { label: 'WAV · sound only', ext: 'wav', video: false, audio: true, quality: false, hint: 'The mixed sound, uncompressed' }
}
export interface ExportProgress { frame: number; total: number; startedAt: number }
export type VideoResult = { ok: true; path: string } | { ok: false; canceled?: boolean; error?: string }

interface AudioClip { path: string; start: number; inPoint: number; outPoint: number; speed: number; gain: number; gainExpr?: string; fadeIn: number; fadeOut: number }

/** Sound of a clip with a speed curve: short pieces, each at the curve's speed there, laid end to end */
function rampAudio(n: SceneNode, path: string): AudioClip[] {
  const len = nodeDuration(n)
  const pieces = Math.max(1, Math.min(80, Math.ceil(len / 0.25)))
  const out: AudioClip[] = []
  for (let i = 0; i < pieces; i++) {
    const a = (len * i) / pieces, b = (len * (i + 1)) / pieces
    const s0 = srcAt(n, a), s1 = srcAt(n, b)
    if (s1 - s0 < 0.005) continue
    const mid = (a + b) / 2
    out.push({
      path, start: n.start + a, inPoint: n.inPoint + s0, outPoint: n.inPoint + s1, speed: (s1 - s0) / (b - a),
      gain: dbToGain(propAt(n, 'volume', mid)), fadeIn: i === 0 ? Math.min(n.fadeIn, b - a) : 0, fadeOut: i === pieces - 1 ? Math.min(n.fadeOut, b - a) : 0
    })
  }
  return out
}

/**
 * Volume keyframes and transition crossfades as an ffmpeg expression of the clip's own time:
 * straight lines between points sampled along the curve. Fades stay with afade.
 */
export function gainExpression(doc: Doc, n: SceneNode): string | undefined {
  const len = nodeDuration(n)
  const keyed = (n.keys?.volume?.length ?? 0) > 0
  const marks = [0, len, ...keyTimes(n).filter((k) => k > 0 && k < len)]
  // Transitions in and out change the level too
  const probe = (l: number) => transAt(doc, n, n.start + l)
  if (!keyed && !probe(0) && !probe(Math.max(0, len - 0.05))) return undefined
  if (n.transIn) marks.push(Math.min(len, n.transIn.dur))
  for (let l = 0; l < len; l += 0.25) if (probe(l)) marks.push(l)
  const base = [...new Set(marks.map((m) => Math.round(m * 1000) / 1000))].sort((a, b) => a - b)
  const pts: [number, number][] = []
  base.forEach((a, i) => {
    const b = base[i + 1]
    const steps = b === undefined ? 1 : 6
    for (let j = 0; j < steps; j++) {
      const l = b === undefined ? a : a + ((b - a) * j) / steps
      const live = liveAt(doc, n, n.start + l)
      // liveAt's gain includes the fades, which afade already applies
      const fade = (n.fadeIn > 0 ? Math.min(1, l / n.fadeIn) : 1) * (n.fadeOut > 0 ? Math.min(1, (len - l) / n.fadeOut) : 1)
      const g = dbToGain(keyed ? propAt(n, 'volume', l) : n.volume) * (fade > 0.001 ? live.gain / Math.max(0.001, fade) : 1)
      pts.push([l, Math.max(0, Math.min(1, g))])
    }
  })
  const f = (v: number) => v.toFixed(4)
  let expr = f(pts[pts.length - 1][1])
  for (let i = pts.length - 2; i >= 0; i--) {
    const [t0, v0] = pts[i], [t1, v1] = pts[i + 1]
    if (t1 - t0 < 1e-4) continue
    expr = `if(lt(t\,${f(t1)})\,${f(v0)}+(${f(v1 - v0)})*(t-${f(t0)})/${f(t1 - t0)}\,${expr})`
  }
  return expr
}
interface Bridge {
  exportVideo?: {
    start: (o: { name: string; codec: VideoCodec; width: number; height: number; fps: number; duration: number; quality: VideoQuality; audio: AudioClip[]; sources: string[] }) => Promise<VideoResult>
    frame: (pixels: Uint8Array) => Promise<boolean>
    finish: () => Promise<VideoResult>
    cancel: () => Promise<void>
    reveal: (path: string) => Promise<void>
  }
}
const bridge = (): Bridge['exportVideo'] => (window as unknown as { amphibrach?: Bridge }).amphibrach?.exportVideo

export const canExportVideo = (): boolean => !!bridge()
export const revealFile = (path: string): void => { void bridge()?.reveal(path) }

/** Output size: the frame's own size, rounded to even numbers as the video codecs need */
export function videoSize(frame: SceneNode): { w: number; h: number } {
  const even = (v: number) => Math.max(2, Math.round(v / 2) * 2)
  return { w: even(frame.w), h: even(frame.h) }
}

/** The time a clip inside compound clips can play: where all of them are on, or null outside any compound */
function compoundWindow(doc: Doc, n: SceneNode): [number, number] | null {
  let win: [number, number] | null = null
  for (const a of ancestors(doc, n.id)) {
    const c = doc.nodes[a]
    if (!c?.compound) continue
    const w: [number, number] = [c.start, c.start + nodeDuration(c)]
    win = win ? [Math.max(win[0], w[0]), Math.min(win[1], w[1])] : w
  }
  return win
}

/** A clip is heard and seen only if it and every layer above it are visible */
const shown = (doc: Doc, n: SceneNode) => n.visible && ancestors(doc, n.id).every((a) => doc.nodes[a]?.visible !== false)

function seek(v: HTMLVideoElement, t: number): Promise<void> {
  if (Math.abs(v.currentTime - t) < 0.0005 && v.readyState >= 2) return Promise.resolve()
  return new Promise((resolve) => {
    const done = () => { v.removeEventListener('seeked', done); v.removeEventListener('error', done); resolve() }
    v.addEventListener('seeked', done)
    v.addEventListener('error', done)
    v.currentTime = t
  })
}

function openVideo(url: string): Promise<HTMLVideoElement | null> {
  return new Promise((resolve) => {
    const v = document.createElement('video')
    v.crossOrigin = 'anonymous'
    v.muted = true
    v.preload = 'auto'
    v.playsInline = true
    const timer = window.setTimeout(() => resolve(null), 15000)
    v.onloadeddata = () => { window.clearTimeout(timer); resolve(v) }
    v.onerror = () => { window.clearTimeout(timer); resolve(null) }
    v.src = url
  })
}

export async function exportVideo(
  doc: Doc, files: MediaFile[], frameId: string, settings: VideoSettings,
  onProgress: (p: ExportProgress) => void, signal: AbortSignal
): Promise<VideoResult> {
  const api = bridge()
  if (!api) return { ok: false, error: 'Video export works in the desktop app' }
  const frame = doc.nodes[frameId]
  const duration = frameDuration(doc, frameId)
  if (!frame || duration <= 0) return { ok: false, error: 'This frame has no video or audio to export' }

  const fileOf = (n: SceneNode) => files.find((f) => f.id === n.fileId)
  const clips = descendants(doc, frameId).map((id) => doc.nodes[id]).filter((n): n is SceneNode => !!n && (n.type === 'video' || n.type === 'audio'))
  const audio: AudioClip[] = settings.audio === false ? [] : clips
    .filter((n) => shown(doc, n) && !n.muted && !n.freeze && nodeDuration(n) > 0)
    .flatMap((n) => {
      const f = fileOf(n)
      if (!f?.path || f.missing || f.hasAudio === false) return []
      // Inside a compound clip the sound plays only while the compound does: cut to its window
      const win = compoundWindow(doc, n)
      if (win && !n.speedCurve?.length) {
        const s0 = Math.max(n.start, win[0]), e0 = Math.min(n.start + nodeDuration(n), win[1])
        if (e0 - s0 < 0.02) return []
        const inPoint = n.inPoint + (s0 - n.start) * n.speed
        return [{ path: f.path, start: s0, inPoint, outPoint: inPoint + (e0 - s0) * n.speed, speed: n.speed, gain: dbToGain(n.volume), gainExpr: gainExpression(doc, n), fadeIn: s0 > n.start ? 0 : n.fadeIn, fadeOut: e0 < n.start + nodeDuration(n) ? 0 : n.fadeOut }]
      }
      if (n.speedCurve?.length) return rampAudio(n, f.path)
      return [{ path: f.path, start: n.start, inPoint: n.inPoint, outPoint: n.outPoint, speed: n.speed, gain: dbToGain(n.volume), gainExpr: gainExpression(doc, n), fadeIn: n.fadeIn, fadeOut: n.fadeOut }]
    })

  const format = FORMATS[settings.codec]
  if (!format.video && audio.length === 0) return { ok: false, error: 'There is no sound in this frame to export' }
  const { w, h } = videoSize(frame)
  // Every file the project reads, so the export cannot be saved over one
  const sources = [...new Set(files.map((f) => f.path).filter((p): p is string => !!p))]
  const kx = w / frame.w, ky = h / frame.h
  // GIF players handle at most about 50 fps; 25 keeps the file small
  const fps = settings.codec === 'gif' ? Math.min(25, settings.fps) : settings.fps
  const total = format.video ? Math.max(1, Math.ceil(duration * fps - 1e-6)) : 0

  // Our own video elements, so the canvas on screen is left alone
  const videos = new Map<string, HTMLVideoElement>()
  /** Where each clip's video element starts in its source, when it plays a prepared part of it */
  const offsets = new Map<string, number>()
  const pictures = format.video ? clips.filter((n) => n.type === 'video' && shown(doc, n)) : []
  // Each source is first copied, only the part in use, with every frame a keyframe: stepping through it is then
  // several times faster than through the original, where each step decodes from the last keyframe
  const media = mediaApi()
  const prepared = new Map<string, Promise<{ url: string; from: number } | null>>()
  const prepare = (f: MediaFile) => {
    if (!prepared.has(f.id)) {
      const used = pictures.filter((n) => n.fileId === f.id)
      const from = Math.max(0, Math.min(...used.map((n) => n.inPoint)) - 0.2)
      const to = Math.min(f.duration || Infinity, Math.max(...used.map((n) => n.outPoint)) + 0.2)
      prepared.set(f.id, f.path && media?.seekable && Number.isFinite(to)
        ? media.seekable(f.path, from, to).then((r) => (r.ok ? { url: mediaUrl(r.path), from } : null)).catch(() => null)
        : Promise.resolve(null))
    }
    return prepared.get(f.id)!
  }
  for (const n of pictures) {
    const f = fileOf(n)
    if (!f || f.missing) continue
    const copy = n.freeze ? null : await prepare(f)
    if (signal.aborted) break
    // The original is the fallback when the copy could not be made
    const fast = copy ? await openVideo(copy.url) : null
    const v = fast ?? await openVideo(f.url)
    if (signal.aborted) break
    if (!v) return { ok: false, error: `${f.name} could not be read` }
    videos.set(n.id, v)
    offsets.set(n.id, fast && copy ? copy.from : 0)
  }
  const images = new Map<string, Promise<HTMLImageElement | null>>()
  const cleanup = () => { for (const v of videos.values()) { v.removeAttribute('src'); v.load() } }
  if (signal.aborted) { cleanup(); return { ok: false, canceled: true } }

  const started = await api.start({ name: frame.name, codec: settings.codec, width: w, height: h, fps, duration, quality: settings.quality, audio, sources })
  if (!started.ok) { cleanup(); return started }

  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  // A GPU canvas: video frames, blur and shadows draw far faster there; only the final read comes back to memory
  const ctx = canvas.getContext('2d')!
  const startedAt = performance.now()
  let pending: Promise<boolean> = Promise.resolve(true)
  let lastReport = 0

  /** Puts every clip on screen at frame `i` on its exact picture */
  const seekAt = (i: number) => Promise.all(pictures.map((n) => {
    const v = videos.get(n.id)
    const l = i / fps - n.start
    if (!v || l < 0 || l > nodeDuration(n)) return null
    // A still stays on the frame at its in point
    const local = n.freeze ? 0 : Math.min(srcAt(n, l), n.outPoint - n.inPoint)
    return seek(v, Math.max(0, Math.min(n.inPoint + local - (offsets.get(n.id) ?? 0) + 0.001, v.duration - 0.001)))
  }))

  try {
    let ready: Promise<unknown> = seekAt(0)
    for (let i = 0; i < total; i++) {
      if (signal.aborted) { await api.cancel(); return { ok: false, canceled: true } }
      const t = i / fps
      await ready
      const sources: Sources = {
        time: t,
        video: (id) => {
          const n = doc.nodes[id]
          const v = videos.get(id)
          if (!n || !v) return null
          const l = t - n.start
          return l < 0 || l > nodeDuration(n) ? null : v
        },
        image: (url) => {
          if (!images.has(url)) images.set(url, loadImage(url))
          return images.get(url)!
        }
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.globalAlpha = 1
      ctx.fillStyle = '#000'
      ctx.fillRect(0, 0, w, h)
      ctx.setTransform(kx, 0, 0, ky, 0, 0)
      await drawNode(ctx, doc, files, frameId, 0, 0, true, sources)
      // The videos move on to the next frame while this one is read back: drawImage has already taken its picture
      ready = i + 1 < total ? seekAt(i + 1) : Promise.resolve()
      const pixels = new Uint8Array(ctx.getImageData(0, 0, w, h).data.buffer)
      // ffmpeg takes the previous frame while this one was drawn
      if (!(await pending)) break
      pending = api.frame(pixels)
      const now = performance.now()
      if (now - lastReport > 100 || i === total - 1) { lastReport = now; onProgress({ frame: i + 1, total, startedAt }) }
    }
    await Promise.all([pending, ready])
    if (signal.aborted) { await api.cancel(); return { ok: false, canceled: true } }
    return await api.finish()
  } catch (err) {
    await api.cancel()
    return { ok: false, error: err instanceof Error ? err.message : 'Export failed' }
  } finally {
    cleanup()
  }
}
