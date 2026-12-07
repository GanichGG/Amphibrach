import { loadPeaks } from './thumbs'
import { emptyDoc, makeNode, uid, type Doc, type MediaFile, type MediaKind, type SceneNode } from './model'
import { assignTracks } from './tracks'

interface Bridge { platform: string; getPathForFile?: (file: File) => string }
const bridge = (window as unknown as { amphibrach?: Bridge }).amphibrach

/** Files on disk are served by the desktop app's media:// protocol, so they survive a restart */
export const mediaUrl = (path: string): string => `media://file/${encodeURIComponent(path)}`

/** What the editor plays: the light proxy of a heavy video when there is one */
export const previewUrl = (f: MediaFile): string => (f.proxy ? mediaUrl(f.proxy) : f.url)
/** Videos heavy enough to stutter while editing get a proxy; older, smaller proxies (540 lines, which turned portrait video into a thumbnail) are made again */
export const needsProxy = (f: MediaFile): boolean => f.kind === 'video' && !!f.path && !f.proxy?.includes(' proxy 720') && (f.height > 1100 || f.width > 2000 || f.size > 300e6)

export const kindOf = (file: File): MediaKind | null =>
  file.type.startsWith('video/') ? 'video' : file.type.startsWith('audio/') ? 'audio' : file.type.startsWith('image/') ? 'image' : null

function probe(url: string, kind: MediaKind): Promise<{ width: number; height: number; duration: number }> {
  return new Promise((resolve) => {
    const done = (width: number, height: number, duration: number) => resolve({ width, height, duration: Number.isFinite(duration) ? duration : 0 })
    if (kind === 'image') {
      const img = new Image()
      img.onload = () => done(img.naturalWidth, img.naturalHeight, 0)
      img.onerror = () => done(0, 0, 0)
      img.src = url
      return
    }
    const el = document.createElement(kind === 'video' ? 'video' : 'audio')
    el.preload = 'metadata'
    el.onloadedmetadata = () => {
      const v = el as HTMLVideoElement
      done(v.videoWidth ?? 0, v.videoHeight ?? 0, el.duration)
    }
    el.onerror = () => done(0, 0, 0)
    el.src = url
  })
}

export async function importFiles(list: FileList | File[]): Promise<MediaFile[]> {
  const out: MediaFile[] = []
  for (const file of Array.from(list)) {
    const kind = kindOf(file)
    if (!kind) continue
    let path: string | null = null
    try { path = bridge?.getPathForFile?.(file) || null } catch { path = null }
    const url = path ? mediaUrl(path) : URL.createObjectURL(file)
    const meta = await probe(url, kind)
    const media: MediaFile = { id: uid(), name: file.name, kind, size: file.size, url, path, ...meta }
    // A video gets a separate sound clip only when it has sound; very large files are assumed to have it
    if (kind === 'video') media.hasAudio = file.size > 400e6 ? true : (await loadPeaks(media)) !== null
    out.push(media)
  }
  return out
}

// ---- Saving between sessions ----

const DOC_KEY = 'amphibrach.doc.v1'
const FILES_KEY = 'amphibrach.files.v1'

/** A saved document and file list made current: missing fields get defaults, old layouts are converted */
export function hydrate(doc: Doc | null, rawFiles: MediaFile[]): { doc: Doc; files: MediaFile[] } | null {
  const files = rawFiles.map((f) => (f.path ? { ...f, url: mediaUrl(f.path), missing: false } : { ...f, url: '', missing: true }))
  if (!doc || !doc.nodes || !doc.root) return null
  let oldTracks = false
  const nodes = Object.fromEntries(Object.entries(doc.nodes).map(([id, n]) => {
    const old = n as SceneNode & { fade?: number }
    if (old.track === undefined && (n.type === 'video' || n.type === 'audio')) oldTracks = true
    const node: SceneNode & { fade?: number } = { ...makeNode(n.type), ...n }
    // One "fade" for both ends became separate fade in and fade out
    if (old.fade !== undefined) {
      if (old.fadeIn === undefined) node.fadeIn = old.fade
      if (old.fadeOut === undefined) node.fadeOut = old.fade
      delete node.fade
    }
    return [id, node as SceneNode]
  }))
  let out: Doc = { ...emptyDoc(), ...doc, nodes, selection: [] }
  // Each clip used to have its own row: put them on tracks
  if (oldTracks) out = assignTracks(out)
  return { doc: out, files }
}

export function loadProject(): { doc: Doc; files: MediaFile[] } {
  try {
    const doc = JSON.parse(localStorage.getItem(DOC_KEY) ?? 'null') as Doc | null
    const got = hydrate(doc, JSON.parse(localStorage.getItem(FILES_KEY) ?? '[]') as MediaFile[])
    if (got) return got
  } catch { /* a broken save starts a fresh project */ }
  return { doc: emptyDoc(), files: [] }
}

export function saveProject(doc: Doc, files: MediaFile[]): boolean {
  try {
    localStorage.setItem(DOC_KEY, JSON.stringify({ ...doc, selection: [] }))
    localStorage.setItem(FILES_KEY, JSON.stringify(files.map((f) => ({ ...f, url: '' }))))
    return true
  } catch {
    // Storage full: the autosaved versions on disk still keep the work
    return false
  }
}

// ---- Project files on disk ----

type Res<T> = ({ ok: true } & T) | { ok: false; canceled?: boolean; error?: string }
interface ProjectBridge {
  save: (o: { path: string | null; name: string; data: string; saveAs?: boolean }) => Promise<Res<{ path: string }>>
  open: () => Promise<Res<{ path: string; data: string }>>
  read: (path: string) => Promise<Res<{ data: string }>>
  captions: () => Promise<Res<{ name: string; data: string }>>
  autosave?: (o: { name: string; data: string }) => Promise<Res<{ file: string }>>
  versions?: () => Promise<Res<{ items: { file: string; name: string; time: number; size: number }[] }>>
  readVersion?: (file: string) => Promise<Res<{ data: string }>>
  onRecovered?: (fn: () => void) => () => void
  library?: {
    list: () => Promise<Res<{ root: string; items: LibraryItem[] }>>
    create: (o: { name: string; data: string }) => Promise<Res<{ path: string }>>
    rename: (path: string, name: string) => Promise<Res<object>>
    duplicate: (path: string) => Promise<Res<{ path: string }>>
    remove: (path: string) => Promise<Res<object>>
    reveal: (path: string) => Promise<unknown>
    cover: (path: string, data: Uint8Array) => Promise<Res<object>>
    star: (path: string, on: boolean) => Promise<Res<object>>
    openRoot: () => Promise<unknown>
  }
}
/** A project as the home screen lists it */
export interface LibraryItem { path: string; name: string; modified: number; size: number; frames: number; w: number; h: number; inLibrary: boolean; cover: string | null; duration: number; starred: boolean }
interface MediaBridge {
  process: (o: { op: 'reverse' | 'stabilize' | 'denoise' | 'proxy'; path: string; duration: number; hasAudio: boolean; strength?: number; job: string }) => Promise<Res<{ path: string }>>
  saveRecording: (data: Uint8Array, ext: string) => Promise<Res<{ path: string }>>
  saveSound?: (name: string, data: Uint8Array) => Promise<Res<{ path: string }>>
  /** Part of a video with every frame a keyframe, for frame-by-frame export */
  seekable?: (path: string, from: number, to: number) => Promise<Res<{ path: string }>>
  onProgress: (fn: (p: { job: string; p: number }) => void) => () => void
}
const full = () => (window as unknown as { amphibrach?: { project?: ProjectBridge; media?: MediaBridge; testMode?: boolean } }).amphibrach
export const testMode = (): boolean => !!full()?.testMode
export const projectApi = (): ProjectBridge | undefined => full()?.project
export const mediaApi = (): MediaBridge | undefined => full()?.media

const PATH_KEY = 'amphibrach.project.path'
export const lastPath = (): string | null => localStorage.getItem(PATH_KEY)
export const rememberPath = (p: string | null): void => { if (p) localStorage.setItem(PATH_KEY, p); else localStorage.removeItem(PATH_KEY) }

export const serialize = (doc: Doc, files: MediaFile[]): string =>
  JSON.stringify({ app: 'amphibrach', version: 2, doc: { ...doc, selection: [] }, files: files.map((f) => ({ ...f, url: '' })) })

export function parseProject(data: string): { doc: Doc; files: MediaFile[] } | null {
  try {
    const raw = JSON.parse(data) as { app?: string; doc?: Doc; files?: MediaFile[] }
    if (raw.app !== 'amphibrach') return null
    return hydrate(raw.doc ?? null, raw.files ?? [])
  } catch { return null }
}

/** A new file made from a project file (a reversed or stabilized copy), probed like an import */
export async function fileFromPath(path: string, kind: MediaKind, hasAudio?: boolean): Promise<MediaFile> {
  const url = mediaUrl(path)
  const meta = await probe(url, kind)
  return { id: uid(), name: path.split(/[\\/]/).pop() ?? path, kind, size: 0, url, path, ...meta, hasAudio }
}
