// Document model: a flat map of nodes with parent/children links, like Figma's scene graph

export type NodeType = 'frame' | 'rect' | 'ellipse' | 'text' | 'path' | 'video' | 'image' | 'audio' | 'boolean'
export type MediaKind = 'video' | 'audio' | 'image'

export type PaintKind = 'solid' | 'linear' | 'radial' | 'image'
export interface GradientStop { pos: number; color: string; opacity: number }
export type ImageFit = 'fill' | 'fit' | 'tile'
/**
 * A fill: one color, a gradient or an image. `color` and `opacity` are the solid color;
 * gradients keep their own stops, images point at a project file. `kind` missing means solid.
 */
export interface Paint {
  color: string
  opacity: number
  visible: boolean
  kind?: PaintKind
  stops?: GradientStop[]
  /** Linear gradients, degrees like CSS: 0 points up, 90 to the right */
  angle?: number
  fileId?: string | null
  fit?: ImageFit
}
export interface Stroke extends Paint { width: number }
export interface Adjust {
  exposure: number; contrast: number; saturation: number; temperature: number
  /** A color filter preset (see LOOKS) and how strong it is, 0..100 */
  look?: string | null
  lookAmount?: number
}
/** CSS mix-blend-mode names; the export maps them to canvas composite operations */
export type BlendMode = 'normal' | 'multiply' | 'screen' | 'overlay' | 'darken' | 'lighten' | 'color-dodge' | 'color-burn'
  | 'hard-light' | 'soft-light' | 'difference' | 'exclusion' | 'hue' | 'saturation' | 'color' | 'luminosity'
export interface Shadow { x: number; y: number; blur: number; color: string; opacity: number; visible: boolean }
export type AnimKind = 'none' | 'fade' | 'slideLeft' | 'slideRight' | 'slideUp' | 'slideDown' | 'zoomIn' | 'zoomOut' | 'spin' | 'pop'
  // Text only: letters and words come in one by one
  | 'typewriter' | 'wordPop' | 'letterRise'
export const TEXT_ANIMS: AnimKind[] = ['typewriter', 'wordPop', 'letterRise']

/** Properties that can change over time with keyframes */
export type KeyProp = 'x' | 'y' | 'w' | 'h' | 'scale' | 'rotation' | 'opacity' | 'volume' | 'radius' | 'blur' | 'bgBlur'
  | 'fontSize' | 'lineHeight' | 'letterSpacing' | 'strokeWidth' | 'fillOpacity'
  | 'exposure' | 'contrast' | 'saturation' | 'temperature'
  | 'shadowX' | 'shadowY' | 'shadowBlur' | 'shadowOpacity' | 'textBgPad' | 'textBgRadius' | 'textBgOpacity'
/** A keyframe: value `v` at `t` seconds from the clip's start; the curve to the next one is smooth unless set */
/** A cubic Bézier motion curve, as CSS cubic-bezier(x1, y1, x2, y2) */
export type Bezier = [number, number, number, number]
/** How the value moves from this keyframe to the next: a named curve, a custom Bézier, or held until the next key */
export type Ease = 'smooth' | 'linear' | 'hold' | Bezier
export interface Key { t: number; v: number; ease?: Ease }
export type TransKind = 'dissolve' | 'fadeBlack' | 'slideLeft' | 'slideRight' | 'slideUp' | 'wipe' | 'circle' | 'zoom' | 'blur'
/** How a clip comes in over the end of the clip before it on the same track; the two overlap by `dur` */
export interface Transition { kind: TransKind; dur: number }
/** Parts of the source cut away from each side, 0..1 */
export interface Crop { l: number; t: number; r: number; b: number }
export type MaskKind = 'circle' | 'rect' | 'linear' | 'mirror'
/** A shape that shows part of a clip; center and size in 0..1 of the layer, feather in 0..100 */
export interface Mask { kind: MaskKind; x: number; y: number; w: number; h: number; angle: number; feather: number; invert: boolean }
/** Green or blue screen removal: similarity and smoothness 0..100, spill cleans the key color off edges */
export interface Chroma { color: string; similarity: number; smooth: number; spill: number }
/** A box behind text, like CapCut's text background */
export interface TextBg { color: string; opacity: number; pad: number; radius: number }
export type TrackKind = 'video' | 'overlay' | 'audio'
/** How a clip comes on screen or leaves it, over `dur` seconds */
export interface ClipAnim { kind: AnimKind; dur: number }

export interface SceneNode {
  id: string
  type: NodeType
  name: string
  parentId: string | null
  /** Back to front */
  children: string[]
  /** Position relative to the parent, size and rotation in canvas units */
  x: number
  y: number
  w: number
  h: number
  rotation: number
  opacity: number
  visible: boolean
  locked: boolean
  expanded: boolean
  radius: number
  fill: Paint | null
  stroke: Stroke | null
  clip: boolean
  // Text
  text: string
  fontSize: number
  fontWeight: number
  align: 'left' | 'center' | 'right'
  lineHeight: number
  /** Text box grows with its content until the user sets a width */
  autoWidth: boolean
  // Path: points in 0..1 of the node box
  points: [number, number][]
  closed: boolean
  // Media
  fileId: string | null
  /** Where the clip begins on its frame's timeline, in seconds */
  start: number
  /** Clips with the same link id (a video and its sound) move and trim together */
  linkId: string | null
  inPoint: number
  outPoint: number
  speed: number
  /** Speed ramp, as CapCut's speed curve: points of [place in the source 0..1, speed ×]; it replaces `speed` while set */
  speedCurve: [number, number][] | null
  volume: number
  muted: boolean
  /** Seconds the clip takes to appear and to disappear, picture and sound together */
  fadeIn: number
  fadeOut: number
  adjust: Adjust
  // Effects
  blend: BlendMode
  shadow: Shadow | null
  /** Layer blur, px */
  blur: number
  flipX: boolean
  flipY: boolean
  animIn: ClipAnim
  animOut: ClipAnim
  // Timeline
  /** Row of the timeline within the clip's kind (video, overlay or audio); video row 0 is the main track */
  track: number
  /** Length of text, image and shape clips in seconds; 0 keeps the layer on screen for the whole video */
  dur: number
  /** A still of the video at its in point, shown for `dur` seconds */
  freeze: boolean
  /** Scale in percent, around the layer's center */
  scale: number
  keys: Partial<Record<KeyProp, Key[]>>
  transIn: Transition | null
  // Picture
  crop: Crop | null
  mask: Mask | null
  chroma: Chroma | null
  /** Blurred copy of the video filling the frame behind it, px; 0 is off */
  bgBlur: number
  /** Used as a mask, as in Figma: the shape is not drawn, its alpha cuts the layers that point at it */
  isMask: boolean
  /** The sibling layer whose shape cuts this one */
  maskId: string | null
  // Text
  fontFamily: string
  letterSpacing: number
  textBg: TextBg | null
  /** Made by caption import: styled together */
  caption: boolean
  /** A video frame's timeline markers, in seconds of its timeline */
  markers: Marker[]
  /** Beats found in a sound clip, in seconds of its source file, so they stay on the music when the clip moves or is trimmed */
  beats: number[]
  // ---- Design system, as in Figma ----
  /** How the layer follows its parent frame when the frame is resized */
  constraints: Constraints
  /** Auto layout of a frame's children; null is free placement */
  layout: AutoLayout | null
  /** In an auto layout frame: fill the free space along the frame's direction, or stretch across it */
  grow: boolean
  stretch: boolean
  /** A main component: copies of it are instances that follow its changes */
  component: boolean
  /** An instance: the main component it shows */
  instanceOf: string | null
  /** Inside an instance: the layer of the main component this one copies, and the fields changed on this copy */
  srcId: string | null
  overrides: string[]
  /** Shared color and text styles */
  fillStyle: string | null
  textStyle: string | null
  /** A boolean group: how its shapes combine */
  boolOp: BoolOp
  /**
   * A compound clip: a frame holding clips that the timeline shows and moves as one, on this kind of track.
   * Its children keep frame times; `inPoint` is how far into them the compound starts
   */
  compound: TrackKind | null
  /** A video frame's own length in seconds; 0 follows its clips (ends with the last one) */
  length: number
}

export type HConstraint = 'left' | 'right' | 'leftRight' | 'center' | 'scale'
export type VConstraint = 'top' | 'bottom' | 'topBottom' | 'center' | 'scale'
export interface Constraints { h: HConstraint; v: VConstraint }
export type LayoutAlign = 'start' | 'center' | 'end'
export interface AutoLayout {
  dir: 'h' | 'v'
  gap: number
  /** Padding: top, right, bottom, left */
  pad: [number, number, number, number]
  /** Along the direction (start, center, end, or space between) and across it */
  justify: LayoutAlign | 'between'
  align: LayoutAlign
  /** The frame's size follows its content (hug) or stays as set (fixed), per axis */
  hugW: boolean
  hugH: boolean
}
export type BoolOp = 'union' | 'subtract' | 'intersect' | 'exclude'
export interface Style {
  id: string
  name: string
  kind: 'color' | 'text'
  /** Color styles: the paint; text styles: the font fields */
  paint?: Paint
  text?: Pick<SceneNode, 'fontFamily' | 'fontSize' | 'fontWeight' | 'lineHeight' | 'letterSpacing'>
}

export interface Marker { id: string; t: number; label: string }

export interface Comment { id: string; x: number; y: number; text: string; createdAt: number }

export interface MediaFile {
  id: string
  name: string
  kind: MediaKind
  size: number
  url: string
  /** Absolute path on disk, known in the desktop app */
  path: string | null
  width: number
  height: number
  duration: number
  missing?: boolean
  /** False when a video file has no sound track */
  hasAudio?: boolean
  /** A small copy of a heavy video for smooth editing; the export always reads the original */
  proxy?: string | null
}

export interface Doc {
  name: string
  nodes: Record<string, SceneNode>
  /** Top-level nodes, back to front */
  root: string[]
  comments: Comment[]
  selection: string[]
  pageBg: string
  /** Shared color and text styles of the project */
  styles: Style[]
}

export interface Rect { x: number; y: number; w: number; h: number }

export const emptyDoc = (): Doc => ({ name: 'Untitled project', nodes: {}, root: [], comments: [], selection: [], pageBg: '121212', styles: [] })

let seq = 0
export const uid = (): string => `${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`

const typeNames: Record<NodeType, string> = {
  frame: 'Frame', rect: 'Rectangle', ellipse: 'Ellipse', text: 'Text', path: 'Vector', video: 'Video', image: 'Image', audio: 'Audio', boolean: 'Union'
}

/** Figma-style default names: Frame 1, Rectangle 2 */
export const nextName = (doc: Doc, type: NodeType): string =>
  `${typeNames[type]} ${Object.values(doc.nodes).filter((n) => n.type === type).length + 1}`

export function makeNode(type: NodeType, patch: Partial<SceneNode> = {}): SceneNode {
  const isShape = type === 'rect' || type === 'ellipse'
  return {
    id: uid(), type, name: typeNames[type], parentId: null, children: [],
    x: 0, y: 0, w: 100, h: 100, rotation: 0, opacity: 100, visible: true, locked: false, expanded: true,
    radius: 0,
    fill: type === 'frame' ? { color: '262A2D', opacity: 100, visible: true }
      : isShape ? { color: 'D9D9D9', opacity: 100, visible: true }
      : type === 'text' ? { color: 'F0F0E8', opacity: 100, visible: true }
      : null,
    stroke: type === 'path' ? { color: 'F0F0E8', opacity: 100, visible: true, width: 2 } : null,
    clip: true,
    text: '', fontSize: 48, fontWeight: 500, align: 'left', lineHeight: 1.2, autoWidth: true,
    points: [], closed: false,
    fileId: null, start: 0, linkId: null, inPoint: 0, outPoint: 0, speed: 1, speedCurve: null, volume: 0, muted: false, fadeIn: 0, fadeOut: 0,
    adjust: { exposure: 0, contrast: 0, saturation: 0, temperature: 0 },
    blend: 'normal', shadow: null, blur: 0, flipX: false, flipY: false,
    animIn: { kind: 'none', dur: 0.5 }, animOut: { kind: 'none', dur: 0.5 },
    track: 0, dur: 0, freeze: false, scale: 100, keys: {}, transIn: null,
    crop: null, mask: null, chroma: null, bgBlur: 0, isMask: false, maskId: null,
    fontFamily: 'Inter Variable', letterSpacing: 0, textBg: null, caption: false, markers: [], beats: [],
    constraints: { h: 'left', v: 'top' }, layout: null, grow: false, stretch: false, component: false, instanceOf: null, srcId: null, overrides: [],
    fillStyle: null, textStyle: null, boolOp: 'union', compound: null, length: 0,
    ...patch
  }
}

export const isMedia = (n: SceneNode): boolean => n.type === 'video' || n.type === 'audio' || n.type === 'image'
export const isTimed = (n: SceneNode): boolean => n.type === 'video' || n.type === 'audio'
/** Anything with a place on the timeline: video, sound, and text, images or shapes given a length */
export const isClip = (n: SceneNode): boolean => isTimed(n) || (n.dur ?? 0) > 0
export const trackKind = (n: SceneNode): TrackKind => n.compound ?? (n.type === 'audio' ? 'audio' : n.type === 'video' ? 'video' : 'overlay')
/** Nodes drawn on the canvas; audio lives only in layers and on the timeline */
export const isVisual = (n: SceneNode): boolean => n.type !== 'audio'

export const childrenOf = (doc: Doc, parentId: string | null): string[] => (parentId ? doc.nodes[parentId]?.children ?? [] : doc.root)

export function ancestors(doc: Doc, id: string): string[] {
  const out: string[] = []
  let p = doc.nodes[id]?.parentId ?? null
  while (p) { out.unshift(p); p = doc.nodes[p]?.parentId ?? null }
  return out
}

export const isInside = (doc: Doc, id: string, ancestorId: string): boolean => ancestors(doc, id).includes(ancestorId)

export function absPos(doc: Doc, id: string): { x: number; y: number } {
  let x = 0, y = 0
  let n: SceneNode | undefined = doc.nodes[id]
  while (n) { x += n.x; y += n.y; n = n.parentId ? doc.nodes[n.parentId] : undefined }
  return { x, y }
}

export function absRect(doc: Doc, id: string): Rect {
  const n = doc.nodes[id]
  const p = absPos(doc, id)
  return { x: p.x, y: p.y, w: n?.w ?? 0, h: n?.h ?? 0 }
}

export function unionRect(rects: Rect[]): Rect | null {
  if (rects.length === 0) return null
  const x1 = Math.min(...rects.map((r) => r.x)), y1 = Math.min(...rects.map((r) => r.y))
  const x2 = Math.max(...rects.map((r) => r.x + r.w)), y2 = Math.max(...rects.map((r) => r.y + r.h))
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }
}

/** The layer cutting this one, when it is a sibling still used as a mask */
export const maskOf = (doc: Doc, n: SceneNode): SceneNode | null => {
  const m = n.maskId ? doc.nodes[n.maskId] : undefined
  return m && m.isMask && m.parentId === n.parentId && m.id !== n.id ? m : null
}

/** Use as mask, like Figma's Ctrl+Alt+M. Several layers: a shape among them cuts the rest. One layer: it cuts the layers under it that it covers */
export function makeMask(doc: Doc, ids: string[]): Doc | null {
  const first = doc.nodes[ids[0]]
  if (!first) return null
  const siblings = childrenOf(doc, first.parentId)
  const picked = ids.map((id) => doc.nodes[id]).filter((n) => n && n.parentId === first.parentId && n.type !== 'audio' && n.type !== 'frame')
  const z = (n: SceneNode) => siblings.indexOf(n.id)
  const shape = (n: SceneNode) => n.type === 'rect' || n.type === 'ellipse' || n.type === 'path' || n.type === 'text'
  let mask: SceneNode | undefined
  let targets: SceneNode[]
  if (picked.length >= 2) {
    const shapes = picked.filter(shape)
    mask = (shapes.length && shapes.length < picked.length ? shapes : picked).sort((a, b) => z(a) - z(b))[0]
    targets = picked.filter((n) => n.id !== mask!.id)
  } else {
    mask = picked[0]
    if (!mask) return null
    const box = absRect(doc, mask.id)
    targets = siblings.slice(0, z(mask)).map((id) => doc.nodes[id])
      .filter((n) => n && n.type !== 'audio' && !n.isMask && intersects(absRect(doc, n.id), box))
  }
  if (!mask || targets.length === 0) return null
  const nodes = { ...doc.nodes, [mask.id]: { ...mask, isMask: true, maskId: null } }
  for (const t of targets) nodes[t.id] = { ...nodes[t.id], maskId: mask.id }
  return { ...doc, nodes }
}

/** Release mask: the shapes are drawn again and nothing points at them */
export function releaseMasks(doc: Doc, maskIds: Set<string>): Doc {
  const nodes = { ...doc.nodes }
  for (const n of Object.values(doc.nodes)) {
    if (maskIds.has(n.id)) nodes[n.id] = { ...nodes[n.id], isMask: false }
    if (n.maskId && maskIds.has(n.maskId)) nodes[n.id] = { ...nodes[n.id], maskId: null }
  }
  return { ...doc, nodes }
}

export const intersects = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
export const containsPt = (r: Rect, x: number, y: number): boolean => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h

/** Deepest visible, unlocked frame under a canvas point */
export function frameAt(doc: Doc, x: number, y: number, exclude: Set<string> = new Set()): string | null {
  const search = (ids: string[]): string | null => {
    for (let i = ids.length - 1; i >= 0; i--) {
      const n = doc.nodes[ids[i]]
      if (!n || n.type !== 'frame' || !n.visible || n.locked || exclude.has(n.id)) continue
      if (!containsPt(absRect(doc, n.id), x, y)) continue
      return search(n.children) ?? n.id
    }
    return null
  }
  return search(doc.root)
}

/** Keep only the outermost of the given ids (dropping ones whose ancestor is also listed) */
export const topmost = (doc: Doc, ids: string[]): string[] => ids.filter((id) => doc.nodes[id] && !ancestors(doc, id).some((a) => ids.includes(a)))

export function descendants(doc: Doc, id: string): string[] {
  const out: string[] = []
  const walk = (i: string) => { for (const c of doc.nodes[i]?.children ?? []) { out.push(c); walk(c) } }
  walk(id)
  return out
}

export const nodeDuration = (n: SceneNode): number =>
  isTimed(n) && !n.freeze ? Math.max(0, n.speedCurve?.length ? rampOf(n).total : (n.outPoint - n.inPoint) / n.speed) : Math.max(0, n.dur ?? 0)

// ---- Speed curves ----

/** Speed curve presets, named the way CapCut and editors name them; values are speed × along the source */
export const SPEED_PRESETS: { id: string; label: string; points: [number, number][] }[] = [
  { id: 'montage', label: 'Montage', points: [[0, 1], [0.3, 1], [0.4, 4], [0.6, 4], [0.7, 1], [1, 1]] },
  { id: 'hero', label: 'Hero', points: [[0, 2], [0.35, 2], [0.5, 0.3], [0.65, 2], [1, 2]] },
  { id: 'bullet', label: 'Bullet', points: [[0, 3], [0.4, 0.25], [0.6, 0.25], [1, 3]] },
  { id: 'jump', label: 'Jump cut', points: [[0, 1], [0.45, 1], [0.5, 6], [0.55, 1], [1, 1]] },
  { id: 'flashIn', label: 'Flash in', points: [[0, 5], [0.3, 1], [1, 1]] },
  { id: 'flashOut', label: 'Flash out', points: [[0, 1], [0.7, 1], [1, 5]] }
]
export const SPEED_MIN = 0.1, SPEED_MAX = 10

/** Speed × at place `p` (0..1) of the trimmed source: smooth between points */
export function speedAt(curve: [number, number][], p: number): number {
  if (curve.length === 0) return 1
  if (p <= curve[0][0]) return curve[0][1]
  const last = curve[curve.length - 1]
  if (p >= last[0]) return last[1]
  let i = 0
  while (i < curve.length - 2 && curve[i + 1][0] <= p) i++
  const [p0, v0] = curve[i], [p1, v1] = curve[i + 1]
  const u = (p - p0) / Math.max(1e-6, p1 - p0)
  // Eased between points, in log space so 0.5× to 2× reads as even as 1× to 4×
  const e = (1 - Math.cos(Math.PI * u)) / 2
  return Math.exp(Math.log(v0) + (Math.log(v1) - Math.log(v0)) * e)
}

const RAMP_STEPS = 400
interface Ramp { src: number; total: number; out: Float64Array }
const rampCache = new WeakMap<[number, number][], Map<number, Ramp>>()
/** Output time at each step of the source, so source and clip time convert both ways */
function rampOf(n: SceneNode): Ramp {
  const curve = n.speedCurve!
  const src = Math.max(0, n.outPoint - n.inPoint)
  let byLen = rampCache.get(curve)
  if (!byLen) { byLen = new Map(); rampCache.set(curve, byLen) }
  const hit = byLen.get(src)
  if (hit) return hit
  const out = new Float64Array(RAMP_STEPS + 1)
  const ds = src / RAMP_STEPS
  for (let i = 1; i <= RAMP_STEPS; i++) out[i] = out[i - 1] + ds / speedAt(curve, (i - 0.5) / RAMP_STEPS)
  const r = { src, total: out[RAMP_STEPS], out }
  byLen.set(src, r)
  return r
}

/** Seconds into the trimmed source shown `local` seconds into the clip */
export function srcAt(n: SceneNode, local: number): number {
  if (!n.speedCurve?.length) return local * n.speed
  const r = rampOf(n)
  if (local <= 0) return 0
  if (local >= r.total) return r.src
  let lo = 0, hi = RAMP_STEPS
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (r.out[m] <= local) lo = m; else hi = m }
  const f = (local - r.out[lo]) / Math.max(1e-9, r.out[hi] - r.out[lo])
  return ((lo + f) / RAMP_STEPS) * r.src
}

/** Seconds into the clip where `src` seconds of the trimmed source show */
export function outAt(n: SceneNode, src: number): number {
  if (!n.speedCurve?.length) return src / n.speed
  const r = rampOf(n)
  const x = Math.max(0, Math.min(RAMP_STEPS, (src / Math.max(1e-9, r.src)) * RAMP_STEPS))
  const i = Math.min(RAMP_STEPS - 1, Math.floor(x))
  return r.out[i] + (r.out[i + 1] - r.out[i]) * (x - i)
}

/** Speed × at `local` seconds into the clip */
export const speedNow = (n: SceneNode, local: number): number =>
  n.speedCurve?.length ? speedAt(n.speedCurve, srcAt(n, local) / Math.max(1e-9, n.outPoint - n.inPoint)) : n.speed

/** New in and out points; a speed curve stays on the same moments of the source */
export function trimTo(n: SceneNode, inPoint: number, outPoint: number): Partial<SceneNode> {
  const c = n.speedCurve
  if (!c?.length) return { inPoint, outPoint }
  const len = n.outPoint - n.inPoint
  if (len <= 0 || outPoint <= inPoint) return { inPoint, outPoint }
  const a = (inPoint - n.inPoint) / len, b = (outPoint - n.inPoint) / len
  const inside = c.filter(([p]) => p > a + 1e-4 && p < b - 1e-4).map(([p, v]): [number, number] => [(p - a) / (b - a), v])
  const curve: [number, number][] = [[0, speedAt(c, a)], ...inside, [1, speedAt(c, b)]]
  return { inPoint, outPoint, speedCurve: curve.map(([p, v]) => [Math.round(p * 1e4) / 1e4, Math.round(v * 100) / 100]) }
}

export const clipEnd = (n: SceneNode): number => (isClip(n) ? (n.start ?? 0) + nodeDuration(n) : 0)

/** How much of a clip shows at frame time `t`: 0 outside it, ramping over its fade in and fade out */
export function fadeAt(n: SceneNode, t: number): number {
  const len = nodeDuration(n)
  const l = t - n.start
  if (l < 0 || l > len + 0.001) return 0
  let k = 1
  if (n.fadeIn > 0) k = Math.min(k, l / n.fadeIn)
  if (n.fadeOut > 0) k = Math.min(k, (len - l) / n.fadeOut)
  return Math.max(0, Math.min(1, k))
}

export interface Pose { tx: number; ty: number; scale: number; rot: number; alpha: number }
export const restPose = (): Pose => ({ tx: 0, ty: 0, scale: 1, rot: 0, alpha: 1 })
const easeOut = (p: number) => 1 - Math.pow(1 - p, 3)
const easeBack = (p: number) => { const c = 1.70158; return 1 + (c + 1) * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2) }

/** Where an animation puts the clip when it is `p` of the way on screen (0 gone, 1 in place) */
function poseOf(kind: AnimKind, p: number, w: number, h: number, entering: boolean): Pose {
  const pose = restPose()
  const e = easeOut(p), q = 1 - e
  const dir = entering ? 1 : -1
  switch (kind) {
    case 'fade': pose.alpha = e; break
    case 'slideLeft': pose.tx = dir * q * w; break
    case 'slideRight': pose.tx = -dir * q * w; break
    case 'slideUp': pose.ty = dir * q * h; break
    case 'slideDown': pose.ty = -dir * q * h; break
    case 'zoomIn': pose.scale = entering ? 0.5 + 0.5 * e : 1 + 0.5 * q; pose.alpha = e; break
    case 'zoomOut': pose.scale = entering ? 1.5 - 0.5 * e : 0.5 + 0.5 * e; pose.alpha = e; break
    case 'spin': pose.rot = dir * -180 * q; pose.scale = 0.4 + 0.6 * e; pose.alpha = e; break
    case 'pop': pose.scale = Math.max(0, easeBack(p)); pose.alpha = Math.min(1, p * 3); break
  }
  return pose
}

/** The clip's animated offset, scale, turn and opacity at frame time `t` */
export function animAt(n: SceneNode, t: number): Pose {
  const len = nodeDuration(n)
  const l = t - n.start
  const a = restPose()
  if (!isClip(n) || l < 0 || l > len) return a
  const text = n.type === 'text'
  // Letter and word animations move the letters, not the box; on other layers they fall back to a fade
  const kindOf = (k: AnimKind): AnimKind => (TEXT_ANIMS.includes(k) ? (text ? 'none' : 'fade') : k)
  const ai = n.animIn && { ...n.animIn, kind: kindOf(n.animIn.kind) }, ao = n.animOut && { ...n.animOut, kind: kindOf(n.animOut.kind) }
  const parts: Pose[] = []
  if (ai && ai.kind !== 'none' && ai.dur > 0) { const d = Math.min(ai.dur, len); if (l < d) parts.push(poseOf(ai.kind, l / d, n.w, n.h, true)) }
  if (ao && ao.kind !== 'none' && ao.dur > 0) { const d = Math.min(ao.dur, len); if (len - l < d) parts.push(poseOf(ao.kind, (len - l) / d, n.w, n.h, false)) }
  for (const p of parts) { a.tx += p.tx; a.ty += p.ty; a.scale *= p.scale; a.rot += p.rot; a.alpha *= p.alpha }
  return a
}
export const hasAnim = (n: SceneNode): boolean => isClip(n) && ((n.animIn?.kind ?? 'none') !== 'none' || (n.animOut?.kind ?? 'none') !== 'none')

/** Letter or word animation of a text clip at frame time `t`: how far in (0..1) it is, or null when the text is whole */
export function textAnimAt(n: SceneNode, t: number): { kind: AnimKind; p: number } | null {
  if (n.type !== 'text' || !isClip(n)) return null
  const len = nodeDuration(n), l = t - n.start
  if (l < 0 || l > len) return null
  const ai = n.animIn, ao = n.animOut
  if (ai && TEXT_ANIMS.includes(ai.kind) && ai.dur > 0) { const d = Math.min(ai.dur, len); if (l < d) return { kind: ai.kind, p: l / d } }
  if (ao && TEXT_ANIMS.includes(ao.kind) && ao.dur > 0) { const d = Math.min(ao.dur, len); if (len - l < d) return { kind: ao.kind, p: (len - l) / d } }
  return null
}

/** How one letter or word shows when the text is `p` of the way in: `i` of `count` */
export function unitPose(kind: AnimKind, p: number, i: number, count: number): { alpha: number; dy: number; scale: number } {
  // Each unit takes a short slice of the time, starting one after another
  const span = kind === 'typewriter' ? 1 / Math.max(1, count) : Math.min(1, 3 / Math.max(1, count))
  const start = count > 1 ? (i / count) * (1 - span) : 0
  const q = Math.max(0, Math.min(1, (p - start) / span))
  if (kind === 'typewriter') return { alpha: q > 0 ? 1 : 0, dy: 0, scale: 1 }
  const e = 1 - Math.pow(1 - q, 3)
  if (kind === 'wordPop') { const c = 1.70158; const b = q <= 0 ? 0 : 1 + (c + 1) * Math.pow(q - 1, 3) + c * Math.pow(q - 1, 2); return { alpha: Math.min(1, q * 2), dy: 0, scale: Math.max(0, b) } }
  return { alpha: e, dy: (1 - e) * 0.6, scale: 1 }
}

/** CSS transform for a layer around its center: offset, turn, scale and flips */
export function nodeTransform(n: SceneNode, live?: Live): string | undefined {
  const parts: string[] = []
  if (live && (live.tx || live.ty)) parts.push(`translate(${live.tx}px, ${live.ty}px)`)
  const rot = live ? live.rot : n.rotation
  if (rot) parts.push(`rotate(${rot}deg)`)
  const s = live ? live.scale : (n.scale ?? 100) / 100
  const sx = (n.flipX ? -1 : 1) * s, sy = (n.flipY ? -1 : 1) * s
  if (sx !== 1 || sy !== 1) parts.push(`scale(${sx}, ${sy})`)
  return parts.length ? parts.join(' ') : undefined
}

// ---- Keyframes ----

const KEY_EPS = 1 / 120
/** How each animatable property is read from a node and written back as a plain (not keyed) value */
const PROPS: Record<KeyProp, { get: (n: SceneNode) => number; set: (n: SceneNode, v: number) => Partial<SceneNode> }> = {
  x: { get: (n) => n.x, set: (_, x) => ({ x }) },
  y: { get: (n) => n.y, set: (_, y) => ({ y }) },
  w: { get: (n) => n.w, set: (_, w) => ({ w: Math.max(1, w) }) },
  h: { get: (n) => n.h, set: (_, h) => ({ h: Math.max(1, h) }) },
  scale: { get: (n) => n.scale ?? 100, set: (_, scale) => ({ scale }) },
  rotation: { get: (n) => n.rotation, set: (_, rotation) => ({ rotation }) },
  opacity: { get: (n) => n.opacity, set: (_, opacity) => ({ opacity }) },
  volume: { get: (n) => n.volume, set: (_, volume) => ({ volume }) },
  radius: { get: (n) => n.radius, set: (_, radius) => ({ radius: Math.max(0, radius) }) },
  blur: { get: (n) => n.blur ?? 0, set: (_, blur) => ({ blur: Math.max(0, blur) }) },
  bgBlur: { get: (n) => n.bgBlur ?? 0, set: (_, bgBlur) => ({ bgBlur: Math.max(0, bgBlur) }) },
  fontSize: { get: (n) => n.fontSize, set: (_, fontSize) => ({ fontSize: Math.max(1, fontSize) }) },
  lineHeight: { get: (n) => n.lineHeight, set: (_, lineHeight) => ({ lineHeight: Math.max(0.1, lineHeight) }) },
  letterSpacing: { get: (n) => n.letterSpacing ?? 0, set: (_, letterSpacing) => ({ letterSpacing }) },
  strokeWidth: { get: (n) => n.stroke?.width ?? 0, set: (n, width) => (n.stroke ? { stroke: { ...n.stroke, width: Math.max(0, width) } } : {}) },
  fillOpacity: { get: (n) => n.fill?.opacity ?? 100, set: (n, opacity) => (n.fill ? { fill: { ...n.fill, opacity: Math.max(0, Math.min(100, opacity)) } } : {}) },
  exposure: { get: (n) => n.adjust?.exposure ?? 0, set: (n, exposure) => ({ adjust: { ...n.adjust, exposure } }) },
  contrast: { get: (n) => n.adjust?.contrast ?? 0, set: (n, contrast) => ({ adjust: { ...n.adjust, contrast } }) },
  saturation: { get: (n) => n.adjust?.saturation ?? 0, set: (n, saturation) => ({ adjust: { ...n.adjust, saturation } }) },
  temperature: { get: (n) => n.adjust?.temperature ?? 0, set: (n, temperature) => ({ adjust: { ...n.adjust, temperature } }) },
  shadowX: { get: (n) => n.shadow?.x ?? 0, set: (n, x) => (n.shadow ? { shadow: { ...n.shadow, x } } : {}) },
  shadowY: { get: (n) => n.shadow?.y ?? 0, set: (n, y) => (n.shadow ? { shadow: { ...n.shadow, y } } : {}) },
  shadowBlur: { get: (n) => n.shadow?.blur ?? 0, set: (n, blur) => (n.shadow ? { shadow: { ...n.shadow, blur: Math.max(0, blur) } } : {}) },
  shadowOpacity: { get: (n) => n.shadow?.opacity ?? 0, set: (n, opacity) => (n.shadow ? { shadow: { ...n.shadow, opacity: Math.max(0, Math.min(100, opacity)) } } : {}) },
  textBgPad: { get: (n) => n.textBg?.pad ?? 0, set: (n, pad) => (n.textBg ? { textBg: { ...n.textBg, pad: Math.max(0, pad) } } : {}) },
  textBgRadius: { get: (n) => n.textBg?.radius ?? 0, set: (n, radius) => (n.textBg ? { textBg: { ...n.textBg, radius: Math.max(0, radius) } } : {}) },
  textBgOpacity: { get: (n) => n.textBg?.opacity ?? 0, set: (n, opacity) => (n.textBg ? { textBg: { ...n.textBg, opacity: Math.max(0, Math.min(100, opacity)) } } : {}) }
}
const base = (n: SceneNode, prop: KeyProp): number => PROPS[prop].get(n)
/** A property's plain value, written where the node keeps it */
export const setProp = (n: SceneNode, prop: KeyProp, v: number): Partial<SceneNode> => PROPS[prop].set(n, v)
/** Properties the layer draws from directly: x, y, turn, scale, opacity and volume go through liveAt instead */
const DRAWN: KeyProp[] = (Object.keys(PROPS) as KeyProp[]).filter((p) => !['x', 'y', 'rotation', 'scale', 'opacity', 'volume'].includes(p))
/** Animated properties that change how the layer itself is drawn (size, radius, color adjustments...) */
export const hasDrawnKeys = (n: SceneNode): boolean => !!n.keys && DRAWN.some((p) => (n.keys![p]?.length ?? 0) > 0)
/** The node with its drawn properties at `local` seconds into the clip */
export function resolveAt(n: SceneNode, local: number): SceneNode {
  if (!hasDrawnKeys(n)) return n
  let out = n
  for (const p of DRAWN) if (n.keys?.[p]?.length) out = { ...out, ...PROPS[p].set(out, propAt(n, p, local)) }
  // Text grows with its animated size: the box follows, anchored by its alignment
  if (n.type === 'text' && (['fontSize', 'lineHeight', 'letterSpacing', 'w'] as KeyProp[]).some((p) => n.keys?.[p]?.length)) {
    const m = measureText(out)
    const dx = out.w - m.w
    out = { ...out, ...m, x: out.x + (n.autoWidth ? (n.align === 'center' ? dx / 2 : n.align === 'right' ? dx : 0) : 0) }
  }
  return out
}

export const animated = (n: SceneNode, prop: KeyProp): boolean => (n.keys?.[prop]?.length ?? 0) > 0
export const hasKeys = (n: SceneNode): boolean => !!n.keys && Object.values(n.keys).some((l) => l && l.length > 0)

/** Value of a property at `local` seconds into the clip: its keyframes, or the plain value when it has none */
export function propAt(n: SceneNode, prop: KeyProp, local: number): number {
  const ks = n.keys?.[prop]
  if (!ks || ks.length === 0) return base(n, prop)
  if (local <= ks[0].t) return ks[0].v
  const last = ks[ks.length - 1]
  if (local >= last.t) return last.v
  let i = 0
  while (i < ks.length - 2 && ks[i + 1].t <= local) i++
  const a = ks[i], b = ks[i + 1]
  if (a.ease === 'hold') return a.v
  const p = easeAt(a.ease, (local - a.t) / Math.max(1e-6, b.t - a.t))
  return a.v + (b.v - a.v) * p
}

/** Progress along a curve: p from 0 to 1 in time, the result is how far the value has gone (it may overshoot) */
export function easeAt(ease: Ease | undefined, p: number): number {
  if (p <= 0) return 0
  if (p >= 1) return 1
  if (ease === 'hold') return 0
  if (ease === 'linear') return p
  if (Array.isArray(ease)) return bezierAt(ease, p)
  return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2
}

/** y of a cubic Bézier (0,0)-(x1,y1)-(x2,y2)-(1,1) at x, found by Newton steps with bisection as a fallback */
export function bezierAt([x1, y1, x2, y2]: Bezier, x: number): number {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by
  const sx = (u: number) => ((ax * u + bx) * u + cx) * u
  const sy = (u: number) => ((ay * u + by) * u + cy) * u
  let u = x
  for (let i = 0; i < 8; i++) {
    const err = sx(u) - x
    if (Math.abs(err) < 1e-6) return sy(u)
    const d = (3 * ax * u + 2 * bx) * u + cx
    if (Math.abs(d) < 1e-6) break
    u -= err / d
  }
  let lo = 0, hi = 1
  u = x
  for (let i = 0; i < 40; i++) {
    const v = sx(u)
    if (Math.abs(v - x) < 1e-6) break
    if (v < x) lo = u; else hi = u
    u = (lo + hi) / 2
  }
  return sy(u)
}

/** Curves by name, the way Figma names its easings */
export const EASES: { id: string; label: string; ease: Ease }[] = [
  { id: 'linear', label: 'Linear', ease: 'linear' },
  { id: 'in', label: 'Ease in', ease: [0.42, 0, 1, 1] },
  { id: 'out', label: 'Ease out', ease: [0, 0, 0.58, 1] },
  { id: 'inout', label: 'Ease in and out', ease: [0.42, 0, 0.58, 1] },
  { id: 'smooth', label: 'Smooth', ease: 'smooth' },
  { id: 'inback', label: 'Ease in back', ease: [0.3, -0.05, 0.7, -0.5] },
  { id: 'outback', label: 'Ease out back', ease: [0.45, 1.45, 0.8, 1] },
  { id: 'hold', label: 'Hold', ease: 'hold' }
]
/** The named curve an ease is, or 'custom' */
export const easeName = (e: Ease | undefined): string => {
  const v = e ?? 'smooth'
  const hit = EASES.find((x) => JSON.stringify(x.ease) === JSON.stringify(v))
  return hit ? hit.id : 'custom'
}
/** The curve as a Bézier, for drawing and editing; Hold has none */
export const easeBezier = (e: Ease | undefined): Bezier | null =>
  Array.isArray(e) ? e : e === 'linear' ? [0, 0, 1, 1] : e === 'hold' ? null : [0.65, 0, 0.35, 1]

/** The keyframe at `local`, if there is one */
export const keyAt = (n: SceneNode, prop: KeyProp, local: number): Key | undefined => n.keys?.[prop]?.find((k) => Math.abs(k.t - local) < KEY_EPS)

/** Sets a keyframe, replacing one at the same moment */
export function withKey(n: SceneNode, prop: KeyProp, local: number, v: number): Partial<SceneNode> {
  const t = Math.max(0, Math.round(local * 1000) / 1000)
  const list = (n.keys?.[prop] ?? []).filter((k) => Math.abs(k.t - t) >= KEY_EPS)
  list.push({ t, v })
  list.sort((a, b) => a.t - b.t)
  return { keys: { ...n.keys, [prop]: list } }
}
export function withoutKey(n: SceneNode, prop: KeyProp, local: number): Partial<SceneNode> {
  const list = (n.keys?.[prop] ?? []).filter((k) => Math.abs(k.t - local) >= KEY_EPS)
  // The last keyframe gone: the property keeps the value it had there
  if (list.length === 0) return { keys: { ...n.keys, [prop]: [] }, ...setProp(n, prop, propAt(n, prop, local)) }
  return { keys: { ...n.keys, [prop]: list } }
}

/** A change to animatable properties: animated ones get a keyframe at `local`, the rest change directly */
export function keyedChange(n: SceneNode, change: Partial<Record<KeyProp, number>>, local: number): Partial<SceneNode> {
  let out: Partial<SceneNode> = {}
  let node = n
  for (const [prop, v] of Object.entries(change) as [KeyProp, number][]) {
    if (animated(node, prop)) {
      // The plain value follows the last edit, so layout math on the document stays close to what shows
      const k = { ...withKey(node, prop, local, v), ...setProp(node, prop, v) }
      out = { ...out, ...k }
      node = { ...node, ...k }
    } else {
      const k = setProp(node, prop, v)
      out = { ...out, ...k }
      node = { ...node, ...k }
    }
  }
  return out
}

/** The document with keyframed places and turns resolved at each frame's playhead, for the selection boxes and dragging */
export function keyedDoc(doc: Doc, times: Record<string, number>): Doc {
  let nodes: Doc['nodes'] | null = null
  for (const n of Object.values(doc.nodes)) {
    if (!hasKeys(n)) continue
    const l = (times[topOf(doc, n.id)] ?? 0) - (n.start ?? 0)
    nodes ??= { ...doc.nodes }
    const r = resolveAt(n, l)
    nodes[n.id] = { ...r, x: propAt(r, 'x', l), y: propAt(r, 'y', l), rotation: propAt(r, 'rotation', l), scale: propAt(r, 'scale', l), opacity: propAt(r, 'opacity', l) }
  }
  return nodes ? { ...doc, nodes } : doc
}

/** Keyframes of every property at one moment move to another, as one mark on the timeline does */
export function moveKeysAt(n: SceneNode, from: number, to: number): Partial<SceneNode> {
  const t = Math.max(0, Math.round(to * 1000) / 1000)
  const keys: SceneNode['keys'] = {}
  for (const [prop, list] of Object.entries(n.keys ?? {}) as [KeyProp, Key[]][]) {
    if (!list) continue
    const moving = list.find((k) => Math.abs(k.t - from) < KEY_EPS)
    if (!moving) { keys[prop] = list; continue }
    keys[prop] = [...list.filter((k) => k !== moving && Math.abs(k.t - t) >= KEY_EPS), { ...moving, t }].sort((a, b) => a.t - b.t)
  }
  return { keys }
}

/** Every property's keyframe at one moment removed; a property left without keys keeps the value it had there */
export function removeKeysAt(n: SceneNode, at: number): Partial<SceneNode> {
  let node = n
  let out: Partial<SceneNode> = {}
  for (const prop of Object.keys(n.keys ?? {}) as KeyProp[]) {
    if (!keyAt(node, prop, at)) continue
    const k = withoutKey(node, prop, at)
    out = { ...out, ...k }
    node = { ...node, ...k }
  }
  return out
}

/** The curve from the keyframes at one moment to the next ones */
export function setEaseAt(n: SceneNode, at: number, ease: Ease): Partial<SceneNode> {
  const keys: SceneNode['keys'] = {}
  for (const [prop, list] of Object.entries(n.keys ?? {}) as [KeyProp, Key[]][]) {
    if (list) keys[prop] = list.map((k) => (Math.abs(k.t - at) < KEY_EPS ? { ...k, ease } : k))
  }
  return { keys }
}

/** The curve leaving the keyframes at one moment (the first property's, as they are set together) */
export const easeOfKeysAt = (n: SceneNode, at: number): Ease | undefined =>
  Object.values(n.keys ?? {}).flatMap((l) => l ?? []).find((k) => Math.abs(k.t - at) < KEY_EPS)?.ease

/** Every moment a clip has a keyframe, for the marks on the timeline */
export const keyTimes = (n: SceneNode): number[] => [...new Set(Object.values(n.keys ?? {}).flatMap((l) => (l ?? []).map((k) => k.t)))].sort((a, b) => a - b)

// ---- A layer at one moment: keyframes, animations, transitions and fades together ----

/** Where a clip's picture is cut while a transition plays, in its own box */
export type LiveClip = { kind: 'rect'; x: number; y: number; w: number; h: number } | { kind: 'circle'; r: number }
export interface Live {
  x: number
  y: number
  /** Total turn in degrees */
  rot: number
  /** Scale factor */
  scale: number
  tx: number
  ty: number
  /** Opacity 0..1, everything multiplied in */
  alpha: number
  blur: number
  clip: LiveClip | null
  /** Volume in dB and the fade multiplier for sound */
  volume: number
  gain: number
  /** False outside the clip's time */
  shown: boolean
}

/** The top frame's time a node plays at */
export const topOf = (doc: Doc, id: string): string => ancestors(doc, id)[0] ?? id

/** Transition state of a clip at frame time `t`: coming in over the clip before it, or going out under the next one */
export function transAt(doc: Doc, node: SceneNode, t: number): { kind: TransKind; p: number; role: 'in' | 'out' } | null {
  if (!isClip(node)) return null
  // A video's linked sound crossfades with the video's transitions
  const n = node.type === 'audio' && node.linkId
    ? timedChildren(doc, topOf(doc, node.id)).find((c) => c.type === 'video' && c.linkId === node.linkId) ?? node
    : node
  if (n.transIn && n.transIn.dur > 0 && t >= n.start && t < n.start + n.transIn.dur) return { kind: n.transIn.kind, p: (t - n.start) / n.transIn.dur, role: 'in' }
  const end = clipEnd(n)
  if (t >= end || t < n.start) return null
  const kind = trackKind(n)
  for (const c of timedChildren(doc, topOf(doc, n.id))) {
    if (c.id === n.id || !c.transIn || c.track !== n.track || trackKind(c) !== kind) continue
    if (c.start > n.start && c.start < end + 0.001 && t >= c.start && t < c.start + c.transIn.dur) return { kind: c.transIn.kind, p: (t - c.start) / c.transIn.dur, role: 'out' }
  }
  return null
}

export function liveAt(doc: Doc, n: SceneNode, t: number): Live {
  const local = t - (n.start ?? 0)
  const clip = isClip(n)
  const len = nodeDuration(n)
  const pose = animAt(n, t)
  const fade = clip && (n.fadeIn > 0 || n.fadeOut > 0) ? fadeAt(n, t) : 1
  const live: Live = {
    x: propAt(n, 'x', local), y: propAt(n, 'y', local), rot: propAt(n, 'rotation', local) + pose.rot,
    scale: (propAt(n, 'scale', local) / 100) * pose.scale, tx: pose.tx, ty: pose.ty,
    alpha: (propAt(n, 'opacity', local) / 100) * pose.alpha * (n.type === 'audio' ? 1 : fade),
    blur: 0, clip: null, volume: propAt(n, 'volume', local), gain: fade,
    shown: !clip || (local >= 0 && local <= len + 0.001)
  }
  const tr = transAt(doc, n, t)
  if (tr) {
    const p = Math.max(0, Math.min(1, tr.p))
    const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2
    const inn = tr.role === 'in'
    // Sound always crossfades
    live.gain *= inn ? e : 1 - e
    if (n.type !== 'audio') {
      switch (tr.kind) {
        case 'dissolve': if (inn) live.alpha *= e; break
        case 'fadeBlack': live.alpha *= inn ? Math.max(0, 2 * e - 1) : Math.max(0, 1 - 2 * e); break
        case 'slideLeft': live.tx += inn ? (1 - e) * n.w : -e * n.w; break
        case 'slideRight': live.tx += inn ? -(1 - e) * n.w : e * n.w; break
        case 'slideUp': live.ty += inn ? (1 - e) * n.h : -e * n.h; break
        case 'wipe': if (inn) live.clip = { kind: 'rect', x: 0, y: 0, w: e * n.w, h: n.h }; break
        case 'circle': if (inn) live.clip = { kind: 'circle', r: e * Math.hypot(n.w, n.h) / 2 }; break
        case 'zoom': if (inn) { live.scale *= 1.25 - 0.25 * e; live.alpha *= e } else live.scale *= 1 + 0.25 * e; break
        case 'blur': if (inn) { live.blur = (1 - e) * 24; live.alpha *= e } else live.blur = e * 24; break
      }
    }
  }
  return live
}

/** Moves and keyframes in play: the node has to follow the playhead */
export const isLive = (n: SceneNode): boolean => isClip(n) || hasKeys(n) || hasAnim(n)

/** A frame plays its media children on one timeline, from 0 to the end of the last clip */
/** Where a frame's last clip ends */
export function clipsEnd(doc: Doc, frameId: string): number {
  return Math.max(0, ...timedChildren(doc, frameId).map((n) => clipEnd(n)))
}

/** How long a video frame plays: its own length when set, else to its last clip. Layers without clips alone make a 5 second video */
export const STILL_LENGTH = 5
export function frameDuration(doc: Doc, frameId: string): number {
  const f = doc.nodes[frameId]
  if (f?.length > 0) return f.length
  const end = clipsEnd(doc, frameId)
  if (end > 0 || !f || f.parentId) return end
  return f.children.some((id) => doc.nodes[id] && isVisual(doc.nodes[id])) ? STILL_LENGTH : 0
}

/** Every clip in a frame's timeline: video, sound and timed overlays. A compound clip counts as one: its clips are inside it */
export function timedChildren(doc: Doc, frameId: string): SceneNode[] {
  const out: SceneNode[] = []
  const walk = (id: string) => {
    for (const c of doc.nodes[id]?.children ?? []) {
      const n = doc.nodes[c]
      if (!n) continue
      if (isClip(n)) out.push(n)
      if (!n.compound) walk(c)
    }
  }
  walk(frameId)
  return out
}

export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`
}

export function parseTime(text: string): number | null {
  const parts = text.trim().split(':').map(Number)
  if (parts.length === 0 || parts.some((n) => Number.isNaN(n))) return null
  return parts.reduce((acc, n) => acc * 60 + n, 0)
}

export function formatSize(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)}GB`
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)}MB`
  return `${Math.max(1, Math.round(bytes / 1e3))}KB`
}

export const aspectName = (w: number, h: number): string => {
  const r = w / h
  const known: [number, string][] = [[16 / 9, '16:9'], [9 / 16, '9:16'], [1, '1:1'], [4 / 5, '4:5'], [4 / 3, '4:3'], [21 / 9, '21:9']]
  return known.find(([v]) => Math.abs(v - r) < 0.01)?.[1] ?? ''
}

export const framePresets: { label: string; w: number; h: number }[] = [
  { label: '16:9 · 1920 × 1080', w: 1920, h: 1080 },
  { label: '9:16 · 1080 × 1920', w: 1080, h: 1920 },
  { label: '1:1 · 1080 × 1080', w: 1080, h: 1080 },
  { label: '4:5 · 1080 × 1350', w: 1080, h: 1350 },
  { label: '4K · 3840 × 2160', w: 3840, h: 2160 }
]

// ---- Text layout, measured the way the canvas draws it ----

let measureCtx: CanvasRenderingContext2D | null = null
export const fontFor = (n: Pick<SceneNode, 'fontWeight' | 'fontSize'> & { fontFamily?: string }): string =>
  `${n.fontWeight} ${n.fontSize}px "${(n.fontFamily || 'Inter Variable').replace(/"/g, '')}", "Inter Variable", Inter, sans-serif`

/** Lines of the text after wrapping to `width` (no wrapping when null) */
export function wrapText(text: string, font: string, width: number | null, spacing = 0): string[] {
  measureCtx ??= document.createElement('canvas').getContext('2d')
  const ctx = measureCtx!
  ctx.font = font
  ctx.letterSpacing = `${spacing}px`
  const out: string[] = []
  for (const para of text.split('\n')) {
    if (width === null) { out.push(para); continue }
    let line = ''
    for (const word of para.split(/(\s+)/)) {
      const next = line + word
      if (line && ctx.measureText(next.trimEnd()).width > width) { out.push(line.trimEnd()); line = word.trimStart() }
      else line = next
      // A word longer than the box breaks between letters, as the canvas shows it
      while (ctx.measureText(line).width > width && [...line].length > 1) {
        const chars = [...line]
        let k = chars.length - 1
        while (k > 1 && ctx.measureText(chars.slice(0, k).join('')).width > width) k--
        out.push(chars.slice(0, k).join(''))
        line = chars.slice(k).join('')
      }
    }
    out.push(line)
  }
  return out
}

let probe: HTMLDivElement | null = null
/** Text box size, measured by the browser with the same rules the canvas draws it with, so the box always fits the letters */
export function measureText(n: Pick<SceneNode, 'text' | 'fontSize' | 'fontWeight' | 'lineHeight' | 'autoWidth' | 'w'> & { fontFamily?: string; letterSpacing?: number }): { w: number; h: number } {
  if (!probe) {
    probe = document.createElement('div')
    Object.assign(probe.style, { position: 'absolute', left: '-100000px', top: '0', visibility: 'hidden', pointerEvents: 'none', overflowWrap: 'break-word' })
    document.body.appendChild(probe)
  }
  Object.assign(probe.style, {
    font: fontFor(n), lineHeight: String(n.lineHeight), letterSpacing: `${n.letterSpacing ?? 0}px`,
    whiteSpace: n.autoWidth ? 'pre' : 'pre-wrap', width: n.autoWidth ? 'max-content' : `${n.w}px`
  })
  // An empty last line still takes its height
  const text = n.text || ' '
  probe.textContent = text.endsWith('\n') ? text + String.fromCharCode(0x200b) : text
  const r = probe.getBoundingClientRect()
  return { w: n.autoWidth ? Math.max(1, Math.ceil(r.width)) : n.w, h: Math.max(Math.ceil(n.fontSize * n.lineHeight), Math.ceil(r.height)) }
}

/** New text for a layer, with its box fitted. Auto width grows around its alignment as in Figma; text in a video frame wraps before it runs off the picture */
export function fitText(doc: Doc, id: string, text: string): Partial<SceneNode> {
  const n = doc.nodes[id]
  const name = n.name === 'Text' || n.name === n.text.slice(0, 40) ? text.slice(0, 40) : n.name
  const m = measureText({ ...n, text })
  if (!n.autoWidth) return { text, name, h: m.h }
  const parent = n.parentId ? doc.nodes[n.parentId] : undefined
  const movable = !n.keys?.x?.length
  const limit = parent?.type === 'frame' && isClip(n) ? Math.round(parent.w * 0.9) : null
  if (limit && m.w > limit && movable) {
    const h = measureText({ ...n, text, autoWidth: false, w: limit }).h
    return { text, name, autoWidth: false, w: limit, h, x: Math.round((parent!.w - limit) / 2) }
  }
  const dx = n.w - m.w
  const shift = !movable ? 0 : n.align === 'center' ? dx / 2 : n.align === 'right' ? dx : 0
  return { text, name, ...m, x: n.x + shift }
}

/** Every text box measured again, for when a font finishes loading */
export function remeasureTexts(doc: Doc): Doc {
  let nodes: Doc['nodes'] | null = null
  for (const n of Object.values(doc.nodes)) {
    if (n.type !== 'text') continue
    const m = measureText(n)
    if (m.w === n.w && m.h === n.h) continue
    nodes ??= { ...doc.nodes }
    nodes[n.id] = { ...n, ...m }
  }
  return nodes ? { ...doc, nodes } : doc
}

// ---- Colors ----

export const hexToRgba = (hex: string, opacity = 100): string => {
  const v = parseInt(hex.padEnd(6, '0').slice(0, 6), 16)
  return `rgba(${(v >> 16) & 255}, ${(v >> 8) & 255}, ${v & 255}, ${opacity / 100})`
}
export const paintKind = (p: Paint): PaintKind => p.kind ?? 'solid'
export const defaultStops = (p: Paint): GradientStop[] => [{ pos: 0, color: p.color, opacity: 100 }, { pos: 1, color: p.color, opacity: 0 }]
/** Stops in the order they were made: editing keeps pointing at the same stop while it is dragged past others */
export const rawStops = (p: Paint): GradientStop[] => (p.stops && p.stops.length >= 2 ? p.stops : defaultStops(p))
/** Stops sorted along the gradient, for drawing */
export const stopsOf = (p: Paint): GradientStop[] => [...rawStops(p)].sort((a, b) => a.pos - b.pos)

/** CSS for a gradient; stop opacity is multiplied by the paint's opacity */
export function gradientCss(p: Paint): string {
  const stops = stopsOf(p).map((s) => `${hexToRgba(s.color, (s.opacity * p.opacity) / 100)} ${+(s.pos * 100).toFixed(2)}%`).join(', ')
  return paintKind(p) === 'radial' ? `radial-gradient(50% 50% at 50% 50%, ${stops})` : `linear-gradient(${p.angle ?? 180}deg, ${stops})`
}

/** CSS background for a paint. Images need the file's url. */
export function paintCss(p: Paint | null, imageUrl?: string): string | undefined {
  if (!p || !p.visible) return undefined
  const k = paintKind(p)
  if (k === 'linear' || k === 'radial') return gradientCss(p)
  if (k === 'image') {
    if (!imageUrl) return 'repeating-conic-gradient(#3a3a3a 0 25%, #2a2a2a 0 50%) 0 0 / 16px 16px'
    const fit = p.fit ?? 'fill'
    return `url("${imageUrl}") ${fit === 'tile' ? '0 0 / auto repeat' : `center / ${fit === 'fit' ? 'contain' : 'cover'} no-repeat`}`
  }
  return hexToRgba(p.color, p.opacity)
}

/** A plain color standing in where a gradient or image cannot be drawn */
export function paintFallback(p: Paint): string {
  const k = paintKind(p)
  if (k === 'linear' || k === 'radial') { const s = stopsOf(p)[0]; return hexToRgba(s.color, (s.opacity * p.opacity) / 100) }
  return hexToRgba(p.color, p.opacity)
}

/** Color of a gradient at a position, for adding a stop where the user clicks */
export function colorAt(stops: GradientStop[], pos: number): { color: string; opacity: number } {
  const list = [...stops].sort((a, b) => a.pos - b.pos)
  if (pos <= list[0].pos) return { color: list[0].color, opacity: list[0].opacity }
  const last = list[list.length - 1]
  if (pos >= last.pos) return { color: last.color, opacity: last.opacity }
  const i = list.findIndex((s) => s.pos >= pos)
  const a = list[i - 1], b = list[i]
  const t = (pos - a.pos) / Math.max(1e-6, b.pos - a.pos)
  const ca = parseInt(a.color, 16), cb = parseInt(b.color, 16)
  const mix = (sh: number) => Math.round(((ca >> sh) & 255) * (1 - t) + ((cb >> sh) & 255) * t)
  return { color: ((mix(16) << 16) | (mix(8) << 8) | mix(0)).toString(16).padStart(6, '0').toUpperCase(), opacity: Math.round(a.opacity * (1 - t) + b.opacity * t) }
}

/** Color filter presets, as CSS filter steps: [function, value at full strength] */
type LookStep = ['brightness' | 'contrast' | 'saturate' | 'sepia' | 'grayscale' | 'hue-rotate', number]
export const LOOKS: { id: string; label: string; steps: LookStep[] }[] = [
  { id: 'vivid', label: 'Vivid', steps: [['saturate', 1.4], ['contrast', 1.1]] },
  { id: 'warm', label: 'Warm', steps: [['sepia', 0.28], ['saturate', 1.2], ['hue-rotate', -8]] },
  { id: 'cool', label: 'Cool', steps: [['saturate', 0.9], ['hue-rotate', 14], ['brightness', 1.03]] },
  { id: 'golden', label: 'Golden hour', steps: [['sepia', 0.4], ['saturate', 1.45], ['hue-rotate', -14], ['contrast', 1.05]] },
  { id: 'cinema', label: 'Cinema', steps: [['contrast', 1.18], ['saturate', 0.82], ['brightness', 0.94]] },
  { id: 'fade', label: 'Faded', steps: [['contrast', 0.8], ['brightness', 1.08], ['saturate', 0.82]] },
  { id: 'vintage', label: 'Vintage', steps: [['sepia', 0.5], ['contrast', 0.9], ['brightness', 1.05], ['saturate', 0.85]] },
  { id: 'dream', label: 'Dreamy', steps: [['brightness', 1.12], ['contrast', 0.88], ['saturate', 1.15]] },
  { id: 'mono', label: 'Black and white', steps: [['grayscale', 1], ['contrast', 1.1]] },
  { id: 'noir', label: 'Noir', steps: [['grayscale', 1], ['contrast', 1.5], ['brightness', 0.88]] }
]
const IDENTITY: Record<LookStep[0], number> = { brightness: 1, contrast: 1, saturate: 1, sepia: 0, grayscale: 0, 'hue-rotate': 0 }

export function adjustFilter(a: Adjust): string | undefined {
  const look = a.look ? LOOKS.find((l) => l.id === a.look) : undefined
  const amount = Math.max(0, Math.min(100, a.lookAmount ?? 100)) / 100
  if (!a.exposure && !a.contrast && !a.saturation && !a.temperature && (!look || !amount)) return undefined
  const parts: string[] = []
  // The filter first, then the adjustments on top of it, as editors stack them
  if (look && amount) for (const [fn, v] of look.steps) {
    const x = IDENTITY[fn] + (v - IDENTITY[fn]) * amount
    parts.push(fn === 'hue-rotate' ? `hue-rotate(${x.toFixed(1)}deg)` : `${fn}(${x.toFixed(3)})`)
  }
  if (a.exposure || a.contrast || a.saturation) parts.push(`brightness(${1 + a.exposure / 100})`, `contrast(${1 + a.contrast / 100})`, `saturate(${1 + a.saturation / 100})`)
  // Warm pushes towards sepia, cool shifts the hue towards blue
  if (a.temperature > 0) parts.push(`sepia(${a.temperature / 250})`)
  if (a.temperature < 0) parts.push(`hue-rotate(${a.temperature * 0.3}deg)`)
  return parts.join(' ')
}

export const dbToGain = (db: number): number => Math.min(1, Math.pow(10, db / 20))
