import { app, BrowserWindow, Menu, nativeTheme, protocol, screen } from 'electron'
import { resourcePath } from './paths'
import { createReadStream, statSync } from 'fs'
import { extname, join } from 'path'
import { Readable } from 'stream'
import { registerExport, stopExport } from './exportVideo'
import { registerProject } from './project'

const isDev = !!process.env['ELECTRON_RENDERER_URL']
// Automated tests run with their own profile, so the user's open project is never touched
if (process.env['AMPHIBRACH_TEST_PROFILE']) {
  app.setPath('userData', process.env['AMPHIBRACH_TEST_PROFILE'])
  // The test library lives in the test profile, not in the user's Documents
  app.setPath('documents', join(process.env['AMPHIBRACH_TEST_PROFILE'], 'docs'))
}
// A test window sits off screen; it still has to draw every frame
if (process.env['AMPHIBRACH_TEST_PROFILE']) app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')

// Chromium's media decoder logs harmless notes (such as "Unsupported pixel format: -1" while it probes a file) to the terminal; only fatal ones are kept
app.commandLine.appendSwitch('log-level', '3')

// media://file/<encoded absolute path> serves local video, audio and images, with byte ranges so video can seek
protocol.registerSchemesAsPrivileged([
  { scheme: 'media', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true, corsEnabled: true } }
])

const mime: Record<string, string> = {
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml'
}

function serveMedia(request: Request): Response {
  const path = decodeURIComponent(new URL(request.url).pathname.slice(1))
  let size: number
  try { size = statSync(path).size } catch { return new Response('Not found', { status: 404 }) }
  const type = mime[extname(path).toLowerCase()] ?? 'application/octet-stream'
  const range = /bytes=(\d*)-(\d*)/.exec(request.headers.get('range') ?? '')
  if (!range) {
    const body = Readable.toWeb(createReadStream(path)) as ReadableStream
    return new Response(body, { headers: { 'Content-Type': type, 'Content-Length': String(size), 'Accept-Ranges': 'bytes', 'Access-Control-Allow-Origin': '*' } })
  }
  const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))
  const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1
  const body = Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream
  return new Response(body, {
    status: 206,
    headers: { 'Content-Type': type, 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes', 'Access-Control-Allow-Origin': '*' }
  })
}

function createWindow(): void {
  const { workAreaSize } = screen.getPrimaryDisplay()

  const win = new BrowserWindow({
    width: Math.round(workAreaSize.width * 0.9),
    height: Math.round(workAreaSize.height * 0.9),
    minWidth: 1100,
    minHeight: 640,
    backgroundColor: '#121212',
    icon: resourcePath('icon.png'),
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: false
    }
  })

  // No default menu: its accelerators (Ctrl+Z, Ctrl+=, Ctrl+R…) would take the app's own shortcuts.
  // In dev, F12 opens DevTools and Ctrl+R reloads.
  if (isDev) {
    win.webContents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown') return
      if (input.key === 'F12') { win.webContents.toggleDevTools(); event.preventDefault() }
      if (input.control && input.key.toLowerCase() === 'r') { win.webContents.reload(); event.preventDefault() }
    })
  }

  // Local fonts for the font menu
  // The microphone is allowed for voice recording; Windows still asks the user the first time
  win.webContents.session.setPermissionRequestHandler((_wc, permission, done, details) =>
    done((permission as string) === 'local-fonts' || permission === 'clipboard-sanitized-write' || (permission === 'media' && !!details && 'mediaTypes' in details && (details.mediaTypes ?? []).every((t) => t === 'audio'))))
  win.webContents.session.setPermissionCheckHandler((_wc, permission) => (permission as string) === 'local-fonts' || permission === 'clipboard-sanitized-write' || permission === 'media')

  // A crashed or killed page comes back on its own; the project returns from the app's backup
  win.webContents.on('render-process-gone', (_e, details) => {
    if (details.reason === 'clean-exit' || win.isDestroyed()) return
    console.error(`Page ${details.reason}, reloading`)
    win.webContents.once('did-finish-load', () => { if (!win.isDestroyed()) win.webContents.send('app:recovered') })
    win.webContents.reload()
  })

  // Show only after the first paint, so the window never opens white
  // Automated test runs (a test profile) stay silent and off screen
  const testRun = !!process.env['AMPHIBRACH_TEST_PROFILE']
  if (testRun) { win.webContents.setAudioMuted(true); win.webContents.setBackgroundThrottling(false) }
  win.once('ready-to-show', () => { if (testRun) { win.setPosition(-5000, 0); win.showInactive() } else win.show() })

  if (isDev) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL']!)
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

Menu.setApplicationMenu(null)
// Dark native theme: Chromium fills not-yet-painted areas with the theme base instead of white
nativeTheme.themeSource = 'dark'

app.whenReady().then(() => {
  protocol.handle('media', serveMedia)
  registerExport()
  registerProject()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', stopExport)

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
