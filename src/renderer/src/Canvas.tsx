import { Pause, Play } from './icons'
import { createContext, memo, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { duplicate, insert, patch, reparent, select as setSelection } from './actions'
import type { CommitOptions } from './history'
import { setHover, useHover } from './hover'
import {
  absPos, absRect, adjustFilter, ancestors, isInside, childrenOf, dbToGain, descendants, fitText, fontFor, frameAt, isLive, liveAt, maskOf, nodeDuration, nodeTransform,
  hasDrawnKeys, isClip, hexToRgba, intersects, isVisual, resolveAt, speedNow, srcAt, keyedChange, keyedDoc, makeNode, measureText, nextName, paintCss, paintFallback, paintKind, stopsOf, textAnimAt, timedChildren, topOf, topmost,
  uid, unionRect, unitPose, type Crop, type Doc, type LiveClip, type MediaFile, type Paint, type Rect, type SceneNode
} from './model'
import { previewUrl } from './media'
import { drawBgBlur, drawKeyed, layerMaskUrl, maskBox, maskUrl } from './effects'
import { freeTrack } from './tracks'
import { CropTool } from './CropTool'
import { PointsTool } from './PointsTool'
import { shapeD, shapeTransform } from './shapes'
import type { SmoothView } from './smoothView'

export interface View { x: number; y: number; zoom: number }
export type Tool = 'select' | 'hand' | 'frame' | 'shape' | 'text' | 'pen' | 'comment'
export type ShapeKind = 'rect' | 'ellipse' | 'frame'

export interface Playback { times: Record<string, number>; playing: string | null }

interface Props {
  doc: Doc
  files: MediaFile[]
  commit: (fn: (d: Doc) => Doc, opts?: CommitOptions) => void
  view: View
  setView: React.Dispatch<React.SetStateAction<View>>
  /** Glides the view for wheel zoom */
  smooth: SmoothView
  tool: Tool
  setTool: (t: Tool) => void
  shapeKind: ShapeKind
  editingId: string | null
  setEditingId: (id: string | null) => void
  /** A video or picture being cropped on the canvas */
  cropId: string | null
  setCropId: (id: string | null) => void
  renamingId: string | null
  setRenamingId: (id: string | null) => void
  playback: Playback
  onSeek: (frameId: string, time: number) => void
  onTogglePlay: (frameId: string) => void
  onContextMenu: (e: React.MouseEvent, targetId: string | null) => void
  onDropFiles: (files: File[], at: { x: number; y: number }) => void
  onPlaceFile: (fileId: string, at: { x: number; y: number }) => void
  children?: React.ReactNode
}

type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'

type Gesture =
  | { kind: 'pan'; sx: number; sy: number; vx: number; vy: number }
  | { kind: 'move'; ids: string[]; start: Record<string, { x: number; y: number }>; sx: number; sy: number; cx: number; cy: number; started: boolean; key: string; alt: boolean; clickId: string | null }
  | { kind: 'marquee'; scope: string | null; sx: number; sy: number; base: string[] }
  | { kind: 'resize'; handle: Handle; ids: string[]; start: Record<string, Rect>; box: Rect; sx: number; sy: number; key: string }
  | { kind: 'rotate'; id: string; cx: number; cy: number; a0: number; r0: number; key: string }
  | { kind: 'draw'; type: 'frame' | 'rect' | 'ellipse'; parentId: string | null; sx: number; sy: number; id: string | null; key: string; design: boolean }

interface Guide { x1: number; y1: number; x2: number; y2: number }
interface Measure extends Guide { label: string }

/** A frame from the shapes menu: white like Figma's, not a video */
const DESIGN_FRAME: Partial<SceneNode> = { fill: { color: 'FFFFFF', opacity: 100, visible: true } }

/** Layers lying wholly inside a frame just drawn become its children; videos stay where they are */
function adoptEnclosed(d: Doc, frameId: string): Doc {
  const f = d.nodes[frameId]
  if (!f) return d
  const box = absRect(d, frameId)
  const inside = childrenOf(d, f.parentId).filter((id) => {
    const n = d.nodes[id]
    if (!n || id === frameId || !n.visible || n.locked || !isVisual(n)) return false
    if (n.type === 'frame' && (n.parentId === null || timedChildren(d, id).length > 0)) return false
    const r = absRect(d, id)
    return r.x >= box.x && r.y >= box.y && r.x + r.w <= box.x + box.w && r.y + r.h <= box.y + box.h
  })
  let out = d
  for (const id of inside) out = reparent(out, id, frameId)
  return out
}

const SELECT = 'var(--accent)'
const GUIDE = '#f24e3e'
const handles: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
const handleCursor: Record<Handle, string> = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize' }

// ---------------------------------------------------------------------------
// Node rendering (world space)
// ---------------------------------------------------------------------------

const PlaybackCtx = createContext<{ playback: Playback; doc: Doc; files: MediaFile[] }>({ playback: { times: {}, playing: null }, doc: { name: '', nodes: {}, root: [], comments: [], selection: [], pageBg: '', styles: [] }, files: [] })

const clampN = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

/** The frame time a node plays at */
function useNodeTime(node: SceneNode): { time: number; playing: boolean } {
  const { playback, doc } = useContext(PlaybackCtx)
  const top = topOf(doc, node.id)
  return { time: playback.times[top] ?? 0, playing: playback.playing === top }
}

/** Places the source so its cropped part fills the layer */
export function cropStyle(c: Crop | null): React.CSSProperties | undefined {
  if (!c) return undefined
  const kw = 1 - c.l - c.r, kh = 1 - c.t - c.b
  return { position: 'absolute', width: `${100 / kw}%`, height: `${100 / kh}%`, left: `${(-c.l / kw) * 100}%`, top: `${(-c.t / kh) * 100}%`, maxWidth: 'none', objectFit: 'fill' }
}

/** A video drawn through the chroma key onto a canvas, every frame it shows */
function KeyedVideo({ video, node, style }: { video: React.RefObject<HTMLVideoElement>; node: SceneNode; style: React.CSSProperties }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const chroma = node.chroma!, crop = node.crop
  useEffect(() => {
    let raf = 0, lastT = -1, lastKey = ''
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const v = video.current, c = ref.current
      if (!v || !c || v.readyState < 2 || !v.videoWidth) return
      const key = JSON.stringify([chroma, crop])
      if (v.currentTime === lastT && key === lastKey) return
      lastT = v.currentTime; lastKey = key
      drawKeyed(c, v, chroma, crop, 960)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [video, chroma, crop])
  return <canvas ref={ref} className="media" style={style} />
}

/** Blurred copy of a video filling its frame behind it */
function BgBlur({ node, parent }: { node: SceneNode; parent: SceneNode }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const { doc } = useContext(PlaybackCtx)
  const { time } = useNodeTime(node)
  const live = liveAt(doc, node, time)
  useEffect(() => {
    let raf = 0, lastT = -1
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const v = document.querySelector<HTMLVideoElement>(`video[data-media-id="${node.id}"]`), c = ref.current
      if (!v || !c || v.readyState < 2 || v.currentTime === lastT) return
      lastT = v.currentTime
      drawBgBlur(c, v, parent.w, parent.h, node.bgBlur, 480)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [node.id, node.bgBlur, parent.w, parent.h])
  return <canvas ref={ref} className="node bg-blur" style={{ left: 0, top: 0, width: parent.w, height: parent.h, opacity: live.alpha, visibility: live.shown ? undefined : 'hidden' }} />
}

function MediaView({ node }: { node: SceneNode }) {
  const { doc, files } = useContext(PlaybackCtx)
  const { time, playing } = useNodeTime(node)
  const ref = useRef<HTMLVideoElement & HTMLAudioElement>(null)
  const file = files.find((f) => f.id === node.fileId)


  useEffect(() => {
    const el = ref.current
    if (!el || node.type === 'image') return
    const len = node.outPoint - node.inPoint
    const l = time - node.start
    const span = nodeDuration(node)
    const target = node.inPoint + clampN(node.freeze ? 0 : srcAt(node, l), 0, len)
    // A speed curve changes the rate as the clip plays
    const rate = clampN(speedNow(node, clampN(l, 0, span)), 0.0625, 16)
    // Sound follows the clip's volume keyframes, fades and transitions
    const live = liveAt(doc, node, time)
    // Inside a compound clip it plays only while the compound is on
    const inWindow = ancestors(doc, node.id).every((a) => { const c = doc.nodes[a]; return !c?.compound || (time >= c.start && time < c.start + nodeDuration(c)) })
    el.volume = node.muted || node.freeze || !inWindow ? 0 : clampN(dbToGain(live.volume) * live.gain, 0, 1)
    if (playing && !node.freeze && l >= 0 && l < span) {
      // Behind or ahead of the clock: a seek stalls the picture, so small drift is caught up by playing a little faster or slower
      const drift = target - el.currentTime
      if (Math.abs(drift) > 0.6) el.currentTime = target
      el.playbackRate = Math.abs(drift) > 0.02 ? clampN(rate * (1 + clampN(drift, -0.1, 0.1)), 0.0625, 16) : rate
      if (el.paused) el.play().catch(() => {})
    } else {
      el.playbackRate = rate
      if (!el.paused) el.pause()
      if (Math.abs(el.currentTime - target) > 0.01) el.currentTime = target
    }
  }, [time, playing, node, doc])

  if (!file || file.missing) return <div className="media-missing">{file ? `${file.name} · file not found` : 'Media missing'}</div>
  if (node.type === 'audio') return <audio ref={ref} src={file.url} preload="auto" data-media-id={node.id} />
  const style: React.CSSProperties = {
    filter: adjustFilter(node.adjust), ...cropStyle(node.crop), ...maskStyle(node)
  }
  if (node.type === 'image') return <img className="media" crossOrigin="anonymous" src={file.url} style={style} data-media-id={node.id} draggable={false} alt="" />
  if (node.chroma) return (
    <>
      <video ref={ref} className="media" crossOrigin="anonymous" src={previewUrl(file)} style={{ position: 'absolute', opacity: 0 }} data-media-id={node.id} preload="auto" playsInline />
      <KeyedVideo video={ref} node={node} style={{ filter: style.filter, ...maskStyle(node) }} />
    </>
  )
  return <video ref={ref} className="media" crossOrigin="anonymous" src={previewUrl(file)} style={style} data-media-id={node.id} preload="auto" playsInline muted={false} />
}

/** A mask as a CSS mask image */
function maskStyle(n: SceneNode): React.CSSProperties {
  if (!n.mask) return {}
  const url = `url("${maskUrl(n.mask, n.w, n.h)}")`
  return { WebkitMaskImage: url, maskImage: url, WebkitMaskSize: '100% 100%', maskSize: '100% 100%', WebkitMaskRepeat: 'no-repeat', maskRepeat: 'no-repeat' }
}

/** Typing on the canvas: the editor looks exactly like the finished text (outline, box, spacing), and the layer's box grows with each key */
function TextEditor({ node, onDone, onLive }: { node: SceneNode; onDone: (text: string) => void; onLive?: (text: string) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.innerText = node.text
    // Focus after the click that created the editor has finished, or its mousedown would blur it again
    const t = window.setTimeout(() => {
      el.focus()
      const range = document.createRange()
      range.selectNodeContents(el)
      const sel = window.getSelection()
      sel?.removeAllRanges()
      sel?.addRange(range)
    }, 0)
    return () => window.clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const fill = node.fill && node.fill.visible ? node.fill : null
  const bg = node.textBg
  const read = (el: HTMLElement) => el.innerText.replace(/\n$/, '')
  return (
    <>
      {bg && <div className="text-bg" style={{ inset: -bg.pad, background: hexToRgba(bg.color, bg.opacity), borderRadius: bg.radius }} />}
      <div
        ref={ref}
        className="text-edit"
        contentEditable="plaintext-only"
        suppressContentEditableWarning
        spellCheck={false}
        onPointerDown={(e) => e.stopPropagation()}
        onInput={(e) => onLive?.(read(e.currentTarget))}
        onBlur={(e) => onDone(read(e.currentTarget))}
        onKeyDown={(e) => {
          e.stopPropagation()
          // Enter starts a new line, as in Figma; Esc or Ctrl+Enter finishes
          if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); e.currentTarget.blur() }
        }}
        style={{
          ...textRunStyle(node, fill),
          position: 'relative', font: fontFor(node), lineHeight: node.lineHeight, textAlign: node.align,
          letterSpacing: node.letterSpacing ? `${node.letterSpacing}px` : undefined, overflowWrap: 'break-word',
          whiteSpace: node.autoWidth ? 'pre' : 'pre-wrap', width: node.autoWidth ? 'max-content' : node.w, minWidth: 2,
          ...(fill ? {} : { color: 'transparent' })
        }}
      />
    </>
  )
}

/** Project files for image fills; changes far less often than playback */
const FilesCtx = createContext<MediaFile[]>([])

/** Text drawn with a gradient or an image shows it through the letters */
function textPaint(fill: Paint | null, imageUrl?: string): React.CSSProperties {
  if (!fill) return { color: 'transparent' }
  if (paintKind(fill) === 'solid') return { color: paintCss(fill) }
  return { background: paintCss(fill, imageUrl), WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }
}

/** The same gradient as CSS draws, as an SVG paint server in the shape's own box */
function SvgGradient({ id, paint }: { id: string; paint: Paint }) {
  const stops = stopsOf(paint).map((s, i) => <stop key={i} offset={s.pos} stopColor={`#${s.color}`} stopOpacity={(s.opacity * paint.opacity) / 10000} />)
  if (paintKind(paint) === 'radial') return <radialGradient id={id} cx="0.5" cy="0.5" r="0.5">{stops}</radialGradient>
  const a = ((paint.angle ?? 180) * Math.PI) / 180
  const dx = Math.sin(a) / 2, dy = -Math.cos(a) / 2
  return <linearGradient id={id} x1={0.5 - dx} y1={0.5 - dy} x2={0.5 + dx} y2={0.5 + dy}>{stops}</linearGradient>
}

const shadowCss = (n: SceneNode): string | undefined => {
  const s = n.shadow
  return s && s.visible ? `${s.x}px ${s.y}px ${s.blur}px ${hexToRgba(s.color, s.opacity)}` : undefined
}

/** Shadow and blur: boxes cast a box shadow (children cast their own), other layers a shadow of their shape */
function effectStyle(n: SceneNode, stroke: string | undefined, box: boolean): React.CSSProperties {
  const sh = shadowCss(n)
  const filters: string[] = []
  if (n.blur > 0) filters.push(`blur(${n.blur}px)`)
  if (sh && !box) filters.push(`drop-shadow(${sh})`)
  return {
    filter: filters.length ? filters.join(' ') : undefined,
    boxShadow: box ? [sh, stroke].filter(Boolean).join(', ') || undefined : undefined,
    mixBlendMode: n.blend && n.blend !== 'normal' ? n.blend : undefined
  }
}

const liveClip = (c: LiveClip | null, n: SceneNode): string | undefined =>
  !c ? undefined : c.kind === 'circle' ? `circle(${c.r}px at 50% 50%)` : `inset(${c.y}px ${Math.max(0, n.w - c.x - c.w)}px ${Math.max(0, n.h - c.y - c.h)}px ${c.x}px)`

/** A layer that changes over time: clips, keyframes, animations and transitions follow the playhead */
/** A layer cut by a mask layer (Figma's "Use as mask"): the mask's shape, wherever it is at the playhead, shows the layer and hides the rest */
function MaskWrap({ mask, children }: { mask: SceneNode; children: React.ReactNode }) {
  const { doc } = useContext(PlaybackCtx)
  const files = useContext(FilesCtx)
  const { time } = useNodeTime(mask)
  const l = liveAt(doc, mask, time)
  // A mask clip off screen cuts nothing. The wrapper stays either way: dropping it would remount the layer (a video would reload and blink)
  if (!l.shown) return (
    <div className="mask-wrap" style={{ left: 0, top: 0 }}>
      <div className="mask-inner" style={{ left: 0, top: 0 }}>{children}</div>
    </div>
  )
  const pose = { x: l.x, y: l.y, rot: l.rot, scale: l.scale, tx: l.tx, ty: l.ty, alpha: l.alpha }
  const box = maskBox(mask, pose)
  const file = mask.type === 'image' ? files.find((f) => f.id === mask.fileId && !f.missing) : undefined
  // A picture cuts with its own transparency
  const css: React.CSSProperties = file
    ? { maskImage: `url("${file.url}")`, maskSize: `${mask.w * l.scale}px ${mask.h * l.scale}px`, maskRepeat: 'no-repeat',
        maskPosition: `${l.x + l.tx + (mask.w * (1 - l.scale)) / 2 - box.x}px ${l.y + l.ty + (mask.h * (1 - l.scale)) / 2 - box.y}px` }
    : { maskImage: layerMaskUrl(mask, pose, box), maskSize: '100% 100%', maskRepeat: 'no-repeat' }
  return (
    <div className="mask-wrap" style={{ left: box.x, top: box.y, width: box.w, height: box.h, ...css }}>
      <div className="mask-inner" style={{ left: -box.x, top: -box.y }}>{children}</div>
    </div>
  )
}

function LiveNode({ node, style, children, editing }: { node: SceneNode; style: React.CSSProperties; children: React.ReactNode; editing?: boolean }) {
  const { doc } = useContext(PlaybackCtx)
  const { time } = useNodeTime(node)
  // Every layer renders through here, timed or not: switching between two kinds of element would remount it
  if (!isLive(node)) return <div className="node" data-id={node.id} style={style}>{children}</div>
  const at = liveAt(doc, node, time)
  // Text being typed shows fully, wherever its fade or animation is
  const live = editing ? { ...at, alpha: Math.max(at.alpha, node.opacity / 100), shown: true, tx: 0, ty: 0, blur: 0, clip: null, scale: (node.scale ?? 100) / 100 } : at
  const filter = [style.filter, live.blur > 0.05 ? `blur(${live.blur}px)` : ''].filter(Boolean).join(' ')
  return (
    <div className="node" data-id={node.id} style={{
      ...style, left: live.x, top: live.y, transform: nodeTransform(node, live), opacity: live.alpha, filter: filter || undefined,
      clipPath: liveClip(live.clip, node), visibility: live.shown && live.alpha > 0.001 ? undefined : 'hidden'
    }}>
      {children}
    </div>
  )
}

/** Text with its letters or words animated in or out */
function TextUnits({ node }: { node: SceneNode }) {
  const { time } = useNodeTime(node)
  const a = textAnimAt(node, time)
  if (!a) return <>{node.text}</>
  const tokens = node.text.split(/(\s+)/)
  const words = tokens.filter((w) => w && !/^\s+$/.test(w))
  const letters = words.reduce((s, w) => s + [...w].length, 0)
  let wi = 0, li = 0
  return (
    <>
      {tokens.map((tok, i) => {
        if (!tok) return null
        if (/^\s+$/.test(tok)) return tok
        if (a.kind === 'wordPop') {
          const u = unitPose(a.kind, a.p, wi++, words.length)
          return <span key={i} className="tu" style={{ opacity: u.alpha, transform: `scale(${u.scale})` }}>{tok}</span>
        }
        return (
          <span key={i} className="tw">
            {[...tok].map((ch, j) => {
              const u = unitPose(a.kind, a.p, li++, letters)
              return <span key={j} className={a.kind === 'typewriter' ? undefined : 'tu'} style={{ opacity: u.alpha, transform: u.dy ? `translateY(${u.dy}em)` : undefined }}>{ch}</span>
            })}
          </span>
        )
      })}
    </>
  )
}

/** Text fill, outline and background box, like CapCut's text styles */
function textRunStyle(n: SceneNode, fill: Paint | null, imageUrl?: string): React.CSSProperties {
  const s = n.stroke && n.stroke.visible && n.stroke.width > 0 ? n.stroke : null
  return {
    ...textPaint(fill, imageUrl),
    ...(s ? { WebkitTextStroke: `${s.width * 2}px ${hexToRgba(s.color, s.opacity)}`, paintOrder: 'stroke fill' } : {})
  }
}

/** Memoized on the nodes map: selection, hover and view changes do not re-render the scene */
type NodeViewProps = { id: string; nodes: Doc['nodes']; editingId: string | null; onTextDone: (id: string, text: string, live?: boolean) => void }
const NodeView = memo(function NodeView(props: NodeViewProps) {
  return <TimedNode {...props} />
})

/** Animated size, radius, color and the like follow the playhead; other layers get the same props and do not re-render while it moves.
 *  One component either way, so a layer's first keyframe does not remount it */
function TimedNode(props: NodeViewProps) {
  const { playback, doc } = useContext(PlaybackCtx)
  const raw = props.nodes[props.id]
  if (!raw || !hasDrawnKeys(raw) || props.editingId === props.id) return <NodeBody {...props} />
  const time = playback.times[topOf(doc, raw.id)] ?? 0
  return <NodeBody {...props} nodes={{ ...props.nodes, [props.id]: resolveAt(raw, time - (raw.start ?? 0)) }} />
}

const NodeBody = memo(function NodeBody({ id, nodes, editingId, onTextDone }: NodeViewProps) {
  const n = nodes[id]
  const files = useContext(FilesCtx)
  if (!n || !n.visible || n.isMask) return null
  if (n.type === 'audio') return <MediaView node={n} />

  const style: React.CSSProperties = {
    left: n.x, top: n.y, width: n.w, height: n.h,
    transform: nodeTransform(n),
    opacity: n.opacity / 100,
    pointerEvents: n.locked ? 'none' : undefined
  }
  const stroke = n.stroke && n.stroke.visible ? `inset 0 0 0 ${n.stroke.width}px ${hexToRgba(n.stroke.color, n.stroke.opacity)}` : undefined
  let body: React.ReactNode = null

  const fill = n.fill && n.fill.visible ? n.fill : null
  const imageUrl = fill && paintKind(fill) === 'image' ? files.find((f) => f.id === fill.fileId && !f.missing)?.url : undefined

  if (n.type === 'frame' || n.type === 'rect' || n.type === 'ellipse') {
    // An image fill has its own opacity, so it is a layer under the children; the stroke then goes on top of it
    const imageFill = fill && paintKind(fill) === 'image'
    Object.assign(style, {
      background: imageFill ? undefined : paintCss(fill), ...effectStyle(n, imageFill ? undefined : stroke, true),
      borderRadius: n.type === 'ellipse' ? '50%' : n.radius,
      overflow: n.type === 'frame' && n.clip ? 'hidden' : undefined
    })
    const kids = n.type === 'frame' ? n.children.flatMap((c) => {
      const k = nodes[c]
      const bg = k && k.type === 'video' && k.bgBlur > 0 && k.visible ? <BgBlur key={`bg${c}`} node={k} parent={n} /> : null
      const view = <NodeView key={c} id={c} nodes={nodes} editingId={editingId} onTextDone={onTextDone} />
      const m = k && maskOf({ nodes } as Doc, k)
      const shown = m ? <MaskWrap key={c} mask={m}>{view}</MaskWrap> : view
      // One flat list keyed by layer: turning the blur on or off, or reordering, keeps every layer mounted
      return bg ? [bg, shown] : [shown]
    }) : null
    body = imageFill ? (
      <>
        <div className="fill-layer" style={{ background: paintCss(fill, imageUrl), opacity: fill.opacity / 100 }} />
        {kids}
        {stroke && <div className="fill-layer" style={{ boxShadow: stroke }} />}
      </>
    ) : kids
  } else if (n.type === 'text') {
    if (editingId === id) {
      Object.assign(style, { width: undefined, height: undefined })
      body = <TextEditor node={n} onDone={(t) => onTextDone(id, t)} onLive={(t) => onTextDone(id, t, true)} />
    } else {
      Object.assign(style, {
        font: fontFor(n), lineHeight: n.lineHeight, textAlign: n.align, letterSpacing: n.letterSpacing ? `${n.letterSpacing}px` : undefined,
        whiteSpace: n.autoWidth ? 'pre' : 'pre-wrap', overflowWrap: 'break-word', ...effectStyle(n, undefined, false)
      })
      const bg = n.textBg
      body = (
        <>
          {bg && <div className="text-bg" style={{ inset: -bg.pad, background: hexToRgba(bg.color, bg.opacity), borderRadius: bg.radius }} />}
          <span className="text-run" style={textRunStyle(n, fill, imageUrl)}><TextUnits node={n} /></span>
        </>
      )
    }
  } else if (n.type === 'boolean') {
    Object.assign(style, effectStyle(n, undefined, false))
    body = <BooleanSvg node={n} nodes={nodes} />
  } else if (n.type === 'path') {
    const pts = n.points.map(([px, py]) => `${px * n.w},${py * n.h}`).join(' ')
    const svgGradient = !!fill && (paintKind(fill) === 'linear' || paintKind(fill) === 'radial')
    const s = n.stroke && n.stroke.visible ? n.stroke : null
    Object.assign(style, effectStyle(n, undefined, false))
    body = (
      <svg className="path" width={Math.max(n.w, 1)} height={Math.max(n.h, 1)} overflow="visible">
        {svgGradient && fill && <defs><SvgGradient id={`pf-${id}`} paint={fill} /></defs>}
        {n.closed
          ? <polygon points={pts} fill={fill ? (svgGradient ? `url(#pf-${id})` : paintFallback(fill)) : 'none'} stroke={s ? hexToRgba(s.color, s.opacity) : 'none'} strokeWidth={s?.width ?? 0} strokeLinejoin="round" />
          : <polyline points={pts} fill="none" stroke={s ? hexToRgba(s.color, s.opacity) : 'none'} strokeWidth={s?.width ?? 0} strokeLinejoin="round" strokeLinecap="round" />}
      </svg>
    )
  } else {
    Object.assign(style, { borderRadius: n.radius, overflow: 'hidden', ...effectStyle(n, stroke, true) })
    body = <MediaView node={n} />
  }

  return <LiveNode node={n} style={style} editing={editingId === id}>{body}</LiveNode>
})

/** A boolean group drawn as one shape: its own fill and stroke over the combined outline of its shapes */
function BooleanSvg({ node: n, nodes }: { node: SceneNode; nodes: Doc['nodes'] }) {
  const fill = n.fill && n.fill.visible ? n.fill : null
  const s = n.stroke && n.stroke.visible && n.stroke.width > 0 ? n.stroke : null
  const svgGradient = !!fill && (paintKind(fill) === 'linear' || paintKind(fill) === 'radial')
  const paint = fill ? (svgGradient ? `url(#bf-${n.id})` : paintFallback(fill)) : 'none'
  return (
    <svg className="path" width={Math.max(n.w, 1)} height={Math.max(n.h, 1)} overflow="visible">
      <defs>
        {svgGradient && fill && <SvgGradient id={`bf-${n.id}`} paint={fill} />}
        <mask id={`bm-${n.id}`} maskUnits="userSpaceOnUse" x={-1e4} y={-1e4} width={2e4} height={2e4}>
          <BoolMask node={n} nodes={nodes} color="#fff" />
        </mask>
        {s && <>
          {/* The stroke runs inside the combined outline: the shape minus itself shrunk by the stroke width */}
          <filter id={`be-${n.id}`} x="-10%" y="-10%" width="120%" height="120%"><feMorphology operator="erode" radius={s.width} /></filter>
          <mask id={`bs-${n.id}`} maskUnits="userSpaceOnUse" x={-1e4} y={-1e4} width={2e4} height={2e4}>
            <BoolMask node={n} nodes={nodes} color="#fff" />
            <g filter={`url(#be-${n.id})`}><BoolMask node={n} nodes={nodes} color="#000" /></g>
          </mask>
        </>}
      </defs>
      <rect x={0} y={0} width={n.w} height={n.h} fill={paint} mask={`url(#bm-${n.id})`} />
      {s && <rect x={0} y={0} width={n.w} height={n.h} fill={hexToRgba(s.color, s.opacity)} mask={`url(#bs-${n.id})`} />}
    </svg>
  )
}

/** The combined outline as a white-on-black mask */
function BoolMask({ node: n, nodes, color }: { node: SceneNode; nodes: Doc['nodes']; color: string }) {
  const kids = n.children.map((c) => nodes[c]).filter((k): k is SceneNode => !!k && k.visible)
  if (!kids.length) return null
  const one = (k: SceneNode, c: string) => k.type === 'boolean'
    ? <g key={k.id} transform={shapeTransform(k)}><BoolMask node={k} nodes={nodes} color={c} /></g>
    : <path key={k.id} d={shapeD(k)} transform={shapeTransform(k)} fill={c} />
  const op = n.boolOp ?? 'union'
  const [first, ...rest] = kids
  if (op === 'union') return <>{kids.map((k) => one(k, color))}</>
  if (op === 'subtract') return <>{one(first, color)}{rest.map((k) => one(k, '#000'))}</>
  if (op === 'exclude') {
    // Each shape flips what is under it: odd overlaps show, even ones do not
    return (
      <>
        {kids.map((k, i) => (
          <g key={k.id} style={{ mixBlendMode: i ? 'difference' : undefined }}>{one(k, color)}</g>
        ))}
      </>
    )
  }
  // Intersect: the first shape cut to each of the others in turn
  const nest = (i: number): React.ReactNode => i >= kids.length ? one(first, color) : (
    <g mask={`url(#bi-${n.id}-${i})`}>
      <defs><mask id={`bi-${n.id}-${i}`} maskUnits="userSpaceOnUse" x={-1e4} y={-1e4} width={2e4} height={2e4}>{one(kids[i], '#fff')}</mask></defs>
      {nest(i + 1)}
    </g>
  )
  return <>{nest(1)}</>
}

// ---------------------------------------------------------------------------
// Picking: which layer a click selects, the way Figma decides it
// ---------------------------------------------------------------------------

/**
 * Children of a top-level frame are picked directly; the frame itself only by its name
 * (or by its body when it is empty). Once the selection is inside nested layers, clicks stay at that depth.
 */
function pick(doc: Doc, deepestId: string, deep: boolean): string | null {
  const chain = [...ancestors(doc, deepestId), deepestId].filter((id) => !doc.nodes[id]?.locked)
  if (chain.length === 0) return null
  if (deep) return chain[chain.length - 1]
  const top = doc.nodes[chain[0]]
  if (top.type !== 'frame' || top.children.length === 0) return chain[0]
  if (chain.length === 1) return null
  let level = 1
  for (const s of doc.selection) {
    const p = doc.nodes[s]?.parentId
    const i = p ? chain.indexOf(p) : -1
    if (i >= 1) level = Math.max(level, i + 1)
  }
  return chain[Math.min(level, chain.length - 1)]
}

// ---------------------------------------------------------------------------

export function Canvas(props: Props) {
  const { doc, files, commit, view, setView, tool, setTool, shapeKind, editingId, setEditingId, playback } = props
  const hoverId = useHover()
  const setHoverId = setHover
  const ref = useRef<HTMLDivElement>(null)
  // Layers with keyframes are where the playhead shows them: boxes and drags use that
  const vdoc = keyedDoc(doc, playback.times)
  const docRef = useRef(vdoc)
  docRef.current = vdoc
  /** A layer drawn inside a video frame becomes a 3 second clip at the playhead on a free overlay track */
  const clipPatch = (d: Doc, parentId: string | null, type: SceneNode['type']): Partial<SceneNode> => {
    if (!parentId || type === 'frame') return {}
    const top = topOf(d, parentId)
    const clips = timedChildren(d, top)
    if (!clips.length) return {}
    const t = playback.times[top] ?? 0
    return { start: Math.round(t * 1000) / 1000, dur: 3, track: freeTrack(clips, 'overlay', t, t + 3, 0) }
  }
  /** Seconds into a layer's own time, where a drag sets its keyframes */
  const localOf = (d: Doc, id: string) => (playback.times[topOf(d, id)] ?? 0) - (d.nodes[id]?.start ?? 0)
  const gesture = useRef<Gesture | null>(null)
  const [panning, setPanning] = useState(false)
  const [space, setSpace] = useState(false)
  const [alt, setAlt] = useState(false)
  const [marquee, setMarquee] = useState<Rect | null>(null)
  const [guides, setGuides] = useState<Guide[]>([])
  const [moving, setMoving] = useState(false)
  /** Layers whose width or height the one being resized matches */
  const [sizeMatch, setSizeMatch] = useState<string[]>([])
  const [pen, setPen] = useState<{ parentId: string | null; pts: [number, number][]; cursor: [number, number] | null } | null>(null)
  const [textDraft, setTextDraft] = useState<{ parentId: string | null; x: number; y: number } | null>(null)
  const [commentDraft, setCommentDraft] = useState<{ x: number; y: number } | null>(null)
  const [openComment, setOpenComment] = useState<string | null>(null)
  const [cursorWorld, setCursorWorld] = useState<{ x: number; y: number } | null>(null)
  const z = view.zoom

  // ---- coordinates ----
  const toWorld = (cx: number, cy: number) => {
    const r = ref.current!.getBoundingClientRect()
    return { x: (cx - r.left - view.x) / z, y: (cy - r.top - view.y) / z }
  }
  const toScreen = (r: Rect): Rect => ({ x: r.x * z + view.x, y: r.y * z + view.y, w: r.w * z, h: r.h * z })

  // ---- keys that change pointer behaviour ----
  useEffect(() => {
    const typing = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      return t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable
    }
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Alt') { e.preventDefault(); setAlt(true) }
      if (e.code === 'Space' && !typing(e)) { e.preventDefault(); setSpace(true) }
    }
    const up = (e: KeyboardEvent) => {
      if (e.key === 'Alt') setAlt(false)
      if (e.code === 'Space') setSpace(false)
    }
    const blur = () => { setAlt(false); setSpace(false) }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur) }
  }, [])

  // ---- pen: Enter / Esc finish, Backspace removes the last point ----
  const penRef = useRef(pen)
  penRef.current = pen
  const finishPen = (close = false) => {
    const p = penRef.current
    penRef.current = null
    setPen(null)
    if (!p || p.pts.length < 2) return
    const xs = p.pts.map((q) => q[0]), ys = p.pts.map((q) => q[1])
    const minX = Math.min(...xs), minY = Math.min(...ys)
    const w = Math.max(1, Math.max(...xs) - minX), h = Math.max(1, Math.max(...ys) - minY)
    const pAbs = p.parentId ? absPos(docRef.current, p.parentId) : { x: 0, y: 0 }
    const node = makeNode('path', {
      name: nextName(docRef.current, 'path'),
      x: Math.round(minX - pAbs.x), y: Math.round(minY - pAbs.y), w: Math.round(w), h: Math.round(h),
      points: p.pts.map(([x, y]) => [(x - minX) / w, (y - minY) / h]), closed: close,
      fill: close ? { color: 'D9D9D9', opacity: 100, visible: true } : null
    })
    commit((d) => setSelection(insert(d, { ...node, ...clipPatch(d, p.parentId, 'path') }, p.parentId), [node.id]))
    setTool('select')
  }
  useEffect(() => {
    if (!pen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); finishPen() }
      if (e.key === 'Backspace') { e.preventDefault(); e.stopImmediatePropagation(); setPen((p) => (p ? { ...p, pts: p.pts.slice(0, -1) } : p)) }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })
  useEffect(() => { if (tool !== 'pen' && pen) finishPen() /* switching tools finishes the path */ }, [tool]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---- wheel: scroll pans, Ctrl + wheel zooms around the cursor ----
  const smoothRef = useRef(props.smooth)
  smoothRef.current = props.smooth
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if ((e.target as Element).closest('.timeline-dock')) return
      e.preventDefault()
      if (e.ctrlKey || e.metaKey) {
        const rect = el.getBoundingClientRect()
        // Glides to the new zoom; the point under the cursor stays put the whole way
        smoothRef.current.zoomAt(Math.exp(-e.deltaY * 0.002), e.clientX - rect.left, e.clientY - rect.top)
        return
      }
      smoothRef.current.stop()
      if (e.shiftKey) {
        setView((v) => ({ ...v, x: v.x - (e.deltaX || e.deltaY) }))
      } else {
        setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }))
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [setView])

  // ---- snapping while moving ----
  const snap = (d: Doc, box: Rect, parentId: string | null, exclude: Set<string>): { dx: number; dy: number; lines: Guide[] } => {
    const cands = childrenOf(d, parentId).filter((id) => !exclude.has(id) && d.nodes[id]?.visible && isVisual(d.nodes[id])).map((id) => absRect(d, id))
    if (parentId) cands.push(absRect(d, parentId))
    const th = 6 / z
    let best: { dx: number; dy: number; rx: Rect | null; ry: Rect | null; vx: number; vy: number } = { dx: 0, dy: 0, rx: null, ry: null, vx: 0, vy: 0 }
    let bx = th, by = th
    const mx = [box.x, box.x + box.w / 2, box.x + box.w], my = [box.y, box.y + box.h / 2, box.y + box.h]
    for (const c of cands) {
      for (const tx of [c.x, c.x + c.w / 2, c.x + c.w]) for (const m of mx) if (Math.abs(tx - m) < bx) { bx = Math.abs(tx - m); best = { ...best, dx: tx - m, rx: c, vx: tx } }
      for (const ty of [c.y, c.y + c.h / 2, c.y + c.h]) for (const m of my) if (Math.abs(ty - m) < by) { by = Math.abs(ty - m); best = { ...best, dy: ty - m, ry: c, vy: ty } }
    }
    const lines: Guide[] = []
    if (best.rx) lines.push({ x1: best.vx, y1: Math.min(box.y + best.dy, best.rx.y), x2: best.vx, y2: Math.max(box.y + best.dy + box.h, best.rx.y + best.rx.h) })
    if (best.ry) lines.push({ x1: Math.min(box.x + best.dx, best.ry.x), y1: best.vy, x2: Math.max(box.x + best.dx + box.w, best.ry.x + best.ry.w), y2: best.vy })
    return { dx: best.dx, dy: best.dy, lines }
  }

  /** A size near a round number (a multiple of 50 or 100, coarser when zoomed out), or null */
  const roundSize = (v: number): number | null => {
    const step = [50, 100, 500, 1000].find((s) => s * z >= 20) ?? 1000
    const r = Math.round(v / step) * step
    return r > 0 && Math.abs(r - v) < 5 / z ? r : null
  }

  // ---- snapping while resizing: moving edges stick to other edges and centers, sizes to other layers' sizes ----
  const snapResize = (d: Doc, r: Rect, h: Handle, ids: string[]): { r: Rect; lines: Guide[]; match: string[] } => {
    const parentId = d.nodes[ids[0]]?.parentId ?? null
    const exclude = new Set(ids.flatMap((id) => [id, ...descendants(d, id)]))
    const others = childrenOf(d, parentId).filter((id) => !exclude.has(id) && d.nodes[id]?.visible && isVisual(d.nodes[id])).map((id) => ({ id, r: absRect(d, id) }))
    const cands = others.map((o) => o.r)
    if (parentId) cands.push(absRect(d, parentId))
    const th = 6 / z
    const L = h.includes('w'), R = h.includes('e'), T = h.includes('n'), B = h.includes('s')
    let x1 = r.x, x2 = r.x + r.w, y1 = r.y, y2 = r.y + r.h
    const nearest = (v: number, lines: { at: number; c: Rect }[]) => {
      let best: { at: number; c: Rect } | null = null, dist = th
      for (const l of lines) if (Math.abs(l.at - v) < dist) { dist = Math.abs(l.at - v); best = l }
      return best
    }
    const xl = cands.flatMap((c) => [c.x, c.x + c.w / 2, c.x + c.w].map((at) => ({ at, c })))
    const yl = cands.flatMap((c) => [c.y, c.y + c.h / 2, c.y + c.h].map((at) => ({ at, c })))
    const lines: Guide[] = []
    const match: string[] = []
    let gx: { at: number; c: Rect } | null = null, gy: { at: number; c: Rect } | null = null
    if (R) { gx = nearest(x2, xl); if (gx) x2 = gx.at } else if (L) { gx = nearest(x1, xl); if (gx) x1 = gx.at }
    if (B) { gy = nearest(y2, yl); if (gy) y2 = gy.at } else if (T) { gy = nearest(y1, yl); if (gy) y1 = gy.at }
    // No edge to stick to on an axis: try matching another layer's size instead
    if (!gx && (L || R)) {
      const o = others.find((q) => Math.abs(q.r.w - (x2 - x1)) < th)
      if (o) { if (R) x2 = x1 + o.r.w; else x1 = x2 - o.r.w; match.push(o.id) }
    }
    if (!gy && (T || B)) {
      const o = others.find((q) => Math.abs(q.r.h - (y2 - y1)) < th)
      if (o) { if (B) y2 = y1 + o.r.h; else y1 = y2 - o.r.h; if (!match.includes(o.id)) match.push(o.id) }
    }
    // Nothing else to stick to: the size sticks to round numbers (50, 100...), as the pixel grid does in Figma
    if (!gx && (L || R) && !match.some((id) => Math.abs(others.find((o) => o.id === id)!.r.w - (x2 - x1)) < 0.5)) {
      const s = roundSize(x2 - x1)
      if (s !== null) { if (R) x2 = x1 + s; else x1 = x2 - s }
    }
    if (!gy && (T || B) && !match.some((id) => Math.abs(others.find((o) => o.id === id)!.r.h - (y2 - y1)) < 0.5)) {
      const s = roundSize(y2 - y1)
      if (s !== null) { if (B) y2 = y1 + s; else y1 = y2 - s }
    }
    if (x2 - x1 < 1 || y2 - y1 < 1) return { r, lines: [], match: [] }
    if (gx) lines.push({ x1: gx.at, y1: Math.min(y1, gx.c.y), x2: gx.at, y2: Math.max(y2, gx.c.y + gx.c.h) })
    if (gy) lines.push({ x1: Math.min(x1, gy.c.x), y1: gy.at, x2: Math.max(x2, gy.c.x + gy.c.w), y2: gy.at })
    return { r: { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }, lines, match }
  }

  // ---- pointer ----
  const startPan = (e: React.PointerEvent) => {
    e.preventDefault()
    props.smooth.stop()
    gesture.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y }
    setPanning(true)
  }

  const beginMove = (e: React.PointerEvent, ids: string[], clickId: string | null) => {
    const d = docRef.current
    const list = topmost(d, ids).filter((id) => !d.nodes[id].locked)
    if (list.length === 0) return
    const w = toWorld(e.clientX, e.clientY)
    const start: Record<string, { x: number; y: number }> = {}
    for (const id of list) start[id] = absPos(d, id)
    gesture.current = { kind: 'move', ids: list, start, sx: w.x, sy: w.y, cx: e.clientX, cy: e.clientY, started: false, key: `g:move:${uid()}`, alt: e.altKey, clickId }
  }

  const onPointerDown = (e: React.PointerEvent) => {
    const target = e.target as HTMLElement
    if (target.closest('[data-ui]')) return
    ref.current!.setPointerCapture(e.pointerId)
    setOpenComment(null)
    if (e.button === 1 || (e.button === 0 && (space || tool === 'hand'))) { startPan(e); return }
    if (e.button !== 0) return
    const d = docRef.current
    const w = toWorld(e.clientX, e.clientY)

    if (tool === 'frame' || tool === 'shape') {
      const parentId = frameAt(d, w.x, w.y)
      // The frame in the shapes menu is a design frame, as in Figma: white, and a clip on the timeline when drawn in a video
      gesture.current = { kind: 'draw', type: tool === 'frame' ? 'frame' : shapeKind, parentId, sx: w.x, sy: w.y, id: null, key: `g:draw:${uid()}`, design: tool === 'shape' && shapeKind === 'frame' }
      return
    }
    if (tool === 'text') {
      const parentId = frameAt(d, w.x, w.y)
      const p = parentId ? absPos(d, parentId) : { x: 0, y: 0 }
      setTextDraft({ parentId, x: Math.round(w.x - p.x), y: Math.round(w.y - p.y - 29) })
      setTool('select')
      return
    }
    if (tool === 'pen') {
      const p = penRef.current
      if (!p) { setPen({ parentId: frameAt(d, w.x, w.y), pts: [[w.x, w.y]], cursor: null }); return }
      const first = p.pts[0]
      // Clicking the first point closes the shape
      if (p.pts.length >= 3 && Math.hypot((first[0] - w.x) * z, (first[1] - w.y) * z) < 8) { finishPen(true); return }
      const last = p.pts[p.pts.length - 1]
      const pt: [number, number] = e.shiftKey ? snap45(last, [w.x, w.y]) : [w.x, w.y]
      setPen({ ...p, pts: [...p.pts, pt] })
      return
    }
    if (tool === 'comment') {
      setCommentDraft({ x: w.x, y: w.y })
      return
    }

    // Select tool
    const handle = target.closest<HTMLElement>('[data-handle]')?.dataset.handle as Handle | undefined
    if (handle) {
      const ids = topmost(d, d.selection)
      const start: Record<string, Rect> = {}
      for (const id of ids) start[id] = absRect(d, id)
      gesture.current = { kind: 'resize', handle, ids, start, box: unionRect(Object.values(start))!, sx: w.x, sy: w.y, key: `g:resize:${uid()}` }
      return
    }
    if (target.closest('[data-rotate]') && d.selection.length === 1) {
      const id = d.selection[0], r = absRect(d, id)
      const cx = r.x + r.w / 2, cy = r.y + r.h / 2
      gesture.current = { kind: 'rotate', id, cx, cy, a0: Math.atan2(w.y - cy, w.x - cx), r0: d.nodes[id].rotation, key: `g:rotate:${uid()}` }
      return
    }

    const labelId = target.closest<HTMLElement>('[data-label]')?.dataset.label
    const deepest = target.closest<HTMLElement>('[data-id]')?.dataset.id
    const id = labelId ?? (deepest ? pick(d, deepest, e.ctrlKey || e.metaKey) : null)

    if (!id) {
      // Empty canvas, or the background of a frame that has children: rubber-band selection inside it
      const scope = deepest ? ancestors(d, deepest)[0] ?? deepest : null
      gesture.current = { kind: 'marquee', scope, sx: w.x, sy: w.y, base: e.shiftKey ? d.selection : [] }
      if (!e.shiftKey) commit((dd) => setSelection(dd, []), { record: false })
      return
    }

    const inSel = d.selection.includes(id)
    // Pressing on a layer inside the selected frame drags the frame, as in Figma; a click without a drag selects the layer
    if (!inSel && !e.shiftKey && !labelId && d.selection.some((s) => isInside(d, id, s))) {
      beginMove(e, d.selection, id)
      return
    }
    if (e.shiftKey) {
      const next = inSel ? d.selection.filter((s) => s !== id) : [...d.selection, id]
      commit((dd) => setSelection(dd, next), { record: false })
      if (!inSel) beginMove(e, next, null)
      return
    }
    const next = inSel ? d.selection : [id]
    if (!inSel) commit((dd) => setSelection(dd, next), { record: false })
    beginMove(e, next, inSel && d.selection.length > 1 ? id : null)
  }

  const onPointerMove = (e: React.PointerEvent) => {
    const w = toWorld(e.clientX, e.clientY)
    // Coordinates are shown only for drawing tools; skipping them keeps plain pointer moves from re-rendering
    if (tool !== 'select') setCursorWorld(w)
    else if (cursorWorld) setCursorWorld(null)
    if (pen) setPen((p) => (p ? { ...p, cursor: e.shiftKey && p.pts.length ? snap45(p.pts[p.pts.length - 1], [w.x, w.y]) : [w.x, w.y] } : p))
    const g = gesture.current
    if (!g) {
      // Hover, as Figma shows it: the layer a click would select
      if (tool !== 'select' || space) { if (hoverId) setHoverId(null); return }
      const t = e.target as HTMLElement
      const labelId = t.closest<HTMLElement>('[data-label]')?.dataset.label
      const deepest = t.closest<HTMLElement>('[data-id]')?.dataset.id
      const h = labelId ?? (deepest ? pick(docRef.current, deepest, e.ctrlKey || e.metaKey) : null)
      if (h !== hoverId) setHoverId(h ?? null)
      return
    }
    const d = docRef.current

    if (g.kind === 'pan') { setView((v) => ({ ...v, x: g.vx + e.clientX - g.sx, y: g.vy + e.clientY - g.sy })); return }

    if (g.kind === 'marquee') {
      const r = { x: Math.min(g.sx, w.x), y: Math.min(g.sy, w.y), w: Math.abs(w.x - g.sx), h: Math.abs(w.y - g.sy) }
      setMarquee(r)
      const hits = childrenOf(d, g.scope).filter((id) => {
        const n = d.nodes[id]
        return n.visible && !n.locked && isVisual(n) && intersects(absRect(d, id), r)
      })
      const next = [...g.base.filter((s) => !hits.includes(s)), ...hits.filter((s) => !g.base.includes(s))]
      commit((dd) => setSelection(dd, next), { record: false })
      return
    }

    if (g.kind === 'move') {
      if (!g.started) {
        if (Math.hypot(e.clientX - g.cx, e.clientY - g.cy) < 3) return
        g.started = true
        setMoving(true)
        if (g.alt) {
          // Alt-drag leaves the originals and moves copies
          const nd = duplicate(d, g.ids)
          const ids = nd.selection
          const start: Record<string, { x: number; y: number }> = {}
          ids.forEach((id, i) => { start[id] = g.start[g.ids[i]] })
          g.ids = ids
          g.start = start
          commit(() => nd, { merge: g.key })
          docRef.current = nd
        }
      }
      let dx = w.x - g.sx, dy = w.y - g.sy
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0 }
      let nd = docRef.current
      const exclude = new Set(g.ids.flatMap((id) => [id, ...descendants(nd, id)]))
      // Drop into the frame under the pointer; top-level frames stay on the canvas
      const target = frameAt(nd, w.x, w.y, exclude)
      for (const id of g.ids) {
        const n = nd.nodes[id]
        const isScene = n.type === 'frame' && n.parentId === null
        // A clip stays on a video's timeline: dragging it off the frame does not take it out
        // Layers inside an instance stay in it, as in Figma
        const inInstance = !!n.srcId && !n.instanceOf
        if (!isScene && !inInstance && n.parentId !== target && !(isClip(n) && target === null)) nd = reparent(nd, id, target)
      }
      const box = unionRect(g.ids.map((id) => ({ ...absRect(nd, id), x: g.start[id].x + dx, y: g.start[id].y + dy })))!
      const s = e.ctrlKey ? { dx: 0, dy: 0, lines: [] } : snap(nd, box, nd.nodes[g.ids[0]].parentId, exclude)
      dx += s.dx; dy += s.dy
      setGuides(s.lines)
      for (const id of g.ids) {
        const pid = nd.nodes[id].parentId
        const p = pid ? absPos(nd, pid) : { x: 0, y: 0 }
        const L = pid ? nd.nodes[pid].layout : null
        if (L && pid) {
          // In an auto layout frame a drag changes the order; the layout places the layer
          const n = nd.nodes[id]
          const h = L.dir === 'h'
          const at = h ? g.start[id].x + dx - p.x + n.w / 2 : g.start[id].y + dy - p.y + n.h / 2
          const others = nd.nodes[pid].children.filter((c) => c !== id)
          const idx = others.filter((c) => { const k = nd.nodes[c]; return k && (h ? k.x + k.w / 2 : k.y + k.h / 2) < at }).length
          const list = [...others]
          list.splice(idx, 0, id)
          if (list.some((c, i) => c !== nd.nodes[pid].children[i])) nd = patch(nd, [pid], { children: list })
          continue
        }
        const l = localOf(nd, id)
        nd = patch(nd, [id], (n) => keyedChange(n, { x: Math.round(g.start[id].x + dx - p.x), y: Math.round(g.start[id].y + dy - p.y) }, l))
      }
      docRef.current = nd
      commit(() => nd, { merge: g.key })
      return
    }

    if (g.kind === 'resize') {
      let r = resizeBox(g.box, g.handle, w.x - g.sx, w.y - g.sy, e.shiftKey, e.altKey)
      // Ctrl skips snapping; proportional and centered resizes keep their own geometry
      if (!e.ctrlKey && !e.shiftKey && !e.altKey) {
        const s = snapResize(d, r, g.handle, g.ids)
        r = s.r
        setGuides(s.lines)
        setSizeMatch(s.match)
      } else { setGuides([]); setSizeMatch([]) }
      // Whole pixels, like Figma
      r = { x: Math.round(r.x), y: Math.round(r.y), w: Math.max(1, Math.round(r.w)), h: Math.max(1, Math.round(r.h)) }
      const sx = r.w / (g.box.w || 1), sy = r.h / (g.box.h || 1)
      let nd = d
      for (const id of g.ids) {
        const s0 = g.start[id]
        const n = nd.nodes[id]
        const pid = n.parentId
        const p = pid ? absPos(nd, pid) : { x: 0, y: 0 }
        const nx = r.x + (s0.x - g.box.x) * sx, ny = r.y + (s0.y - g.box.y) * sy
        const nw = Math.max(1, s0.w * sx), nh = Math.max(1, s0.h * sy)
        // Animated place or size gets a keyframe at the playhead
        const l = localOf(nd, id)
        if (n.type === 'text') {
          const m = measureText({ ...n, autoWidth: false, w: Math.round(nw) })
          nd = patch(nd, [id], (k) => ({ ...keyedChange(k, { x: Math.round(nx - p.x), y: Math.round(ny - p.y), w: Math.round(nw), h: m.h }, l), autoWidth: false }))
        } else {
          nd = patch(nd, [id], (k) => keyedChange(k, { x: Math.round(nx - p.x), y: Math.round(ny - p.y), w: Math.round(nw), h: Math.round(nh) }, l))
        }
      }
      commit(() => nd, { merge: g.key })
      return
    }

    if (g.kind === 'rotate') {
      let deg = g.r0 + ((Math.atan2(w.y - g.cy, w.x - g.cx) - g.a0) * 180) / Math.PI
      if (e.shiftKey) deg = Math.round(deg / 15) * 15
      deg = ((((deg + 180) % 360) + 360) % 360) - 180
      const l = localOf(d, g.id)
      commit((dd) => patch(dd, [g.id], (n) => keyedChange(n, { rotation: Math.round(deg * 10) / 10 }, l)), { merge: g.key })
      return
    }

    if (g.kind === 'draw') {
      if (!g.id && Math.hypot((w.x - g.sx) * z, (w.y - g.sy) * z) < 3) return
      let x1 = g.sx, y1 = g.sy, x2 = w.x, y2 = w.y
      if (e.shiftKey) { const s = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1)); x2 = x1 + Math.sign(x2 - x1 || 1) * s; y2 = y1 + Math.sign(y2 - y1 || 1) * s }
      if (e.altKey) { x1 = g.sx - (x2 - g.sx); y1 = g.sy - (y2 - g.sy) }
      const p = g.parentId ? absPos(d, g.parentId) : { x: 0, y: 0 }
      // Sizes stick to round numbers (50, 100...) unless Ctrl is held
      if (!e.ctrlKey && !e.shiftKey) {
        const sw = roundSize(Math.abs(x2 - x1)), sh = roundSize(Math.abs(y2 - y1))
        if (sw !== null) x2 = x1 + Math.sign(x2 - x1 || 1) * sw
        if (sh !== null) y2 = y1 + Math.sign(y2 - y1 || 1) * sh
        if (e.altKey) { x1 = g.sx - (x2 - g.sx); y1 = g.sy - (y2 - g.sy) }
      }
      const rect = { x: Math.round(Math.min(x1, x2) - p.x), y: Math.round(Math.min(y1, y2) - p.y), w: Math.max(1, Math.round(Math.abs(x2 - x1))), h: Math.max(1, Math.round(Math.abs(y2 - y1))) }
      if (!g.id) {
        const node = makeNode(g.type, { ...rect, name: nextName(d, g.type), ...(g.design ? DESIGN_FRAME : {}) })
        g.id = node.id
        commit((dd) => setSelection(insert(dd, { ...node, ...clipPatch(dd, g.parentId, g.design ? 'rect' : g.type) }, g.parentId), [node.id]), { merge: g.key })
      } else {
        const id = g.id
        commit((dd) => patch(dd, [id], rect), { merge: g.key })
      }
    }
  }

  const onPointerUp = (e: React.PointerEvent) => {
    const g = gesture.current
    gesture.current = null
    setPanning(false)
    setMarquee(null)
    setGuides([])
    setSizeMatch([])
    setMoving(false)
    if (!g) return
    if (g.kind === 'move' && !g.started && g.clickId) {
      // Click (no drag) on one of several selected layers selects just that one
      const id = g.clickId
      commit((dd) => setSelection(dd, [id]), { record: false })
    }
    if (g.kind === 'draw') {
      if (!g.id) {
        const d = docRef.current
        const w = toWorld(e.clientX, e.clientY)
        const p = g.parentId ? absPos(d, g.parentId) : { x: 0, y: 0 }
        const size = g.type === 'frame' && !g.parentId && !g.design ? { w: 1920, h: 1080 } : { w: 100, h: 100 }
        const at = g.type === 'frame' ? { x: w.x - p.x, y: w.y - p.y } : { x: w.x - p.x - size.w / 2, y: w.y - p.y - size.h / 2 }
        const node = makeNode(g.type, { x: Math.round(at.x), y: Math.round(at.y), ...size, name: nextName(d, g.type), ...(g.design ? DESIGN_FRAME : {}) })
        commit((dd) => setSelection(insert(dd, { ...node, ...clipPatch(dd, g.parentId, g.design ? 'rect' : g.type) }, g.parentId), [node.id]))
      } else if (g.type === 'frame') {
        // A frame drawn around layers takes them in, as in Figma
        const id = g.id
        commit((dd) => adoptEnclosed(dd, id), { merge: g.key })
      }
      setTool('select')
    }
  }

  const onDoubleClick = (e: React.MouseEvent) => {
    if (tool === 'pen') { finishPen(); return }
    if (tool !== 'select') return
    // Pointer capture sends the click to the canvas itself: find what is under the pointer
    const t = (document.elementFromPoint(e.clientX, e.clientY) ?? e.target) as HTMLElement
    const labelId = t.closest<HTMLElement>('[data-label]')?.dataset.label
    if (labelId) { props.setRenamingId(labelId); return }
    const deepest = t.closest<HTMLElement>('[data-id]')?.dataset.id
    if (!deepest) return
    const d = docRef.current
    const n = d.nodes[deepest]
    if (n?.type === 'text' && !n.locked) { commit((dd) => setSelection(dd, [deepest]), { record: false }); setEditingId(deepest); return }
    // Double-click drills into nested layers; on a selected video or picture it opens crop, as Figma does for images
    const id = pick(d, deepest, true)
    const m = id ? d.nodes[id] : null
    // On a selected path it opens point editing
    if (m && m.type === 'path' && !m.locked && d.selection.includes(m.id) && m.points.length > 1) { props.setCropId(m.id); return }
    if (m && (m.type === 'video' || m.type === 'image') && !m.locked && d.selection.includes(m.id) && d.selection.every((x) => x === m.id || d.nodes[x]?.type === 'audio')) { props.setCropId(m.id); return }
    if (id) commit((dd) => setSelection(dd, [id]), { record: false })
  }

  // ---- text ----
  const textDoneRef = useRef<(id: string, text: string, live?: boolean) => void>(() => {})
  const textDone = useCallback((id: string, text: string, live?: boolean) => textDoneRef.current(id, text, live), [])
  /** One typing session is one undo step */
  const textSession = useRef(0)
  const onTextDone = (id: string, text: string, live = false) => {
    const merge = `text:${id}:${textSession.current}`
    if (!live) { setEditingId(null); textSession.current++ }
    const n = docRef.current.nodes[id]
    if (!n) return
    if (!live && !text.trim()) { commit((d) => removeNode(d, id), { merge }); return }
    commit((d) => (d.nodes[id] && d.nodes[id].text !== text ? patch(d, [id], fitText(d, id, text)) : d), { merge, live })
  }
  textDoneRef.current = onTextDone

  const onDraftDone = (text: string) => {
    const draft = textDraft
    setTextDraft(null)
    if (!draft || !text.trim()) return
    const base = makeNode('text', { x: draft.x, y: draft.y, text, name: text.slice(0, 40) })
    const node = { ...base, ...measureText(base) }
    commit((d) => {
      const d2 = insert(d, { ...node, ...clipPatch(d, draft.parentId, 'text') }, draft.parentId)
      return setSelection(patch(d2, [node.id], fitText(d2, node.id, text)), [node.id])
    })
  }

  // ---- files dropped from the system or dragged from the Files panel ----
  const onDragOver = (e: React.DragEvent) => {
    if (e.dataTransfer.types.includes('Files') || e.dataTransfer.types.includes('application/x-amphibrach-file')) {
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
    }
  }
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault()
    const at = toWorld(e.clientX, e.clientY)
    const fileId = e.dataTransfer.getData('application/x-amphibrach-file')
    if (fileId) props.onPlaceFile(fileId, at)
    else if (e.dataTransfer.files.length) props.onDropFiles(Array.from(e.dataTransfer.files), at)
  }

  // ---------------------------------------------------------------------------
  // Overlay (screen space): labels, hover, selection, handles, guides, timelines, comments
  // ---------------------------------------------------------------------------

  const selIds = topmost(doc, doc.selection).filter((id) => doc.nodes[id] && isVisual(doc.nodes[id]))
  const selBox = unionRect(selIds.map((id) => absRect(vdoc, id)))
  const single = selIds.length === 1 ? vdoc.nodes[selIds[0]] : null
  const cropId = props.cropId && doc.selection.includes(props.cropId) && vdoc.nodes[props.cropId] ? props.cropId : null
  const showHandles = selBox && !cropId && !moving && tool === 'select' && !editingId && selIds.every((id) => !doc.nodes[id].locked)

  const outline = (id: string, color: string, width = 1) => {
    const n = vdoc.nodes[id]
    if (!n || !isVisual(n)) return null
    const r = toScreen(absRect(vdoc, id))
    return (
      <div key={`o${id}`} className="outline" style={{
        left: r.x, top: r.y, width: r.w, height: r.h, boxShadow: `inset 0 0 0 ${width}px ${color}`,
        transform: n.rotation || (n.scale ?? 100) !== 100 ? `rotate(${n.rotation}deg) scale(${(n.scale ?? 100) / 100})` : undefined, borderRadius: n.type === 'ellipse' ? '50%' : undefined
      }} />
    )
  }

  // Alt: distances from the selection to the hovered layer (or its parent frame)
  const measures: Measure[] = []
  if (alt && selBox && !gesture.current) {
    const target = hoverId && !doc.selection.includes(hoverId) ? hoverId : doc.nodes[selIds[0]]?.parentId
    if (target && doc.nodes[target]) measures.push(...measure(selBox, absRect(doc, target)))
  }

  const topFrames = doc.root.filter((id) => doc.nodes[id]?.type === 'frame' && doc.nodes[id].visible)

  return (
    <PlaybackCtx.Provider value={{ playback, doc, files }}><FilesCtx.Provider value={files}>
      <main
        ref={ref}
        className={`canvas tool-${tool}${panning ? ' panning' : space ? ' pan-ready' : ''}`}
        style={{ backgroundColor: `#${doc.pageBg}`, ...dotGrid(view) }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => { if (!gesture.current) { setHoverId(null); setCursorWorld(null) } }}
        onDoubleClick={onDoubleClick}
        onMouseDown={(e) => { if (e.button === 1) e.preventDefault() }}
        onDragOver={onDragOver}
        onDrop={onDrop}
        onContextMenu={(e) => {
          e.preventDefault()
          if ((e.target as HTMLElement).closest('[data-ui]')) return
          const t = e.target as HTMLElement
          const labelId = t.closest<HTMLElement>('[data-label]')?.dataset.label
          const deepest = t.closest<HTMLElement>('[data-id]')?.dataset.id
          const id = labelId ?? (deepest ? pick(docRef.current, deepest, false) : null)
          if (id && !docRef.current.selection.includes(id)) commit((dd) => setSelection(dd, [id]), { record: false })
          props.onContextMenu(e, id)
        }}
      >
        <div className="world" style={{ transform: `translate(${Math.round(view.x)}px, ${Math.round(view.y)}px) scale(${z})` }}>
          {doc.root.map((id) => {
            const view = <NodeView key={id} id={id} nodes={doc.nodes} editingId={editingId} onTextDone={textDone} />
            const m = maskOf(doc, doc.nodes[id])
            return m ? <MaskWrap key={id} mask={m}>{view}</MaskWrap> : view
          })}
          {textDraft && (() => {
            const p = textDraft.parentId ? absPos(doc, textDraft.parentId) : { x: 0, y: 0 }
            const draftNode = makeNode('text', { x: textDraft.x, y: textDraft.y })
            return <div className="node" style={{ left: p.x + textDraft.x, top: p.y + textDraft.y }}><TextEditor node={draftNode} onDone={onDraftDone} /></div>
          })()}
        </div>

        <div className="canvas-overlay">
          {topFrames.map((id) => {
            const n = doc.nodes[id]
            const r = toScreen(absRect(vdoc, id))
            const sel = doc.selection.includes(id)
            return (
              <div key={`l${id}`} data-label={id} className={`frame-label${sel ? ' on' : ''}${hoverId === id ? ' hover' : ''}`}
                style={{ left: r.x, top: r.y - 18, maxWidth: Math.max(40, r.w) }}>
                {props.renamingId === id ? (
                  <input className="rename" data-ui autoFocus defaultValue={n.name} onFocus={(e) => e.currentTarget.select()}
                    onBlur={(e) => { const v = e.currentTarget.value.trim(); props.setRenamingId(null); if (v && v !== n.name) commit((d) => patch(d, [id], { name: v })) }}
                    onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.currentTarget.value = n.name; e.currentTarget.blur() } }} />
                ) : n.name}
              </div>
            )
          })}

          {hoverId && !doc.selection.includes(hoverId) && !moving && sizeMatch.length === 0 && outline(hoverId, SELECT, 1)}
          {sizeMatch.map((id) => outline(id, GUIDE, 1))}
          {!editingId && selIds.length > 1 && selIds.map((id) => outline(id, SELECT, 1))}
          {selBox && !editingId && !cropId && (() => {
            const r = toScreen(selBox)
            const rot = single?.rotation ?? 0
            return (
              <div className="sel" style={{ left: r.x, top: r.y, width: r.w, height: r.h, transform: rot ? `rotate(${rot}deg)` : undefined }}>
                <div className="sel-box" />
                {showHandles && handles.map((h) => (
                  <div key={h} data-handle={h} className={`handle h-${h}${h.length === 1 ? ' edge' : ''}`} style={{ cursor: handleCursor[h] }} />
                ))}
                {showHandles && single && single.type !== 'audio' && ['nw', 'ne', 'se', 'sw'].map((c) => <div key={c} data-rotate className={`rotate r-${c}`} />)}
                <div className="size-chip" style={{ transform: rot ? `rotate(${-rot}deg)` : undefined }}>
                  {Math.round(selBox.w)} × {Math.round(selBox.h)}
                </div>
              </div>
            )
          })()}

          {cropId && (() => {
            const n = vdoc.nodes[cropId]
            const origin = n.parentId ? absPos(vdoc, n.parentId) : { x: 0, y: 0 }
            if (n.type === 'path') return <PointsTool node={n} origin={origin} view={view}
              onChange={(ch, gesture) => commit((d) => patch(d, [cropId], ch), gesture ? { merge: gesture } : undefined)} onExit={() => props.setCropId(null)} />
            return <CropTool node={n} origin={origin} view={view} file={files.find((f) => f.id === n.fileId)}
              onChange={(ch, gesture) => commit((d) => patch(d, [cropId], ch), { merge: gesture })} onExit={() => props.setCropId(null)} />
          })()}

          {marquee && (() => { const r = toScreen(marquee); return <div className="marquee" style={{ left: r.x, top: r.y, width: r.w, height: r.h }} /> })()}

          {(guides.length > 0 || measures.length > 0) && (
            <svg className="guides">
              {guides.map((g, i) => <line key={i} x1={g.x1 * z + view.x} y1={g.y1 * z + view.y} x2={g.x2 * z + view.x} y2={g.y2 * z + view.y} stroke={GUIDE} />)}
              {measures.map((m, i) => <line key={`m${i}`} x1={m.x1 * z + view.x} y1={m.y1 * z + view.y} x2={m.x2 * z + view.x} y2={m.y2 * z + view.y} stroke={GUIDE} />)}
            </svg>
          )}
          {measures.map((m, i) => (
            <div key={`ml${i}`} className="measure-label" style={{ left: ((m.x1 + m.x2) / 2) * z + view.x, top: ((m.y1 + m.y2) / 2) * z + view.y }}>{m.label}</div>
          ))}

          {topFrames.map((id) => {
            const clips = timedChildren(doc, id)
            if (clips.length === 0) return null
            const r = toScreen(absRect(vdoc, id))
            return (
<FrameMedia key={`t${id}`} frameId={id} rect={r} playing={playback.playing === id} onTogglePlay={props.onTogglePlay} />
            )
          })}

          {pen && (
            <svg className="guides">
              <polyline fill="none" stroke={SELECT} strokeWidth={1.5}
                points={[...pen.pts, ...(pen.cursor ? [pen.cursor] : [])].map(([x, y]) => `${x * z + view.x},${y * z + view.y}`).join(' ')} />
              {pen.pts.map(([x, y], i) => <rect key={i} x={x * z + view.x - 3.5} y={y * z + view.y - 3.5} width={7} height={7} fill="#fff" stroke={SELECT} />)}
            </svg>
          )}

          {doc.comments.map((c, i) => {
            const sx = c.x * z + view.x, sy = c.y * z + view.y
            return (
              <div key={c.id} data-ui className={`pin${openComment === c.id ? ' on' : ''}`} style={{ left: sx, top: sy }}
                onPointerDown={(e) => { e.stopPropagation(); setOpenComment(openComment === c.id ? null : c.id) }}>
                {i + 1}
                {openComment === c.id && (
                  <div className="comment-pop" onPointerDown={(e) => e.stopPropagation()}>
                    <div className="comment-text">{c.text}</div>
                    <div className="comment-foot">
                      <span className="meta">{new Date(c.createdAt).toLocaleString()}</span>
                      <button className="link" onClick={() => { setOpenComment(null); commit((d) => ({ ...d, comments: d.comments.filter((x) => x.id !== c.id) })) }}>Resolve</button>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
          {commentDraft && (
            <div data-ui className="comment-pop draft" style={{ left: commentDraft.x * z + view.x + 12, top: commentDraft.y * z + view.y - 8 }} onPointerDown={(e) => e.stopPropagation()}>
              <textarea autoFocus placeholder="Add a comment" rows={3}
                onKeyDown={(e) => {
                  e.stopPropagation()
                  if (e.key === 'Escape') setCommentDraft(null)
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    const text = e.currentTarget.value.trim()
                    const at = commentDraft
                    setCommentDraft(null)
                    if (text) commit((d) => ({ ...d, comments: [...d.comments, { id: uid(), x: at.x, y: at.y, text, createdAt: Date.now() }] }))
                  }
                }} />
              <div className="comment-foot"><span className="meta">Enter to post · Esc to cancel</span></div>
            </div>
          )}

          {doc.root.length === 0 && !textDraft && (
            <div className="empty-hint">
              <div className="empty-title">Empty canvas</div>
              <div className="meta">Draw a frame with <span className="kbd-inline">F</span>, or drop a video here</div>
            </div>
          )}
        </div>

        <span className="zoom-hint">
          {cursorWorld && tool !== 'select' ? `${Math.round(cursorWorld.x)}, ${Math.round(cursorWorld.y)} · ` : ''}{Math.round(z * 100)}%
        </span>
        {props.children}
      </main>
    </FilesCtx.Provider></PlaybackCtx.Provider>
  )
}

// ---------------------------------------------------------------------------

/** Play button in the middle of a frame that has video or audio; the timeline itself is docked under the canvas */
function FrameMedia({ frameId, rect, playing, onTogglePlay }: {
  frameId: string; rect: Rect; playing: boolean; onTogglePlay: (frameId: string) => void
}) {
  return (
    <button data-ui className={`play-btn${playing ? ' playing' : ''}`} style={{ left: rect.x + 8, top: rect.y + rect.h - 8 }}
      aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Pause  Space' : 'Play  Space'} onPointerDown={(e) => e.stopPropagation()} onClick={() => onTogglePlay(frameId)}>
      {playing ? <Pause size={14} weight="fill" /> : <Play size={14} weight="fill" />}
    </button>
  )
}

// ---------------------------------------------------------------------------

/** New box for a handle drag. Shift keeps the proportions, Alt resizes from the center; dragging past the opposite edge flips */
/**
 * Dot grid like Figma's canvas: one dot per grid step, the step grows by 5x when dots would get too dense,
 * and dots fade in as they reach a comfortable spacing
 */
function dotGrid(view: View): React.CSSProperties {
  let step = 10
  while (step * view.zoom < 16) step *= 5
  const px = step * view.zoom
  const alpha = Math.min(0.18, Math.max(0.08, (px - 16) / 140 + 0.08))
  return {
    backgroundImage: `radial-gradient(circle, rgba(240, 240, 232, ${alpha.toFixed(3)}) 1px, transparent 1.2px)`,
    backgroundSize: `${px}px ${px}px`,
    backgroundPosition: `${view.x - px / 2}px ${view.y - px / 2}px`
  }
}

function resizeBox(b: Rect, h: Handle, dx: number, dy: number, keepRatio: boolean, fromCenter: boolean): Rect {
  const L = h.includes('w'), R = h.includes('e'), T = h.includes('n'), B = h.includes('s')
  const k = fromCenter ? 2 : 1
  let w = b.w + (R ? dx : L ? -dx : 0) * k
  let hh = b.h + (B ? dy : T ? -dy : 0) * k
  if (keepRatio && b.w > 0 && b.h > 0) {
    if ((L || R) && (T || B)) { if (Math.abs(w / b.w) > Math.abs(hh / b.h)) hh = (w / b.w) * b.h; else w = (hh / b.h) * b.w }
    else if (L || R) hh = (w / b.w) * b.h
    else w = (hh / b.h) * b.w
  }
  const aw = Math.abs(w), ah = Math.abs(hh)
  let x: number, y: number
  if (fromCenter) { x = b.x + b.w / 2 - aw / 2; y = b.y + b.h / 2 - ah / 2 }
  else {
    // The opposite edge stays put
    x = L ? (w >= 0 ? b.x + b.w - w : b.x + b.w) : R ? (w >= 0 ? b.x : b.x + w) : b.x + (b.w - aw) / 2
    y = T ? (hh >= 0 ? b.y + b.h - hh : b.y + b.h) : B ? (hh >= 0 ? b.y : b.y + hh) : b.y + (b.h - ah) / 2
  }
  return { x, y, w: Math.max(1, aw), h: Math.max(1, ah) }
}

function snap45(from: [number, number], to: [number, number]): [number, number] {
  const dx = to[0] - from[0], dy = to[1] - from[1]
  const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4)
  const len = Math.hypot(dx, dy)
  return [from[0] + Math.cos(a) * len, from[1] + Math.sin(a) * len]
}

function measure(a: Rect, t: Rect): Measure[] {
  const out: Measure[] = []
  const fmt = (v: number) => String(Math.round(v))
  const inside = a.x >= t.x && a.y >= t.y && a.x + a.w <= t.x + t.w && a.y + a.h <= t.y + t.h
  const cy = a.y + a.h / 2, cx = a.x + a.w / 2
  if (inside) {
    if (a.x > t.x) out.push({ x1: t.x, y1: cy, x2: a.x, y2: cy, label: fmt(a.x - t.x) })
    if (t.x + t.w > a.x + a.w) out.push({ x1: a.x + a.w, y1: cy, x2: t.x + t.w, y2: cy, label: fmt(t.x + t.w - a.x - a.w) })
    if (a.y > t.y) out.push({ x1: cx, y1: t.y, x2: cx, y2: a.y, label: fmt(a.y - t.y) })
    if (t.y + t.h > a.y + a.h) out.push({ x1: cx, y1: a.y + a.h, x2: cx, y2: t.y + t.h, label: fmt(t.y + t.h - a.y - a.h) })
    return out
  }
  if (a.x > t.x + t.w) out.push({ x1: t.x + t.w, y1: cy, x2: a.x, y2: cy, label: fmt(a.x - t.x - t.w) })
  if (a.x + a.w < t.x) out.push({ x1: a.x + a.w, y1: cy, x2: t.x, y2: cy, label: fmt(t.x - a.x - a.w) })
  if (a.y > t.y + t.h) out.push({ x1: cx, y1: t.y + t.h, x2: cx, y2: a.y, label: fmt(a.y - t.y - t.h) })
  if (a.y + a.h < t.y) out.push({ x1: cx, y1: a.y + a.h, x2: cx, y2: t.y, label: fmt(t.y - a.y - a.h) })
  return out
}


function removeNode(d: Doc, id: string): Doc {
  const n = d.nodes[id]
  if (!n) return d
  const nodes = { ...d.nodes }
  delete nodes[id]
  const parent = n.parentId ? d.nodes[n.parentId] : null
  if (parent) nodes[parent.id] = { ...parent, children: parent.children.filter((c) => c !== id) }
  return { ...d, nodes, root: d.root.filter((r) => r !== id), selection: d.selection.filter((s) => s !== id) }
}

