// Caption files: SubRip (.srt) and WebVTT (.vtt)
export interface Cue { start: number; end: number; text: string }

/** 00:01:02,500 or 01:02.500 in seconds */
const stamp = (s: string): number | null => {
  const m = /(?:(\d+):)?(\d+):(\d+)[,.](\d+)/.exec(s.trim())
  if (!m) return null
  return (Number(m[1] ?? 0) * 3600) + Number(m[2]) * 60 + Number(m[3]) + Number(`0.${m[4]}`)
}

export function parseCaptions(text: string): Cue[] {
  const cues: Cue[] = []
  const blocks = text.replace(/\r/g, '').replace(/^﻿/, '').split(/\n{2,}/)
  for (const block of blocks) {
    const lines = block.split('\n').filter((l) => l.trim() !== '')
    const at = lines.findIndex((l) => l.includes('-->'))
    if (at < 0) continue
    const [a, b] = lines[at].split('-->')
    const start = stamp(a), end = stamp(b.split(/\s+/).filter(Boolean)[0] ?? '')
    if (start === null || end === null || end <= start) continue
    // Formatting tags (<i>, {\an8}) are dropped; the style comes from the caption's text layer
    const body = lines.slice(at + 1).join('\n').replace(/<[^>]+>/g, '').replace(/\{\[^}]*\}/g, '').trim()
    if (body) cues.push({ start, end, text: body })
  }
  return cues.sort((x, y) => x.start - y.start)
}
