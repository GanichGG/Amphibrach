import { contextBridge, ipcRenderer, webUtils } from 'electron'

contextBridge.exposeInMainWorld('amphibrach', {
  platform: process.platform,
  /** Automated runs start in the editor, not on the home screen */
  testMode: !!process.env['AMPHIBRACH_TEST_PROFILE'] && !process.env['AMPHIBRACH_SHOW_START'],
  /** Absolute path of a file picked or dropped in the window */
  getPathForFile: (file: File): string => webUtils.getPathForFile(file),
  project: {
    save: (o: unknown) => ipcRenderer.invoke('project:save', o),
    open: () => ipcRenderer.invoke('project:open'),
    read: (path: string) => ipcRenderer.invoke('project:read', path),
    captions: () => ipcRenderer.invoke('captions:open'),
    autosave: (o: unknown) => ipcRenderer.invoke('autosave:write', o),
    versions: () => ipcRenderer.invoke('autosave:list'),
    readVersion: (file: string) => ipcRenderer.invoke('autosave:read', file),
    library: {
      list: () => ipcRenderer.invoke('library:list'),
      create: (o: unknown) => ipcRenderer.invoke('library:create', o),
      rename: (path: string, name: string) => ipcRenderer.invoke('library:rename', path, name),
      duplicate: (path: string) => ipcRenderer.invoke('library:duplicate', path),
      remove: (path: string) => ipcRenderer.invoke('library:remove', path),
      reveal: (path: string) => ipcRenderer.invoke('library:reveal', path),
      star: (path: string, on: boolean) => ipcRenderer.invoke('library:star', path, on),
      cover: (path: string, data: Uint8Array) => ipcRenderer.invoke('library:cover', path, data),
      openRoot: () => ipcRenderer.invoke('library:openRoot')
    },
    /** The window was reloaded after its page crashed */
    onRecovered: (fn: () => void) => { const h = () => fn(); ipcRenderer.on('app:recovered', h); return () => { ipcRenderer.removeListener('app:recovered', h) } }
  },
  /** Reverse or stabilize a video into a new file; progress arrives through onProgress */
  media: {
    process: (o: unknown) => ipcRenderer.invoke('media:process', o),
    saveRecording: (data: Uint8Array, ext: string) => ipcRenderer.invoke('media:saveRecording', data, ext),
    saveSound: (name: string, data: Uint8Array) => ipcRenderer.invoke('media:saveSound', name, data),
    seekable: (path: string, from: number, to: number) => ipcRenderer.invoke('media:seekable', path, from, to),
    onProgress: (fn: (p: { job: string; p: number }) => void) => {
      const h = (_e: unknown, p: { job: string; p: number }) => fn(p)
      ipcRenderer.on('media:progress', h)
      return () => { ipcRenderer.removeListener('media:progress', h) }
    }
  },
  /** MP4 export: start asks where to save and starts ffmpeg; then frames, then finish (or cancel) */
  exportVideo: {
    start: (options: unknown) => ipcRenderer.invoke('export:start', options),
    frame: (pixels: Uint8Array) => ipcRenderer.invoke('export:frame', pixels),
    finish: () => ipcRenderer.invoke('export:finish'),
    cancel: () => ipcRenderer.invoke('export:cancel'),
    reveal: (path: string) => ipcRenderer.invoke('export:reveal', path)
  }
})
