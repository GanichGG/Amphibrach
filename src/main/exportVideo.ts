// MP4 export: the renderer draws each frame and sends its pixels here; ffmpeg encodes them
// and mixes the sound straight from the source files (trim, speed, volume, fades, timing).
import { spawn, type ChildProcessWithoutNullStreams } from 'child_process'
import { BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { rename, unlink } from 'fs'
import { resolve as resolvePath } from 'path'
import { bundledFfmpeg } from './paths'

export interface ExportAudioClip {
  path: string
  /** Seconds on the frame's timeline */
  start: number
  inPoint: number
  outPoint: number
  speed: number
  gain: number
  /** Volume over the clip as an ffmpeg expression of t; overrides gain */
  gainExpr?: string
  fadeIn: number
  fadeOut: number
}

export type VideoCodec = 'h264' | 'hevc' | 'av1' | 'vp9' | 'prores' | 'gif' | 'mp3' | 'wav'

export interface ExportStart {
  name: string
  codec: VideoCodec
  width: number
  height: number
  fps: number
  duration: number
  quality: 'high' | 'standard' | 'small'
  audio: ExportAudioClip[]
  /** Every file the project reads: the export may not overwrite one */
  sources: string[]
}

export type ExportResult = { ok: true; path: string } | { ok: false; canceled?: boolean; error?: string }

interface Job { proc: ChildProcessWithoutNullStreams; path: string; temp: string; log: string; closed: Promise<number | null>; failed: Error | null }
let job: Job | null = null

const ffmpegPath = (): string => process.env['AMPHIBRACH_FFMPEG'] || bundledFfmpeg()
const sec = (v: number): string => (Math.round(v * 1000) / 1000).toString()

/** Container, file type and whether pictures are encoded, per codec */
export const CODECS: Record<VideoCodec, { ext: string; format: string; label: string; video: boolean; audio: boolean }> = {
  h264: { ext: 'mp4', format: 'mp4', label: 'MP4 video', video: true, audio: true },
  hevc: { ext: 'mp4', format: 'mp4', label: 'MP4 video', video: true, audio: true },
  av1: { ext: 'mp4', format: 'mp4', label: 'MP4 video', video: true, audio: true },
  vp9: { ext: 'webm', format: 'webm', label: 'WebM video', video: true, audio: true },
  prores: { ext: 'mov', format: 'mov', label: 'QuickTime movie', video: true, audio: true },
  gif: { ext: 'gif', format: 'gif', label: 'GIF animation', video: true, audio: false },
  mp3: { ext: 'mp3', format: 'mp3', label: 'MP3 audio', video: false, audio: true },
  wav: { ext: 'wav', format: 'wav', label: 'WAV audio', video: false, audio: true }
}

/** atempo takes 0.5 to 100 per step: slower speeds chain several */
function tempo(speed: number): string[] {
  const out: string[] = []
  let s = speed
  while (s < 0.5) { out.push('atempo=0.5'); s /= 0.5 }
  if (Math.abs(s - 1) > 1e-6) out.push(`atempo=${s.toFixed(4)}`)
  return out
}

function videoCodecArgs(o: ExportStart): string[] {
  const q = { high: 0, standard: 1, small: 2 }[o.quality]
  switch (o.codec) {
    case 'h264': return ['-c:v', 'libx264', '-preset', 'medium', '-crf', String([17, 21, 26][q]), '-pix_fmt', 'yuv420p']
    case 'hevc': return ['-c:v', 'libx265', '-preset', 'medium', '-crf', String([20, 24, 28][q]), '-pix_fmt', 'yuv420p', '-tag:v', 'hvc1', '-x265-params', 'log-level=error']
    case 'av1': return ['-c:v', 'libsvtav1', '-preset', '8', '-crf', String([24, 30, 38][q]), '-pix_fmt', 'yuv420p']
    case 'vp9': return ['-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', String([24, 31, 38][q]), '-row-mt', '1', '-deadline', 'good', '-cpu-used', '4', '-pix_fmt', 'yuv420p']
    case 'prores': return ['-c:v', 'prores_ks', '-profile:v', '3', '-vendor', 'apl0', '-pix_fmt', 'yuv422p10le']
    default: return []
  }
}

function audioCodecArgs(codec: VideoCodec): string[] {
  switch (codec) {
    case 'vp9': return ['-c:a', 'libopus', '-b:a', '160k']
    case 'prores': case 'wav': return ['-c:a', 'pcm_s16le']
    case 'mp3': return ['-c:a', 'libmp3lame', '-b:a', '256k']
    default: return ['-c:a', 'aac', '-b:a', '192k']
  }
}

export function buildArgs(o: ExportStart, path: string): string[] {
  const kind = CODECS[o.codec]
  const args = ['-y', '-hide_banner', '-loglevel', 'error']
  if (kind.video) args.push('-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${o.width}x${o.height}`, '-r', String(o.fps), '-i', 'pipe:0')
  const first = kind.video ? 1 : 0
  const audio = kind.audio ? o.audio : []
  const chains: string[] = []
  audio.forEach((a, i) => {
    const srcLen = Math.max(0.01, a.outPoint - a.inPoint)
    const len = srcLen / a.speed
    args.push('-ss', sec(a.inPoint), '-t', sec(srcLen), '-i', a.path)
    // Volume keyframes and transition crossfades come as an expression of the clip's own time
    const f = [...tempo(a.speed), a.gainExpr ? `volume='${a.gainExpr}':eval=frame` : `volume=${a.gain.toFixed(4)}`]
    if (a.fadeIn > 0) f.push(`afade=t=in:st=0:d=${sec(Math.min(a.fadeIn, len))}`)
    if (a.fadeOut > 0) f.push(`afade=t=out:st=${sec(Math.max(0, len - a.fadeOut))}:d=${sec(Math.min(a.fadeOut, len))}`)
    if (a.start > 0) f.push(`adelay=${Math.round(a.start * 1000)}:all=1`)
    // Every input starts at zero, or the mix would begin at the latest one
    f.push('aresample=async=1:first_pts=0')
    chains.push(`[${i + first}:a]${f.join(',')}[a${i}]`)
  })
  const graph: string[] = [...chains]
  if (chains.length) {
    // Silence fills the sound up to exactly the video's length
    const pad = `apad=whole_dur=${sec(o.duration)},atrim=end=${sec(o.duration)}`
    graph.push(chains.length === 1 ? `[a0]${pad}[aout]` : `${audio.map((_, i) => `[a${i}]`).join('')}amix=inputs=${chains.length}:normalize=0:dropout_transition=0,${pad}[aout]`)
  }
  // GIF: one palette made from the whole clip keeps colors clean
  if (o.codec === 'gif') graph.push('[0:v]split[g1][g2];[g1]palettegen=stats_mode=diff[pal];[g2][pal]paletteuse=dither=bayer:bayer_scale=4[vout]')
  if (graph.length) args.push('-filter_complex', graph.join(';'))
  if (kind.video) args.push('-map', o.codec === 'gif' ? '[vout]' : '0:v', ...videoCodecArgs(o), '-r', String(o.fps))
  if (chains.length) args.push('-map', '[aout]', ...audioCodecArgs(o.codec))
  if (kind.format === 'mp4' || kind.format === 'mov') args.push('-movflags', '+faststart')
  // The file is written under a temporary name: the format cannot come from its extension
  args.push('-t', sec(o.duration), '-f', kind.format, path)
  return args
}

function stop(remove: boolean): void {
  const j = job
  job = null
  if (!j) return
  j.proc.stdin.destroy()
  j.proc.kill('SIGKILL')
  if (remove) void j.closed.then(() => unlink(j.temp, () => {}))
}

export function registerExport(): void {
  ipcMain.handle('export:start', async (e, o: ExportStart): Promise<ExportResult> => {
    stop(true)
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined
    const safe = o.name.replace(/[\\/:*?"<>|]/g, '_') || 'Video'
    const kind = CODECS[o.codec]
    // "-export" keeps the suggested name off the source file a frame is often named after
    const options = { defaultPath: `${safe}-export.${kind.ext}`, filters: [{ name: kind.label, extensions: [kind.ext] }] }
    // Automated tests name the file instead of answering the dialog
    const fixed = process.env['AMPHIBRACH_TEST_EXPORT']
    const pick = fixed ? { canceled: false, filePath: fixed } : await (win ? dialog.showSaveDialog(win, options) : dialog.showSaveDialog(options))
    if (pick.canceled || !pick.filePath) return { ok: false, canceled: true }

    const path = pick.filePath
    const same = (a: string, b: string) => resolvePath(a).toLowerCase() === resolvePath(b).toLowerCase()
    if (o.sources.some((src) => same(src, path))) {
      return { ok: false, error: 'This file is used in the project, so the export cannot replace it. Choose another name' }
    }
    // Written under a temporary name and renamed when done: a failed or canceled export leaves no broken file
    const temp = `${path}.part`
    let proc: ChildProcessWithoutNullStreams
    try {
      proc = spawn(ffmpegPath(), buildArgs(o, temp), { windowsHide: true, env: { ...process.env, SVT_LOG: '1' } })
    } catch {
      return { ok: false, error: 'ffmpeg could not start' }
    }
    const j: Job = { proc, path, temp, log: '', failed: null, closed: Promise.resolve(null) }
    j.closed = new Promise((resolve) => proc.once('close', (code) => resolve(code)))
    proc.stderr.on('data', (d: Buffer) => { j.log = (j.log + d.toString()).slice(-4000) })
    proc.stdin.on('error', (err) => { j.failed = err })
    // Spawn failures (ffmpeg missing) arrive as an event
    const started = await new Promise<Error | null>((resolve) => {
      proc.once('error', (err) => resolve(err))
      proc.once('spawn', () => resolve(null))
    })
    if (started) {
      return { ok: false, error: (started as NodeJS.ErrnoException).code === 'ENOENT'
        ? 'ffmpeg is not installed. Install it with: winget install Gyan.FFmpeg, then restart the app'
        : `ffmpeg could not start: ${started.message}` }
    }
    job = j
    return { ok: true, path }
  })

  // One frame of RGBA pixels; resolves once ffmpeg has taken it, so the renderer never runs far ahead
  ipcMain.handle('export:frame', (_e, data: Uint8Array): Promise<boolean> => new Promise((resolve) => {
    const j = job
    if (!j || j.failed || j.proc.exitCode !== null) { resolve(false); return }
    const ok = j.proc.stdin.write(Buffer.from(data.buffer, data.byteOffset, data.byteLength))
    if (ok) resolve(true)
    else j.proc.stdin.once('drain', () => resolve(true))
  }))

  ipcMain.handle('export:finish', async (): Promise<ExportResult> => {
    const j = job
    if (!j) return { ok: false, canceled: true }
    j.proc.stdin.end()
    const code = await j.closed
    job = null
    if (code === 0) {
      const moved = await new Promise<NodeJS.ErrnoException | null>((done) => rename(j.temp, j.path, done))
      if (!moved) return { ok: true, path: j.path }
      unlink(j.temp, () => {})
      return { ok: false, error: `The video was made but could not be saved as ${j.path}: ${moved.code === 'EBUSY' || moved.code === 'EPERM' ? 'the file is open in another program' : moved.message}` }
    }
    unlink(j.temp, () => {})
    const last = j.log.trim().split('\n').slice(-3).join(' ')
    return { ok: false, error: last || `ffmpeg stopped with code ${code}` }
  })

  ipcMain.handle('export:cancel', () => { stop(true) })
  ipcMain.handle('export:reveal', (_e, path: string) => { shell.showItemInFolder(path) })
}

/** Kills a running export when the app quits */
export const stopExport = (): void => stop(true)
