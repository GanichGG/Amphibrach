// Timeline tracks, CapCut style: overlays above video, video above sound; video track 0 is the main track
import { cloneTree, insert, patch, remove, reparent } from './actions'
import { ancestors, childrenOf, clipEnd, descendants, isClip, isTimed, makeNode, nodeDuration, timedChildren, trackKind, uid, type Doc, type SceneNode, type TrackKind } from './model'

const MAGNET_KEY = 'amphibrach.timeline.magnet'
let magnetOn = localStorage.getItem(MAGNET_KEY) !== '0'
export const magnet = (): boolean => magnetOn
export const setMagnet = (on: boolean): void => { magnetOn = on; localStorage.setItem(MAGNET_KEY, on ? '1' : '0') }

const r3 = (v: number) => Math.round(v * 1000) / 1000
const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }) => a.start < b.end - 0.001 && a.end > b.start + 0.001

/** A row of the timeline */
export interface Row { kind: TrackKind; track: number }
export const rowKey = (r: Row): string => `${r.kind}:${r.track}`

/** Rows top to bottom: overlay tracks, video tracks with the main track last, then sound */
export function rowsOf(clips: SceneNode[], extra: Row[] = []): Row[] {
  // Every track up to the highest one in use shows, empty ones too: tracks stay where they were put
  const tracks = (kind: TrackKind) => {
    const used = [...clips.filter((c) => trackKind(c) === kind).map((c) => c.track ?? 0), ...extra.filter((r) => r.kind === kind).map((r) => r.track)]
    return used.length ? Array.from({ length: Math.max(...used) + 1 }, (_, i) => i) : []
  }
  const video = tracks('video')
  if (!video.includes(0)) video.unshift(0)
  return [
    ...tracks('overlay').reverse().map((track) => ({ kind: 'overlay' as const, track })),
    ...video.reverse().map((track) => ({ kind: 'video' as const, track })),
    ...tracks('audio').map((track) => ({ kind: 'audio' as const, track }))
  ]
}

/** The first track of a kind with room for [start, end), looking away from the main track */
export function freeTrack(clips: SceneNode[], kind: TrackKind, start: number, end: number, from: number, except: Set<string> = new Set()): number {
  for (let t = from; t < from + 100; t++) {
    const busy = clips.some((c) => !except.has(c.id) && trackKind(c) === kind && (c.track ?? 0) === t && overlaps({ start, end }, { start: c.start, end: clipEnd(c) }))
    if (!busy) return t
  }
  return from
}

/** Clips on the main track sit end to end from 0, in their order; transitions overlap them. Linked sound moves with its video */
function packMain(doc: Doc, frameId: string): Doc {
  const clips = timedChildren(doc, frameId)
  const main = clips.filter((c) => trackKind(c) === 'video' && (c.track ?? 0) === 0).sort((a, b) => a.start - b.start)
  let t = 0
  let d = doc
  main.forEach((c, i) => {
    const overlap = i > 0 && c.transIn ? Math.min(c.transIn.dur, nodeDuration(main[i - 1]) / 2, nodeDuration(c) / 2) : 0
    const start = r3(Math.max(0, t - overlap))
    if (Math.abs(start - c.start) > 0.0005) {
      const delta = start - c.start
      const partners = c.linkId ? clips.filter((p) => p.id !== c.id && p.linkId === c.linkId).map((p) => p.id) : []
      d = patch(d, [c.id], { start })
      d = patch(d, partners, (p) => ({ start: r3(Math.max(0, p.start + delta)) }))
    }
    t = start + nodeDuration(c)
  })
  return d
}

/** Overlapping clips on a free track move to the next free one */
function separate(doc: Doc, frameId: string): Doc {
  let d = doc
  const clips = timedChildren(d, frameId).sort((a, b) => a.start - b.start)
  for (const c of clips) {
    const kind = trackKind(c)
    if (kind === 'video' && (c.track ?? 0) === 0) continue
    const now = timedChildren(d, frameId)
    const me = d.nodes[c.id]
    // Sound under a video transition overlaps on purpose: it crossfades
    const video = me.linkId ? now.find((v) => v.type === 'video' && v.linkId === me.linkId) : undefined
    const allowed = kind === 'audio' && video?.transIn ? video.transIn.dur + 0.01 : 0
    const clash = now.some((o) => o.id !== c.id && trackKind(o) === kind && o.track === me.track
      && overlaps({ start: me.start + allowed, end: clipEnd(me) }, { start: o.start, end: clipEnd(o) })
      // The earlier clip keeps its place
      && (o.start < me.start || (o.start === me.start && o.id < me.id)))
    if (clash) d = patch(d, [c.id], { track: freeTrack(now, kind, me.start, clipEnd(me), kind === 'video' ? 1 : me.track, new Set([c.id])) })
  }
  return d
}

/** Track numbers without gaps; the main track keeps number 0. Not run on edits any more: tracks stay where they were put */
export function compact(doc: Doc, frameId: string): Doc {
  let d = doc
  const clips = timedChildren(d, frameId)
  for (const kind of ['video', 'overlay', 'audio'] as TrackKind[]) {
    const first = kind === 'video' ? 1 : 0
    const used = [...new Set(clips.filter((c) => trackKind(c) === kind && (c.track ?? 0) >= first).map((c) => c.track ?? 0))].sort((a, b) => a - b)
    used.forEach((t, i) => {
      if (t !== first + i) d = patch(d, clips.filter((c) => trackKind(c) === kind && (c.track ?? 0) === t).map((c) => c.id), { track: first + i })
    })
  }
  return d
}

const rank = (n: SceneNode): number => {
  const k = trackKind(n)
  return (k === 'audio' ? 0 : k === 'video' ? 1000 : 2000) + (n.track ?? 0)
}

/** Layer order follows the tracks: higher tracks draw on top, and on a track a later clip covers the one before */
function syncOrder(doc: Doc, frameId: string): Doc {
  let d = doc
  const parents = new Set(timedChildren(d, frameId).map((c) => c.parentId).filter((p): p is string => !!p))
  for (const p of parents) {
    const kids = childrenOf(d, p)
    const slots = kids.map((id, i) => (d.nodes[id] && isClip(d.nodes[id]) ? i : -1)).filter((i) => i >= 0)
    const sorted = slots.map((i) => d.nodes[kids[i]]).sort((a, b) => rank(a) - rank(b) || a.start - b.start)
    if (sorted.every((n, j) => kids[slots[j]] === n.id)) continue
    const next = [...kids]
    slots.forEach((i, j) => { next[i] = sorted[j].id })
    d = { ...d, nodes: { ...d.nodes, [p]: { ...d.nodes[p], children: next } } }
  }
  return d
}

/** After a layer was moved in the Layers panel (or brought forward / sent back) its track follows:
 *  a clip put above another it plays at the same time with goes on a track over it, put below goes under it.
 *  Without this the tracks would set the layer order back as it was */
export function tracksFromOrder(doc: Doc, ids: string[]): Doc {
  let d = doc
  for (const id of ids) {
    const m = d.nodes[id]
    if (!m || !isClip(m) || !m.parentId) continue
    const kind = trackKind(m)
    // Sound has no layer order to follow
    if (kind === 'audio') continue
    const kids = childrenOf(d, m.parentId).map((k) => d.nodes[k]).filter((n) => n && isClip(n) && trackKind(n) === kind)
    const i = kids.findIndex((n) => n.id === id)
    const span = { start: m.start, end: clipEnd(m) }
    const hits = (n: SceneNode) => overlaps(span, { start: n.start, end: clipEnd(n) })
    const below = kids.slice(0, i).filter(hits).map((n) => n.track ?? 0)
    const above = kids.slice(i + 1).filter(hits).map((n) => n.track ?? 0)
    const cur = m.track ?? 0
    const lo = below.length ? Math.max(...below) + 1 : kind === 'video' && cur !== 0 ? 1 : 0
    const hi = above.length ? Math.min(...above) : Infinity
    // The track it has already sits between them: nothing to change
    if (cur >= lo && cur < hi) continue
    // Under a clip of the main track a video joins the main track itself
    if (kind === 'video' && lo === 0) { d = patch(d, [id], { track: 0 }); continue }
    if (lo >= hi) {
      // No room between them: the tracks from here up move one up to make it
      const top = ancestors(d, id)[0] ?? m.parentId
      const lift = timedChildren(d, top).filter((n) => n.id !== id && isClip(n) && trackKind(n) === kind && (n.track ?? 0) >= lo && !(kind === 'video' && (n.track ?? 0) === 0)).map((n) => n.id)
      d = patch(d, lift, (n) => ({ track: (n.track ?? 0) + 1 }))
    }
    d = patch(d, [id], { track: lo })
  }
  return d
}

/** Keeps every timeline in order after an edit:the main track closed up (with the magnet on), tracks free of overlaps and z-order matching the tracks */
export function normalize(doc: Doc): Doc {
  let d = doc
  for (const id of doc.root) {
    const f = d.nodes[id]
    if (!f || f.type !== 'frame') continue
    const clips = timedChildren(d, id)
    if (clips.length === 0) continue
    if (magnetOn) d = packMain(d, id)
    d = separate(d, id)
    d = syncOrder(d, id)
  }
  return d
}

/** Old projects: every clip was its own row. Video goes on the main track, the rest stacks on free tracks */
export function assignTracks(doc: Doc): Doc {
  let d = doc
  for (const id of doc.root) {
    if (d.nodes[id]?.type !== 'frame') continue
    const clips = descendants(d, id).map((c) => d.nodes[c]).filter((n) => n && isClip(n)).sort((a, b) => a.start - b.start)
    const placed: SceneNode[] = []
    for (const c of clips) {
      const kind = trackKind(c)
      const track = freeTrack(placed, kind, c.start, clipEnd(c), 0)
      const n = { ...c, track }
      placed.push(n)
      d = patch(d, [c.id], { track })
    }
  }
  return d
}

/** The top-level frame a node plays in */
export const frameOf = (doc: Doc, id: string): string => ancestors(doc, id)[0] ?? id

/** A clip and the clips linked to it (a video and its sound) */
function withPartners(doc: Doc, ids: Iterable<string>): Set<string> {
  const out = new Set<string>()
  for (const id of ids) {
    const n = doc.nodes[id]
    if (!n) continue
    out.add(id)
    if (n.linkId) for (const p of Object.values(doc.nodes)) if (p.linkId === n.linkId && p.parentId === n.parentId) out.add(p.id)
  }
  return out
}

/** Main-track clips from `at` on move later by `by`, with their sound, to open a gap */
export function openGap(doc: Doc, frameId: string, at: number, by: number, except: Set<string> = new Set()): Doc {
  const later = timedChildren(doc, frameId).filter((c) => !except.has(c.id) && trackKind(c) === 'video' && (c.track ?? 0) === 0 && c.start >= at - 0.001)
  const ids = [...withPartners(doc, later.map((c) => c.id))].filter((id) => !except.has(id))
  return ids.length ? patch(doc, ids, (n) => ({ start: r3(n.start + by) })) : doc
}

/** Ctrl+D on the timeline: the clips (with their linked sound) are copied right after themselves, as CapCut does; on the main track the clips after them move along */
export function duplicateClips(doc: Doc, ids: string[]): Doc {
  const pick = withPartners(doc, ids)
  const clips = [...pick].map((id) => doc.nodes[id]).filter((n) => n && isClip(n)).sort((a, b) => a.start - b.start)
  if (!clips.length) return doc
  const start = Math.min(...clips.map((c) => c.start))
  const end = Math.max(...clips.map((c) => clipEnd(c)))
  const span = end - start
  let d = doc
  if (clips.some((c) => trackKind(c) === 'video' && (c.track ?? 0) === 0)) d = openGap(d, frameOf(d, clips[0].id), end, span, pick)
  const links = new Map<string, string>()
  const created: string[] = []
  for (const c of clips) {
    const { root, all } = cloneTree(d, c.id)
    let link: string | null = null
    if (c.linkId) { link = links.get(c.linkId) ?? uid(); links.set(c.linkId, link) }
    const index = childrenOf(d, c.parentId).indexOf(c.id) + 1
    // A compound's clips keep frame times: they move along with the copy
    const inner = root.compound ? all.map((n) => (isClip(n) ? { ...n, start: r3(n.start + span) } : n)) : all
    d = insert(d, { ...root, start: r3(c.start + span), linkId: link, transIn: null }, c.parentId, index, inner)
    created.push(root.id)
  }
  return { ...d, selection: created }
}

// ---- Compound clips ----

/** The clips inside a compound, at any depth (nested compounds count as one) */
export const compoundClips = (doc: Doc, id: string): SceneNode[] => timedChildren(doc, id)

/**
 * A compound clip moved (its start less its in point changed): the clips inside move by the same amount,
 * so what it shows stays the same. Trimming its head moves both together and moves nothing inside
 */
export function syncCompounds(prev: Doc, next: Doc): Doc {
  let d = next
  for (const n of Object.values(next.nodes)) {
    if (!n.compound) continue
    const p = prev.nodes[n.id]
    if (!p || !p.compound) continue
    const delta = (n.start - n.inPoint) - (p.start - p.inPoint)
    if (Math.abs(delta) < 1e-6) continue
    const inner = descendants(d, n.id).filter((id) => d.nodes[id] && isClip(d.nodes[id]))
    d = patch(d, inner, (c) => ({ start: r3(c.start + delta) }))
  }
  return d
}

/** The selected clips (with their linked sound) become one compound clip in their frame; null if they cannot */
export function makeCompound(doc: Doc, ids: string[]): Doc | null {
  const pick = [...withPartners(doc, ids)].map((id) => doc.nodes[id]).filter((n) => n && isClip(n))
  if (pick.length < 2) return null
  const top = frameOf(doc, pick[0].id)
  const parent = pick[0].parentId
  // One frame, one parent: clips nested elsewhere stay out
  if (!parent || pick.some((c) => frameOf(doc, c.id) !== top || c.parentId !== parent)) return null
  const start = Math.min(...pick.map((c) => c.start))
  const end = Math.max(...pick.map((c) => clipEnd(c)))
  const kinds = new Set(pick.map((c) => trackKind(c)))
  const kind: TrackKind = kinds.has('video') ? 'video' : kinds.has('overlay') ? 'overlay' : 'audio'
  const onMain = pick.some((c) => trackKind(c) === 'video' && (c.track ?? 0) === 0)
  const track = onMain ? 0 : Math.min(...pick.filter((c) => trackKind(c) === kind).map((c) => c.track ?? 0))
  const f = doc.nodes[parent]
  const count = Object.values(doc.nodes).filter((n) => n.compound).length + 1
  const node = makeNode('frame', {
    name: `Compound ${count}`, x: 0, y: 0, w: f.w, h: f.h, fill: null, clip: false,
    compound: kind, start: r3(start), dur: r3(end - start), inPoint: 0, track
  })
  const kids = childrenOf(doc, parent)
  const at = Math.max(...pick.map((c) => kids.indexOf(c.id))) + 1
  let d = insert(doc, node, parent, at)
  for (const id of kids.filter((k) => pick.some((c) => c.id === k))) d = reparent(d, id, node.id)
  return { ...d, selection: [node.id] }
}

/** A compound clip back to its clips, where they play now */
export function ungroupCompound(doc: Doc, id: string): Doc {
  const n = doc.nodes[id]
  if (!n?.compound) return doc
  const kids = [...n.children]
  const at = childrenOf(doc, n.parentId).indexOf(id)
  let d = doc
  // What was cut off by trimming the compound stays cut off: each clip is trimmed to the compound's time
  const ws = n.start, we = n.start + nodeDuration(n)
  const gone: string[] = []
  for (const k of kids) {
    const c = d.nodes[k]
    if (!c || !isClip(c)) continue
    const s0 = c.start, e0 = clipEnd(c)
    if (e0 <= ws + 0.001 || s0 >= we - 0.001) { gone.push(k); continue }
    const head = Math.max(0, ws - s0), tail = Math.max(0, e0 - we)
    if (!head && !tail) continue
    if (isTimed(c) && !c.freeze) d = patch(d, [k], { start: r3(s0 + head), inPoint: r3(c.inPoint + head * c.speed), outPoint: r3(c.outPoint - tail * c.speed), speedCurve: null })
    else d = patch(d, [k], { start: r3(s0 + head), dur: r3(c.dur - head - tail) })
  }
  kids.forEach((k, i) => { if (!gone.includes(k)) d = reparent(d, k, n.parentId, at + 1 + i) })
  d = remove(d, [id])
  return { ...d, selection: kids.filter((k) => !gone.includes(k) && d.nodes[k] && isClip(d.nodes[k])) }
}

/** After its clips were edited: the compound spans them again, nothing inside moves */
export function fitCompound(doc: Doc, id: string): Doc {
  const n = doc.nodes[id]
  if (!n?.compound) return doc
  const inner = compoundClips(doc, id)
  if (!inner.length) return doc
  const start = Math.min(...inner.map((c) => c.start)), end = Math.max(...inner.map((c) => clipEnd(c)))
  // The origin (start less in point) stays: the clips keep their place
  const origin = n.start - n.inPoint
  return patch(doc, [id], { start: r3(Math.max(0, start)), dur: r3(end - start), inPoint: r3(start - origin) })
}

