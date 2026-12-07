// Built-in content, as CapCut's library: text styles, stickers, sound effects. Nothing is downloaded:
// stickers are vector shapes and sounds are synthesized on the spot
import type { AnimKind, SceneNode } from './model'

// ---- Text styles ----

export interface TextPreset {
  id: string
  label: string
  /** The text and its look, for a frame of this size */
  make: (fw: number, fh: number) => Partial<SceneNode>
  /** Where it sits: 0..1 of the frame, for the center of the text */
  at: [number, number]
}
const white = { color: 'FFFFFF', opacity: 100, visible: true }
const anim = (kind: AnimKind, dur = 0.5) => ({ kind, dur })
const unit = (fw: number, fh: number) => Math.min(fw, fh)

export const TEXT_PRESETS: TextPreset[] = [
  { id: 'title', label: 'Title', at: [0.5, 0.42], make: (w, h) => ({ text: 'Your title', fontSize: Math.round(unit(w, h) * 0.12), fontWeight: 800, align: 'center', fill: white, letterSpacing: -1, animIn: anim('pop', 0.45), animOut: anim('fade', 0.3) }) },
  { id: 'subtitle', label: 'Subtitle', at: [0.5, 0.8], make: (w, h) => ({ text: 'Say what happens here', fontSize: Math.round(unit(w, h) * 0.05), fontWeight: 600, align: 'center', fill: white, textBg: { color: '000000', opacity: 60, pad: Math.round(unit(w, h) * 0.015), radius: 8 }, animIn: anim('fade', 0.25) }) },
  { id: 'lower', label: 'Lower third', at: [0.32, 0.86], make: (w, h) => ({ text: 'Name Surname', fontSize: Math.round(unit(w, h) * 0.045), fontWeight: 700, align: 'left', fill: { color: '111111', opacity: 100, visible: true }, textBg: { color: 'F5D547', opacity: 100, pad: Math.round(unit(w, h) * 0.018), radius: 4 }, animIn: anim('slideRight', 0.4), animOut: anim('slideLeft', 0.3) }) },
  { id: 'punch', label: 'Punchline', at: [0.5, 0.5], make: (w, h) => ({ text: 'WAIT FOR IT', fontSize: Math.round(unit(w, h) * 0.09), fontWeight: 900, align: 'center', fill: { color: 'F5D547', opacity: 100, visible: true }, shadow: { x: 0, y: 6, blur: 0, color: '000000', opacity: 80, visible: true }, animIn: anim('wordPop', 0.6) }) },
  { id: 'type', label: 'Typewriter', at: [0.5, 0.5], make: (w, h) => ({ text: 'Typing this out', fontFamily: 'Consolas', fontSize: Math.round(unit(w, h) * 0.055), fontWeight: 500, align: 'center', fill: white, animIn: anim('typewriter', 1.2) }) },
  { id: 'big', label: 'Big number', at: [0.5, 0.45], make: (w, h) => ({ text: '01', fontSize: Math.round(unit(w, h) * 0.3), fontWeight: 900, align: 'center', fill: white, letterSpacing: -4, animIn: anim('letterRise', 0.6) }) },
  { id: 'label', label: 'Label', at: [0.5, 0.15], make: (w, h) => ({ text: 'NEW', fontSize: Math.round(unit(w, h) * 0.035), fontWeight: 700, align: 'center', fill: white, letterSpacing: 4, textBg: { color: 'E5484D', opacity: 100, pad: Math.round(unit(w, h) * 0.014), radius: 999 }, animIn: anim('zoomIn', 0.3) }) }
]

// ---- Stickers: vector shapes, editable like any path ----

export interface Sticker {
  id: string
  label: string
  type: 'path' | 'ellipse'
  /** Closed outline in 0..1 of the box */
  points?: [number, number][]
  /** Width over height */
  aspect: number
  fill: string | null
  stroke?: string
  anim: AnimKind
}

const ring = (n: number, outer: number, inner: number, turn = -Math.PI / 2): [number, number][] =>
  Array.from({ length: n * 2 }, (_, i) => {
    const r = i % 2 ? inner : outer, a = turn + (i * Math.PI) / n
    return [0.5 + (Math.cos(a) * r) / 2, 0.5 + (Math.sin(a) * r) / 2] as [number, number]
  })
const heart = (): [number, number][] => {
  const pts = Array.from({ length: 48 }, (_, i) => {
    const t = (i / 48) * Math.PI * 2
    return [16 * Math.pow(Math.sin(t), 3), -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))] as [number, number]
  })
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1])
  const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0
  return pts.map(([x, y]) => [(x - x0) / w, (y - y0) / h])
}

export const STICKERS: Sticker[] = [
  { id: 'arrow', label: 'Arrow', type: 'path', aspect: 1.6, fill: 'F5D547', anim: 'slideRight', points: [[0, 0.35], [0.6, 0.35], [0.6, 0.08], [1, 0.5], [0.6, 0.92], [0.6, 0.65], [0, 0.65]] },
  { id: 'star', label: 'Star', type: 'path', aspect: 1, fill: 'F5D547', anim: 'pop', points: ring(5, 1, 0.42) },
  { id: 'burst', label: 'Burst', type: 'path', aspect: 1, fill: 'E5484D', anim: 'spin', points: ring(12, 1, 0.72) },
  { id: 'heart', label: 'Heart', type: 'path', aspect: 1.1, fill: 'E5484D', anim: 'pop', points: heart() },
  { id: 'bubble', label: 'Speech bubble', type: 'path', aspect: 1.4, fill: 'FFFFFF', anim: 'zoomIn', points: [[0.05, 0], [0.95, 0], [1, 0.06], [1, 0.7], [0.95, 0.76], [0.35, 0.76], [0.15, 1], [0.2, 0.76], [0.05, 0.76], [0, 0.7], [0, 0.06]] },
  { id: 'circle', label: 'Circle highlight', type: 'ellipse', aspect: 1.3, fill: null, stroke: 'E5484D', anim: 'zoomIn' },
  { id: 'check', label: 'Check', type: 'path', aspect: 1.25, fill: '3DBE73', anim: 'pop', points: [[0, 0.55], [0.14, 0.4], [0.38, 0.64], [0.86, 0.1], [1, 0.25], [0.38, 0.92]] },
  { id: 'cross', label: 'Cross', type: 'path', aspect: 1, fill: 'E5484D', anim: 'pop', points: [[0.15, 0], [0.5, 0.35], [0.85, 0], [1, 0.15], [0.65, 0.5], [1, 0.85], [0.85, 1], [0.5, 0.65], [0.15, 1], [0, 0.85], [0.35, 0.5], [0, 0.15]] }
]

// ---- Sound effects, synthesized ----

export interface SoundFx { id: string; label: string; dur: number }
export const SOUNDS: SoundFx[] = [
  { id: 'whoosh', label: 'Whoosh', dur: 0.8 },
  { id: 'pop', label: 'Pop', dur: 0.2 },
  { id: 'click', label: 'Click', dur: 0.06 },
  { id: 'ding', label: 'Ding', dur: 1.4 },
  { id: 'riser', label: 'Riser', dur: 2 },
  { id: 'hit', label: 'Boom', dur: 1.2 },
  { id: 'glitch', label: 'Glitch', dur: 0.4 }
]

const RATE = 44100

function noise(ctx: OfflineAudioContext, dur: number): AudioBufferSourceNode {
  const b = ctx.createBuffer(1, Math.ceil(dur * RATE), RATE)
  const d = b.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  const s = ctx.createBufferSource()
  s.buffer = b
  return s
}
function env(ctx: OfflineAudioContext, points: [number, number][]): GainNode {
  const g = ctx.createGain()
  g.gain.setValueAtTime(points[0][1], points[0][0])
  for (const [t, v] of points.slice(1)) g.gain.linearRampToValueAtTime(v, t)
  return g
}

/** The sound as a 16-bit WAV file */
export async function renderSound(id: string): Promise<Uint8Array> {
  const fx = SOUNDS.find((s) => s.id === id)!
  const ctx = new OfflineAudioContext(1, Math.ceil(fx.dur * RATE), RATE)
  const out = ctx.createGain()
  out.gain.value = 0.8
  out.connect(ctx.destination)
  const T = fx.dur
  if (id === 'whoosh' || id === 'riser') {
    const n = noise(ctx, T), f = ctx.createBiquadFilter()
    f.type = 'bandpass'; f.Q.value = 1.2
    f.frequency.setValueAtTime(id === 'riser' ? 200 : 300, 0)
    if (id === 'riser') f.frequency.exponentialRampToValueAtTime(6000, T)
    else { f.frequency.exponentialRampToValueAtTime(3200, T * 0.45); f.frequency.exponentialRampToValueAtTime(500, T) }
    const g = env(ctx, id === 'riser' ? [[0, 0], [T * 0.9, 1], [T, 0]] : [[0, 0], [T * 0.45, 1], [T, 0]])
    n.connect(f).connect(g).connect(out)
    n.start()
    if (id === 'riser') {
      const o = ctx.createOscillator(), og = env(ctx, [[0, 0], [T * 0.9, 0.25], [T, 0]])
      o.type = 'sawtooth'; o.frequency.setValueAtTime(110, 0); o.frequency.exponentialRampToValueAtTime(880, T)
      o.connect(og).connect(out); o.start()
    }
  } else if (id === 'pop') {
    const o = ctx.createOscillator(), g = env(ctx, [[0, 0], [0.005, 1], [T, 0]])
    o.frequency.setValueAtTime(700, 0); o.frequency.exponentialRampToValueAtTime(140, T)
    o.connect(g).connect(out); o.start()
  } else if (id === 'click') {
    const n = noise(ctx, T), f = ctx.createBiquadFilter(), g = env(ctx, [[0, 1], [T, 0]])
    f.type = 'highpass'; f.frequency.value = 2500
    n.connect(f).connect(g).connect(out); n.start()
  } else if (id === 'ding') {
    for (const [hz, v] of [[1320, 0.6], [2640, 0.25], [3960, 0.1]] as const) {
      const o = ctx.createOscillator(), g = ctx.createGain()
      o.frequency.value = hz
      g.gain.setValueAtTime(0, 0); g.gain.linearRampToValueAtTime(v, 0.005); g.gain.exponentialRampToValueAtTime(0.0001, T)
      o.connect(g).connect(out); o.start()
    }
  } else if (id === 'hit') {
    const o = ctx.createOscillator(), g = ctx.createGain()
    o.frequency.setValueAtTime(120, 0); o.frequency.exponentialRampToValueAtTime(38, 0.5)
    g.gain.setValueAtTime(1, 0); g.gain.exponentialRampToValueAtTime(0.0001, T)
    o.connect(g).connect(out); o.start()
    const n = noise(ctx, T), f = ctx.createBiquadFilter(), ng = env(ctx, [[0, 0.5], [0.25, 0]])
    f.type = 'lowpass'; f.frequency.value = 900
    n.connect(f).connect(ng).connect(out); n.start()
  } else if (id === 'glitch') {
    const o = ctx.createOscillator(), g = ctx.createGain()
    o.type = 'square'
    for (let i = 0; i < 8; i++) {
      const t = (i / 8) * T
      o.frequency.setValueAtTime(200 + Math.random() * 1400, t)
      g.gain.setValueAtTime(i % 2 ? 0 : 0.35, t)
    }
    g.gain.setValueAtTime(0, T)
    o.connect(g).connect(out); o.start()
  }
  const buf = await ctx.startRendering()
  return wav(buf.getChannelData(0))
}

function wav(data: Float32Array): Uint8Array {
  const bytes = new Uint8Array(44 + data.length * 2)
  const v = new DataView(bytes.buffer)
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)) }
  str(0, 'RIFF'); v.setUint32(4, 36 + data.length * 2, true); str(8, 'WAVE'); str(12, 'fmt ')
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, RATE, true)
  v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, data.length * 2, true)
  for (let i = 0; i < data.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, data[i])) * 0x7fff, true)
  return bytes
}
