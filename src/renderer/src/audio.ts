// Sound analysis on decoded peaks: musical beats, and where people speak (for lowering music under a voice)
import { PEAK_RATE, type Peaks } from './thumbs'
import { clipEnd, nodeDuration, srcAt, type Key, type SceneNode } from './model'

/**
 * Beats between `from` and `to` seconds of the source: the tempo is found from how the loudness rises repeat,
 * then the beat grid is laid over the strongest hits and each beat is pulled onto the hit next to it
 */
export function detectBeats(peaks: Peaks, from: number, to: number): number[] {
  const d = peaks.data
  const a = Math.max(0, Math.floor(from * PEAK_RATE)), b = Math.min(d.length, Math.ceil(to * PEAK_RATE))
  const n = b - a
  if (n < PEAK_RATE * 2) return []
  // Onsets: how much louder each 10 ms step is than the 50 ms before it
  const onset = new Float32Array(n)
  for (let i = 5; i < n; i++) {
    let prev = 0
    for (let j = 1; j <= 5; j++) prev += d[a + i - j]
    onset[i] = Math.max(0, d[a + i] - prev / 5)
  }
  // Tempo between 60 and 180 beats a minute: the lag where onsets line up with themselves best
  let bestLag = 50, bestScore = -1
  for (let lag = Math.round(PEAK_RATE / 3); lag <= PEAK_RATE; lag++) {
    let s = 0
    for (let i = lag; i < n; i++) s += onset[i] * onset[i - lag]
    // A slight pull towards about 120 bpm, where most music sits, settles half and double tempo
    s *= 1 - 0.25 * Math.abs(Math.log2(lag / 50))
    if (s > bestScore) { bestScore = s; bestLag = lag }
  }
  // Phase: the grid offset that lands on the most onset
  let bestPhase = 0, phaseScore = -1
  for (let ph = 0; ph < bestLag; ph++) {
    let s = 0
    for (let i = ph; i < n; i += bestLag) s += onset[i] + 0.5 * (onset[i - 1] ?? 0) + 0.5 * (onset[i + 1] ?? 0)
    if (s > phaseScore) { phaseScore = s; bestPhase = ph }
  }
  const beats: number[] = []
  const reach = 4
  for (let i = bestPhase; i < n; i += bestLag) {
    let at = i, top = onset[i]
    for (let j = Math.max(0, i - reach); j <= Math.min(n - 1, i + reach); j++) if (onset[j] > top) { top = onset[j]; at = j }
    beats.push(Math.round(((a + at) / PEAK_RATE) * 1000) / 1000)
  }
  return beats
}

/** Spans of frame time where a clip is loud enough to be speech, from its peaks */
export function voiceSpans(c: SceneNode, peaks: Peaks): [number, number][] {
  const len = nodeDuration(c)
  const step = 0.05
  const level: number[] = []
  for (let l = 0; l < len; l += step) {
    const s = c.inPoint + srcAt(c, l), e = c.inPoint + srcAt(c, l + step)
    let m = 0
    for (let i = Math.floor(s * PEAK_RATE); i <= Math.ceil(e * PEAK_RATE) && i < peaks.data.length; i++) m = Math.max(m, peaks.data[i] ?? 0)
    level.push(m)
  }
  if (!level.length) return []
  // Speech is loud next to the clip's own quiet parts: the threshold sits between its floor and its typical level
  const sorted = [...level].sort((x, y) => x - y)
  const floor = sorted[Math.floor(sorted.length * 0.1)], mid = sorted[Math.floor(sorted.length * 0.6)]
  const th = Math.max(0.02, floor + (mid - floor) * 0.35)
  const spans: [number, number][] = []
  level.forEach((v, i) => {
    if (v < th) return
    const t0 = c.start + i * step, t1 = t0 + step
    const last = spans[spans.length - 1]
    // Short pauses between words keep the music down
    if (last && t0 - last[1] < 0.5) last[1] = t1
    else spans.push([t0, t1])
  })
  return spans.filter(([x, y]) => y - x >= 0.25)
}

/**
 * Volume keyframes that lower `music` by `depth` dB wherever someone speaks, easing down and back up over `ramp` seconds
 */
export function duckKeys(music: SceneNode, spans: [number, number][], depth = 12, ramp = 0.3): Key[] {
  const base = music.volume
  const len = nodeDuration(music)
  const merged: [number, number][] = []
  for (const [x, y] of [...spans].sort((p, q) => p[0] - q[0])) {
    const s = Math.max(0, x - music.start - ramp), e = Math.min(len, y - music.start + ramp)
    if (e <= 0 || s >= len) continue
    const last = merged[merged.length - 1]
    if (last && s - last[1] < ramp * 2) last[1] = Math.max(last[1], e)
    else merged.push([s, e])
  }
  const keys: Key[] = []
  const r = (v: number) => Math.round(v * 1000) / 1000
  for (const [s, e] of merged) {
    const down = Math.min(e, s + ramp), up = Math.max(down, e - ramp)
    keys.push({ t: r(s), v: base, ease: 'smooth' }, { t: r(down), v: base - depth, ease: 'smooth' }, { t: r(up), v: base - depth, ease: 'smooth' }, { t: r(e), v: base, ease: 'smooth' })
  }
  // Keys at the same moment (a span at the clip's edge) keep the later one
  return keys.filter((k, i) => !keys.slice(i + 1).some((q) => Math.abs(q.t - k.t) < 0.005))
}

/** Clips in a frame whose sound counts as voice for ducking: everything sounding except the music itself */
export const voiceClips = (clips: SceneNode[], music: SceneNode): SceneNode[] =>
  clips.filter((c) => c.id !== music.id && !c.muted && !c.freeze && (c.type === 'audio' || (c.type === 'video' && !c.linkId))
    && c.start < clipEnd(music) && clipEnd(c) > music.start)

/**
 * How loud a clip sounds, in dB of its peak level (before its own volume), over the parts that are not silence.
 * The loud quarter of the clip sets it, so pauses between words do not drag it down
 */
export function clipLoudness(c: SceneNode, peaks: Peaks): number | null {
  const s = Math.max(0, Math.floor(c.inPoint * PEAK_RATE)), e = Math.min(peaks.data.length, Math.ceil(c.outPoint * PEAK_RATE))
  const vals: number[] = []
  for (let i = s; i < e; i++) if ((peaks.data[i] ?? 0) > 0.01) vals.push(peaks.data[i])
  if (vals.length < 4) return null
  vals.sort((a, b) => a - b)
  const loud = vals.slice(Math.floor(vals.length * 0.75))
  const rms = Math.sqrt(loud.reduce((a, v) => a + v * v, 0) / loud.length)
  return 20 * Math.log10(rms)
}
