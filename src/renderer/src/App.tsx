import { CaretDown, Check, CommentTool, CursorTool, DeviceMobile, EllipseTool, FrameTool, HandTool, VideoTool, PenTool, Rectangle, ShapeTool, TextTool } from './icons'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  align, cloneTree, detach, duplicate, insert, moveLayer, resetOverrides, patch, remove, reorder, rippleDelete, select, siblingsOf, type AlignMode, type Order
} from './actions'
import { Canvas, type Playback, type ShapeKind, type Tool, type View } from './Canvas'
import { exportLayers, renderCover, type ExportFormat } from './export'
import { useHistory, type CommitOptions } from './history'
import { LeftBar } from './LeftBar'
import { autoLayoutFor, derive } from './design'
import { BOOL_LABEL, flattenPoints, isShape } from './shapes'
import { clipLoudness, detectBeats, duckKeys, voiceClips, voiceSpans } from './audio'
import { loadPeaks } from './thumbs'
import { fileFromPath, importFiles, lastPath, loadProject, mediaApi, needsProxy, parseProject, projectApi, rememberPath, saveProject, serialize, testMode } from './media'
import {
  absPos, absRect, ancestors, clipEnd, clipsEnd, emptyDoc, uid, frameAt, frameDuration, isClip, isTimed, isVisual, makeNode, measureText, nextName, releaseMasks, remeasureTexts, makeMask,
  nodeDuration, timedChildren, topmost, trackKind, unionRect, type Doc, type MediaFile, type Rect, type SceneNode, type TransKind,
  srcAt, trimTo
} from './model'
import { parseCaptions } from './captions'
import { duplicateClips, freeTrack, magnet, tracksFromOrder, makeCompound, normalize, openGap, syncCompounds, ungroupCompound, type Row } from './tracks'
import { RightBar, type ZoomCmd } from './RightBar'
import { useStableHandlers } from './stable'
import { FRAME_STEP, Timeline } from './Timeline'
import { TooltipLayer } from './Tooltip'
import { VersionsDialog } from './VersionsDialog'
import { Home, type NewProjectPreset } from './Home'
import { Welcome, welcomeHidden } from './Welcome'
import { FlickerPanel, flickerLogOn, setFlickerLogOn } from './FlickerLog'
import { renderSound, SOUNDS, STICKERS, TEXT_PRESETS } from './library'
import type { LibKind } from './LeftBar'
import { createSmoothView } from './smoothView'
import { ExportDialog } from './ExportDialog'
import { exportVideo, revealFile, type ExportProgress, type VideoSettings } from './exportVideo'


interface MenuItem { label: string; kbd?: string; disabled?: boolean; run: () => void }
interface MenuState { x: number; y: number; items: (MenuItem | 'sep')[] }
type Pt = { x: number; y: number }

const canvasEl = (): HTMLElement | null => document.querySelector<HTMLElement>('.canvas')
const baseName = (name: string): string => name.replace(/\.[^.]+$/, '')
const isTyping = (t: EventTarget | null): boolean => {
  const el = t as HTMLElement | null
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
}

export function App() {
  const [boot] = useState(loadProject)
  const { state: doc, commit: rawCommit, undo, redo, reset, canUndo, canRedo } = useHistory<Doc>(boot.doc)
  /** Every edit keeps the timelines in order; steps of a drag skip that until the drag ends */
  const commit = useCallback((fn: (d: Doc) => Doc, opts?: CommitOptions) =>
    rawCommit((d) => {
      const out = fn(d)
      if (out === d) return out
      // Constraints, auto layout, styles and instances follow every edit, live drags included
      // A compound clip that moves takes its clips along, before and after the tracks are tidied
      const derived = syncCompounds(d, derive(d, out))
      return opts?.live ? derived : syncCompounds(derived, normalize(derived))
    }, opts), [rawCommit])
  const [files, setFiles] = useState<MediaFile[]>(boot.files)
  const [view, setView] = useState<View>({ x: 0, y: 0, zoom: 0.25 })
  const viewRef = useRef(view)
  viewRef.current = view
  /** Zoom and fit glide instead of jumping */
  const [smooth] = useState(() => createSmoothView(() => viewRef.current, (v) => { viewRef.current = v; setView(v) }))
  const [tool, setTool] = useState<Tool>('select')
  const [shapeKind, setShapeKind] = useState<ShapeKind>('rect')
  /** Which toolbar group's menu is open */
  const [toolMenu, setToolMenu] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [cropId, setCropId] = useState<string | null>(null)
  /** The layer being renamed, and where its name field is: one field at a time, or the two take focus from each other */
  const [rename, setRename] = useState<{ id: string; on: 'canvas' | 'layers' } | null>(null)
  /** F2 and the menu rename a video on the canvas, where its name is shown; other layers in the layers panel */
  const setRenamingId = (id: string | null, on?: 'canvas' | 'layers') => setRename(id ? { id, on: on ?? (docRef.current.nodes[id] && !docRef.current.nodes[id].parentId && docRef.current.nodes[id].type === 'frame' ? 'canvas' : 'layers') } : null)
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [playback, setPlayback] = useState<Playback>({ times: {}, playing: null })
  /** The project file on disk; edits are written to it a moment after they stop */
  const [projectPath, setProjectPath] = useState<string | null>(lastPath)
  const [saveError, setSaveError] = useState<string | null>(null)
  /** A long media job (reverse, stabilize) and how far along it is */
  const [busy, setBusy] = useState<{ label: string; p: number } | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const clipboard = useRef<{ doc: Doc; ids: string[] } | null>(null)
  const docRef = useRef(doc)
  docRef.current = doc

  const sel = doc.selection.filter((id) => doc.nodes[id])
  const run = (fn: (d: Doc) => Doc, opts?: CommitOptions) => commit(fn, opts)
  const setSel = (ids: string[]) => commit((d) => select(d, ids), { record: false })

  const notify = useCallback((text: string) => {
    setToast(text)
    window.setTimeout(() => setToast((t) => (t === text ? null : t)), 2800)
  }, [])

  // Text boxes are measured with the real font: once a font finishes loading they are measured again
  useEffect(() => {
    const again = () => commit((d) => remeasureTexts(d), { record: false })
    document.fonts.addEventListener('loadingdone', again)
    void document.fonts.ready.then(again)
    return () => document.fonts.removeEventListener('loadingdone', again)
  }, [commit])

  const filesRef = useRef(files)
  filesRef.current = files

  // ---- Autosaved versions: a copy on disk every minute the project changed, to go back to from the project menu ----
  const [versionsOpen, setVersionsOpen] = useState(false)
  /** The flicker logger stays on across restarts until it is closed */
  const [flickerOn, setFlickerOn] = useState(flickerLogOn)
  const toggleFlicker = (on: boolean) => { setFlickerLogOn(on); setFlickerOn(on) }
  const lastSnap = useRef('')
  useEffect(() => {
    const snap = () => {
      const api = projectApi()
      const d = docRef.current
      if (!api?.autosave || d.root.length === 0) return
      const data = serialize(d, filesRef.current)
      if (data === lastSnap.current) return
      lastSnap.current = data
      void api.autosave({ name: d.name, data })
    }
    const t = window.setInterval(snap, 60_000)
    // Leaving or reloading the page writes the backup at once instead of waiting for the pause
    const flush = () => { saveProject(docRef.current, filesRef.current); snap() }
    window.addEventListener('pagehide', flush)
    return () => { window.clearInterval(t); window.removeEventListener('pagehide', flush) }
  }, [])
  useEffect(() => projectApi()?.onRecovered?.(() => notify('The app restarted after a crash. Your project was restored')), [notify])

  // ---- Saving: a backup in the app, and the project file when there is one; nothing on screen changes while it runs ----
  const writeProject = async (path: string | null, saveAs: boolean): Promise<boolean> => {
    const api = projectApi()
    if (!api) { saveProject(docRef.current, filesRef.current); return true }
    const r = await api.save({ path, name: docRef.current.name, data: serialize(docRef.current, filesRef.current), saveAs })
    if (r.ok) { setProjectPath(r.path); rememberPath(r.path); setSaveError(null); return true }
    if (!r.canceled) setSaveError(r.error ?? 'Could not save')
    return false
  }
  useEffect(() => {
    const t = window.setTimeout(() => {
      saveProject(docRef.current, filesRef.current)
      if (projectPath) void writeProject(projectPath, false)
    }, 800)
    return () => window.clearTimeout(t)
  }, [doc.nodes, doc.root, doc.comments, doc.name, doc.pageBg, files, projectPath]) // eslint-disable-line react-hooks/exhaustive-deps
  const loadDoc = (next: Doc, nextFiles: MediaFile[], path: string | null) => {
    reset(next)
    setFiles(nextFiles)
    void makeProxies(nextFiles)
    setProjectPath(path)
    rememberPath(path)
    setSaveError(null)
    setPlayback({ times: {}, playing: null })
    requestAnimationFrame(() => fitAll(next))
  }
  // ---- Home and the project library: every project is a file in the library folder, found again on the home screen ----
  const [home, setHome] = useState(() => !testMode() && !!projectApi()?.library)
  const [homeVersion, setHomeVersion] = useState(0)
  /** Thanks and a note about the test, on launch */
  const [welcome, setWelcome] = useState(() => !testMode() && !!projectApi()?.library && (import.meta.env.DEV || !welcomeHidden()))
  /** The open project goes to its file first, so leaving it never loses an edit; one that has no file yet gets one in the library */
  const leaveProject = async (): Promise<void> => {
    const d = docRef.current
    if (projectPath) {
      await writeProject(projectPath, false)
      // The card shows the first frame as it is now
      const cover = await renderCover(d, filesRef.current)
      if (cover) await projectApi()?.library?.cover(projectPath, cover)
      return
    }
    if (d.root.length === 0) return
    const r = await projectApi()?.library?.create({ name: d.name, data: serialize(d, filesRef.current) })
    if (r?.ok) { setProjectPath(r.path); rememberPath(r.path) }
  }
  /** The editor draws the new project behind the home screen first, so the screen leaves over a finished picture */
  const editorReady = () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => window.setTimeout(done, 220))))
  const createProject = async (preset: NewProjectPreset | null) => {
    const lib = projectApi()?.library
    if (!lib) return
    await leaveProject()
    let d = emptyDoc()
    if (preset) {
      const frame = makeNode('frame', { name: 'Frame 1', x: 0, y: 0, w: preset.w, h: preset.h })
      d = select(insert(d, frame, null), [frame.id])
    }
    // "Untitled 1", "Untitled 2": the first number no project of the library uses
    const taken = new Set(((await lib.list()) as { ok: boolean; items?: { name: string }[] }).items?.map((i) => i.name))
    let n = 1
    while (taken.has(`Untitled ${n}`)) n++
    d = { ...d, name: `Untitled ${n}` }
    const r = await lib.create({ name: d.name, data: serialize(d, []) })
    if (!r.ok) { notify(r.error ?? 'Could not create the project'); return }
    loadDoc(d, [], r.path)
    await editorReady()
    setHome(false)
  }
  const openFromLibrary = async (path: string) => {
    if (path === projectPath) { setHome(false); return }
    const api = projectApi()
    if (!api) return
    await leaveProject()
    const r = await api.read(path)
    const got = r.ok ? parseProject(r.data) : null
    if (!got) { notify(r.ok ? 'This file is not an amphibrach project' : r.error ?? 'Could not open the project'); return }
    loadDoc(got.doc, got.files, path)
    await editorReady()
    setHome(false)
  }
  const libRename = async (path: string, name: string) => {
    await projectApi()?.library?.rename(path, name)
    if (path === projectPath) commit((d) => ({ ...d, name }))
  }
  const libDuplicate = async (path: string) => {
    if (path === projectPath) await writeProject(path, false)
    const r = await projectApi()?.library?.duplicate(path)
    if (r && !r.ok) notify(r.error ?? 'Could not duplicate the project')
  }
  const libRemove = async (path: string) => {
    const r = await projectApi()?.library?.remove(path)
    if (r && !r.ok) { notify(r.error ?? 'Could not remove the project'); return }
    // The open project is gone from disk: the editor starts over instead of writing it back
    if (path === projectPath) loadDoc(emptyDoc(), [], null)
  }
  // A project from before the library, that only lived in the app, moves into the library once
  useEffect(() => { if (!testMode() && projectApi()?.library) void leaveProject().then(() => setHomeVersion((v) => v + 1)) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const showHome = () => { void leaveProject().then(() => { setHomeVersion((v) => v + 1); setHome(true) }) }
  const newProject = showHome
  const openProject = async (): Promise<boolean> => {
    const api = projectApi()
    if (!api) return false
    const r = await api.open()
    if (!r.ok) { if (!r.canceled) notify(r.error ?? 'Could not open the project'); return false }
    const got = parseProject(r.data)
    if (!got) { notify('This file is not an amphibrach project'); return false }
    // The project that was open is written to its own file first, so nothing is lost
    await leaveProject()
    loadDoc(got.doc, got.files, r.path)
    return true
  }

  // ---- View ----
  const center = (): Pt => {
    const el = canvasEl()
    if (!el) return { x: 0, y: 0 }
    return { x: (el.clientWidth / 2 - view.x) / view.zoom, y: (el.clientHeight / 2 - view.y) / view.zoom }
  }

  const zoomTo = (zoom: number) => {
    const el = canvasEl()
    if (!el) return
    smooth.zoomTo(zoom, el.clientWidth / 2, el.clientHeight / 2)
  }

  const fitRect = (r: Rect | null, maxZoom = 1, instant = false) => {
    const el = canvasEl()
    if (!el || !r) return
    // Room for frame names above and timelines below
    const box = { x: r.x, y: r.y - 24 / view.zoom, w: r.w, h: r.h + 24 / view.zoom }
    const pad = 64
    const zoom = Math.min(maxZoom, (el.clientWidth - pad * 2) / Math.max(1, box.w), (el.clientHeight - pad * 2 - 100) / Math.max(1, box.h))
    const next = { zoom, x: (el.clientWidth - box.w * zoom) / 2 - box.x * zoom, y: (el.clientHeight - 100 - box.h * zoom) / 2 - box.y * zoom }
    if (instant) { smooth.stop(); setView(next) } else smooth.to(next, el.clientWidth / 2, el.clientHeight / 2)
  }
  const fitAll = (d: Doc = doc, instant = false) => fitRect(unionRect(d.root.filter((id) => d.nodes[id] && isVisual(d.nodes[id])).map((id) => absRect(d, id))), 1, instant)
  const fitSelection = () => fitRect(unionRect(topmost(doc, sel).map((id) => absRect(doc, id))), 4)

  useLayoutEffect(() => {
    if (doc.root.length) fitAll(doc, true)
    else {
      const el = canvasEl()
      // An empty project opens with the origin where a first 16:9 frame fits nicely
      if (el) setView({ zoom: 0.25, x: el.clientWidth / 2 - 240, y: el.clientHeight / 2 - 160 })
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const onZoom = (cmd: ZoomCmd) => {
    if (cmd === 'in') zoomTo(view.zoom * 1.25)
    else if (cmd === 'out') zoomTo(view.zoom / 1.25)
    else if (cmd === 'fit') fitAll()
    else if (cmd === 'selection') fitSelection()
    else zoomTo(cmd)
  }

  // ---- Playback: frames play their media from 0 to the longest clip ----
  useEffect(() => {
    if (!playback.playing) return
    let raf = 0
    // The first frame only sets the start: a frame's timestamp can be earlier than now, and a step back
    // would put the playhead before 0 for one frame, hiding every clip that starts there (a blink on Play)
    let last = -1
    const tick = (now: number) => {
      const dt = last < 0 ? 0 : Math.max(0, (now - last) / 1000)
      last = now
      setPlayback((p) => {
        if (!p.playing) return p
        const dur = frameDuration(docRef.current, p.playing)
        const t = (p.times[p.playing] ?? 0) + dt
        if (t >= dur) return { times: { ...p.times, [p.playing]: dur }, playing: null }
        return { ...p, times: { ...p.times, [p.playing]: t } }
      })
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playback.playing])

  const togglePlay = (frameId: string) => setPlayback((p) => {
    if (p.playing === frameId) return { ...p, playing: null }
    const dur = frameDuration(docRef.current, frameId)
    const t = p.times[frameId] ?? 0
    return { times: { ...p.times, [frameId]: t >= dur - 0.05 ? 0 : t }, playing: frameId }
  })
  const togglePlayRef = useRef(togglePlay)
  togglePlayRef.current = togglePlay
  const seek = (frameId: string, time: number) => setPlayback((p) => ({ ...p, times: { ...p.times, [frameId]: time } }))

  // ---- Timeline dock: shows the top-level frame of the selection ----
  const activeFrame = (() => {
    const first = sel[0]
    if (!first) return null
    const top = ancestors(doc, first)[0] ?? first
    return doc.nodes[top]?.type === 'frame' ? top : null
  })()
  // The dock stays open: with nothing selected it keeps the frame it showed last
  const lastDock = useRef<string | null>(null)
  const dockFrame = (() => {
    if (activeFrame) return activeFrame
    const last = lastDock.current
    if (last && doc.nodes[last]?.type === 'frame' && !doc.nodes[last].parentId) return last
    const frames = doc.root.filter((id) => doc.nodes[id]?.type === 'frame')
    return frames.find((id) => timedChildren(doc, id).length > 0) ?? frames[0] ?? null
  })()
  lastDock.current = dockFrame
  const activeRef = useRef(dockFrame)
  activeRef.current = dockFrame

  /** Cuts clips in two at frame time `t`; linked halves stay linked. Returns the right halves */
  const splitClips = (d: Doc, picked: string[], t: number): { doc: Doc; created: string[] } => {
    // A video and its linked sound are cut together, even when only one of them is selected
    const links = new Set(picked.map((id) => d.nodes[id]?.linkId).filter(Boolean))
    const ids = [...new Set([...picked, ...Object.keys(d.nodes).filter((id) => links.has(d.nodes[id].linkId))])]
    let out = d
    const created: string[] = []
    const relink = new Map<string, string>()
    for (const id of ids) {
      const n = out.nodes[id]
      if (!n || !isClip(n) || t <= n.start + 0.05 || t >= clipEnd(n) - 0.05) continue
      const at = t - n.start
      const media = isTimed(n) && !n.freeze
      const cut = n.inPoint + srcAt(n, at)
      const { root, all } = cloneTree(out, id)
      // The fade in and in-animation stay with the left half, the fade out and out-animation go to the right one
      out = patch(out, [id], { ...(media ? trimTo(n, n.inPoint, cut) : { dur: at }), fadeIn: Math.min(n.fadeIn, at), fadeOut: 0, animOut: { ...n.animOut, kind: 'none' } })
      const index = siblingsOf(out, id).indexOf(id) + 1
      if (n.linkId && !relink.has(n.linkId)) relink.set(n.linkId, uid())
      // Keyframes keep their moments on the timeline
      const keys = Object.fromEntries(Object.entries(n.keys ?? {}).map(([k, list]) => [k, (list ?? []).map((key) => ({ ...key, t: Math.round((key.t - at) * 1000) / 1000 }))]))
      out = insert(out, {
        ...root, ...(media ? trimTo(n, cut, n.outPoint) : { dur: clipEnd(n) - t }), start: t, name: n.name, fadeIn: 0, transIn: null, keys,
        animIn: { ...n.animIn, kind: 'none' }, fadeOut: Math.min(n.fadeOut, clipEnd(n) - t), linkId: n.linkId ? relink.get(n.linkId)! : null
      }, n.parentId, index, all)
      created.push(root.id)
    }
    return { doc: out, created }
  }

  /** Cuts the selected clips of a frame in two at the playhead */
  const splitAt = (frameId: string) => {
    const t = playback.times[frameId] ?? 0
    run((d) => {
      const ids = d.selection.filter((id) => d.nodes[id] && ancestors(d, id)[0] === frameId)
      const { doc: out, created } = splitClips(d, ids, t)
      return created.length ? select(out, created) : d
    })
  }

  /** A 3 second still of the video at the playhead, with the rest of the clip after it */
  const freezeAt = (frameId: string) => {
    const t = playback.times[frameId] ?? 0
    const LEN = 3
    run((d) => {
      const under = timedChildren(d, frameId).filter((c) => c.type === 'video' && !c.freeze && t >= c.start && t < clipEnd(c) - 0.01)
      const v = under.find((c) => d.selection.includes(c.id)) ?? under.find((c) => c.track === 0) ?? under[0]
      if (!v) return d
      const partners = v.linkId ? timedChildren(d, frameId).filter((c) => c.linkId === v.linkId).map((c) => c.id) : [v.id]
      let { doc: out } = splitClips(d, partners, t)
      // Everything after it on its track moves along, with linked sound
      const later = timedChildren(out, frameId).filter((c) => trackKind(c) === 'video' && c.track === v.track && c.start >= t - 0.001)
      const links = new Set(later.map((c) => c.linkId).filter(Boolean))
      const move = timedChildren(out, frameId).filter((c) => later.includes(c) || (c.linkId && links.has(c.linkId) && c.start >= t - 0.001))
      out = patch(out, move.map((c) => c.id), (c) => ({ start: Math.round((c.start + LEN) * 1000) / 1000 }))
      const still = makeNode('video', {
        ...out.nodes[v.id], id: uid(), children: [], name: `${v.name} still`, freeze: true, dur: LEN, start: t, inPoint: v.inPoint + srcAt(v, Math.min(t, clipEnd(v)) - v.start), speedCurve: null,
        linkId: null, muted: true, fadeIn: 0, fadeOut: 0, transIn: null, keys: {}, animIn: { kind: 'none', dur: 0.5 }, animOut: { kind: 'none', dur: 0.5 }
      })
      const index = siblingsOf(out, v.id).indexOf(v.id) + 1
      out = insert(out, still, v.parentId, index)
      return select(out, [still.id])
    })
  }

  /** Text, images and shapes placed in a video frame become clips at the playhead on a free overlay track */
  const overlayAt = (d: Doc, frameId: string, len: number): Partial<SceneNode> => {
    const t = playback.times[frameId] ?? 0
    const clips = timedChildren(d, frameId)
    return { start: Math.round(t * 1000) / 1000, dur: len, track: freeTrack(clips, 'overlay', t, t + len, 0) }
  }

  const addTextClip = (frameId: string) => {
    const fr = doc.nodes[frameId]
    if (!fr) return
    run((d) => {
      const fontSize = Math.round(fr.h * 0.08)
      const base = makeNode('text', { name: 'Text', text: 'Text', fontSize, fontWeight: 700, align: 'center', fill: { color: 'FFFFFF', opacity: 100, visible: true }, ...overlayAt(d, frameId, 3) })
      const m = measureText(base)
      const node = { ...base, ...m, x: Math.round((fr.w - m.w) / 2), y: Math.round((fr.h - m.h) / 2) }
      return select(insert(d, node, frameId), [node.id])
    })
  }

  /** Library items go into the open video at the playhead; a transition goes onto the selected clips */
  const addFromLibrary = async (kind: LibKind, id: string) => {
    const frameId = activeRef.current
    if (kind === 'transition') {
      const d = docRef.current
      const ids = d.selection.filter((s) => d.nodes[s] && isClip(d.nodes[s]) && d.nodes[s].type !== 'audio')
      if (!ids.length) { notify('Select the clip that should come in with this transition'); return }
      run((x) => patch(x, ids, { transIn: { kind: id as TransKind, dur: 0.5 } }))
      notify('Transition added: it plays where the clip meets the one before it')
      return
    }
    if (!frameId || !docRef.current.nodes[frameId]) { notify('Add a video first: library items go into it'); return }
    const fr = docRef.current.nodes[frameId]
    if (kind === 'text') {
      const pr = TEXT_PRESETS.find((p) => p.id === id)!
      run((d) => {
        const base = makeNode('text', { name: pr.label, ...pr.make(fr.w, fr.h), ...overlayAt(d, frameId, 3) })
        const m = measureText(base)
        const node = { ...base, ...m, x: Math.round(fr.w * pr.at[0] - m.w / 2), y: Math.round(fr.h * pr.at[1] - m.h / 2) }
        return select(insert(d, node, frameId), [node.id])
      })
      return
    }
    if (kind === 'sticker') {
      const st = STICKERS.find((p) => p.id === id)!
      const size = Math.min(fr.w, fr.h) * 0.28
      const w = Math.round(st.aspect >= 1 ? size : size * st.aspect), h = Math.round(st.aspect >= 1 ? size / st.aspect : size)
      run((d) => {
        const node = makeNode(st.type, {
          name: st.label, x: Math.round((fr.w - w) / 2), y: Math.round((fr.h - h) / 2), w, h,
          points: st.points ?? [], closed: true,
          fill: st.fill ? { color: st.fill, opacity: 100, visible: true } : null,
          stroke: st.stroke ? { color: st.stroke, opacity: 100, visible: true, width: Math.max(4, Math.round(size * 0.04)) } : null,
          animIn: { kind: st.anim, dur: 0.4 }, ...overlayAt(d, frameId, 3)
        })
        return select(insert(d, node, frameId), [node.id])
      })
      return
    }
    const fx = SOUNDS.find((p) => p.id === id)!
    const api = mediaApi()
    if (!api?.saveSound) { notify('Sound effects need the desktop app'); return }
    const r = await api.saveSound(fx.label, await renderSound(id))
    if (!r.ok) { notify(r.error ?? 'The sound could not be saved'); return }
    const mf = await fileFromPath(r.path, 'audio', true)
    const t = playback.times[frameId] ?? 0
    setFiles((prev) => (prev.some((f) => f.path === mf.path) ? prev : [...prev, mf]))
    const file = filesRef.current.find((f) => f.path === mf.path) ?? mf
    run((d) => {
      if (!d.nodes[frameId]) return d
      const placed = placeOnTimeline(d, { ...file, name: fx.label }, frameId, t, null)
      return select(placed.doc, [placed.id])
    })
  }

  const importCaptions = async (frameId: string) => {
    const api = projectApi()
    const fr = doc.nodes[frameId]
    if (!api || !fr) return
    const r = await api.captions()
    if (!r.ok) { if (!r.canceled) notify(r.error ?? 'Could not read the captions'); return }
    const cues = parseCaptions(r.data)
    if (!cues.length) { notify(`No captions found in ${r.name}`); return }
    run((d) => {
      const track = freeTrack(timedChildren(d, frameId), 'overlay', cues[0].start, cues[cues.length - 1].end, 0)
      const fontSize = Math.round(Math.min(fr.w, fr.h) * 0.055)
      const w = Math.round(fr.w * 0.84)
      let out = d
      const ids: string[] = []
      for (const c of cues) {
        const base = makeNode('text', {
          name: c.text.slice(0, 40), text: c.text, fontSize, fontWeight: 700, align: 'center', autoWidth: false, w, caption: true,
          fill: { color: 'FFFFFF', opacity: 100, visible: true }, stroke: { color: '000000', opacity: 100, visible: true, width: Math.max(1, Math.round(fontSize * 0.06)) },
          start: Math.round(c.start * 1000) / 1000, dur: Math.round((c.end - c.start) * 1000) / 1000, track
        })
        const m = measureText(base)
        const node = { ...base, h: m.h, x: Math.round((fr.w - w) / 2), y: Math.round(fr.h * 0.86 - m.h) }
        out = insert(out, node, frameId)
        ids.push(node.id)
      }
      return select(out, ids.slice(0, 1))
    })
    notify(`${cues.length} captions added`)
  }

  /** Copies a caption's look to every caption in its frame */
  const styleAllCaptions = (id: string) => run((d) => {
    const src = d.nodes[id]
    if (!src) return d
    const top = ancestors(d, id)[0] ?? id
    const others = timedChildren(d, top).filter((c) => c.caption && c.id !== id)
    const look = {
      fontFamily: src.fontFamily, fontSize: src.fontSize, fontWeight: src.fontWeight, lineHeight: src.lineHeight, letterSpacing: src.letterSpacing, align: src.align,
      fill: src.fill, stroke: src.stroke, textBg: src.textBg, shadow: src.shadow, blend: src.blend, animIn: src.animIn, animOut: src.animOut, w: src.w, autoWidth: src.autoWidth, x: src.x
    }
    // Bottom edges line up with the source caption
    return patch(d, others.map((c) => c.id), (c) => { const m = measureText({ ...c, ...look }); return { ...look, h: m.h, y: Math.round(src.y + src.h - m.h) } })
  })

  /** Reverses or stabilizes a video clip into a new file, then the clip (and its sound) play from that file */
  const processClip = async (id: string, op: 'reverse' | 'stabilize' | 'denoise') => {
    if (op === 'denoise') { void denoiseClip(id); return }
    const n = docRef.current.nodes[id]
    const f = n && files.find((x) => x.id === n.fileId)
    const api = mediaApi()
    if (!n || !f || !api) return
    if (!f.path || f.missing) { notify('Only files on disk can be processed'); return }
    if (busy) return
    const job = uid()
    const label = op === 'reverse' ? 'Reversing' : 'Stabilizing'
    setBusy({ label, p: 0 })
    const off = api.onProgress((p) => { if (p.job === job) setBusy((b) => b && { ...b, p: p.p }) })
    const r = await api.process({ op, path: f.path, duration: f.duration, hasAudio: f.hasAudio !== false, job })
    off()
    setBusy(null)
    if (!r.ok) { if (!r.canceled) notify(r.error ?? `${label} failed`); return }
    const nf = await fileFromPath(r.path, 'video', f.hasAudio)
    setFiles((prev) => [...prev, nf])
    const D = nf.duration || f.duration
    run((d) => {
      const node = d.nodes[id]
      if (!node) return d
      const ids = node.linkId ? Object.values(d.nodes).filter((x) => x.linkId === node.linkId).map((x) => x.id) : [id]
      return patch(d, ids, (x) => op === 'reverse'
        ? { fileId: nf.id, inPoint: Math.max(0, Math.round((D - x.outPoint) * 1000) / 1000), outPoint: Math.min(D, Math.round((D - x.inPoint) * 1000) / 1000), name: x.name.endsWith(' reversed') ? x.name.slice(0, -9) : `${x.name} reversed` }
        : { fileId: nf.id, name: `${x.name} stabilized` })
    })
    notify(op === 'reverse' ? 'The clip now plays backwards' : 'The clip is stabilized')
  }

  /** The sound clip that carries a clip's sound: itself, or a video's linked sound */
  const soundOf = (d: Doc, id: string): SceneNode | null => {
    const n = d.nodes[id]
    if (!n) return null
    if (n.type === 'audio') return n
    if (n.type === 'video' && n.linkId) return Object.values(d.nodes).find((x) => x.type === 'audio' && x.linkId === n.linkId) ?? null
    return null
  }

  /** Takes steady background noise out of a clip's sound into a new file; the clip then plays that file */
  const denoiseClip = async (id: string) => {
    const n = soundOf(docRef.current, id)
    const f = n && files.find((x) => x.id === n.fileId)
    const api = mediaApi()
    if (!n || !f) { notify('Select a clip with sound'); return }
    if (!api) { notify('Noise reduction works in the desktop app'); return }
    if (!f.path || f.missing) { notify('Only files on disk can be processed'); return }
    if (busy) return
    const job = uid()
    setBusy({ label: 'Reducing noise', p: 0 })
    const off = api.onProgress((p) => { if (p.job === job) setBusy((b) => b && { ...b, p: p.p }) })
    const r = await api.process({ op: 'denoise', path: f.path, duration: f.duration, hasAudio: true, job })
    off()
    setBusy(null)
    if (!r.ok) { if (!r.canceled) notify(r.error ?? 'Noise reduction failed'); return }
    const nf = await fileFromPath(r.path, 'audio', true)
    setFiles((prev) => [...prev, nf])
    run((d) => (d.nodes[n.id] ? patch(d, [n.id], (x) => ({ fileId: nf.id, name: x.name.endsWith(' clean') ? x.name : `${x.name} clean` })) : d))
    notify('Background noise is reduced')
  }

  /**
   * Every sound clip of the video plays about as loud as the others: louder ones come down to the quietest.
   * Clips with volume keys (music lowered under a voice) keep them and are left out
   */
  const levelLoudness = async (id: string) => {
    const d0 = docRef.current
    const top = ancestors(d0, id)[0] ?? id
    const carriers = timedChildren(d0, top).filter((c) => !c.muted && !(c.keys?.volume?.length) &&
      (c.type === 'audio' || (c.type === 'video' && !c.linkId && files.find((f) => f.id === c.fileId)?.hasAudio !== false)))
    const levels: { id: string; level: number }[] = []
    for (const c of carriers) {
      const f = files.find((x) => x.id === c.fileId)
      const peaks = f && await loadPeaks(f)
      const l = peaks ? clipLoudness(c, peaks) : null
      if (l !== null) levels.push({ id: c.id, level: l + c.volume })
    }
    if (levels.length < 2) { notify('This video needs two or more clips with sound to even out'); return }
    const target = Math.min(...levels.map((l) => l.level))
    run((d) => {
      let out = d
      for (const l of levels) {
        const n = out.nodes[l.id]
        if (n) out = patch(out, [l.id], { volume: Math.max(-60, Math.min(0, Math.round((n.volume + target - l.level) * 2) / 2)) })
      }
      return out
    })
    notify(`${levels.length} clips now play at the same loudness`)
  }

  /** Beats of a music clip, lowering music under voices, and undoing either */
  const audioTool = async (id: string, op: 'beats' | 'clearBeats' | 'duck' | 'unduck' | 'level') => {
    const d0 = docRef.current
    if (op === 'level') { await levelLoudness(id); return }
    const n = soundOf(d0, id)
    if (!n) { notify('Select a clip with sound'); return }
    if (op === 'clearBeats') { run((d) => patch(d, [n.id], { beats: [] })); return }
    if (op === 'unduck') { run((d) => patch(d, [n.id], (x) => ({ keys: { ...x.keys, volume: [] } }))); return }
    const f = files.find((x) => x.id === n.fileId)
    const peaks = f && await loadPeaks(f)
    if (!f || !peaks) { notify('This clip has no sound to read'); return }
    if (op === 'beats') {
      const beats = detectBeats(peaks, n.inPoint, n.outPoint)
      if (!beats.length) { notify('No steady beat found in this clip'); return }
      run((d) => patch(d, [n.id], { beats }))
      notify(`${beats.length} beats marked: clips snap to them`)
      return
    }
    const top = ancestors(d0, n.id)[0]
    const voices = top ? voiceClips(timedChildren(d0, top), n) : []
    const spans: [number, number][] = []
    for (const v of voices) {
      const vf = files.find((x) => x.id === v.fileId)
      const vp = vf && await loadPeaks(vf)
      if (vp) spans.push(...voiceSpans(v, vp))
    }
    if (!spans.length) { notify('No voice found under this clip'); return }
    const keys = duckKeys(n, spans)
    if (!keys.length) { notify('No voice found under this clip'); return }
    run((d) => patch(d, [n.id], (x) => ({ keys: { ...x.keys, volume: keys } })))
    notify('The music goes down while someone speaks: volume keys on the clip')
  }

  // ---- Voice recording: the microphone onto a free sound track from the playhead, while the frame plays ----
  const recRef = useRef<{ frameId: string; start: number; rec: MediaRecorder; stream: MediaStream; chunks: Blob[] } | null>(null)
  const [recording, setRecording] = useState(false)
  const toggleRecord = async (frameId: string) => {
    const cur = recRef.current
    if (cur) { cur.rec.stop(); return }
    let stream: MediaStream
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }) } catch {
      notify('The microphone is not available. Allow it in Windows privacy settings'); return
    }
    const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'].find((m) => MediaRecorder.isTypeSupported(m)) ?? ''
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined)
    const start = playback.times[frameId] ?? 0
    const state = { frameId, start, rec, stream, chunks: [] as Blob[] }
    recRef.current = state
    rec.ondataavailable = (e) => { if (e.data.size) state.chunks.push(e.data) }
    rec.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop())
      recRef.current = null
      setRecording(false)
      setPlayback((p) => ({ ...p, playing: null }))
      const blob = new Blob(state.chunks, { type: rec.mimeType || 'audio/webm' })
      if (blob.size < 2000) { notify('Nothing was recorded'); return }
      const ext = (rec.mimeType || 'audio/webm').includes('ogg') ? 'ogg' : 'webm'
      const api = mediaApi()
      let mf: MediaFile
      if (api) {
        const r = await api.saveRecording(new Uint8Array(await blob.arrayBuffer()), ext)
        if (!r.ok) { notify(r.error ?? 'The recording could not be saved'); return }
        mf = await fileFromPath(r.path, 'audio', true)
      } else {
        const url = URL.createObjectURL(blob)
        mf = { id: uid(), name: `Voice.${ext}`, kind: 'audio', size: blob.size, url, path: null, width: 0, height: 0, duration: 0, hasAudio: true }
        mf.duration = await new Promise<number>((res) => { const a = new Audio(); a.onloadedmetadata = () => res(Number.isFinite(a.duration) ? a.duration : 0); a.onerror = () => res(0); a.src = url })
      }
      if (!mf.duration) { notify('The recording could not be read'); return }
      setFiles((prev) => [...prev, mf])
      run((d) => {
        if (!d.nodes[frameId]) return d
        const placed = placeOnTimeline(d, { ...mf, name: 'Voice' }, frameId, start, null)
        return select(placed.doc, [placed.id])
      })
      notify('Voice recorded')
    }
    rec.start(250)
    setRecording(true)
    // The frame plays while you speak, so the voice lines up with the picture
    setPlayback((p) => ({ ...p, playing: frameId }))
  }

  // Space tapped (not held to pan) plays or pauses the shown frame
  useEffect(() => {
    let tap: { t: number; moved: boolean } | null = null
    const down = (e: KeyboardEvent) => { if (e.code === 'Space' && !e.repeat && !isTyping(e.target)) tap = { t: performance.now(), moved: false } }
    const ptr = () => { if (tap) tap.moved = true }
    const up = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || !tap) return
      const ok = !tap.moved && performance.now() - tap.t < 300
      tap = null
      if (ok && activeRef.current) togglePlayRef.current(activeRef.current)
    }
    window.addEventListener('keydown', down)
    window.addEventListener('pointerdown', ptr)
    window.addEventListener('keyup', up)
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('pointerdown', ptr); window.removeEventListener('keyup', up) }
  }, [])

  // ---- Media ----
  /** The frame new media goes into: under the pointer, else the selected frame (or the frame around the selection) */
  const targetFrame = (d: Doc, at?: Pt): string | null => {
    if (at) return frameAt(d, at.x, at.y)
    for (const id of d.selection) {
      const chain = [...ancestors(d, id), id].reverse()
      const f = chain.find((c) => d.nodes[c]?.type === 'frame')
      if (f) return f
    }
    return null
  }

  /** A video with sound is placed as two linked clips: the picture (muted) and its sound on its own track */
  const soundFor = (f: MediaFile, video: SceneNode, w: number): { video: SceneNode; audio: SceneNode } | null => {
    if (f.hasAudio === false) return null
    const linkId = uid()
    const audio = makeNode('audio', {
      fileId: f.id, name: video.name, start: video.start, inPoint: video.inPoint, outPoint: video.outPoint, w, h: 0, linkId
    })
    return { video: { ...video, muted: true, linkId }, audio }
  }

  const placeMedia = (f: MediaFile, at?: Pt) => {
    const pt = at ?? center()
    commit((d) => {
      const name = baseName(f.name)
      const timed = { inPoint: 0, outPoint: f.duration, fileId: f.id, name }
      const frameId = targetFrame(d, at)
      const natural = { w: f.width || 1920, h: f.height || 1080 }

      if (f.kind === 'audio') {
        if (frameId) {
          const fr = d.nodes[frameId]
          const top = ancestors(d, frameId)[0] ?? frameId
          // Sound starts at the playhead on the first free sound track
          const t = playback.times[top] ?? 0
          const node = makeNode('audio', { ...timed, start: t, track: freeTrack(timedChildren(d, top), 'audio', t, t + f.duration, 0), w: fr.w, h: 0 })
          return select(insert(d, node, frameId), [node.id])
        }
        const frame = makeNode('frame', { name, x: Math.round(pt.x - 960), y: Math.round(pt.y - 540), w: 1920, h: 1080 })
        const node = { ...makeNode('audio', { ...timed, w: 1920, h: 0 }), parentId: frame.id }
        return select(insert(d, { ...frame, children: [node.id] }, null, undefined, [node]), [frame.id])
      }

      const type = f.kind === 'video' ? 'video' : 'image'
      if (frameId) {
        // Fit inside the frame, centered, like placing an image into a Figma frame
        const fr = d.nodes[frameId]
        const k = Math.min(fr.w / natural.w, fr.h / natural.h)
        const w = Math.round(natural.w * k), h = Math.round(natural.h * k)
        const top = ancestors(d, frameId)[0] ?? frameId
        // Video goes to the end of the main track; a picture in a video becomes a 5 second overlay at the playhead
        const start = clipsEnd(d, top)
        const still = type === 'image' && timedChildren(d, top).length > 0 ? overlayAt(d, top, 5) : {}
        const node = makeNode(type, { ...(type === 'video' ? { ...timed, start, track: 0 } : { fileId: f.id, name, ...still }), w, h, x: Math.round((fr.w - w) / 2), y: Math.round((fr.h - h) / 2) })
        const sound = type === 'video' ? soundFor(f, node, fr.w) : null
        let out = sound ? insert(d, sound.audio, frameId) : d
        out = insert(out, sound ? sound.video : node, frameId)
        return select(out, [node.id])
      }
      const x = Math.round(pt.x - natural.w / 2), y = Math.round(pt.y - natural.h / 2)
      if (type === 'image') {
        const node = makeNode('image', { fileId: f.id, name, x, y, ...natural })
        return select(insert(d, node, null), [node.id])
      }
      // A video dropped on empty canvas gets its own frame of the same size
      const frame = makeNode('frame', { name, x, y, ...natural, fill: { color: '000000', opacity: 100, visible: true } })
      const node = { ...makeNode('video', { ...timed, ...natural }), parentId: frame.id }
      const sound = soundFor(f, node, natural.w)
      const kids = sound ? [{ ...sound.audio, parentId: frame.id }, sound.video] : [node]
      return select(insert(d, { ...frame, children: kids.map((k) => k.id) }, null, undefined, kids), [frame.id])
    })
  }

  /** One file placed on a frame's timeline at time `t`, on the row it was dropped on. Returns where the next file goes */
  const placeOnTimeline = (d: Doc, f: MediaFile, frameId: string, t: number, row: Row | null): { doc: Doc; next: number; id: string } => {
    const fr = d.nodes[frameId]
    const name = baseName(f.name)
    const clips = timedChildren(d, frameId)
    const natural = { w: f.width || 1920, h: f.height || 1080 }
    const k = Math.min(fr.w / natural.w, fr.h / natural.h)
    const w = Math.round(natural.w * k), h = Math.round(natural.h * k)
    const box = { w, h, x: Math.round((fr.w - w) / 2), y: Math.round((fr.h - h) / 2) }
    const r3 = (v: number) => Math.round(v * 1000) / 1000
    if (f.kind === 'audio') {
      const track = row?.kind === 'audio' ? row.track : freeTrack(clips, 'audio', t, t + f.duration, 0)
      const node = makeNode('audio', { fileId: f.id, name, inPoint: 0, outPoint: f.duration, start: r3(t), track, w: fr.w, h: 0 })
      return { doc: insert(d, node, frameId), next: t + f.duration, id: node.id }
    }
    if (f.kind === 'image') {
      const len = 5
      const track = row?.kind === 'overlay' ? row.track : freeTrack(clips, 'overlay', t, t + len, 0)
      const node = makeNode('image', { fileId: f.id, name, start: r3(t), dur: len, track, ...box })
      return { doc: insert(d, node, frameId), next: t + len, id: node.id }
    }
    const timed = { inPoint: 0, outPoint: f.duration, fileId: f.id, name }
    let out = d
    let start = t
    let track = 0
    if (row?.kind === 'video' && row.track > 0) track = row.track
    else {
      // On the main track the video goes in at the nearest cut, and the clips after it move along
      const main = clips.filter((c) => trackKind(c) === 'video' && (c.track ?? 0) === 0).sort((a, b) => a.start - b.start)
      const under = main.find((c) => t >= c.start && t < clipEnd(c))
      const mainEnd = main.length ? Math.max(...main.map((c) => clipEnd(c))) : 0
      start = under ? (t - under.start < clipEnd(under) - t ? under.start : clipEnd(under)) : magnet() ? Math.min(t, mainEnd) : t
      out = openGap(out, frameId, start, f.duration)
    }
    const node = makeNode('video', { ...timed, start: r3(start), track, ...box })
    const sound = soundFor(f, node, fr.w)
    if (sound) out = insert(out, { ...sound.audio, track: freeTrack(timedChildren(out, frameId), 'audio', start, start + f.duration, 0) }, frameId)
    out = insert(out, sound ? sound.video : node, frameId)
    return { doc: out, next: start + f.duration, id: node.id }
  }

  /** Files dragged onto the timeline, from the Files panel or the computer, one after another from the drop point */
  const dropOnTimeline = async (frameId: string, src: { fileIds?: string[]; files?: File[] }, t: number, row: Row | null) => {
    const list = src.files ? await importList(src.files) : (src.fileIds ?? []).map((id) => files.find((f) => f.id === id)).filter((f): f is MediaFile => !!f)
    const missing = list.find((f) => f.missing)
    if (missing) { notify(`${missing.name} is not on disk anymore. Import it again`); return }
    if (!list.length) return
    commit((d) => {
      let out = d
      let at = t
      let last = ''
      for (const f of list) { const r = placeOnTimeline(out, f, frameId, at, row); out = r.doc; at = r.next; last = r.id }
      return select(out, [last])
    })
  }

  /** Double-click on a text clip in the timeline: the playhead moves into it if it is off screen, then the text opens for typing */
  const editTextClip = (id: string) => {
    const d = docRef.current
    const n = d.nodes[id]
    if (!n || n.type !== 'text' || n.locked) return
    const top = ancestors(d, id)[0] ?? id
    const t = playback.times[top] ?? 0
    if (t < n.start || t > clipEnd(n)) seek(top, n.start + Math.min(0.5, nodeDuration(n) / 2))
    setSel([id])
    setEditingId(id)
  }

  const placeFile = (fileId: string, at?: Pt) => {
    const f = files.find((x) => x.id === fileId)
    if (!f) return
    if (f.missing) { notify(`${f.name} is not on disk anymore. Import it again`); return }
    placeMedia(f, at)
  }

  const importList = async (list: File[]): Promise<MediaFile[]> => {
    const added = await importFiles(list)
    const skipped = list.length - added.length
    if (skipped > 0) notify(`${skipped} file${skipped > 1 ? 's' : ''} skipped: only video, audio and images can be imported`)
    if (added.length) setFiles((prev) => [...prev, ...added])
    void makeProxies(added)
    return added
  }

  /** Heavy videos get a light copy in the background; editing switches to it when it is ready */
  const proxying = useRef(new Set<string>())
  const makeProxies = async (list: MediaFile[]) => {
    const api = mediaApi()
    if (!api) return
    for (const f of list.filter((x) => needsProxy(x) && !proxying.current.has(x.id))) {
      proxying.current.add(f.id)
      const r = await api.process({ op: 'proxy', path: f.path!, duration: f.duration, hasAudio: f.hasAudio !== false, job: uid() })
      proxying.current.delete(f.id)
      if (!r.ok) continue
      setFiles((prev) => prev.map((x) => (x.id === f.id ? { ...x, proxy: r.path } : x)))
      notify(`${f.name}: light copy ready for smooth editing`)
    }
  }

  // Projects opened or restored with heavy videos that have no proxy of the current kind get one in the background
  useEffect(() => { void makeProxies(files) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const dropFiles = async (list: File[], at: Pt) => {
    const added = await importList(list)
    let x = at.x
    for (const f of added) {
      placeMedia(f, { x, y: at.y })
      x += (f.width || 1920) + 100
    }
  }

  const removeFile = (fileId: string) => {
    const f = files.find((x) => x.id === fileId)
    if (f?.url.startsWith('blob:')) URL.revokeObjectURL(f.url)
    setFiles((prev) => prev.filter((x) => x.id !== fileId))
  }

  // ---- Edits ----
  const copy = () => { const ids = topmost(doc, sel); if (ids.length) clipboard.current = { doc, ids } }

  const paste = (at?: Pt) => {
    const c = clipboard.current
    if (!c) return
    commit((d) => {
      const src = c.ids.filter((id) => c.doc.nodes[id])
      const u = unionRect(src.map((id) => absRect(c.doc, id)))
      if (!u) return d
      // Into the selected frame (centered) unless a top-level frame is pasted
      const selFrame = d.selection.length === 1 && d.nodes[d.selection[0]]?.type === 'frame' ? d.selection[0] : null
      const intoFrame = selFrame && !src.includes(selFrame) && !src.some((id) => c.doc.nodes[id].type === 'frame' && !c.doc.nodes[id].parentId) ? selFrame : null
      let out = d
      const created: string[] = []
      for (const id of src) {
        const s = c.doc.nodes[id]
        const a = absRect(c.doc, id)
        const { root, all } = cloneTree(c.doc, id)
        let parentId: string | null, x: number, y: number
        if (at) {
          parentId = null
          x = Math.round(at.x + a.x - u.x); y = Math.round(at.y + a.y - u.y)
        } else if (intoFrame) {
          const f = d.nodes[intoFrame]
          parentId = intoFrame
          x = Math.round(a.x - u.x + (f.w - u.w) / 2); y = Math.round(a.y - u.y + (f.h - u.h) / 2)
        } else if (s.parentId && d.nodes[s.parentId]) {
          parentId = s.parentId; x = s.x; y = s.y
        } else {
          // Top-level copies land to the right when the original is still there
          parentId = null
          const shift = !s.parentId && d.nodes[id] ? u.w + 100 : 0
          x = a.x + shift; y = a.y
        }
        out = insert(out, { ...root, x, y }, parentId, undefined, all)
        created.push(root.id)
      }
      return select(out, created)
    })
  }

  const del = () => {
    if (!sel.length) return
    if (playback.playing && sel.includes(playback.playing)) setPlayback((p) => ({ ...p, playing: null }))
    run((d) => remove(d, d.selection))
  }

  /** Where the last click was: Ctrl+D on the timeline copies clips along time, on the canvas it copies in place */
  const lastArea = useRef<'canvas' | 'timeline'>('canvas')
  const dup = () => {
    if (!sel.length) return
    const d0 = docRef.current
    const alongTime = d0.selection.every((id) => { const n = d0.nodes[id]; return n && isClip(n) && (isTimed(n) || lastArea.current === 'timeline') })
    if (alongTime) { run((d) => duplicateClips(d, d.selection)); return }
    run((d) => {
      const ids = topmost(d, d.selection)
      const topFrames = ids.every((id) => !d.nodes[id].parentId)
      const u = unionRect(ids.map((id) => absRect(d, id)))
      return duplicate(d, ids, topFrames && u ? u.w + 100 : 0, 0)
    })
  }

  const order = (o: Order) => sel.length && run((d) => tracksFromOrder(reorder(d, d.selection, o), d.selection))
  const alignSel = (m: AlignMode) => sel.length && run((d) => align(d, d.selection, m))

  const toggleVisible = () => sel.length && run((d) => {
    const show = d.selection.every((id) => !d.nodes[id].visible)
    return patch(d, d.selection, { visible: show })
  })
  const toggleLock = () => sel.length && run((d) => {
    const lock = d.selection.some((id) => !d.nodes[id].locked)
    return { ...patch(d, d.selection, { locked: lock }), selection: lock ? [] : d.selection }
  })

  /** Ctrl+Alt+G: wraps the selection in a new frame of the same bounds */
  /** Use as mask, or release it when the selection already has a mask in it (Ctrl+Alt+M, as in Figma) */
  const toggleMask = () => {
    const d = docRef.current
    const ids = d.selection
    if (!ids.length) return
    const masks = new Set(ids.flatMap((id) => { const n = d.nodes[id]; return n?.isMask ? [id] : n?.maskId && d.nodes[n.maskId] ? [n.maskId] : [] }))
    if (masks.size) { run((x) => releaseMasks(x, masks)); return }
    const next = makeMask(d, ids)
    if (!next) { notify('Put the shape over the layer it should cut, or select both'); return }
    run(() => next)
  }
  /** Wraps layers of one parent in a new container of their bounds; the container comes out selected */
  // ---- Compound clips: several clips become one on the timeline, as in CapCut ----
  const compoundClip = () => {
    const out = makeCompound(docRef.current, docRef.current.selection)
    if (!out) { notify('Select two or more clips of one video to make a compound clip'); return }
    run(() => out)
  }
  const ungroupClip = () => {
    const id = docRef.current.selection.find((s) => docRef.current.nodes[s]?.compound)
    if (id) run((d) => ungroupCompound(d, id))
  }

  const wrapIn = (d: Doc, ids: string[], type: 'frame' | 'boolean', extra: Partial<SceneNode>): Doc => {
    const parentId = d.nodes[ids[0]].parentId
    const u = unionRect(ids.map((id) => absRect(d, id)))!
    const p = parentId ? absPos(d, parentId) : { x: 0, y: 0 }
    const node = makeNode(type, { name: nextName(d, type), x: Math.round(u.x - p.x), y: Math.round(u.y - p.y), w: Math.round(u.w), h: Math.round(u.h), fill: null, clip: false, ...extra })
    const index = Math.max(...ids.map((id) => siblingsOf(d, id).indexOf(id)))
    let out = insert(d, node, parentId, index + 1)
    for (const id of [...ids].sort((a, b) => siblingsOf(d, a).indexOf(a) - siblingsOf(d, b).indexOf(b))) out = moveLayer(out, id, node.id, 'inside')
    return select(out, [node.id])
  }
  const sameParent = (ids: string[]) => ids.length > 0 && ids.every((id) => doc.nodes[id].parentId === doc.nodes[ids[0]].parentId)

  const frameSelection = () => {
    const ids = topmost(doc, sel)
    if (!ids.length) return
    if (!sameParent(ids)) { notify('Select layers in the same frame to frame them'); return }
    run((d) => wrapIn(d, ids, 'frame', {}))
  }

  /** Shift+A: auto layout on a frame, or a new auto layout frame around the selection (Figma) */
  const addAutoLayout = () => {
    const ids = topmost(doc, sel).filter((id) => doc.nodes[id].type !== 'audio')
    if (!ids.length) return
    const one = doc.nodes[ids[0]]
    if (ids.length === 1 && one.type === 'frame' && !one.layout && !one.instanceOf) {
      run((d) => {
        const kids = one.children.map((c) => d.nodes[c]).filter((k) => k && k.visible && !k.isMask)
        const L = autoLayoutFor(one, kids)!
        // Children run in the order they sit on the canvas
        const order = [...one.children].sort((a, b) => (L.dir === 'h' ? d.nodes[a].x - d.nodes[b].x : d.nodes[a].y - d.nodes[b].y))
        return patch(d, [one.id], { layout: kids.length ? L : { ...L, hugW: false, hugH: false }, children: order })
      })
      return
    }
    if (!sameParent(ids)) { notify('Select layers in the same frame to add auto layout'); return }
    run((d) => {
      const out = wrapIn(d, ids, 'frame', {})
      const fid = out.selection[0]
      const f = out.nodes[fid]
      const kids = f.children.map((c) => out.nodes[c])
      const L = autoLayoutFor(f, kids)!
      const order = [...f.children].sort((a, b) => (L.dir === 'h' ? out.nodes[a].x - out.nodes[b].x : out.nodes[a].y - out.nodes[b].y))
      return patch(out, [fid], { layout: L, children: order, name: nextName(d, 'frame') })
    })
  }
  const removeAutoLayout = () => run((d) => patch(d, d.selection.filter((id) => d.nodes[id]?.layout), { layout: null }))

  /** Ctrl+Alt+K: the selection becomes main components; copies of them are instances */
  const makeComponent = () => {
    const ids = topmost(doc, sel).filter((id) => { const n = doc.nodes[id]; return n.type !== 'audio' && !n.instanceOf && !n.srcId && !n.component })
    if (!ids.length) { notify(sel.some((id) => doc.nodes[id]?.instanceOf) ? 'This is an instance: detach it first (Ctrl+Alt+B)' : 'Already a component'); return }
    run((d) => patch(d, ids, { component: true }))
    notify(ids.length > 1 ? `${ids.length} components created · copies are instances` : 'Component created · copies of it are instances')
  }
  const detachInstance = () => {
    const ids = sel.filter((id) => doc.nodes[id]?.instanceOf)
    if (!ids.length) return
    run((d) => detach(d, ids))
  }
  const resetInstance = () => run((d) => resetOverrides(d, d.selection))
  const goToMain = () => {
    const main = doc.nodes[sel[0]]?.instanceOf
    if (!main || !doc.nodes[main]) return
    setSel([main])
    fitRect(absRect(doc, main), 4)
  }

  /** Union, subtract, intersect or exclude: the shapes go into a boolean group (Figma) */
  const booleanOp = (op: SceneNode['boolOp']) => {
    const ids = topmost(doc, sel)
    const one = ids.length === 1 ? doc.nodes[ids[0]] : null
    if (one?.type === 'boolean') { run((d) => patch(d, [one.id], { boolOp: op, name: BOOL_LABEL[op!] })); return }
    if (ids.length < 2 || !ids.every((id) => isShape(doc.nodes[id]))) { notify('Select two or more shapes: rectangles, ellipses or closed paths'); return }
    if (!sameParent(ids)) { notify('Select shapes in the same frame'); return }
    const bottom = [...ids].sort((a, b) => siblingsOf(doc, a).indexOf(a) - siblingsOf(doc, b).indexOf(b))[0]
    const b = doc.nodes[bottom]
    run((d) => wrapIn(d, ids, 'boolean', { boolOp: op, name: BOOL_LABEL[op!], fill: b.fill ? { ...b.fill } : null, stroke: b.stroke ? { ...b.stroke } : null }))
  }

  /** Ctrl+E: a rectangle or ellipse becomes a path whose points can be edited */
  const flatten = () => {
    const ids = sel.filter((id) => doc.nodes[id]?.type === 'rect' || doc.nodes[id]?.type === 'ellipse')
    if (!ids.length) { notify('Flatten works on rectangles and ellipses'); return }
    run((d) => patch(d, ids, (n) => ({ type: 'path', points: flattenPoints(n), closed: true, radius: 0, name: n.name.replace(/^(Rectangle|Ellipse)/, 'Vector') })))
  }

  const nudge = (dx: number, dy: number) => sel.length && run((d) => patch(d, topmost(d, d.selection), (n) => ({ x: n.x + dx, y: n.y + dy })), { merge: `nudge:${sel.join(',')}` })

  const addFrame = (at: Pt, w: number, h: number) => {
    const node = makeNode('frame', { name: nextName(doc, 'frame'), x: Math.round(at.x - w / 2), y: Math.round(at.y - h / 2), w, h })
    run((d) => select(insert(d, node, null), [node.id]))
  }

  // ---- MP4 export: runs in the background of a modal with progress and Cancel ----
  const [videoJob, setVideoJob] = useState<{ name: string; progress: ExportProgress | null; path?: string; error?: string } | null>(null)
  const exportAbort = useRef<AbortController | null>(null)
  const runVideoExport = async (frameId: string, settings: VideoSettings) => {
    if (exportAbort.current) return
    const frame = doc.nodes[frameId]
    if (!frame) return
    setPlayback((p) => ({ ...p, playing: null }))
    const abort = new AbortController()
    exportAbort.current = abort
    setVideoJob({ name: frame.name, progress: null })
    const result = await exportVideo(docRef.current, files, frameId, settings, (progress) => setVideoJob((j) => j && { ...j, progress }), abort.signal)
    exportAbort.current = null
    if (result.ok) setVideoJob((j) => j && { ...j, path: result.path })
    else if (result.canceled) setVideoJob(null)
    else setVideoJob((j) => j && { ...j, error: result.error ?? 'Export failed' })
  }

  const onExport = async (ids: string[], format: ExportFormat, scale: number, video?: VideoSettings) => {
    if (format === 'video') { if (ids[0] && video) void runVideoExport(ids[0], video); return }
    try {
      const names = await exportLayers(doc, files, topmost(doc, ids), format, scale)
      notify(names.length ? `Exported ${names.join(', ')}` : 'Nothing to export')
    } catch {
      notify('Export failed: a video in this frame could not be read')
    }
  }

  // ---- Context menu ----
  const openMenu = (e: React.MouseEvent, targetId: string | null, anchor?: DOMRect) => {
    e.preventDefault()
    const el = canvasEl()?.getBoundingClientRect()
    const at = el ? { x: (e.clientX - el.left - view.x) / view.zoom, y: (e.clientY - el.top - view.y) / view.zoom } : center()
    const d = docRef.current
    const ids = targetId ? (d.selection.includes(targetId) ? d.selection : [targetId]) : []
    if (targetId && !d.selection.includes(targetId)) setSel([targetId])
    const nodes = ids.map((id) => d.nodes[id]).filter(Boolean) as SceneNode[]
    const allHidden = nodes.length > 0 && nodes.every((n) => !n.visible)
    const anyUnlocked = nodes.some((n) => !n.locked)
    const items: MenuState['items'] = nodes.length
      ? [
          { label: 'Copy', kbd: 'Ctrl+C', run: () => { clipboard.current = { doc: d, ids: topmost(d, ids) } } },
          { label: 'Cut', kbd: 'Ctrl+X', run: () => { clipboard.current = { doc: d, ids: topmost(d, ids) }; run((x) => remove(x, ids)) } },
          { label: 'Paste', kbd: 'Ctrl+V', disabled: !clipboard.current, run: () => paste() },
          { label: 'Duplicate', kbd: 'Ctrl+D', run: dup },
          'sep',
          { label: 'Rename', kbd: 'F2', disabled: nodes.length > 1, run: () => setRenamingId(nodes[0].id) },
          { label: 'Bring to front', kbd: 'Ctrl+Shift+]', run: () => order('front') },
          { label: 'Bring forward', kbd: 'Ctrl+]', run: () => order('forward') },
          { label: 'Send backward', kbd: 'Ctrl+[', run: () => order('backward') },
          { label: 'Send to back', kbd: 'Ctrl+Shift+[', run: () => order('back') },
          'sep',
          ...(nodes.some((n) => n.linkId) ? [{ label: 'Unlink video and audio', run: () => run((x) => {
            const links = new Set(ids.map((id) => x.nodes[id]?.linkId).filter(Boolean))
            return patch(x, Object.keys(x.nodes).filter((id) => links.has(x.nodes[id].linkId)), { linkId: null })
          }) }] : nodes.length === 2 && nodes.every((n) => isTimed(n)) && nodes[0].fileId === nodes[1].fileId ? [{ label: 'Link video and audio', run: () => run((x) => patch(x, ids, { linkId: uid() })) }] : []),
          ...(nodes.length === 1 && nodes[0].compound ? [{ label: 'Ungroup compound clip', kbd: 'Ctrl+Shift+G', run: ungroupClip }]
            : nodes.length > 1 && nodes.every((n) => isClip(n)) ? [{ label: 'Create compound clip', kbd: 'Ctrl+G', run: compoundClip }] : []),
          { label: 'Frame selection', kbd: 'Ctrl+Alt+G', run: frameSelection },
          nodes.length === 1 && nodes[0].layout
            ? { label: 'Remove auto layout', kbd: 'Alt+Shift+A', run: removeAutoLayout }
            : { label: 'Add auto layout', kbd: 'Shift+A', run: addAutoLayout },
          ...(nodes.some((n) => n.instanceOf) ? [
            { label: 'Go to main component', disabled: nodes.length > 1, run: goToMain },
            { label: 'Reset instance', run: resetInstance },
            { label: 'Detach instance', kbd: 'Ctrl+Alt+B', run: detachInstance }
          ] : nodes.some((n) => n.srcId) ? [{ label: 'Reset changes', run: resetInstance }]
            : nodes.every((n) => n.component) ? [] : [{ label: 'Create component', kbd: 'Ctrl+Alt+K', run: makeComponent }]),
          ...((nodes.length > 1 && nodes.every((n) => isShape(n))) || (nodes.length === 1 && nodes[0].type === 'boolean') ? [
            'sep' as const,
            { label: 'Union selection', kbd: 'Ctrl+Alt+U', run: () => booleanOp('union') },
            { label: 'Subtract selection', kbd: 'Ctrl+Alt+S', run: () => booleanOp('subtract') },
            { label: 'Intersect selection', kbd: 'Ctrl+Alt+I', run: () => booleanOp('intersect') },
            { label: 'Exclude selection', kbd: 'Ctrl+Alt+X', run: () => booleanOp('exclude') }
          ] : []),
          ...(nodes.some((n) => n.type === 'rect' || n.type === 'ellipse') ? [{ label: 'Flatten', kbd: 'Ctrl+E', run: flatten }] : []),
          ...(nodes.length === 1 && nodes[0].type === 'path' && nodes[0].points.length > 1 ? [{ label: 'Edit points', kbd: 'Enter', run: () => setCropId(nodes[0].id) }] : []),
          'sep',
          { label: nodes.some((n) => n.isMask || (n.maskId && d.nodes[n.maskId])) ? 'Release mask' : 'Use as mask', kbd: 'Ctrl+Alt+M', run: toggleMask },
          { label: allHidden ? 'Show' : 'Hide', kbd: 'Ctrl+Shift+H', run: toggleVisible },
          { label: anyUnlocked ? 'Lock' : 'Unlock', kbd: 'Ctrl+Shift+L', run: toggleLock },
          { label: 'Zoom to selection', kbd: 'Shift+2', run: fitSelection },
          'sep',
          { label: 'Delete', kbd: 'Del', run: () => run((x) => remove(x, ids)) },
          ...(nodes.some((n) => isTimed(n)) ? [{ label: 'Ripple delete', kbd: 'Shift+Del', run: () => run((x) => rippleDelete(x, ids)) }] : []),
          // The main track sets the length of the video; a video off it plays at its own time and the frame leads
          ...(nodes.length === 1 && isClip(nodes[0]) && trackKind(nodes[0]) === 'video' ? [
            'sep' as const,
            (nodes[0].track ?? 0) === 0
              ? { label: 'Move off main track', run: () => run((x) => {
                  const c = x.nodes[ids[0]], top = ancestors(x, c.id)[0] ?? c.id
                  return patch(x, [c.id], { track: freeTrack(timedChildren(x, top), 'video', c.start, clipEnd(c), 1, new Set([c.id])) })
                }) }
              : { label: 'Move to main track', run: () => run((x) => patch(x, ids, { track: 0 })) }
          ] : [])
        ]
      : [
          { label: 'Paste here', kbd: 'Ctrl+V', disabled: !clipboard.current, run: () => paste(at) },
          { label: 'Undo', kbd: 'Ctrl+Z', disabled: !canUndo, run: undo },
          { label: 'Redo', kbd: 'Ctrl+Shift+Z', disabled: !canRedo, run: redo },
          'sep',
          { label: 'New frame 16:9', run: () => addFrame(at, 1920, 1080) },
          { label: 'New frame 9:16', run: () => addFrame(at, 1080, 1920) },
          'sep',
          { label: 'Zoom to fit', kbd: 'Shift+1', disabled: !d.root.length, run: () => fitAll() },
          { label: 'Zoom to 100%', kbd: 'Shift+0', run: () => zoomTo(1) }
        ]
    const height = items.reduce((h, it) => h + (it === 'sep' ? 9 : 28), 8)
    const x = anchor ? anchor.right - 220 : e.clientX
    const y = anchor ? anchor.bottom + 4 : e.clientY
    setMenu({ x: Math.max(4, Math.min(x, window.innerWidth - 228)), y: y + height > window.innerHeight ? Math.max(4, y - height) : y, items })
  }

  // ---- Keyboard (e.code, so shortcuts work on any keyboard layout) ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const ctrl = e.ctrlKey || e.metaKey
      const code = e.code
      // The home screen covers the editor: its shortcuts stay quiet
      if (home) return
      if (ctrl && e.shiftKey && code === 'KeyH') { e.preventDefault(); showHome(); return }
      if (e.key === 'Escape' && (menu || toolMenu)) { setMenu(null); setToolMenu(null); return }
      if (isTyping(e.target)) return
      setMenu(null)
      setToolMenu(null)
      const d = docRef.current
      const s = d.selection.filter((id) => d.nodes[id])

      if (e.key === 'Escape') {
        if (tool !== 'select') { setTool('select'); return }
        // Up one level, like Figma: a nested layer selects its parent, a top-level layer clears
        const parents = [...new Set(s.map((id) => d.nodes[id].parentId))]
        setSel(parents.length === 1 && parents[0] ? [parents[0]] : [])
        return
      }
      if (ctrl && code === 'KeyZ') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return }
      if (ctrl && code === 'KeyY') { e.preventDefault(); redo(); return }
      const af = activeRef.current
      if (af) {
        // Timeline: Home / End, Ctrl+K split, , and . step one frame (Shift: one second)
        const t = playback.times[af] ?? 0
        if (e.key === 'Home') { e.preventDefault(); seek(af, 0); return }
        if (e.key === 'End') { e.preventDefault(); seek(af, frameDuration(d, af)); return }
        if (ctrl && !e.altKey && code === 'KeyK') { e.preventDefault(); splitAt(af); return }
        // M drops a marker at the playhead, as in editors
        if (!ctrl && !e.altKey && !e.shiftKey && code === 'KeyM') {
          e.preventDefault()
          run((dd) => dd.nodes[af] ? patch(dd, [af], (n) => ((n.markers ?? []).some((q) => Math.abs(q.t - t) < 0.05) ? {} : { markers: [...(n.markers ?? []), { id: uid(), t: Math.round(t * 1000) / 1000, label: '' }].sort((a, b) => a.t - b.t) })) : dd)
          return
        }
        if (!ctrl && (code === 'Comma' || code === 'Period')) {
          e.preventDefault()
          setPlayback((p) => ({ ...p, playing: null }))
          seek(af, Math.max(0, t + (code === 'Comma' ? -1 : 1) * (e.shiftKey ? 1 : FRAME_STEP)))
          return
        }
      }
      if (s.length && ctrl && e.altKey) {
        const ops: Record<string, SceneNode['boolOp']> = { KeyU: 'union', KeyS: 'subtract', KeyI: 'intersect', KeyX: 'exclude' }
        if (ops[code]) { e.preventDefault(); booleanOp(ops[code]); return }
        if (code === 'KeyK') { e.preventDefault(); makeComponent(); return }
        if (code === 'KeyB') { e.preventDefault(); detachInstance(); return }
      }
      if (ctrl && code === 'KeyS') { e.preventDefault(); saveProject(d, files); void writeProject(e.shiftKey ? projectPath : projectPath, e.shiftKey || !projectPath); return }
      if (ctrl && code === 'KeyO') { e.preventDefault(); void openProject(); return }
      if (ctrl && code === 'KeyN') { e.preventDefault(); newProject(); return }
      if (ctrl && code === 'KeyV') { e.preventDefault(); paste(); return }
      if (ctrl && (code === 'Equal' || code === 'NumpadAdd')) { e.preventDefault(); zoomTo(view.zoom * 1.25); return }
      if (ctrl && (code === 'Minus' || code === 'NumpadSubtract')) { e.preventDefault(); zoomTo(view.zoom / 1.25); return }
      if (ctrl && code === 'Digit0') { e.preventDefault(); zoomTo(1); return }
      if (e.shiftKey && !ctrl && code === 'Digit0') { zoomTo(1); return }
      if (e.shiftKey && !ctrl && code === 'Digit1') { fitAll(); return }
      if (ctrl && code === 'KeyA') {
        e.preventDefault()
        const parent = s.length ? d.nodes[s[0]].parentId : null
        setSel((parent ? d.nodes[parent].children : d.root).filter((id) => !d.nodes[id].locked && d.nodes[id].visible))
        return
      }

      if (s.length) {
        if (ctrl && code === 'KeyC') { e.preventDefault(); copy(); return }
        if (ctrl && code === 'KeyX') { e.preventDefault(); copy(); del(); return }
        if (ctrl && code === 'KeyD') { e.preventDefault(); dup(); return }
        if (ctrl && e.altKey && code === 'KeyG') { e.preventDefault(); frameSelection(); return }
        if (ctrl && !e.altKey && e.shiftKey && code === 'KeyG') { e.preventDefault(); ungroupClip(); return }
        if (ctrl && !e.altKey && !e.shiftKey && code === 'KeyG') { e.preventDefault(); compoundClip(); return }
        if (ctrl && !e.altKey && code === 'KeyE') { e.preventDefault(); flatten(); return }
        if (e.shiftKey && !ctrl && code === 'KeyA') { e.preventDefault(); if (e.altKey) removeAutoLayout(); else addAutoLayout(); return }
        if (ctrl && e.altKey && code === 'KeyM') { e.preventDefault(); toggleMask(); return }
        if (ctrl && e.shiftKey && code === 'KeyH') { e.preventDefault(); toggleVisible(); return }
        if (ctrl && e.shiftKey && code === 'KeyL') { e.preventDefault(); toggleLock(); return }
        if (ctrl && code === 'BracketRight') { e.preventDefault(); order(e.shiftKey ? 'front' : 'forward'); return }
        if (ctrl && code === 'BracketLeft') { e.preventDefault(); order(e.shiftKey ? 'back' : 'backward'); return }
        if (e.shiftKey && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); if (s.length) run((d) => rippleDelete(d, d.selection)); return }
        if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); del(); return }
        if (e.key === 'F2' && s.length === 1) { e.preventDefault(); setRenamingId(s[0]); return }
        if (e.shiftKey && !ctrl && code === 'Digit2') { fitSelection(); return }
        // Figma's flips
        if (e.shiftKey && !ctrl && !e.altKey && (code === 'KeyH' || code === 'KeyV')) {
          e.preventDefault()
          const field = code === 'KeyH' ? 'flipX' : 'flipY'
          run((dd) => patch(dd, dd.selection.filter((id) => dd.nodes[id]?.type !== 'audio'), (n) => ({ [field]: !n[field] })))
          return
        }
        if (e.key === 'Enter') {
          e.preventDefault()
          if (e.shiftKey) { const p = d.nodes[s[0]].parentId; if (p) setSel([p]); return }
          const one = d.nodes[s[0]]
          if (s.length === 1 && one.type === 'text' && !one.locked) { setEditingId(one.id); return }
          if (s.length === 1 && one.type === 'path' && !one.locked && one.points.length > 1) { setCropId(one.id); return }
          // A video with its linked sound still crops the video
          const pics = s.map((id) => d.nodes[id]).filter((n) => n.type !== 'audio')
          if (pics.length === 1 && (pics[0].type === 'video' || pics[0].type === 'image') && !pics[0].locked) { setCropId(pics[0].id); return }
          const kids = s.flatMap((id) => d.nodes[id].children)
          if (kids.length) setSel(kids)
          return
        }
        if (e.key === 'Tab') {
          e.preventDefault()
          const list = siblingsOf(d, s[0])
          const i = list.indexOf(s[0])
          // Layers list is front to back, Tab walks down the list
          setSel([list[(i + (e.shiftKey ? 1 : -1) + list.length) % list.length]])
          return
        }
        if (e.altKey && !ctrl) {
          const alignKeys: Record<string, AlignMode> = { KeyA: 'left', KeyD: 'right', KeyW: 'top', KeyS: 'bottom', KeyH: 'hcenter', KeyV: 'vcenter' }
          if (alignKeys[code]) { e.preventDefault(); alignSel(alignKeys[code]); return }
        }
        const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
        if (arrows[e.key]) {
          e.preventDefault()
          const step = e.shiftKey ? 10 : 1
          nudge(arrows[e.key][0] * step, arrows[e.key][1] * step)
          return
        }
      }

      if (!ctrl && !e.altKey && e.shiftKey && code === 'KeyF') { e.preventDefault(); setShapeKind('frame'); setTool('shape'); return }
      if (!ctrl && !e.altKey && !e.shiftKey) {
        const keys: Record<string, () => void> = {
          KeyV: () => setTool('select'),
          KeyH: () => setTool('hand'),
          KeyF: () => setTool('frame'),
          KeyA: () => setTool('frame'),
          KeyS: () => setTool('frame'),
          KeyR: () => { setShapeKind('rect'); setTool('shape') },
          KeyO: () => { setShapeKind('ellipse'); setTool('shape') },
          KeyT: () => setTool('text'),
          KeyP: () => setTool('pen'),
          KeyC: () => setTool('comment')
        }
        if (keys[code]) { e.preventDefault(); keys[code]() }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // Toolbar groups, like Figma: the group shows its current tool; the arrow opens the rest
  interface ToolItem { label: string; key?: string; icon: React.ReactNode; active: boolean; pick: () => void }
  const at = center()
  const groups: { id: string; items: ToolItem[] }[] = [
    { id: 'move', items: [
      { label: 'Move', key: 'V', icon: <CursorTool size={20} />, active: tool === 'select', pick: () => setTool('select') },
      { label: 'Hand tool', key: 'H', icon: <HandTool size={20} />, active: tool === 'hand', pick: () => setTool('hand') }
    ] },
    { id: 'video', items: [
      { label: 'Video', key: 'F', icon: <VideoTool size={20} />, active: tool === 'frame', pick: () => setTool('frame') },
      { label: 'New 16:9 video', icon: <Rectangle size={20} />, active: false, pick: () => addFrame(at, 1920, 1080) },
      { label: 'New 9:16 video', icon: <DeviceMobile size={20} />, active: false, pick: () => addFrame(at, 1080, 1920) }
    ] },
    { id: 'shape', items: [
      { label: 'Rectangle', key: 'R', icon: <ShapeTool size={20} />, active: tool === 'shape' && shapeKind === 'rect', pick: () => { setShapeKind('rect'); setTool('shape') } },
      { label: 'Ellipse', key: 'O', icon: <EllipseTool size={20} />, active: tool === 'shape' && shapeKind === 'ellipse', pick: () => { setShapeKind('ellipse'); setTool('shape') } },
      { label: 'Frame', key: 'Shift+F', icon: <FrameTool size={20} />, active: tool === 'shape' && shapeKind === 'frame', pick: () => { setShapeKind('frame'); setTool('shape') } }
    ] },
    { id: 'pen', items: [{ label: 'Pen', key: 'P', icon: <PenTool size={20} />, active: tool === 'pen', pick: () => setTool('pen') }] },
    { id: 'text', items: [{ label: 'Text', key: 'T', icon: <TextTool size={20} />, active: tool === 'text', pick: () => setTool('text') }] },
    { id: 'comment', items: [{ label: 'Comment', key: 'C', icon: <CommentTool size={20} />, active: tool === 'comment', pick: () => setTool('comment') }] }
  ]
  // The group remembers its last tool: the shape group shows the ellipse after you pick it
  const shownTool = (g: { id: string; items: ToolItem[] }): ToolItem =>
    g.items.find((i) => i.active) ?? (g.id === 'shape' ? g.items[shapeKind === 'rect' ? 0 : shapeKind === 'ellipse' ? 1 : 2] : g.id === 'move' && tool === 'hand' ? g.items[1] : g.items[0])


  // Panels are memoized; stable handlers keep them from re-rendering on every playback frame
  const leftProps = useStableHandlers<React.ComponentProps<typeof LeftBar>>({
    doc: doc,
    files: files,
    renamingId: rename?.on === 'layers' ? rename.id : null,
    fileState: { path: projectPath, error: saveError },
    onHome: showHome,
    onProjectMenu: (e) => {
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
      setMenu({ x: Math.max(4, r.right - 220), y: r.bottom + 4, items: [
        { label: 'All projects', kbd: 'Ctrl+Shift+H', disabled: !projectApi()?.library, run: showHome },
        { label: 'New project', kbd: 'Ctrl+N', disabled: !projectApi()?.library, run: showHome },
        { label: 'Open…', kbd: 'Ctrl+O', disabled: !projectApi(), run: () => { void openProject() } },
        'sep',
        { label: 'Save', kbd: 'Ctrl+S', disabled: !projectApi(), run: () => { void writeProject(projectPath, !projectPath) } },
        { label: 'Save as…', kbd: 'Ctrl+Shift+S', disabled: !projectApi(), run: () => { void writeProject(projectPath, true) } },
        { label: 'Autosaved versions…', disabled: !projectApi()?.versions, run: () => setVersionsOpen(true) },
        { label: flickerOn ? 'Hide flicker log' : 'Flicker log', run: () => toggleFlicker(!flickerOn) },
        'sep',
        { label: 'Import captions…', disabled: !dockFrame || !projectApi(), run: () => { if (dockFrame) void importCaptions(dockFrame) } }
      ] })
    },
    onSelect: (id, mode) => {
      const d = docRef.current
      if (mode === 'set') setSel([id])
      else if (mode === 'toggle') setSel(d.selection.includes(id) ? d.selection.filter((x) => x !== id) : [...d.selection, id])
      else {
        const anchor = d.selection[d.selection.length - 1]
        const list = siblingsOf(d, id)
        if (!anchor || !list.includes(anchor)) { setSel([id]); return }
        const [a, b] = [list.indexOf(anchor), list.indexOf(id)].sort((x, y) => x - y)
        setSel([...new Set([...d.selection, ...list.slice(a, b + 1)])])
      }
    },
    onToggle: (id) => run((d) => patch(d, [id], (n) => ({ expanded: !n.expanded })), { record: false }),
    onPatch: (id, p) => run((d) => {
      const out = patch(d, [id], p)
      // A layer that gets locked or hidden drops out of the selection
      return p.locked || p.visible === false ? { ...out, selection: out.selection.filter((s) => s !== id) } : out
    }),
    onStartRename: (id) => setRenamingId(id, 'layers'),
    onRename: (id, name) => {
      setRenamingId(null)
      const clean = name.trim()
      if (clean && clean !== docRef.current.nodes[id]?.name) run((d) => patch(d, [id], { name: clean }))
    },
    onRenameProject: (name) => { const clean = name.trim(); if (clean && clean !== doc.name) run((d) => ({ ...d, name: clean })) },
    onMoveLayer: (id, targetId, where) => run((d) => tracksFromOrder(moveLayer(d, id, targetId, where), [id])),
    onContextMenu: (e, id) => openMenu(e, id),
    onImport: (list) => { void importList(list) },
    onPlaceFile: (fileId) => placeFile(fileId),
    onRemoveFile: removeFile,
    onLibrary: (kind, id) => { void addFromLibrary(kind, id) },
  })
  // Frame of the selection, whose playhead keyframes are set at
  const selFrame = sel[0] ? ancestors(doc, sel[0])[0] ?? sel[0] : null
  const rightProps = useStableHandlers<React.ComponentProps<typeof RightBar>>({
    doc: doc,
    files: files,
    zoom: view.zoom,
    onPatch: (ids, fn, merge) => run((d) => patch(d, ids, fn), { merge }),
    onAlign: alignSel,
    onPageBg: (hex) => run((d) => ({ ...d, pageBg: hex }), { merge: 'pageBg' }),
    onZoom: onZoom,
    onExport: (ids, format, scale, video) => { void onExport(ids, format, scale, video) },
    onMore: (e) => openMenu(e, sel[0] ?? null, (e.currentTarget as HTMLElement).getBoundingClientRect()),
    onImportImage: async (file) => (await importList([file])).find((f) => f.kind === 'image')?.id ?? null,
    time: selFrame ? playback.times[selFrame] ?? 0 : 0,
    onProcess: (id, op) => { void processClip(id, op) },
    onAudioTool: (id, op) => { void audioTool(id, op) },
    onFreeze: () => { if (selFrame) freezeAt(selFrame) },
    onStyleCaptions: styleAllCaptions,
    onDoc: (fn, merge) => run(fn, merge ? { merge } : undefined),
    onCommand: (cmd) => ({ autoLayout: addAutoLayout, goToMain, resetInstance, detach: detachInstance, component: makeComponent })[cmd](),
  })

  return (
    <div className={`app${home ? ' under' : ''}`}
      onPointerDownCapture={(e) => { lastArea.current = (e.target as HTMLElement).closest('.timeline-dock') ? 'timeline' : 'canvas' }}
      onPointerDown={() => { if (menu) setMenu(null); if (toolMenu) setToolMenu(null) }}>
      <LeftBar {...leftProps} />
      <Canvas
        doc={doc}
        files={files}
        commit={commit}
        view={view}
        setView={setView}
        smooth={smooth}
        tool={tool}
        setTool={setTool}
        shapeKind={shapeKind}
        editingId={editingId}
        setEditingId={setEditingId}
        cropId={cropId}
        setCropId={setCropId}
        renamingId={rename?.on === 'canvas' ? rename.id : null}
        setRenamingId={(id) => setRenamingId(id, 'canvas')}
        playback={playback}
        onSeek={seek}
        onTogglePlay={togglePlay}
        onContextMenu={(e, id) => openMenu(e, id)}
        onDropFiles={(list, at) => { void dropFiles(list, at) }}
        onPlaceFile={placeFile}
      >
        <div className={`toolbar${dockFrame ? ' raised' : ''}`} data-ui onPointerDown={(e) => e.stopPropagation()} onContextMenu={(e) => e.stopPropagation()}>
          {groups.map((g, gi) => {
            const cur = shownTool(g)
            const multi = g.items.length > 1
            return (
              <div key={g.id} className={`tool-group${gi === 2 ? ' gap-after' : ''}`}>
                <button className={`tool${g.items.some((i) => i.active) ? ' on' : ''}`} aria-label={cur.label}
                  title={cur.key ? `${cur.label}  ${cur.key}` : cur.label} onClick={() => { setToolMenu(null); cur.pick() }}>
                  {cur.icon}
                </button>
                {multi && (
                  <button className={`tool-caret${toolMenu === g.id ? ' open' : ''}`} aria-label={`More ${cur.label.toLowerCase()} tools`}
                    onClick={() => setToolMenu(toolMenu === g.id ? null : g.id)}>
                    <CaretDown size={12} />
                  </button>
                )}
                {multi && toolMenu === g.id && (
                  <div className="menu menu-up tool-menu">
                    {g.items.map((it) => (
                      <button key={it.label} className="menu-item" onClick={() => { setToolMenu(null); it.pick() }}>
                        <span className="check">{it.active && <Check size={12} />}</span>
                        <span className="menu-icon">{it.icon}</span>
                        {it.label}{it.key && <span className="kbd">{it.key}</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
        <Timeline doc={doc} files={files} frameId={dockFrame}
          time={dockFrame ? playback.times[dockFrame] ?? 0 : 0} playing={!!dockFrame && playback.playing === dockFrame}
          commit={commit} onSeek={seek} onTogglePlay={togglePlay} onSplit={splitAt} onFreeze={freezeAt}
          onAddText={addTextClip} onCaptions={(f) => { void importCaptions(f) }} onDropMedia={(f, src, t, row) => { void dropOnTimeline(f, src, t, row) }} onEditText={editTextClip} onContextMenu={(e, id) => openMenu(e, id)}
          onRecord={(f) => { void toggleRecord(f) }} recording={recording} />
        {busy ? <div className="toast" data-ui>{busy.label} · {Math.round(busy.p * 100)}%</div> : toast && <div className="toast" data-ui>{toast}</div>}
      </Canvas>
      <RightBar {...rightProps} />
      {menu && (
        <div className="menu" style={{ left: menu.x, top: menu.y }} onPointerDown={(e) => e.stopPropagation()} onContextMenu={(e) => e.preventDefault()}>
          {menu.items.map((it, i) =>
            it === 'sep' ? <div key={i} className="menu-sep" /> : (
              <button key={i} className="menu-item" disabled={it.disabled} onClick={() => { setMenu(null); it.run() }}>
                {it.label}{it.kbd && <span className="kbd">{it.kbd}</span>}
              </button>
            )
          )}
        </div>
      )}
      {videoJob && (
        <ExportDialog job={videoJob} onCancel={() => exportAbort.current?.abort()}
          onReveal={() => videoJob.path && revealFile(videoJob.path)} onClose={() => setVideoJob(null)} />
      )}
      <Home open={home} current={projectPath} canClose={doc.root.length > 0 || !!projectPath} version={homeVersion} onClose={() => setHome(false)}
        onNew={(p) => { void createProject(p) }} onOpen={(p) => openFromLibrary(p)}
        onOpenFile={() => { void openProject().then((ok) => { if (ok) setHome(false) }) }}
        onRename={libRename} onDuplicate={libDuplicate} onRemove={libRemove} />
      {welcome && <Welcome onClose={() => setWelcome(false)} />}
      {flickerOn && <FlickerPanel onClose={() => toggleFlicker(false)} />}
      {versionsOpen && (
        <VersionsDialog onClose={() => setVersionsOpen(false)} onOpen={(data) => {
          const got = parseProject(data)
          if (!got) { notify('This version could not be read'); return }
          // The project open now is kept as a version first, so opening an old one loses nothing
          const api = projectApi()
          if (api?.autosave && docRef.current.root.length) void api.autosave({ name: docRef.current.name, data: serialize(docRef.current, filesRef.current) })
          setVersionsOpen(false)
          // Opened unsaved, so it never overwrites the project file by itself; Save as keeps it
          loadDoc(got.doc, got.files, null)
          notify('Version opened. Save it to keep it as a project file')
        }} />
      )}
      <TooltipLayer />
    </div>
  )
}
