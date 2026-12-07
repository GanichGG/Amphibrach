import {
  ArrowsInLineHorizontal, CaptionsIcon, CloseGaps, Eye, EyeSlash, FilmSlate, ImageSquare, MaskIcon, MagnifyingGlassMinus, MagnifyingGlassPlus, OverlayIcon, Pause, Play, Scissors,
  LinkSimple, LinkSimpleBreak, Magnet, RippleDelete, SkipBack, Snowflake, TextAa, Trash, TrimEnd, TrimStart, SkipForward, SpeakerHigh, SpeakerSlash, Waveform,
  MarkerIcon, Microphone, MicrophoneOff, CaretRight, CompoundIcon
} from './icons'
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { CurveEditor } from './CurveEditor'
import { patch, remove, rippleDelete, select } from './actions'
import type { CommitOptions } from './history'
import { ancestors, dbToGain, propAt, clipEnd, clipsEnd, isClip, isVisual, easeOfKeysAt, frameDuration, isTimed, keyTimes, moveKeysAt, outAt, removeKeysAt, setEaseAt, type Marker, nodeDuration, speedNow, srcAt, trimTo, timedChildren, trackKind, uid, type Doc, type MediaFile, type SceneNode, type TransKind, type TrackKind } from './model'
import { fitCompound, freeTrack, magnet, normalize, rowKey, rowsOf, setMagnet, type Row } from './tracks'
import { PEAK_RATE, useFilmstrip, usePeaks } from './thumbs'

interface Props {
  doc: Doc
  files: MediaFile[]
  /** Frame whose timeline is shown; null only when there are no frames */
  frameId: string | null
  time: number
  playing: boolean
  commit: (fn: (d: Doc) => Doc, opts?: CommitOptions) => void
  onSeek: (frameId: string, time: number) => void
  /** Starts or stops recording the microphone onto the timeline */
  onRecord: (frameId: string) => void
  recording: boolean
  onTogglePlay: (frameId: string) => void
  onSplit: (frameId: string) => void
  onFreeze: (frameId: string) => void
  onAddText: (frameId: string) => void
  onCaptions: (frameId: string) => void
  onContextMenu: (e: React.MouseEvent, id: string) => void
  /** Files dragged onto the timeline: from the Files panel (ids) or the computer (files), at time `t` on the row under the pointer */
  onDropMedia: (frameId: string, src: { fileIds?: string[]; files?: File[] }, t: number, row: Row | null) => void
  /** Double-click on a text clip: type into it on the canvas */
  onEditText: (id: string) => void
}

const HEAD_W = 176
const SNAP_PX = 8
const MIN_PPS = 2
const MAX_PPS = 600
const FPS = 30
const SNAP_KEY = 'amphibrach.timeline.snap'
const DOCK_KEY = 'amphibrach.dock.h'

/** 1:05.3 */
export const timecode = (t: number): string => {
  const s = Math.max(0, t)
  const m = Math.floor(s / 60)
  return `${m}:${(s - m * 60).toFixed(1).padStart(4, '0')}`
}
const tickLabel = (t: number, step: number): string => {
  const m = Math.floor(t / 60)
  const s = t - m * 60
  return step < 1 ? `${m}:${s.toFixed(1).padStart(4, '0')}` : `${m}:${String(Math.round(s)).padStart(2, '0')}`
}
// Major ruler step and how many parts it splits into
const STEPS: [number, number][] = [[0.1, 5], [0.5, 5], [1, 5], [2, 4], [5, 5], [10, 5], [15, 3], [30, 6], [60, 6], [120, 4], [300, 5], [600, 5]]

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

// ---------------------------------------------------------------------------

/** Pictures along a video clip, each showing the source frame under it */
const Filmstrip = memo(function Filmstrip({ file, clip, pps, width }: { file: MediaFile | undefined; clip: SceneNode; pps: number; width: number }) {
  const strip = useFilmstrip(file)
  if (!strip || strip.urls.length === 0) return null
  const tileW = 64
  const n = Math.min(400, Math.ceil(width / tileW))
  return (
    <div className="tl-strip">
      {Array.from({ length: n }, (_, i) => {
        const t = clip.inPoint + srcAt(clip, (i + 0.5) * tileW / pps)
        const url = strip.urls[clamp(Math.floor(t / strip.step), 0, strip.urls.length - 1)]
        return <div key={i} style={{ backgroundImage: `url(${url})` }} />
      })}
    </div>
  )
})

/** Audio level along the clip, drawn for the trimmed range */
const Wave = memo(function Wave({ file, clip, pps, width, height }: { file: MediaFile | undefined; clip: SceneNode; pps: number; width: number; height: number }) {
  const peaks = usePeaks(file)
  const ref = useRef<HTMLCanvasElement>(null)
  const w = Math.min(8000, Math.max(1, Math.round(width)))
  // Drawn before paint: resizing a canvas clears it, so a later draw would show one blank or stretched frame while zooming
  useLayoutEffect(() => {
    const c = ref.current
    if (!c || !peaks) return
    const dpr = window.devicePixelRatio || 1
    c.width = w * dpr
    c.height = height * dpr
    const ctx = c.getContext('2d')!
    ctx.scale(dpr, dpr)
    ctx.clearRect(0, 0, w, height)
    ctx.fillStyle = clip.type === 'audio' ? 'rgba(150, 214, 170, 0.85)' : 'rgba(240, 240, 232, 0.55)'
    const k = width / w
    const len = nodeDuration(clip)
    for (let x = 0; x < w; x++) {
      // The wave shows what will be heard: volume and its keys (music lowered under a voice), fades in and out
      const l = (x * k) / pps
      const fade = Math.min(1, clip.fadeIn > 0 ? l / clip.fadeIn : 1, clip.fadeOut > 0 ? (len - l) / clip.fadeOut : 1)
      const gain = clip.muted ? 0 : dbToGain(propAt(clip, 'volume', l)) * Math.max(0, fade)
      const t = clip.inPoint + srcAt(clip, (x * k) / pps)
      const i0 = Math.floor(t * PEAK_RATE)
      const i1 = Math.max(i0 + 1, Math.floor((clip.inPoint + srcAt(clip, ((x + 1) * k) / pps)) * PEAK_RATE))
      let m = 0
      for (let i = i0; i < i1 && i < peaks.data.length; i++) if (peaks.data[i] > m) m = peaks.data[i]
      const bar = Math.max(0.5, m * height * gain)
      ctx.fillRect(x, (height - bar) / 2, 1, bar)
    }
  }, [peaks, w, width, height, pps, clip.inPoint, clip.speed, clip.speedCurve, clip.outPoint, clip.muted, clip.type, clip.volume, clip.keys, clip.fadeIn, clip.fadeOut])
  if (!peaks) return null
  return <canvas ref={ref} className="tl-wave" style={{ width, height }} />
})

export const TRANSITIONS: { value: TransKind; label: string }[] = [
  { value: 'dissolve', label: 'Dissolve' }, { value: 'fadeBlack', label: 'Through black' }, { value: 'blur', label: 'Blur' }, { value: 'zoom', label: 'Zoom' },
  { value: 'slideLeft', label: 'Push left' }, { value: 'slideRight', label: 'Push right' }, { value: 'slideUp', label: 'Push up' },
  { value: 'wipe', label: 'Wipe' }, { value: 'circle', label: 'Circle' }
]
const kindIcon: Record<TrackKind, typeof FilmSlate> = { video: FilmSlate, overlay: OverlayIcon, audio: Waveform }
const rowLabel = (r: Row): string => r.kind === 'video' ? (r.track === 0 ? 'Main' : `Video ${r.track + 1}`) : r.kind === 'overlay' ? `Overlay ${r.track + 1}` : `Audio ${r.track + 1}`
const r3 = (v: number) => Math.round(v * 1000) / 1000
/** A time on the nearest whole frame: the playhead and clip edges always sit on frames, as in editors */
const fq = (t: number) => Math.round(t * FPS) / FPS

// ---------------------------------------------------------------------------

export function Timeline({ doc, files, frameId, time, playing, commit, onSeek, onTogglePlay, onSplit, onFreeze, onAddText, onCaptions, onContextMenu, onDropMedia, onEditText, onRecord, recording }: Props) {
  const fid = frameId
  const frame = fid ? doc.nodes[fid] : undefined

  const scroller = useRef<HTMLDivElement>(null)
  const [viewW, setViewW] = useState(800)
  const [scrollX, setScrollX] = useState(0)
  const [pps, setPps] = useState(60)
  const ppsRef = useRef(pps)
  ppsRef.current = pps
  const [hoverT, setHoverT] = useState<number | null>(null)
  /** The keyframe picked on a clip (its time in the clip), and the curve editor open on one */
  const [selKey, setSelKey] = useState<{ id: string; t: number } | null>(null)
  const [curve, setCurve] = useState<{ id: string; t: number; x: number; y: number } | null>(null)
  /** Where dragged files would land */
  const [dropAt, setDropAt] = useState<{ t: number; row: Row | null } | null>(null)
  const [snapT, setSnapT] = useState<number | null>(null)
  const [dragInfo, setDragInfo] = useState<{ t: number; text: string } | null>(null)
  const [snapOn, setSnapOn] = useState(() => localStorage.getItem(SNAP_KEY) !== '0')
  const snapRef = useRef(snapOn)
  snapRef.current = snapOn
  const [magnetOn, setMagnetOn] = useState(magnet)
  const [height, setHeight] = useState(() => clamp(Number(localStorage.getItem(DOCK_KEY)) || 232, 140, 560))
  /** The transition menu: which clip it is for and where */
  const [transMenu, setTransMenu] = useState<{ id: string; x: number; y: number } | null>(null)
  /** The picked marker, and the one being renamed */
  const [selMarker, setSelMarker] = useState<string | null>(null)
  const [renMarker, setRenMarker] = useState<string | null>(null)

  /** A compound clip opened to edit the clips inside it */
  const [openC, setOpenC] = useState<string | null>(null)
  const opened = openC && doc.nodes[openC]?.compound && fid && doc.nodes[openC] && ancestors(doc, openC).includes(fid) ? doc.nodes[openC] : null
  useEffect(() => { if (openC && !opened) setOpenC(null) }, [openC, opened])
  const closeCompound = () => { if (opened) { const id = opened.id; commit((d) => fitCompound(d, id)) } setOpenC(null) }
  const dur = fid && frame ? frameDuration(doc, fid) : 0
  const clips = frame && fid ? timedChildren(doc, opened ? opened.id : fid) : []
  /** Layers with no time of their own show for the whole video: here they span it, and moving or trimming one gives it a time */
  const wholeIds = new Set<string>()
  if (frame && fid && !opened && dur > 0) {
    for (const id of frame.children) {
      const n = doc.nodes[id]
      if (!n || isClip(n) || !isVisual(n)) continue
      wholeIds.add(id)
      clips.push({ ...n, start: 0, dur, track: freeTrack(clips, 'overlay', 0, dur, 0) })
    }
  }
  const ownEnd = fid ? clipsEnd(doc, fid) : 0
  const laneW = Math.max(100, viewW - HEAD_W)
  // While a clip is dragged the rows stay as they were, plus an empty one for a new track: nothing shifts under the cursor
  // A new track is made on drop, past the edge row of its kind: the line on that row shows it
  // Dragged past the edge row, a new row opens there and stays open until the drop, so rows do not jump back under the cursor
  // `slot` is where the dragged clip will land: it floats under the pointer, the slot shows in the row
  const [held, setHeld] = useState<{ rows: Row[]; fresh: Row | null; slot: (Row & { start: number; len: number; valid: boolean }) | null } | null>(null)
  const rows = rowsOf(clips, held ? [...held.rows, ...(held.fresh ? [held.fresh] : [])] : [])

  // The dock height drives where the toolbar sits
  useEffect(() => {
    document.documentElement.style.setProperty('--dock-h', `${height}px`)
    localStorage.setItem(DOCK_KEY, String(height))
  }, [height])

  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const ro = new ResizeObserver(() => setViewW(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Each frame keeps its own zoom; a frame opened for the first time fits
  const zooms = useRef(new Map<string, number>())
  const fit = () => {
    const d = fid ? frameDuration(doc, fid) : 0
    if (zoomAnim.current) { cancelAnimationFrame(zoomAnim.current.raf); zoomAnim.current = null }
    keep.current = { t: 0, anchorX: 0 }
    setPps(clamp((laneW - 24) / Math.max(5, d * 1.05), MIN_PPS, MAX_PPS))
    if (scroller.current) scroller.current.scrollLeft = 0
  }
  useEffect(() => {
    if (!fid) return
    const z = zooms.current.get(fid)
    keep.current = null
    if (z) setPps(z)
    else if (viewW > 200) fit()
  }, [fid, viewW > 200]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (fid) zooms.current.set(fid, pps) }, [fid, pps])

  // Room after the end to drag clips into; the ruler stops at the end
  const contentW = Math.max(laneW, Math.max(dur, ownEnd) * pps + Math.min(400, laneW * 0.5))

  // Zoom glides to its target; the time under the anchor stays put on every frame
  const zoomAnim = useRef<{ target: number; anchorX: number; raf: number } | null>(null)
  const keep = useRef<{ t: number; anchorX: number } | null>(null)
  useLayoutEffect(() => {
    const el = scroller.current, k = keep.current
    if (!el || !k) return
    el.scrollLeft = Math.max(0, k.t * pps - k.anchorX)
  }, [pps])
  /** Zoom keeping the time under `anchorX` (px from the lanes' left edge) in place; `instant` skips the glide */
  const zoomTo = (next: number, anchorX = laneW / 2, instant = false) => {
    const el = scroller.current
    const p = clamp(next, MIN_PPS, MAX_PPS)
    if (!el) { setPps(p); return }
    keep.current = { t: (el.scrollLeft + anchorX) / ppsRef.current, anchorX }
    const a = zoomAnim.current
    if (a) cancelAnimationFrame(a.raf)
    if (instant) { zoomAnim.current = null; setPps(p); return }
    const step = () => {
      const z = zoomAnim.current!
      const cur = ppsRef.current
      const gap = Math.log(z.target / cur)
      // Ease in log space so zooming in and out feel the same speed
      const nxt = Math.abs(gap) < 0.004 ? z.target : cur * Math.exp(gap * 0.28)
      ppsRef.current = nxt
      setPps(nxt)
      if (nxt === z.target) zoomAnim.current = null
      else z.raf = requestAnimationFrame(step)
    }
    zoomAnim.current = { target: p, anchorX, raf: requestAnimationFrame(step) }
  }
  /** Buttons and the slider zoom around the playhead when it is in view, else around the middle */
  const zoomAnchor = () => {
    const el = scroller.current
    const x = el ? time * ppsRef.current - el.scrollLeft : -1
    return x >= 0 && x <= laneW ? x : laneW / 2
  }
  /** Where a zoom step starts: the target still being glided to, so quick wheel ticks add up */
  const zoomBase = () => zoomAnim.current?.target ?? ppsRef.current
  useEffect(() => () => { if (zoomAnim.current) cancelAnimationFrame(zoomAnim.current.raf) }, [])

  // Ctrl + wheel zooms around the cursor; plain wheel scrolls tracks, Shift + wheel scrolls time
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()
        const x = e.clientX - el.getBoundingClientRect().left - HEAD_W
        zoomTo(zoomBase() * Math.exp(-e.deltaY * 0.003), Math.max(0, x))
      } else if (e.shiftKey && !e.deltaX) {
        e.preventDefault()
        el.scrollLeft += e.deltaY
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }) // re-bound each render so zoomTo sees the current lane width

  // Follow the playhead while playing, a page at a time
  useEffect(() => {
    const el = scroller.current
    if (!el || !playing) return
    const x = time * pps
    if (x > el.scrollLeft + laneW - 32 || x < el.scrollLeft) el.scrollLeft = Math.max(0, x - 48)
  }, [time, playing, pps, laneW])

  const sel = new Set(doc.selection)
  // ---- clip tools: act on the selected clips of this frame ----
  const picked = clips.filter((c) => sel.has(c.id))
  // Linked video and sound are cut and deleted together
  const pickedLinks = new Set(picked.map((c) => c.linkId).filter(Boolean))
  const targets = clips.filter((c) => sel.has(c.id) || (c.linkId && pickedLinks.has(c.linkId)))
  const under = targets.filter((c) => time > c.start + 0.05 && time < clipEnd(c) - 0.05)
  const canSplit = under.length > 0
  const canFreeze = clips.some((c) => c.type === 'video' && !c.freeze && time >= c.start && time < clipEnd(c) - 0.01)
  const trim = (side: 'start' | 'end') => commit((d) => {
    let out = d
    for (const c of under) {
      const media = isTimed(c) && !c.freeze
      out = side === 'start'
        ? patch(out, [c.id], media ? { start: time, ...trimTo(c, c.inPoint + srcAt(c, time - c.start), c.outPoint) } : { start: time, dur: clipEnd(c) - time })
        : patch(out, [c.id], media ? trimTo(c, c.inPoint, c.inPoint + srcAt(c, time - c.start)) : { dur: time - c.start })
    }
    return out
  })
  const linked = picked.some((c) => c.linkId)
  const canLink = !linked && picked.length === 2 && picked[0].fileId !== null && picked[0].fileId === picked[1].fileId && picked[0].type !== picked[1].type
  const toggleLink = () => commit((d) => {
    if (!linked) return patch(d, picked.map((c) => c.id), { linkId: uid() })
    const links = new Set(picked.map((c) => c.linkId).filter(Boolean))
    return patch(d, Object.keys(d.nodes).filter((id) => links.has(d.nodes[id].linkId)), { linkId: null })
  })
  const toggleSnap = () => { localStorage.setItem(SNAP_KEY, snapOn ? '0' : '1'); setSnapOn(!snapOn) }
  const toggleMagnet = () => { setMagnet(!magnetOn); setMagnetOn(!magnetOn); if (!magnetOn) commit((d) => normalize(d)) }
  /** Beats of a sound clip as frame times, inside the clip */
  const beatTimes = (c: SceneNode): number[] => (c.beats ?? []).filter((b) => b >= c.inPoint && b <= c.outPoint).map((b) => c.start + outAt(c, b - c.inPoint))
  const markers = frame?.markers ?? []
  const edges = (except?: string) => [0, dur, ...markers.map((m) => m.t),
    ...clips.filter((c) => c.id !== except).flatMap((c) => [c.start, clipEnd(c), ...beatTimes(c)])]

  const timeAt = (clientX: number): number => {
    const el = scroller.current!
    return Math.max(0, (clientX - el.getBoundingClientRect().left - HEAD_W + el.scrollLeft) / ppsRef.current)
  }

  // ---- keyframes: click picks one (and moves the playhead to it), drag moves it in time, Delete removes it ----
  const dragKey = (e: React.PointerEvent, c: SceneNode, k: number) => {
    if (e.button !== 0 || !fid) return
    e.preventDefault()
    e.stopPropagation()
    setTransMenu(null)
    if (!sel.has(c.id)) commit((d) => select(d, [c.id]), { record: false })
    setSelKey({ id: c.id, t: k })
    onSeek(fid, c.start + k)
    const sx0 = e.clientX
    const gesture = `g:key:${c.id}:${Date.now()}`
    const len = nodeDuration(c)
    let cur = k
    let moved = false
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - sx0
      if (!moved && Math.abs(dx) < 3) return
      moved = true
      let t = Math.min(len, Math.max(0, k + dx / ppsRef.current))
      // Lands on whole frames; Shift moves freely
      if (!ev.shiftKey) t = Math.round(t * FPS) / FPS
      if (Math.abs(t - cur) < 1e-4) return
      const from = cur
      cur = t
      commit((d) => patch(d, [c.id], (n) => moveKeysAt(n, from, t)), { merge: gesture, live: true })
      setSelKey({ id: c.id, t })
      onSeek(fid, c.start + t)
      setDragInfo({ t: c.start + t, text: timecode(t) })
    }
    const up = () => { setDragInfo(null); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  const openCurve = (e: React.MouseEvent, c: SceneNode, k: number) => {
    const b = (e.currentTarget as HTMLElement).getBoundingClientRect()
    setSelKey({ id: c.id, t: k })
    setTransMenu(null)
    setCurve({ id: c.id, t: k, x: b.left + b.width / 2, y: b.top })
  }
  // The picked key: Delete removes it, Esc lets it go; a click elsewhere lets it go too
  useEffect(() => {
    if (!selKey && !curve) return
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, [contenteditable]')) return
      if (e.key === 'Escape') { e.stopImmediatePropagation(); setSelKey(null); setCurve(null); return }
      if (selKey && (e.key === 'Delete' || e.key === 'Backspace')) {
        e.preventDefault(); e.stopImmediatePropagation()
        const { id, t: at } = selKey
        commit((d) => (d.nodes[id] ? patch(d, [id], (n) => removeKeysAt(n, at)) : d))
        setSelKey(null); setCurve(null)
      }
    }
    const down = (e: PointerEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('.tl-key, .curve-pop')) return
      setSelKey(null); setCurve(null)
    }
    window.addEventListener('keydown', key, true)
    window.addEventListener('pointerdown', down, true)
    return () => { window.removeEventListener('keydown', key, true); window.removeEventListener('pointerdown', down, true) }
  }, [selKey, curve, commit])

  // ---- markers: click seeks and picks, drag moves, double-click names, Delete or right-click removes ----
  const setMarkers = (fn: (list: Marker[]) => Marker[], merge?: string) =>
    fid && commit((d) => patch(d, [fid], (n) => ({ markers: fn(n.markers ?? []).sort((a, b) => a.t - b.t) })), merge ? { merge } : undefined)
  const addMarker = (_f: string, t: number) => setMarkers((list) => (list.some((q) => Math.abs(q.t - t) < 0.05) ? list : [...list, { id: uid(), t: Math.round(t * 1000) / 1000, label: '' }]))
  const dragMarker = (e: React.PointerEvent, m: Marker) => {
    if (e.button !== 0 || !fid) return
    e.stopPropagation(); e.preventDefault()
    setSelMarker(m.id)
    onSeek(fid, m.t)
    const sx = e.clientX
    const key = `g:marker:${uid()}`
    const points = edges().filter((p) => Math.abs(p - m.t) > 0.001)
    let moved = false
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - sx) < 3) return
      moved = true
      let t = Math.max(0, m.t + (ev.clientX - sx) / ppsRef.current)
      const s = ev.shiftKey || !snapRef.current ? undefined : points.find((p) => Math.abs(p - t) * ppsRef.current < SNAP_PX)
      t = s ?? fq(t)
      setSnapT(s ?? null)
      setMarkers((list) => list.map((q) => (q.id === m.id ? { ...q, t } : q)), key)
      onSeek(fid, t)
    }
    const up = () => { setSnapT(null); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  useEffect(() => {
    if (!selMarker) return
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, [contenteditable]')) return
      if (e.key === 'Escape') { e.stopImmediatePropagation(); setSelMarker(null); return }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault(); e.stopImmediatePropagation()
        setMarkers((list) => list.filter((q) => q.id !== selMarker))
        setSelMarker(null)
      }
    }
    const down = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest('.tl-marker, .tl-marker-name')) setSelMarker(null) }
    window.addEventListener('keydown', key, true)
    window.addEventListener('pointerdown', down, true)
    return () => { window.removeEventListener('keydown', key, true); window.removeEventListener('pointerdown', down, true) }
  }, [selMarker]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---- files dragged in from the Files panel or the computer ----
  const isMedia = (e: React.DragEvent) => e.dataTransfer.types.includes('Files') || e.dataTransfer.types.includes('application/x-amphibrach-file')
  const dropTarget = (e: React.DragEvent): { t: number; row: Row | null } => {
    const raw = Math.min(timeAt(e.clientX), dur)
    const s = snapRef.current ? edges().find((p) => Math.abs(p - raw) * ppsRef.current < SNAP_PX) : undefined
    const el = (e.target as HTMLElement).closest<HTMLElement>('.tl-track')
    return { t: s ?? raw, row: el ? { kind: el.dataset.kind as TrackKind, track: Number(el.dataset.track) } : null }
  }

  // ---- playhead: drag on the ruler or empty lane space; snaps to clip edges ----
  const startScrub = (e: React.PointerEvent) => {
    if (e.button !== 0 || !fid) return
    e.preventDefault()
    e.stopPropagation()
    setTransMenu(null)
    const points = edges()
    // Grabbing the playhead itself keeps it under the pointer where it was taken; elsewhere it jumps to the click
    const grab = (e.target as HTMLElement).closest('.tl-playhead-grab, .tl-playhead-head') ? time - timeAt(e.clientX) : 0
    const at = (x: number, shift: boolean) => {
      const t = fq(clamp(timeAt(x) + grab, 0, dur))
      const s = shift || !snapRef.current ? undefined : points.find((p) => Math.abs(p - t) * ppsRef.current < SNAP_PX)
      setSnapT(s ?? null)
      onSeek(fid, s ?? t)
    }
    at(e.clientX, e.shiftKey)
    document.body.style.cursor = 'ew-resize'
    document.body.classList.add('tl-scrubbing')
    const move = (ev: PointerEvent) => at(ev.clientX, ev.shiftKey)
    const up = () => {
      setSnapT(null)
      document.body.style.removeProperty('cursor')
      document.body.classList.remove('tl-scrubbing')
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  /** The track under the pointer for a clip of `kind`: a row of that kind, or a new track past the last one */
  const trackAt = (clientY: number, kind: TrackKind, current: number): number => {
    const els = [...(scroller.current?.querySelectorAll<HTMLElement>(`.tl-track[data-kind="${kind}"]`) ?? [])]
    if (!els.length) return current
    for (const el of els) {
      const r = el.getBoundingClientRect()
      if (clientY >= r.top && clientY < r.bottom) return Number(el.dataset.track)
    }
    const first = els[0].getBoundingClientRect(), last = els[els.length - 1].getBoundingClientRect()
    // Past the edge row of its kind: -1, a new track (overlay and video grow upwards, sound downwards)
    if (kind === 'audio') return clientY >= last.bottom ? -1 : current
    return clientY < first.top ? -1 : current
  }

  // ---- clips: drag to move (also between tracks), drag an edge to trim; Shift turns snapping off ----
  /** Dragging the end of the video sets its length; brought back to the last clip it follows the clips again */
  const dragEnd = (e: React.PointerEvent) => {
    if (e.button !== 0 || !fid) return
    e.stopPropagation()
    e.preventDefault()
    const id = fid
    const key = `g:length:${uid()}`
    document.body.style.cursor = 'ew-resize'
    const move = (ev: PointerEvent) => {
      const t = Math.max(FRAME_STEP, fq(timeAt(ev.clientX)))
      const fit = ownEnd > 0 && Math.abs(t - ownEnd) * ppsRef.current < SNAP_PX
      setSnapT(fit ? ownEnd : null)
      setDragInfo({ t: fit ? ownEnd : t, text: fit ? `${timecode(ownEnd)} · follows the clips` : `Length ${timecode(t)}` })
      commit((d) => patch(d, [id], { length: fit ? 0 : r3(t) }), { merge: key, live: true })
    }
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up)
      document.body.style.cursor = ''
      setSnapT(null); setDragInfo(null)
      commit((d) => d, { merge: key })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const dragClip = (e: React.PointerEvent, clip: SceneNode, mode: 'move' | 'in' | 'out') => {
    if (e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    setTransMenu(null)
    const additive = e.ctrlKey || e.metaKey
    // Linked clips (a video and its sound) go together; Alt grabs just this one
    const partners = clip.linkId && !e.altKey ? clips.filter((c) => c.id !== clip.id && c.linkId === clip.linkId) : []
    // Only the clip clicked is selected, so a video and its sound each show their own settings; they still move together
    commit((d) => select(d, additive ? [...new Set([...d.selection, clip.id])] : [clip.id]), { record: false })
    const media = isTimed(clip) && !clip.freeze
    const inSync = (c: SceneNode) => c.start === clip.start && c.inPoint === clip.inPoint && c.outPoint === clip.outPoint && c.speed === clip.speed && JSON.stringify(c.speedCurve ?? null) === JSON.stringify(clip.speedCurve ?? null)
    const origStart = new Map(partners.map((c) => [c.id, c.start]))
    const sx = e.clientX, sy = e.clientY
    const o = { start: clip.start, inPoint: clip.inPoint, outPoint: clip.outPoint, dur: clip.dur }
    const len = nodeDuration(clip)
    const maxOut = media ? files.find((f) => f.id === clip.fileId)?.duration || Infinity : Infinity
    const points = [...edges(clip.id).filter((t) => !partners.some((c) => c.start === t || clipEnd(c) === t)), time]
    const key = `g:clip:${uid()}`
    const kind = trackKind(clip)
    const d0Track = clip.track ?? 0
    // The track a new row gets: one past the highest of its kind
    const fresh = Math.max(kind === 'video' ? 0 : -1, ...clips.filter((c) => trackKind(c) === kind).map((c) => c.track ?? 0)) + 1
    let opened = false
    // Clips of its kind it may not overlap: it stops at them instead of pushing them away
    const others = clips.filter((c) => c.id !== clip.id && !partners.some((p) => p.id === c.id) && trackKind(c) === kind)
    const free = (t: number, s: number) => (kind === 'video' && t === 0 && magnet())
      || !others.some((c) => (c.track ?? 0) === t && c.start < s + len - 0.001 && clipEnd(c) > s + 0.001)
    // A clip that would overlap a neighbour slides up against it when that is close by; otherwise the spot is blocked
    const place = (t: number, s: number): { start: number; valid: boolean } => {
      if (free(t, s)) return { start: s, valid: true }
      const near = others.filter((c) => (c.track ?? 0) === t).flatMap((c) => [clipEnd(c), c.start - len])
        .filter((q) => q >= 0 && Math.abs(q - s) < Math.max(len / 2, 0.2) && free(t, q))
        .sort((a, b) => Math.abs(a - s) - Math.abs(b - s))
      return near.length ? { start: r3(near[0]), valid: true } : { start: s, valid: false }
    }
    // Moving: the clip floats under the pointer (a transform, no re-render of the project) and lands on drop
    let el: HTMLElement | null = null
    let partnerEls: HTMLElement[] = []
    let grabDY = 0
    let slotKey = ''
    let fin = { start: o.start, track: d0Track, valid: true }
    let moved = false
    document.body.style.cursor = mode === 'move' ? 'grabbing' : 'ew-resize'

    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return
      if (!moved && mode === 'move') {
        el = scroller.current?.querySelector<HTMLElement>(`[data-clip="${clip.id}"]`) ?? null
        partnerEls = partners.map((c) => scroller.current?.querySelector<HTMLElement>(`[data-clip="${c.id}"]`)).filter((x): x is HTMLElement => !!x)
        if (el) { grabDY = sy - el.getBoundingClientRect().top; el.classList.add('lifted') }
        setHeld({ rows: rowsOf(clips), fresh: null, slot: null })
      }
      moved = true
      const p = ppsRef.current
      const dt = (ev.clientX - sx) / p
      const snapTo = (t: number): number | null => (ev.shiftKey || !snapRef.current ? null : points.find((q) => Math.abs(q - t) * p < SNAP_PX) ?? null)
      let change: Partial<SceneNode>
      let snapped: number | null = null
      let info: { t: number; text: string }
      if (mode === 'move') {
        let start = Math.max(0, o.start + dt)
        const a = snapTo(start), b = snapTo(start + len)
        if (a !== null) { start = a; snapped = a } else if (b !== null) { start = b - len; snapped = b } else start = fq(start)
        start = Math.max(0, start)
        const tr = trackAt(ev.clientY, kind, fin.track)
        const track = tr === -1 ? fresh : tr
        if (track === fresh && !opened) { opened = true; setHeld((h) => h && { ...h, fresh: { kind, track: fresh } }) }
        const at = place(track, start)
        fin = { start: at.start, track, valid: at.valid }
        // The clip follows the pointer freely; its row may have shifted (a new row opened), so measure from where it sits now
        if (el?.parentElement) {
          const dx = (start - o.start) * p
          const dy = ev.clientY - grabDY - (el.parentElement.getBoundingClientRect().top + el.offsetTop)
          el.style.transform = `translate(${dx}px, ${dy}px)`
          el.classList.toggle('blocked', !at.valid)
          for (const pe of partnerEls) pe.style.transform = `translateX(${(at.start - o.start) * p}px)`
        }
        const k = `${track}:${at.start}:${at.valid}`
        if (k !== slotKey) { slotKey = k; setHeld((h) => h && { ...h, slot: { kind, track, start: at.start, len, valid: at.valid } }) }
        const delta = at.start - o.start
        setSnapT(snapped)
        setDragInfo(at.valid ? { t: at.start, text: `${timecode(at.start)}  ${delta >= 0 ? '+' : '−'}${timecode(Math.abs(delta))}` } : { t: start, text: 'No room here' })
        return
      } else if (!media) {
        // Text, pictures and stills: the edges set start and length
        if (mode === 'in') {
          let start = o.start + dt
          const a = snapTo(start)
          if (a !== null) { start = a; snapped = a } else start = fq(start)
          // A compound cannot open before the first moment of its clips
          start = clamp(start, clip.compound ? Math.max(0, o.start - o.inPoint) : 0, o.start + o.dur - FRAME_STEP)
          change = { start, dur: o.start + o.dur - start, ...(clip.compound ? { inPoint: r3(o.inPoint + start - o.start) } : {}) }
          info = { t: start, text: timecode(o.start + o.dur - start) }
        } else {
          let end = o.start + o.dur + dt
          const a = snapTo(end)
          if (a !== null) { end = a; snapped = a } else end = fq(end)
          end = Math.max(o.start + FRAME_STEP, end)
          change = { dur: end - o.start }
          info = { t: end, text: timecode(end - o.start) }
        }
      } else if (mode === 'in') {
        // Trimming the head keeps the tail where it is
        let start = o.start + dt
        const a = snapTo(start)
        if (a !== null) { start = a; snapped = a } else start = fq(start)
        // Source seconds for clip seconds, along the speed curve inside the clip and at the edge speed past it
        const head = speedNow(clip, 0)
        const srcOf = (d: number) => (d >= 0 ? srcAt(clip, d) : d * head)
        const outOf = (s: number) => (s >= 0 ? outAt(clip, s) : s / head)
        let inPoint = o.inPoint + srcOf(start - o.start)
        if (inPoint < 0) { inPoint = 0; start = o.start + outOf(-o.inPoint) }
        if (inPoint > o.outPoint - 0.1) { inPoint = o.outPoint - 0.1; start = o.start + outOf(inPoint - o.inPoint) }
        if (start < 0) { start = 0; inPoint = Math.max(0, o.inPoint + srcOf(-o.start)) }
        change = { start, ...trimTo(clip, r3(inPoint), o.outPoint) }
        info = { t: start, text: `In ${timecode(inPoint)} · ${timecode(nodeDuration({ ...clip, ...change }))}` }
      } else {
        let end = o.start + len + dt
        const a = snapTo(end)
        if (a !== null) { end = a; snapped = a } else end = fq(end)
        const tail = speedNow(clip, len), d = end - o.start
        const src = d <= len ? srcAt(clip, Math.max(0, d)) : o.outPoint - o.inPoint + (d - len) * tail
        const outPoint = clamp(o.inPoint + src, o.inPoint + 0.1, maxOut)
        change = trimTo(clip, o.inPoint, r3(outPoint))
        const newLen = nodeDuration({ ...clip, ...change })
        info = { t: o.start + newLen, text: `Out ${timecode(outPoint)} · ${timecode(newLen)}` }
      }
      setSnapT(snapped)
      setDragInfo(info)
      const partnerChange = { ...change }
      delete partnerChange.track
      commit((d) => {
        let out = patch(d, [clip.id], change)
        // Trims apply to partners still matching this clip
        for (const c of partners) if (inSync(c)) out = patch(out, [c.id], partnerChange)
        return out
      }, { merge: key, live: true })
    }
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape' && mode === 'move' && moved) { ev.preventDefault(); ev.stopPropagation(); fin = { ...fin, valid: false }; up() } }
    const up = () => {
      document.body.style.removeProperty('cursor')
      setSnapT(null)
      setDragInfo(null)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('keydown', onKey, true)
      if (mode !== 'move') {
        // Trimmed: the main track closes up
        if (moved) commit((d) => normalize(d), { merge: key })
        return
      }
      if (!moved) { setHeld(null); return }
      // Dropped: on the slot, or back where it came from when there was no room (or Escape)
      const from = el?.getBoundingClientRect()
      for (const pe of partnerEls) pe.style.transform = ''
      flushSync(() => {
        setHeld(null)
        if (!fin.valid) return
        commit((d) => {
          let out = patch(d, [clip.id], { start: fin.start, track: fin.track, ...(wholeIds.has(clip.id) ? { dur: o.dur } : {}) })
          for (const c of partners) out = patch(out, [c.id], { start: Math.max(0, origStart.get(c.id)! + fin.start - o.start) })
          const me = out.nodes[clip.id]
          // The only clip of the main track pulled away from the start leaves it: the video then plays later in the frame
          if (magnet() && me && kind === 'video' && (me.track ?? 0) === 0 && me.start > 0.0005 && fid) {
            const all = timedChildren(out, fid)
            if (!all.some((c) => c.id !== me.id && trackKind(c) === 'video' && (c.track ?? 0) === 0))
              out = patch(out, [me.id], { track: freeTrack(all, 'video', me.start, clipEnd(me), 1, new Set([me.id])) })
          }
          return normalize(out)
        })
      })
      // It settles from where it floated into its place
      if (el) { el.classList.remove('lifted', 'blocked'); el.style.transform = '' }
      const now = scroller.current?.querySelector<HTMLElement>(`[data-clip="${clip.id}"]`)
      if (from && now) {
        const n = now.getBoundingClientRect()
        if (Math.abs(from.left - n.left) + Math.abs(from.top - n.top) > 1)
          now.animate([{ transform: `translate(${from.left - n.left}px, ${from.top - n.top}px)` }, { transform: 'none' }], { duration: 160, easing: 'cubic-bezier(0.2, 0, 0, 1)' })
      }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('keydown', onKey, true)
  }

  // ---- fades: drag the knob at a clip's top corner ----
  const dragFade = (e: React.PointerEvent, clip: SceneNode, field: 'fadeIn' | 'fadeOut') => {
    if (e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    // Picture and sound fade on their own: the fade of a video and of its sound are set separately
    const partners = [clip.id]
    commit((d) => select(d, partners), { record: false })
    const sx = e.clientX
    const v0 = clip[field]
    const len = nodeDuration(clip)
    const other = field === 'fadeIn' ? clip.fadeOut : clip.fadeIn
    const key = `g:fade:${uid()}`
    document.body.style.cursor = 'ew-resize'
    const move = (ev: PointerEvent) => {
      const dt = (ev.clientX - sx) / ppsRef.current
      const v = Math.round(fq(clamp(v0 + (field === 'fadeIn' ? dt : -dt), 0, Math.max(0, len - other))) * 1000) / 1000
      setDragInfo({ t: field === 'fadeIn' ? clip.start + v : clipEnd(clip) - v, text: `${field === 'fadeIn' ? 'Fade in' : 'Fade out'} ${v.toFixed(2)} s` })
      commit((d) => patch(d, partners, { [field]: v }), { merge: key })
    }
    const up = () => {
      document.body.style.removeProperty('cursor')
      setDragInfo(null)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  // ---- transitions: set on the clip that comes in; off the main track the clip slides back to overlap ----
  const setTransition = (id: string, kind: TransKind | null) => commit((d) => {
    const c = d.nodes[id]
    if (!c) return d
    const prev = c.transIn
    const main = trackKind(c) === 'video' && (c.track ?? 0) === 0
    let out = patch(d, [id], { transIn: kind ? { kind, dur: prev?.dur ?? 0.5 } : null })
    if (!main && !!prev !== !!kind) {
      const shift = kind ? -0.5 : prev!.dur
      const ids = c.linkId ? Object.values(d.nodes).filter((n) => n.linkId === c.linkId).map((n) => n.id) : [id]
      out = patch(out, ids, (n) => ({ start: r3(Math.max(0, n.start + shift)) }))
    }
    return out
  })

  // ---- dock height: drag the top edge ----
  const startResize = (e: React.PointerEvent) => {
    e.preventDefault()
    const sy = e.clientY, h0 = height
    const move = (ev: PointerEvent) => setHeight(clamp(h0 + sy - ev.clientY, 140, Math.min(560, window.innerHeight - 200)))
    const up = () => { document.body.style.removeProperty('cursor'); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
    document.body.style.cursor = 'ns-resize'
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  // ---- ruler ticks, only the visible ones and never past the end ----
  const [major, parts] = STEPS.find(([s]) => s * pps >= 72) ?? STEPS[STEPS.length - 1]
  const minor = major / parts
  const t0 = Math.floor(scrollX / pps / major) * major
  const t1 = Math.min(dur, (scrollX + laneW) / pps)
  const ticks: { t: number; major: boolean }[] = []
  for (let i = 0; t0 + i * minor <= t1 + 1e-6 && i < 2000; i++) {
    const t = t0 + i * minor
    ticks.push({ t, major: i % parts === 0 })
  }

  const x = (t: number) => HEAD_W + t * pps
  const logPps = Math.log(pps)

  const trackClips = (r: Row) => clips.filter((c) => trackKind(c) === r.kind && (c.track ?? 0) === r.track)
  const transClip = transMenu ? doc.nodes[transMenu.id] : null

  return (
    <div data-ui className={`timeline-dock${frameId ? ' open' : ''}`} onContextMenu={(e) => e.preventDefault()}>
      <div className="tl-resize" onPointerDown={startResize} />
      {frame && fid && (
        <>
          <div className="tl-head">
            <div className="tl-transport">
              <button className="icon-btn" aria-label="Go to start" title="Go to start  Home" onClick={() => onSeek(fid, 0)}><SkipBack size={16} weight="fill" /></button>
              <button className="icon-btn tl-play" aria-label={playing ? 'Pause' : 'Play'} title={`${playing ? 'Pause' : 'Play'}  Space`}
                disabled={dur === 0} onClick={() => onTogglePlay(fid)}>
                {playing ? <Pause size={16} weight="fill" /> : <Play size={16} weight="fill" />}
              </button>
              <button className="icon-btn" aria-label="Go to end" title="Go to end  End" onClick={() => onSeek(fid, dur)}><SkipForward size={16} weight="fill" /></button>
            </div>
            <span className="tl-time"><b>{timecode(time)}</b><span> / {timecode(dur)}</span></span>
            <span className="tl-name">{frame.name}</span>
            {opened && (
              <span className="tl-crumb">
                <CaretRight size={12} />
                <span className="tl-name">{opened.name}</span>
                <button className="button-secondary tl-crumb-done" title="Back to the whole video" onClick={closeCompound}>Done</button>
              </span>
            )}
            <span className="grow" />
            <div className="tl-tools">
              <button className="icon-btn" aria-label="Add text" title="Add text at the playhead" onClick={() => onAddText(fid)}><TextAa size={16} /></button>
              <button className="icon-btn" aria-label="Import captions" data-trim title="Import captions: SRT or VTT" onClick={() => onCaptions(fid)}><CaptionsIcon size={16} /></button>
              <button className="icon-btn" aria-label="Add marker" title="Add marker at the playhead  M" onClick={() => addMarker(fid, time)}><MarkerIcon size={16} /></button>
              <button className={`icon-btn${recording ? ' rec' : ''}`} aria-label={recording ? 'Stop recording' : 'Record voice'} aria-pressed={recording}
                title={recording ? 'Stop recording' : 'Record voice from the microphone at the playhead'} onClick={() => onRecord(fid)}>
                {recording ? <MicrophoneOff size={16} /> : <Microphone size={16} />}
              </button>
              <span className="tl-sep" />
              <button className="icon-btn" aria-label="Split at playhead" title="Split at playhead  Ctrl+K" disabled={!canSplit} onClick={() => onSplit(fid)}>
                <Scissors size={16} />
              </button>
              <button className="icon-btn" aria-label="Trim start to playhead" data-trim title="Trim start to playhead" disabled={under.length === 0} onClick={() => trim('start')}>
                <TrimStart size={16} />
              </button>
              <button className="icon-btn" aria-label="Trim end to playhead" data-trim title="Trim end to playhead" disabled={under.length === 0} onClick={() => trim('end')}>
                <TrimEnd size={16} />
              </button>
              <button className="icon-btn" aria-label="Freeze frame" title="Freeze frame: a 3 second still at the playhead" disabled={!canFreeze} onClick={() => onFreeze(fid)}>
                <Snowflake size={16} />
              </button>
              <span className="tl-sep" />
              <button className="icon-btn" aria-label={linked ? 'Unlink video and audio' : 'Link video and audio'}
                title={linked ? 'Unlink video and audio' : 'Link video and audio'} disabled={!linked && !canLink} onClick={toggleLink}>
                {linked ? <LinkSimpleBreak size={16} /> : <LinkSimple size={16} />}
              </button>
              <button className="icon-btn" aria-label="Delete clips" title="Delete clips  Del" disabled={picked.length === 0}
                onClick={() => commit((d) => remove(d, targets.map((c) => c.id)))}>
                <Trash size={16} />
              </button>
              <button className="icon-btn" aria-label="Ripple delete" title="Ripple delete: close the gap  Shift+Del" disabled={picked.length === 0}
                onClick={() => commit((d) => rippleDelete(d, picked.map((c) => c.id)))}>
                <RippleDelete size={16} />
              </button>
              <span className="tl-sep" />
              <button className={`icon-btn${magnetOn ? ' on' : ''}`} aria-label="Main track magnet" aria-pressed={magnetOn}
                title={magnetOn ? 'Main track magnet on: clips close up' : 'Main track magnet off: gaps stay'} onClick={toggleMagnet}>
                <CloseGaps size={16} />
              </button>
              <button className={`icon-btn${snapOn ? ' on' : ''}`} aria-label="Snapping" aria-pressed={snapOn}
                title={snapOn ? 'Snapping on  Shift to skip' : 'Snapping off'} onClick={toggleSnap}>
                <Magnet size={16} />
              </button>
            </div>
            <span className="tl-sep" />
            <span className="tl-zoomgroup">
            <button className="icon-btn" aria-label="Zoom out" title="Zoom out  Ctrl+wheel" onClick={() => zoomTo(zoomBase() / 1.5, zoomAnchor())}><MagnifyingGlassMinus size={16} /></button>
            <input className="tl-zoom" type="range" min={Math.log(MIN_PPS)} max={Math.log(MAX_PPS)} step={0.01} value={logPps}
              aria-label="Timeline zoom" onChange={(e) => zoomTo(Math.exp(Number(e.target.value)), zoomAnchor(), true)} />
            <button className="icon-btn" aria-label="Zoom in" title="Zoom in  Ctrl+wheel" onClick={() => zoomTo(zoomBase() * 1.5, zoomAnchor())}><MagnifyingGlassPlus size={16} /></button>
            </span>
            <button className="icon-btn" aria-label="Fit" title="Fit timeline" onClick={fit}><ArrowsInLineHorizontal size={16} /></button>
          </div>

          <div className="tl-scroll" ref={scroller}
            onMouseDown={(e) => { if (e.button === 1) e.preventDefault() }}
            onPointerDownCapture={(e) => {
              // Middle button drags the view, in time and across tracks
              if (e.button !== 1) return
              e.preventDefault(); e.stopPropagation()
              const el = e.currentTarget
              const sx = e.clientX, sy = e.clientY, l0 = el.scrollLeft, t0 = el.scrollTop
              document.body.style.cursor = 'grabbing'
              const move = (ev: PointerEvent) => { el.scrollLeft = l0 - (ev.clientX - sx); el.scrollTop = t0 - (ev.clientY - sy) }
              const up = () => { document.body.style.removeProperty('cursor'); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
              window.addEventListener('pointermove', move)
              window.addEventListener('pointerup', up)
            }}
            onDragOver={(e) => {
              if (!fid || !isMedia(e)) return
              e.preventDefault(); e.stopPropagation()
              e.dataTransfer.dropEffect = 'copy'
              setDropAt(dropTarget(e))
            }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropAt(null) }}
            onDrop={(e) => {
              if (!fid || !isMedia(e)) return
              e.preventDefault(); e.stopPropagation()
              const at = dropTarget(e)
              setDropAt(null)
              const id = e.dataTransfer.getData('application/x-amphibrach-file')
              onDropMedia(fid, id ? { fileIds: [id] } : { files: Array.from(e.dataTransfer.files) }, at.t, at.row)
            }}
            onScroll={(e) => { setScrollX(e.currentTarget.scrollLeft); setTransMenu(null); setHoverT(null) }}
            onPointerMove={(e) => {
              // While a button is held the playhead or a clip is being dragged: the hover line would stay behind
              if (e.buttons) { if (hoverT !== null) setHoverT(null); return }
              const el = scroller.current!
              // Past the end of the video too: the line follows the pointer over the whole timeline
              const t = Math.max(0, timeAt(e.clientX))
              setHoverT(e.clientX - el.getBoundingClientRect().left < HEAD_W ? null : t)
            }}
            onPointerLeave={() => setHoverT(null)}>
            <div className="tl-content" style={{ width: HEAD_W + contentW }}>
              <div className="tl-ruler" onPointerDown={startScrub}>
                <div className="tl-corner" />
                {ticks.map(({ t, major: m }) => (
                  <span key={t.toFixed(3)} className={m ? 'tl-tick major' : 'tl-tick'} style={{ left: x(t) }}>{m ? tickLabel(t, major) : null}</span>
                ))}
                {hoverT !== null && !dragInfo && <span className="tl-hover-label" style={{ left: x(hoverT) }}>{timecode(hoverT)}</span>}
                {markers.map((m) => (
                  <span key={m.id} className={`tl-marker${selMarker === m.id ? ' on' : ''}`} style={{ left: x(m.t) }} title={m.label ? `${m.label}  ${timecode(m.t)}` : `Marker  ${timecode(m.t)}`}
                    onPointerDown={(e) => dragMarker(e, m)}
                    onDoubleClick={(e) => { e.stopPropagation(); setRenMarker(m.id) }}
                    onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setMarkers((list) => list.filter((q) => q.id !== m.id)) }}>
                    {renMarker === m.id
                      ? <input className="tl-marker-name" autoFocus defaultValue={m.label} placeholder="Name"
                          onPointerDown={(e) => e.stopPropagation()}
                          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); if (e.key === 'Escape') setRenMarker(null); else e.currentTarget.blur() } }}
                          onBlur={(e) => { const label = e.currentTarget.value.trim(); setRenMarker(null); if (label !== m.label) setMarkers((list) => list.map((q) => (q.id === m.id ? { ...q, label } : q))) }} />
                      : m.label && <span className="tl-marker-label">{m.label}</span>}
                  </span>
                ))}
                <div className="tl-playhead-head" style={{ left: x(time) }} title="Drag to move the playhead" />
              </div>

              <div className="tl-tracks">
                {clips.length === 0 && <div className="tl-empty meta">Drag video, sound or pictures from Files onto this frame</div>}
                {clips.length > 0 && rows.map((r) => {
                  const list = trackClips(r)
                  const Icon = kindIcon[r.kind]
                  const visual = r.kind !== 'audio'
                  const allHidden = list.length > 0 && list.every((c) => !c.visible)
                  const sound = list.filter((c) => isTimed(c) && !c.freeze && !(c.type === 'video' && c.linkId))
                  const allMuted = sound.length > 0 && sound.every((c) => c.muted)
                  const main = r.kind === 'video' && r.track === 0
                  return (
                    <div key={rowKey(r)} className={`tl-track ${r.kind}${main ? ' main' : ''}${held?.fresh && rowKey(held.fresh) === rowKey(r) ? ` fresh${list.length ? '' : ' empty'}` : ''}${dropAt?.row && rowKey(dropAt.row) === rowKey(r) ? ' drop' : ''}`} data-kind={r.kind} data-track={r.track}>
                      <div className="tl-track-head">
                        <Icon size={14} />
                        <span className="tl-track-name">{rowLabel(r)}</span>
                        {visual && list.length > 0 && (
                          <button className={`row-btn${allHidden ? ' on' : ''}`} aria-label={allHidden ? 'Show track' : 'Hide track'}
                            onClick={() => commit((d) => patch(d, list.map((c) => c.id), { visible: allHidden }))}>
                            {allHidden ? <EyeSlash size={12} /> : <Eye size={12} />}
                          </button>
                        )}
                        {sound.length > 0 && (
                          <button className={`row-btn${allMuted ? ' on' : ''}`} aria-label={allMuted ? 'Unmute track' : 'Mute track'}
                            onClick={() => commit((d) => patch(d, sound.map((c) => c.id), { muted: !allMuted }))}>
                            {allMuted ? <SpeakerSlash size={12} /> : <SpeakerHigh size={12} />}
                          </button>
                        )}
                      </div>
                      <div className="tl-lane" onPointerDown={startScrub}>
                        {list.map((c) => {
                          const on = sel.has(c.id)
                          const file = files.find((f) => f.id === c.fileId)
                          const w = Math.max(4, nodeDuration(c) * pps)
                          const video = c.type === 'video'
                          const overlay = r.kind === 'overlay'
                          // A video whose sound has its own clip shows only pictures
                          const showWave = video && !c.freeze && !c.linkId && file?.hasAudio !== false
                          const keys = keyTimes(c)
                          const Glyph = c.compound ? CompoundIcon : c.isMask ? MaskIcon : c.type === 'text' ? TextAa : c.type === 'image' ? ImageSquare : OverlayIcon
                          // Each kind of object has its own color
                          const tint = c.compound ? 'compound' : c.isMask ? 'mask' : c.caption ? 'caption' : c.type === 'rect' || c.type === 'ellipse' || c.type === 'path' ? 'shape' : c.type
                          return (
                            <div key={c.id} data-clip={c.id} className={`tl-clip ${r.kind} t-${tint}${wholeIds.has(c.id) ? ' whole' : ''}${showWave ? ' with-wave' : ''}${on ? ' on' : ''}${c.muted ? ' muted' : ''}${c.visible ? '' : ' hidden'}${c.freeze ? ' still' : ''}${c.caption ? ' caption' : ''}`}
                              style={{ left: c.start * pps, width: w }}
                              onPointerDown={(e) => dragClip(e, c, 'move')}
                              onDoubleClick={c.type === 'text' ? (e) => { e.stopPropagation(); onEditText(c.id) } : c.compound ? (e) => { e.stopPropagation(); setOpenC(c.id) } : undefined}
                              onContextMenu={(e) => { e.stopPropagation(); onContextMenu(e, c.id) }}>
                              {video && <Filmstrip file={file} clip={c.freeze ? { ...c, speed: 0, speedCurve: null } : c} pps={pps} width={w} />}
                              {(r.kind === 'audio' || showWave) && <Wave file={file} clip={c} pps={pps} width={w} height={video ? 14 : 28} />}
                              <span className="tl-clip-label">
                                {(overlay || c.compound) && <Glyph size={12} />}
                                {c.freeze && <Snowflake size={12} />}
                                <span className="tl-clip-name">{c.type === 'text' ? c.text.replace(/\s+/g, ' ') : c.name}</span>
                                {!overlay && <span className="tl-clip-meta">{timecode(nodeDuration(c))}{c.freeze ? '' : c.speedCurve?.length ? ' · curve' : c.speed !== 1 ? ` · ${c.speed}×` : ''}</span>}
                              </span>
                              {c.animIn.kind !== 'none' && <span className="tl-anim in" style={{ width: Math.min(w, c.animIn.dur * pps) }} />}
                              {c.animOut.kind !== 'none' && <span className="tl-anim out" style={{ width: Math.min(w, c.animOut.dur * pps) }} />}
                              {c.transIn && <span className="tl-trans" style={{ width: Math.min(w, c.transIn.dur * pps) }} />}
                              {c.fadeIn > 0 && <FadeRamp side="in" width={Math.min(w, c.fadeIn * pps)} />}
                              {c.fadeOut > 0 && <FadeRamp side="out" width={Math.min(w, c.fadeOut * pps)} />}
                              {(c.beats?.length ?? 0) > 0 && beatTimes(c).map((b) => <span key={`b${b}`} className="tl-beat" style={{ left: (b - c.start) * pps }} />)}
                              {keys.filter((k) => k >= -0.001 && k <= nodeDuration(c) + 0.001).map((k) => {
                                const picked = selKey?.id === c.id && Math.abs(selKey.t - k) < 0.005
                                return (
                                  <span key={k} className={`tl-key${picked ? ' on' : ''}${easeOfKeysAt(c, k) === 'hold' ? ' hold' : ''}`} style={{ left: k * pps }}
                                    onPointerDown={(e) => dragKey(e, c, k)}
                                    onDoubleClick={(e) => { e.stopPropagation(); openCurve(e, c, k) }}
                                    onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); openCurve(e, c, k) }} />
                                )
                              })}
                              {w > 40 && !overlay && <>
                                <span className="tl-fade-knob" style={{ left: Math.min(w - 6, c.fadeIn * pps) }} onPointerDown={(e) => dragFade(e, c, 'fadeIn')} />
                                <span className="tl-fade-knob" style={{ left: Math.max(6, w - c.fadeOut * pps) }} onPointerDown={(e) => dragFade(e, c, 'fadeOut')} />
                              </>}
                              <span className="tl-edge in" onPointerDown={(e) => dragClip(e, c, 'in')} />
                              <span className="tl-edge out" onPointerDown={(e) => dragClip(e, c, 'out')} />
                            </div>
                          )
                        })}
                        {held?.slot && rowKey(held.slot) === rowKey(r) && (
                          <div className={`tl-slot${held.slot.valid ? '' : ' blocked'}`} style={{ left: held.slot.start * pps, width: Math.max(4, held.slot.len * pps) }} />
                        )}
                        {/* Where two clips meet: the transition button */}
                        {r.kind !== 'audio' && list.map((c) => {
                          const prev = list.find((q) => q.id !== c.id && q.start < c.start && Math.abs(clipEnd(q) - (c.start + (c.transIn?.dur ?? 0))) < 0.05)
                          if (!prev) return null
                          const at = (c.start + (c.transIn ? c.transIn.dur / 2 : 0)) * pps
                          return (
                            <button key={`j${c.id}`} className={`tl-junction${c.transIn ? ' set' : ''}${transMenu?.id === c.id ? ' open' : ''}`} style={{ left: at }}
                              aria-label={c.transIn ? 'Change transition' : 'Add transition'}
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); setTransMenu(transMenu?.id === c.id ? null : { id: c.id, x: b.left + b.width / 2, y: b.top }) }} />
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
              </div>

              {hoverT !== null && !dragInfo && <div className="tl-hover" style={{ left: x(hoverT) }} />}
              {markers.map((m) => <div key={m.id} className="tl-marker-line" style={{ left: x(m.t) }} />)}
              {snapT !== null && <div className="tl-snap" style={{ left: x(snapT) }} />}
              {dropAt && <div className="tl-snap" style={{ left: x(dropAt.t) }} />}
              {dragInfo && <div className="tl-drag-info" style={{ left: x(dragInfo.t) }}>{dragInfo.text}</div>}
              {fid && !opened && dur > 0 && (
                <>
                  <div className="tl-past" style={{ left: x(dur) }} />
                  <div className={`tl-end${frame?.length ? ' fixed' : ''}`} style={{ left: x(dur) }} onPointerDown={dragEnd}
                    onDoubleClick={() => fid && commit((d) => patch(d, [fid], { length: 0 }))}
                    title={frame?.length ? 'End of the video. Drag to change it; double-click to end with the last clip again' : 'End of the video: it follows the last clip. Drag to set a length'} />
                </>
              )}
              <div className="tl-playhead" style={{ left: x(time) }} />
              {/* A wider grip than the line, so the playhead can be taken anywhere along it */}
              <div className="tl-playhead-grab" style={{ left: x(time) }} onPointerDown={(e) => {
                // A clip edge or fade handle under the playhead wins: trimming at the playhead must still work
                const under = document.elementsFromPoint(e.clientX, e.clientY).find((el) => el.classList.contains('tl-edge') || el.classList.contains('tl-fade-knob'))
                if (under) { e.stopPropagation(); under.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY, button: e.button, buttons: e.buttons, pointerId: e.pointerId, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey })); return }
                startScrub(e)
              }} />
            </div>
          </div>
        </>
      )}
      {curve && doc.nodes[curve.id] && (() => {
        const c = doc.nodes[curve.id]
        const t = selKey?.id === curve.id ? selKey.t : curve.t
        const later = keyTimes(c).some((k) => k > t + 0.005)
        return createPortal(
          <div className="menu menu-pop curve-pop" style={{
            // Beside the key, never over it: up and to its right, or to its left near the window's edge
            ...(curve.x + 280 < window.innerWidth ? { left: curve.x + 14 } : { right: window.innerWidth - curve.x + 14 }),
            // Above the clip row, so the key and the clip stay in sight
            bottom: window.innerHeight - curve.y + 14, maxHeight: Math.max(160, curve.y - 22), overflowY: 'auto'
          }}
            onPointerDown={(e) => e.stopPropagation()}>
            <CurveEditor ease={easeOfKeysAt(c, t)} hasNext={later}
              onChange={(ease, gesture) => commit((d) => patch(d, [c.id], (n) => setEaseAt(n, t, ease)), gesture ? { merge: gesture, live: true } : undefined)} />
          </div>, document.body)
      })()}
      {transMenu && transClip && createPortal(
        <div className="menu menu-pop trans-menu" style={{ left: transMenu.x - 110, top: transMenu.y - 8, transform: 'translateY(-100%)' }}
          onPointerDown={(e) => e.stopPropagation()}>
          <div className="menu-label">Transition</div>
          {TRANSITIONS.map((t) => (
            <button key={t.value} className="menu-item" onClick={() => { setTransition(transClip.id, t.value); setTransMenu(null) }}>
              <span className="check">{transClip.transIn?.kind === t.value ? '✓' : ''}</span>{t.label}
            </button>
          ))}
          {transClip.transIn && <>
            <div className="menu-sep" />
            <div className="trans-len">
              {[0.3, 0.5, 1, 1.5].map((v) => (
                <button key={v} className={`chip${Math.abs((transClip.transIn?.dur ?? 0) - v) < 0.01 ? ' on' : ''}`}
                  onClick={() => commit((d) => patch(d, [transClip.id], (n) => ({ transIn: n.transIn && { ...n.transIn, dur: v } })))}>{v} s</button>
              ))}
            </div>
            <button className="menu-item" onClick={() => { setTransition(transClip.id, null); setTransMenu(null) }}><span className="check" />Remove</button>
          </>}
        </div>, document.body)}
    </div>
  )
}

/** The darkened corner of a clip while it fades in or out */
function FadeRamp({ side, width }: { side: 'in' | 'out'; width: number }) {
  return (
    <svg className={`tl-fade ${side}`} width={width} height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
      <polygon points={side === 'in' ? '0,0 100,0 0,100' : '0,0 100,0 100,100'} />
      <line x1={side === 'in' ? 0 : 0} y1={side === 'in' ? 100 : 0} x2={side === 'in' ? 100 : 100} y2={side === 'in' ? 0 : 100} vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

export const FRAME_STEP = 1 / FPS
