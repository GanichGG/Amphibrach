// Filmstrip thumbnails and audio peaks for timeline clips, made once per file and cached
import { useEffect, useState } from 'react'
import type { MediaFile } from './model'

export interface Filmstrip { urls: string[]; step: number }

const strips = new Map<string, Promise<Filmstrip | null>>()
const peaksCache = new Map<string, Promise<Peaks | null>>()

/** Max absolute sample per 1/PEAK_RATE second */
export const PEAK_RATE = 100
export interface Peaks { data: Float32Array; duration: number }

function seek(v: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => { v.removeEventListener('seeked', done); resolve() }
    v.addEventListener('seeked', done)
    v.currentTime = t
  })
}

async function makeFilmstrip(file: MediaFile): Promise<Filmstrip | null> {
  if (file.kind !== 'video' || file.missing || !file.duration) return null
  const v = document.createElement('video')
  v.crossOrigin = 'anonymous'
  v.muted = true
  v.preload = 'auto'
  v.src = file.proxy ? `media://file/${encodeURIComponent(file.proxy)}` : file.url
  await new Promise<void>((resolve, reject) => { v.onloadeddata = () => resolve(); v.onerror = () => reject(new Error('load')) })
  // About one picture per second, at most 80 per file
  const count = Math.max(1, Math.min(80, Math.ceil(file.duration)))
  const step = file.duration / count
  const h = 54, w = Math.round((h * (file.width || 16)) / (file.height || 9))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  const urls: string[] = []
  for (let i = 0; i < count; i++) {
    await seek(v, Math.min(file.duration - 0.01, (i + 0.5) * step))
    ctx.drawImage(v, 0, 0, w, h)
    urls.push(canvas.toDataURL('image/jpeg', 0.6))
  }
  v.removeAttribute('src')
  v.load()
  return { urls, step }
}

async function makePeaks(file: MediaFile): Promise<Peaks | null> {
  // Decoding loads the whole file into memory: skip very large ones
  if (file.kind === 'image' || file.missing || file.size > 400e6) return null
  const buf = await (await fetch(file.url)).arrayBuffer()
  const ctx = new AudioContext()
  try {
    const audio = await ctx.decodeAudioData(buf)
    const per = Math.max(1, Math.floor(audio.sampleRate / PEAK_RATE))
    const n = Math.ceil(audio.length / per)
    const data = new Float32Array(n)
    for (let c = 0; c < audio.numberOfChannels; c++) {
      const ch = audio.getChannelData(c)
      for (let i = 0; i < n; i++) {
        let m = data[i]
        const end = Math.min(ch.length, (i + 1) * per)
        for (let j = i * per; j < end; j += 4) { const a = Math.abs(ch[j]); if (a > m) m = a }
        data[i] = m
      }
    }
    return { data, duration: audio.duration }
  } finally {
    void ctx.close()
  }
}

function useCached<T>(map: Map<string, Promise<T | null>>, make: (f: MediaFile) => Promise<T | null>, file: MediaFile | undefined): T | null {
  const [value, setValue] = useState<T | null>(null)
  useEffect(() => {
    if (!file) { setValue(null); return }
    let alive = true
    if (!map.has(file.id)) map.set(file.id, make(file).catch(() => null))
    void map.get(file.id)!.then((v) => { if (alive) setValue(v) })
    return () => { alive = false }
  }, [file?.id, file?.url]) // eslint-disable-line react-hooks/exhaustive-deps
  return value
}

export const useFilmstrip = (file: MediaFile | undefined): Filmstrip | null => useCached(strips, makeFilmstrip, file)
/** Audio peaks of a file, decoded once; null when it has no sound */
export function loadPeaks(file: MediaFile): Promise<Peaks | null> {
  if (!peaksCache.has(file.id)) peaksCache.set(file.id, makePeaks(file).catch(() => null))
  return peaksCache.get(file.id)!
}

export const usePeaks = (file: MediaFile | undefined): Peaks | null => useCached(peaksCache, makePeaks, file)
