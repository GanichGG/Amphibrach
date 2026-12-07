// Files shipped next to the app: the installer puts them in resources/, in development they live in the project
import { app } from 'electron'
import { existsSync } from 'fs'
import { join } from 'path'

export const resourcePath = (...parts: string[]): string =>
  app.isPackaged ? join(process.resourcesPath, ...parts) : join(__dirname, '../../resources', ...parts)

/** The ffmpeg that ships with the app; falls back to one on PATH (development without the bundled copy) */
export function bundledFfmpeg(): string {
  const p = app.isPackaged ? join(process.resourcesPath, 'ffmpeg', 'ffmpeg.exe') : resourcePath('ffmpeg', 'ffmpeg.exe')
  return existsSync(p) ? p : 'ffmpeg'
}
