// Project files (.amphi: JSON) and media processing with ffmpeg: reverse and stabilize
import { spawn } from 'child_process'
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { existsSync, mkdirSync, rmSync, statSync } from 'fs'
import { cp, readdir, readFile, rename, rm, stat, writeFile } from 'fs/promises'
import { basename, dirname, extname, join } from 'path'
import { bundledFfmpeg } from './paths'

const ffmpegPath = (): string => process.env['AMPHIBRACH_FFMPEG'] || bundledFfmpeg()
const FILTERS = [{ name: 'amphibrach project', extensions: ['amphi'] }]

type Result<T> = ({ ok: true } & T) | { ok: false; canceled?: boolean; error?: string }

/** Runs ffmpeg; resolves with the last error line on failure */
function ffmpeg(args: string[], cwd?: string, onLine?: (line: string) => void): Promise<string | null> {
  return new Promise((resolve) => {
    let last = ''
    const proc = spawn(ffmpegPath(), ['-y', '-hide_banner', '-loglevel', 'error', '-stats', ...args], { windowsHide: true, cwd })
    proc.stderr.on('data', (d: Buffer) => {
      const text = d.toString()
      for (const line of text.split(/[\r\n]+/)) if (line.trim()) { last = line.trim(); onLine?.(last) }
    })
    proc.on('error', (e) => resolve((e as NodeJS.ErrnoException).code === 'ENOENT' ? 'ffmpeg is not installed. Install it with: winget install Gyan.FFmpeg' : e.message))
    proc.on('close', (code) => resolve(code === 0 ? null : last || `ffmpeg stopped with code ${code}`))
  })
}

/** Where processed copies go: a folder next to the source, so projects keep working when moved together */
function outPath(src: string, tag: string, ext = '.mp4'): string {
  const dir = join(dirname(src), 'amphibrach media')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  const base = basename(src, extname(src))
  let i = 0
  let p: string
  do { p = join(dir, `${base} ${tag}${i ? ` ${i + 1}` : ''}${ext}`); i++ } while (existsSync(p))
  return p
}

const ENCODE = ['-c:v', 'libx264', '-preset', 'fast', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart']
/** Plays a video backwards. Long clips are reversed in pieces so memory stays small */
async function reverse(e: Electron.IpcMainInvokeEvent, src: string, duration: number, hasAudio: boolean, job: string): Promise<Result<{ path: string }>> {
  const out = outPath(src, 'reversed')
  const work = out + '.parts'
  mkdirSync(work, { recursive: true })
  try {
    const piece = 4
    const count = Math.max(1, Math.ceil(duration / piece))
    const parts: string[] = []
    for (let i = 0; i < count; i++) {
      const part = join(work, `p${String(i).padStart(4, '0')}.mp4`)
      const err = await ffmpeg(['-ss', String(i * piece), '-t', String(piece), '-i', src, '-vf', 'reverse', ...(hasAudio ? ['-af', 'areverse'] : ['-an']), ...ENCODE, part])
      if (err) return { ok: false, error: err }
      parts.push(part)
      e.sender.send('media:progress', { job, p: (i + 1) / count * 0.95 })
    }
    // The last piece plays first
    const list = parts.reverse().map((p) => `file '${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n')
    const listPath = join(work, 'list.txt')
    await writeFile(listPath, list)
    const err = await ffmpeg(['-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', '-movflags', '+faststart', out])
    if (err) return { ok: false, error: err }
    return { ok: true, path: out }
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}

/** Two passes of vid.stab: find the shake, then take it out */
async function stabilize(e: Electron.IpcMainInvokeEvent, src: string, duration: number, hasAudio: boolean, strength: number, job: string): Promise<Result<{ path: string }>> {
  const out = outPath(src, 'stabilized')
  const work = dirname(out)
  // vid.stab's file option does not take Windows drive paths well: run in the folder and use a plain name
  const trf = `stab-${Date.now()}.trf`
  try {
    const p1 = await ffmpeg(['-i', src, '-vf', `vidstabdetect=shakiness=8:accuracy=12:result=${trf}`, '-f', 'null', '-'], work, (l) => {
      const m = /time=(\d+):(\d+):([\d.]+)/.exec(l)
      if (m && duration > 0) e.sender.send('media:progress', { job, p: 0.5 * Math.min(1, (+m[1] * 3600 + +m[2] * 60 + +m[3]) / duration) })
    })
    if (p1) return { ok: false, error: p1 }
    const smooth = Math.round(5 + strength * 0.4)
    const p2 = await ffmpeg(['-i', src, '-vf', `vidstabtransform=input=${trf}:smoothing=${smooth}:zoom=0:optzoom=1,unsharp=5:5:0.6:3:3:0.3`, ...(hasAudio ? [] : ['-an']), ...ENCODE, out], work, (l) => {
      const m = /time=(\d+):(\d+):([\d.]+)/.exec(l)
      if (m && duration > 0) e.sender.send('media:progress', { job, p: 0.5 + 0.5 * Math.min(1, (+m[1] * 3600 + +m[2] * 60 + +m[3]) / duration) })
    })
    if (p2) return { ok: false, error: p2 }
    return { ok: true, path: out }
  } finally {
    await rm(join(work, trf), { force: true })
  }
}

/** Sound with the steady background noise taken out (hum, hiss, fans): a new sound file, the picture is left alone */
async function denoise(e: Electron.IpcMainInvokeEvent, src: string, duration: number, strength: number, job: string): Promise<Result<{ path: string }>> {
  const out = outPath(src, 'clean', '.m4a')
  // afftdn learns the noise floor as it goes; the gentle high-pass takes rumble below the voice
  const nr = Math.round(6 + strength * 0.24)
  const err = await ffmpeg(['-i', src, '-vn', '-af', `highpass=f=70,afftdn=nr=${nr}:nf=-30:tn=1`, '-c:a', 'aac', '-b:a', '192k', out], undefined, (l) => {
    const m = /time=(\d+):(\d+):([\d.]+)/.exec(l)
    if (m && duration > 0) e.sender.send('media:progress', { job, p: Math.min(1, (+m[1] * 3600 + +m[2] * 60 + +m[3]) / duration) })
  })
  if (err) return { ok: false, error: err }
  return { ok: true, path: out }
}

/** A light copy of a heavy video for editing: the short side is 720, whatever the orientation, a keyframe every half second so scrubbing is quick */
async function proxy(src: string): Promise<Result<{ path: string }>> {
  const out = outPath(src, 'proxy 720')
  const err = await ffmpeg(['-i', src, '-vf', "scale=w='if(gt(iw,ih),-2,min(720,iw))':h='if(gt(iw,ih),min(720,ih),-2)'", '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-g', '15', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', out])
  return err ? { ok: false, error: err } : { ok: true, path: out }
}

/**
 * A copy of part of a video where every frame is a keyframe, for export: the exporter steps through it frame by frame,
 * and a jump then decodes one picture instead of everything since the last keyframe. Kept until the app quits.
 */
const seekables = new Map<string, Promise<Result<{ path: string }>>>()
const seekableDir = () => join(app.getPath('temp'), 'amphibrach-export')
function seekable(src: string, from: number, to: number): Promise<Result<{ path: string }>> {
  let stamp = 0
  try { stamp = statSync(src).mtimeMs } catch { return Promise.resolve({ ok: false, error: 'The source file is not on disk' }) }
  const key = `${src}|${stamp}|${from.toFixed(3)}|${to.toFixed(3)}`
  const hit = seekables.get(key)
  if (hit) return hit
  const job = (async (): Promise<Result<{ path: string }>> => {
    mkdirSync(seekableDir(), { recursive: true })
    const out = join(seekableDir(), `${seekables.size}-${Date.now()}.mp4`)
    const err = await ffmpeg(['-ss', from.toFixed(3), '-i', src, '-t', (to - from).toFixed(3), '-an', '-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'fastdecode', '-crf', '14', '-g', '1', '-bf', '0', '-pix_fmt', 'yuv420p', out])
    if (err) { seekables.delete(key); return { ok: false, error: err } }
    return { ok: true, path: out }
  })()
  seekables.set(key, job)
  return job
}
app.on('will-quit', () => { try { rmSync(seekableDir(), { recursive: true, force: true }) } catch { /* in use */ } })

/** A voice recording from the microphone, saved next to the app's other recordings */
async function saveRecording(data: Uint8Array, ext: string): Promise<Result<{ path: string }>> {
  try {
    const dir = join(app.getPath('documents'), 'amphibrach', 'recordings')
    mkdirSync(dir, { recursive: true })
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    const raw = join(dir, `Voice ${stamp}.${ext}`)
    await writeFile(raw, Buffer.from(data))
    // WebM from the recorder has no duration in its header: remux to m4a so it seeks and shows its length
    const out = join(dir, `Voice ${stamp}.m4a`)
    const err = await ffmpeg(['-i', raw, '-c:a', 'aac', '-b:a', '192k', out])
    if (err) return { ok: true, path: raw }
    await rm(raw, { force: true })
    return { ok: true, path: out }
  } catch (err) {
    return { ok: false, error: (err as Error).message }
  }
}

// ---- The project library ----
// Documents/amphibrach/Projects/<name>/project.amphi: one folder per project, so a project can be copied, zipped or deleted as one thing.
// Projects opened from elsewhere stay where they are and are remembered in the recent list (userData/recent.json).
const libraryRoot = (): string => join(app.getPath('documents'), 'amphibrach', 'Projects')
const recentFile = (): string => join(app.getPath('userData'), 'recent.json')
const inLibrary = (p: string): boolean => dirname(dirname(p)) === libraryRoot()

async function readRecent(): Promise<string[]> {
  try { return (JSON.parse(await readFile(recentFile(), 'utf8')) as string[]).filter((p) => typeof p === 'string') } catch { return [] }
}
async function addRecent(path: string): Promise<void> {
  if (inLibrary(path)) return
  try {
    const list = [path, ...(await readRecent()).filter((p) => p !== path)].slice(0, 30)
    mkdirSync(dirname(recentFile()), { recursive: true })
    await writeFile(recentFile(), JSON.stringify(list), 'utf8')
  } catch { /* the recent list is a convenience */ }
}

const starredFile = (): string => join(app.getPath('userData'), 'starred.json')
async function readStarred(): Promise<string[]> {
  try { return (JSON.parse(await readFile(starredFile(), 'utf8')) as string[]).filter((p) => typeof p === 'string') } catch { return [] }
}

interface LibraryItem { path: string; name: string; modified: number; size: number; frames: number; w: number; h: number; inLibrary: boolean; cover: string | null; duration: number; starred: boolean }

/** What a project card shows, read from the file without loading media */
async function describe(path: string): Promise<LibraryItem | null> {
  try {
    const st = await stat(path)
    const raw = JSON.parse(await readFile(path, 'utf8')) as { app?: string; doc?: { name?: string; nodes?: Record<string, { type: string; parentId?: string | null; w: number; h: number; start?: number; dur?: number; inPoint?: number; outPoint?: number; speed?: number; freeze?: boolean }> } }
    if (raw.app !== 'amphibrach') return null
    const all = Object.values(raw.doc?.nodes ?? {})
    const frames = all.filter((n) => n.type === 'frame' && !n.parentId)
    // The length of the longest timeline: where the last clip ends
    const len = (n: (typeof all)[number]): number =>
      (n.type === 'video' || n.type === 'audio') && !n.freeze ? Math.max(0, ((n.outPoint ?? 0) - (n.inPoint ?? 0)) / (n.speed || 1)) : Math.max(0, n.dur ?? 0)
    const duration = Math.max(0, ...all.filter((n) => n.parentId).map((n) => (n.start ?? 0) + len(n)))
    const starred = (await readStarred()).includes(path)
    return { path, name: raw.doc?.name || basename(dirname(path)), modified: st.mtimeMs, size: st.size, frames: frames.length, w: frames[0]?.w ?? 0, h: frames[0]?.h ?? 0, inLibrary: inLibrary(path), cover: existsSync(join(dirname(path), 'cover.jpg')) ? join(dirname(path), 'cover.jpg') : null, duration, starred }
  } catch { return null }
}

/** A folder name that is free: "Name", "Name 2", "Name 3" */
function freeFolder(name: string): string {
  const base = name.replace(/[\\/:*?"<>|]/g, '_').trim().slice(0, 60) || 'Untitled project'
  let i = 1
  let dir: string
  do { dir = join(libraryRoot(), i === 1 ? base : `${base} ${i}`); i++ } while (existsSync(dir))
  return dir
}

async function writeAtomic(path: string, data: string): Promise<void> {
  const temp = `${path}.saving`
  await writeFile(temp, data, 'utf8')
  await rename(temp, path)
}

function registerLibrary(): void {
  ipcMain.handle('library:list', async (): Promise<Result<{ root: string; items: LibraryItem[] }>> => {
    try {
      const root = libraryRoot()
      const paths: string[] = []
      if (existsSync(root)) for (const d of await readdir(root, { withFileTypes: true })) if (d.isDirectory() && existsSync(join(root, d.name, 'project.amphi'))) paths.push(join(root, d.name, 'project.amphi'))
      for (const p of await readRecent()) if (existsSync(p) && !paths.includes(p)) paths.push(p)
      const items = (await Promise.all(paths.map(describe))).filter((x): x is LibraryItem => !!x).sort((a, b) => b.modified - a.modified)
      return { ok: true, root, items }
    } catch (err) { return { ok: false, error: (err as Error).message } }
  })
  ipcMain.handle('library:create', async (_e, o: { name: string; data: string }): Promise<Result<{ path: string }>> => {
    try {
      const dir = freeFolder(o.name)
      mkdirSync(dir, { recursive: true })
      const path = join(dir, 'project.amphi')
      await writeAtomic(path, o.data)
      return { ok: true, path }
    } catch (err) { return { ok: false, error: (err as Error).message } }
  })
  // A project of the library is only ever touched through its own file
  const projectFile = (p: string): boolean => basename(p) === 'project.amphi' && inLibrary(p)
  ipcMain.handle('library:rename', async (_e, path: string, name: string): Promise<Result<object>> => {
    if (!projectFile(path) && !path.endsWith('.amphi')) return { ok: false, error: 'Not a project' }
    try {
      const raw = JSON.parse(await readFile(path, 'utf8')) as { doc: { name: string } }
      raw.doc.name = name
      await writeAtomic(path, JSON.stringify(raw))
      return { ok: true }
    } catch (err) { return { ok: false, error: (err as Error).message } }
  })
  ipcMain.handle('library:duplicate', async (_e, path: string): Promise<Result<{ path: string }>> => {
    if (!projectFile(path)) return { ok: false, error: 'Only projects of the library can be duplicated' }
    try {
      const raw = JSON.parse(await readFile(path, 'utf8')) as { doc: { name: string } }
      const name = `${raw.doc.name} copy`
      const dir = freeFolder(name)
      await cp(dirname(path), dir, { recursive: true })
      raw.doc.name = name
      await writeAtomic(join(dir, 'project.amphi'), JSON.stringify(raw))
      return { ok: true, path: join(dir, 'project.amphi') }
    } catch (err) { return { ok: false, error: (err as Error).message } }
  })
  // Deleting goes to the recycle bin, so a mistake can be undone there
  ipcMain.handle('library:remove', async (_e, path: string): Promise<Result<object>> => {
    try {
      if (projectFile(path)) await shell.trashItem(dirname(path))
      else {
        const list = (await readRecent()).filter((p) => p !== path)
        await writeFile(recentFile(), JSON.stringify(list), 'utf8')
      }
      return { ok: true }
    } catch (err) { return { ok: false, error: (err as Error).message } }
  })
  // The card's picture, written beside the project when the editor is left
  ipcMain.handle('library:cover', async (_e, path: string, data: Uint8Array): Promise<Result<object>> => {
    if (!path.endsWith('.amphi') || !existsSync(path)) return { ok: false, error: 'Not a project' }
    try { await writeFile(join(dirname(path), 'cover.jpg'), Buffer.from(data)); return { ok: true } } catch (err) { return { ok: false, error: (err as Error).message } }
  })
  ipcMain.handle('library:star', async (_e, path: string, on: boolean): Promise<Result<object>> => {
    try {
      const list = (await readStarred()).filter((p) => p !== path)
      if (on) list.push(path)
      mkdirSync(dirname(starredFile()), { recursive: true })
      await writeFile(starredFile(), JSON.stringify(list), 'utf8')
      return { ok: true }
    } catch (err) { return { ok: false, error: (err as Error).message } }
  })
  ipcMain.handle('library:reveal', (_e, path: string) => { shell.showItemInFolder(path) })
  ipcMain.handle('library:openRoot', async () => { mkdirSync(libraryRoot(), { recursive: true }); await shell.openPath(libraryRoot()) })
}

export function registerProject(): void {
  registerLibrary()
  const win = (e: Electron.IpcMainInvokeEvent) => BrowserWindow.fromWebContents(e.sender)!

  ipcMain.handle('project:save', async (e, o: { path: string | null; name: string; data: string; saveAs?: boolean }): Promise<Result<{ path: string }>> => {
    let path = o.path
    if (!path || o.saveAs) {
      const r = await dialog.showSaveDialog(win(e), { title: 'Save project', defaultPath: `${o.name.replace(/[\\/:*?"<>|]/g, '_')}.amphi`, filters: FILTERS })
      if (r.canceled || !r.filePath) return { ok: false, canceled: true }
      path = r.filePath
    }
    try {
      // Written next to the file first, so a crash never leaves half a project
      const temp = `${path}.saving`
      await writeFile(temp, o.data, 'utf8')
      await rename(temp, path)
      void addRecent(path)
      return { ok: true, path }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  })

  // Autosave versions: a copy of the project every minute or so, kept in the app's folder, newest 30 kept
  const autoDir = () => join(app.getPath('userData'), 'autosave')
  ipcMain.handle('autosave:write', async (_e, o: { name: string; data: string }): Promise<Result<{ file: string }>> => {
    try {
      const dir = autoDir()
      mkdirSync(dir, { recursive: true })
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      const file = `${stamp}__${o.name.replace(/[\\/:*?"<>|_]/g, '-').slice(0, 60)}.amphi`
      const temp = join(dir, `${file}.saving`)
      await writeFile(temp, o.data, 'utf8')
      await rename(temp, join(dir, file))
      const all = (await readdir(dir)).filter((f) => f.endsWith('.amphi')).sort()
      for (const old of all.slice(0, Math.max(0, all.length - 30))) await rm(join(dir, old), { force: true })
      return { ok: true, file }
    } catch (err) { return { ok: false, error: (err as Error).message } }
  })
  ipcMain.handle('autosave:list', async (): Promise<Result<{ items: { file: string; name: string; time: number; size: number }[] }>> => {
    try {
      const dir = autoDir()
      if (!existsSync(dir)) return { ok: true, items: [] }
      const files = (await readdir(dir)).filter((f) => f.endsWith('.amphi')).sort().reverse()
      const items = await Promise.all(files.map(async (file) => {
        const st = await stat(join(dir, file))
        return { file, name: file.split('__')[1]?.replace(/\.amphi$/, '') ?? file, time: st.mtimeMs, size: st.size }
      }))
      return { ok: true, items }
    } catch (err) { return { ok: false, error: (err as Error).message } }
  })
  ipcMain.handle('autosave:read', async (_e, file: string): Promise<Result<{ data: string }>> => {
    if (basename(file) !== file || !file.endsWith('.amphi')) return { ok: false, error: 'Bad name' }
    try { return { ok: true, data: await readFile(join(autoDir(), file), 'utf8') } } catch (err) { return { ok: false, error: (err as Error).message } }
  })

  ipcMain.handle('project:open', async (e): Promise<Result<{ path: string; data: string }>> => {
    const r = await dialog.showOpenDialog(win(e), { title: 'Open project', filters: FILTERS, properties: ['openFile'] })
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true }
    try {
      void addRecent(r.filePaths[0])
      return { ok: true, path: r.filePaths[0], data: await readFile(r.filePaths[0], 'utf8') }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  })

  ipcMain.handle('project:read', async (_e, path: string): Promise<Result<{ data: string }>> => {
    try { return { ok: true, data: await readFile(path, 'utf8') } } catch (err) { return { ok: false, error: (err as Error).message } }
  })

  ipcMain.handle('media:process', async (e, o: { op: 'reverse' | 'stabilize' | 'denoise' | 'proxy'; path: string; duration: number; hasAudio: boolean; strength?: number; job: string }) => {
    if (!existsSync(o.path)) return { ok: false, error: 'The source file is not on disk' }
    if (o.op === 'denoise') return denoise(e, o.path, o.duration, o.strength ?? 50, o.job)
    if (o.op === 'proxy') return proxy(o.path)
    return o.op === 'reverse' ? reverse(e, o.path, o.duration, o.hasAudio, o.job) : stabilize(e, o.path, o.duration, o.hasAudio, o.strength ?? 50, o.job)
  })

  ipcMain.handle('media:seekable', (_e, path: string, from: number, to: number) => seekable(path, Math.max(0, from), Math.max(from + 0.05, to)))
  // Library sound effects: written once into the user's documents, then reused
  ipcMain.handle('media:saveSound', async (_e, name: string, data: Uint8Array): Promise<Result<{ path: string }>> => {
    try {
      const dir = join(app.getPath('documents'), 'amphibrach', 'sounds')
      mkdirSync(dir, { recursive: true })
      const path = join(dir, `${name.replace(/[^\w -]/g, '_')}.wav`)
      if (!existsSync(path)) await writeFile(path, Buffer.from(data))
      return { ok: true, path }
    } catch (err) { return { ok: false, error: (err as Error).message } }
  })
  ipcMain.handle('media:saveRecording', (_e, data: Uint8Array, ext: string) => saveRecording(data, /^[a-z0-9]{2,5}$/.test(ext) ? ext : 'webm'))

  ipcMain.handle('captions:open', async (e): Promise<Result<{ name: string; data: string }>> => {
    const r = await dialog.showOpenDialog(win(e), { title: 'Import captions', filters: [{ name: 'Captions', extensions: ['srt', 'vtt'] }], properties: ['openFile'] })
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true }
    try { return { ok: true, name: basename(r.filePaths[0]), data: await readFile(r.filePaths[0], 'utf8') } } catch (err) { return { ok: false, error: (err as Error).message } }
  })
}

