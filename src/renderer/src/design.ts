// Figma's design system on the document: constraints, auto layout, shared styles, components and boolean groups.
// `derive` runs after every edit and brings the dependent layers up to date.
import { measureText, type Doc, type HConstraint, type SceneNode, type Style, type VConstraint } from './model'

type Nodes = Doc['nodes']
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)

/** A writable copy of the node map, made on the first change */
class Draft {
  nodes: Nodes
  private copied = false
  constructor(private doc: Doc) { this.nodes = doc.nodes }
  set(id: string, change: Partial<SceneNode>) {
    const n = this.nodes[id]
    if (!n) return
    const keys = Object.keys(change) as (keyof SceneNode)[]
    if (keys.every((k) => same(n[k], change[k]))) return
    if (!this.copied) { this.nodes = { ...this.nodes }; this.copied = true }
    this.nodes[id] = { ...n, ...change }
  }
  put(n: SceneNode) {
    const old = this.nodes[n.id]
    if (old && same(old, n)) return
    if (!this.copied) { this.nodes = { ...this.nodes }; this.copied = true }
    this.nodes[n.id] = n
  }
  drop(id: string) {
    if (!this.nodes[id]) return
    if (!this.copied) { this.nodes = { ...this.nodes }; this.copied = true }
    delete this.nodes[id]
  }
  done(): Doc { return this.copied ? { ...this.doc, nodes: this.nodes } : this.doc }
}

export function derive(prev: Doc, next: Doc): Doc {
  if (prev === next) return next
  let d = trackOverrides(prev, next)
  d = detachEditedStyles(prev, d)
  d = syncInstances(d)
  d = applyStyles(d)
  d = applyConstraints(prev, d)
  d = fitBooleans(d)
  d = applyAutoLayout(d)
  return d
}

// ---- Constraints ----

/** A child's box after its parent went from `from` to `to` in size, by its constraints */
export function constrain(r: { x: number; y: number; w: number; h: number }, c: { h: HConstraint; v: VConstraint }, from: { w: number; h: number }, to: { w: number; h: number }) {
  const axis = (pos: number, size: number, a: number, b: number, mode: string) => {
    switch (mode) {
      case 'right': case 'bottom': return { pos: pos + (b - a), size }
      case 'leftRight': case 'topBottom': return { pos, size: Math.max(1, size + (b - a)) }
      case 'center': return { pos: pos + (b - a) / 2, size }
      case 'scale': { const k = a > 0 ? b / a : 1; return { pos: pos * k, size: Math.max(1, size * k) } }
      default: return { pos, size }
    }
  }
  const h = axis(r.x, r.w, from.w, to.w, c.h), v = axis(r.y, r.h, from.h, to.h, c.v)
  return { x: Math.round(h.pos * 100) / 100, y: Math.round(v.pos * 100) / 100, w: Math.round(h.size * 100) / 100, h: Math.round(v.size * 100) / 100 }
}

/** Frames resized in this edit carry their children along by the children's constraints */
function applyConstraints(prev: Doc, d: Doc): Doc {
  const draft = new Draft(d)
  const walk = (id: string, from: { w: number; h: number }) => {
    const p = draft.nodes[id]
    if (!p || p.layout || p.type === 'boolean') return
    if (from.w === p.w && from.h === p.h) return
    for (const cid of p.children) {
      const c = draft.nodes[cid]
      const before = prev.nodes[cid]
      // Children the edit moved or sized itself are left where the edit put them
      if (!c || !before || c.x !== before.x || c.y !== before.y || c.w !== before.w || c.h !== before.h) continue
      const cons = c.constraints ?? { h: 'left', v: 'top' }
      if (cons.h === 'left' && cons.v === 'top') continue
      const r = constrain(c, cons, from, p)
      const change: Partial<SceneNode> = r
      if (c.type === 'text' && r.w !== c.w) Object.assign(change, { autoWidth: false, h: measureText({ ...c, w: r.w, autoWidth: false }).h })
      draft.set(cid, change)
      walk(cid, { w: before.w, h: before.h })
    }
  }
  for (const n of Object.values(d.nodes)) {
    const before = prev.nodes[n.id]
    if (before && n.children.length && (before.w !== n.w || before.h !== n.h)) walk(n.id, { w: before.w, h: before.h })
  }
  return draft.done()
}

// ---- Auto layout ----

/** How deep a node sits, so nested auto layout frames are laid out first */
const depthOf = (nodes: Nodes, id: string) => { let k = 0, p = nodes[id]?.parentId; while (p) { k++; p = nodes[p]?.parentId ?? null } return k }

function applyAutoLayout(d: Doc): Doc {
  const frames = Object.values(d.nodes).filter((n) => n.layout)
  if (!frames.length) return d
  const draft = new Draft(d)
  frames.sort((a, b) => depthOf(d.nodes, b.id) - depthOf(d.nodes, a.id))
  for (const f0 of frames) layoutFrame(draft, f0.id)
  return draft.done()
}

function layoutFrame(draft: Draft, id: string) {
  const f = draft.nodes[id]
  const L = f?.layout
  if (!f || !L) return
  const [pt, pr, pb, pl] = L.pad
  const h = L.dir === 'h'
  const kids = f.children.map((c) => draft.nodes[c]).filter((c): c is SceneNode => !!c && c.visible && !c.isMask && c.type !== 'audio')
  const innerW = f.w - pl - pr, innerH = f.h - pt - pb
  // Stretched children take the cross size; text re-measures at its new width
  for (const c of kids) {
    if (!c.stretch) continue
    if (h) draft.set(c.id, { h: Math.max(1, innerH) })
    else if (c.type === 'text') draft.set(c.id, { w: Math.max(1, innerW), autoWidth: false, h: measureText({ ...c, w: Math.max(1, innerW), autoWidth: false }).h })
    else draft.set(c.id, { w: Math.max(1, innerW) })
  }
  const cur = () => kids.map((k) => draft.nodes[k.id])
  let list = cur()
  const mainOf = (c: SceneNode) => (h ? c.w : c.h)
  const gaps = L.gap * Math.max(0, list.length - 1)
  const fixed = list.filter((c) => !c.grow).reduce((s, c) => s + mainOf(c), 0)
  const growers = list.filter((c) => c.grow)
  const innerMain = h ? innerW : innerH
  // Fill children share the free space (only when the frame's own size is fixed)
  if (growers.length && !(h ? L.hugW : L.hugH)) {
    const each = Math.max(1, (innerMain - fixed - gaps) / growers.length)
    for (const c of growers) {
      if (h) draft.set(c.id, c.type === 'text' ? { w: each, autoWidth: false, h: measureText({ ...c, w: each, autoWidth: false }).h } : { w: each })
      else draft.set(c.id, { h: each })
    }
    list = cur()
  }
  const total = list.reduce((s, c) => s + mainOf(c), 0) + gaps
  const crossMax = Math.max(0, ...list.map((c) => (h ? c.h : c.w)))
  // Hugging frames take the size of their content
  const W = h ? (L.hugW ? total + pl + pr : f.w) : (L.hugW ? crossMax + pl + pr : f.w)
  const H = h ? (L.hugH ? crossMax + pt + pb : f.h) : (L.hugH ? total + pt + pb : f.h)
  if (W !== f.w || H !== f.h) draft.set(id, { w: Math.max(1, Math.round(W)), h: Math.max(1, Math.round(H)) })
  const fw = draft.nodes[id].w, fh = draft.nodes[id].h
  const room = (h ? fw - pl - pr : fh - pt - pb) - total
  let pos = (h ? pl : pt) + (L.justify === 'center' ? room / 2 : L.justify === 'end' ? room : 0)
  const step = L.justify === 'between' && list.length > 1 ? L.gap + Math.max(0, room) / (list.length - 1) : L.gap
  const crossRoom = h ? fh - pt - pb : fw - pl - pr
  for (const c of list) {
    const cross = h ? c.h : c.w
    const off = (h ? pt : pl) + (L.align === 'center' ? (crossRoom - cross) / 2 : L.align === 'end' ? crossRoom - cross : 0)
    const r = (v: number) => Math.round(v * 100) / 100
    draft.set(c.id, h ? { x: r(pos), y: r(off), rotation: 0 } : { x: r(off), y: r(pos), rotation: 0 })
    pos += mainOf(c) + step
  }
}

/** Auto layout for a frame, Figma's defaults: the direction its children already run in, their spacing kept */
export function autoLayoutFor(f: SceneNode, kids: SceneNode[]): SceneNode['layout'] {
  const spreadX = kids.length > 1 ? Math.max(...kids.map((k) => k.x)) - Math.min(...kids.map((k) => k.x)) : 0
  const spreadY = kids.length > 1 ? Math.max(...kids.map((k) => k.y)) - Math.min(...kids.map((k) => k.y)) : 0
  const dir: 'h' | 'v' = spreadX >= spreadY ? 'h' : 'v'
  const sorted = [...kids].sort((a, b) => (dir === 'h' ? a.x - b.x : a.y - b.y))
  let gap = 10
  if (sorted.length > 1) {
    const g = sorted.slice(1).map((k, i) => (dir === 'h' ? k.x - (sorted[i].x + sorted[i].w) : k.y - (sorted[i].y + sorted[i].h)))
    gap = Math.max(0, Math.round(g.reduce((s, v) => s + v, 0) / g.length))
  }
  const pad = kids.length ? Math.max(0, Math.round(Math.min(...kids.map((k) => Math.min(k.x, k.y))))) : 10
  return { dir, gap, pad: [pad, pad, pad, pad], justify: 'start', align: 'start', hugW: true, hugH: true }
}

// ---- Shared styles ----

const TEXT_FIELDS = ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing'] as const

/** Changing a styled value by hand detaches the style, as in Figma; editing the style itself does not */
function detachEditedStyles(prev: Doc, d: Doc): Doc {
  const draft = new Draft(d)
  const before = new Map((prev.styles ?? []).map((s) => [s.id, s]))
  const now = new Map((d.styles ?? []).map((s) => [s.id, s]))
  for (const n of Object.values(d.nodes)) {
    const p = prev.nodes[n.id]
    if (!p || p === n) continue
    if (n.fillStyle && p.fillStyle === n.fillStyle && same(before.get(n.fillStyle), now.get(n.fillStyle)) && !same(p.fill, n.fill)) draft.set(n.id, { fillStyle: null })
    if (n.textStyle && p.textStyle === n.textStyle && same(before.get(n.textStyle), now.get(n.textStyle)) && TEXT_FIELDS.some((f) => p[f] !== n[f])) draft.set(n.id, { textStyle: null })
  }
  return draft.done()
}

function applyStyles(d: Doc): Doc {
  const styles = new Map<string, Style>((d.styles ?? []).map((s) => [s.id, s]))
  const draft = new Draft(d)
  for (const n of Object.values(d.nodes)) {
    if (n.fillStyle) {
      const s = styles.get(n.fillStyle)
      if (!s?.paint) draft.set(n.id, { fillStyle: null })
      else if (!same(n.fill, s.paint)) draft.set(n.id, { fill: { ...s.paint } })
    }
    if (n.textStyle && n.type === 'text') {
      const s = styles.get(n.textStyle)
      if (!s?.text) { draft.set(n.id, { textStyle: null }); continue }
      const t = s.text
      if (t.fontFamily !== n.fontFamily || t.fontSize !== n.fontSize || t.fontWeight !== n.fontWeight || t.lineHeight !== n.lineHeight || t.letterSpacing !== n.letterSpacing) {
        const next = { ...n, ...t }
        draft.set(n.id, { ...t, ...measureText(next) })
      }
    }
  }
  return draft.done()
}

// ---- Components and instances ----

/** Fields an instance's layers may change on their own; everything else follows the main component */
const OVERRIDABLE: (keyof SceneNode)[] = ['text', 'fill', 'fillStyle', 'stroke', 'visible', 'opacity', 'fontWeight', 'fileId', 'textBg', 'textStyle']
/** Fields of the instance itself (its place, size and timing) that never follow the main */
const OWN_ROOT: (keyof SceneNode)[] = ['id', 'name', 'parentId', 'children', 'x', 'y', 'w', 'h', 'rotation', 'scale', 'constraints', 'grow', 'stretch',
  'start', 'dur', 'track', 'keys', 'animIn', 'animOut', 'transIn', 'locked', 'expanded', 'component', 'instanceOf', 'srcId', 'overrides', 'fadeIn', 'fadeOut', 'isMask', 'maskId', 'flipX', 'flipY']

/** An edit to a layer inside an instance marks those fields as its own, so later changes to the main leave them */
function trackOverrides(prev: Doc, d: Doc): Doc {
  const draft = new Draft(d)
  for (const n of Object.values(d.nodes)) {
    if (!n.srcId) continue
    const p = prev.nodes[n.id]
    if (!p || p === n) continue
    const changed = OVERRIDABLE.filter((f) => !same(n[f], p[f]) && !(n.overrides ?? []).includes(f))
    if (changed.length) draft.set(n.id, { overrides: [...(n.overrides ?? []), ...changed] })
  }
  return draft.done()
}

/** Every instance rebuilt from its main component, keeping its own overrides */
function syncInstances(d: Doc): Doc {
  const instances = Object.values(d.nodes).filter((n) => n.instanceOf)
  if (!instances.length) return d
  const draft = new Draft(d)
  for (const inst0 of instances) {
    const inst = draft.nodes[inst0.id]
    const main = inst && inst.instanceOf ? draft.nodes[inst.instanceOf] : undefined
    if (!inst || !main) { if (inst) draft.set(inst.id, { instanceOf: null }); continue }
    // An instance placed inside its own main would never settle
    let p = inst.parentId, loop = false
    while (p) { if (p === main.id) { loop = true; break } p = draft.nodes[p]?.parentId ?? null }
    if (loop) continue
    // The instance's own look follows the main, except what it overrides
    const rootChange: Partial<SceneNode> = {}
    for (const k of Object.keys(main) as (keyof SceneNode)[]) {
      if (OWN_ROOT.includes(k) || (inst.overrides ?? []).includes(k)) continue
      ;(rootChange as Record<string, unknown>)[k] = main[k]
    }
    draft.set(inst.id, { ...rootChange, srcId: main.id, component: false })
    const keep = new Set<string>()
    const build = (srcId: string, parentId: string, from: { w: number; h: number }, to: { w: number; h: number }): string => {
      const s = draft.nodes[srcId]
      const id = `${inst.id}~${srcId}`
      keep.add(id)
      const old = draft.nodes[id]
      const r = constrain(s, s.constraints ?? { h: 'left', v: 'top' }, from, to)
      const node: SceneNode = { ...s, id, parentId, ...r, srcId, component: false, instanceOf: null, overrides: old?.overrides ?? [], children: [] }
      for (const f of node.overrides) (node as unknown as Record<string, unknown>)[f] = old ? (old as unknown as Record<string, unknown>)[f] : (s as unknown as Record<string, unknown>)[f]
      node.children = s.children.filter((c) => draft.nodes[c]).map((c) => build(c, id, { w: s.w, h: s.h }, { w: node.w, h: node.h }))
      if (old) node.expanded = old.expanded
      draft.put(node)
      return id
    }
    const kids = main.children.filter((c) => draft.nodes[c]).map((c) => build(c, inst.id, { w: main.w, h: main.h }, { w: draft.nodes[inst.id].w, h: draft.nodes[inst.id].h }))
    // Layers gone from the main go from the instance too
    const gone = (id: string) => { for (const c of draft.nodes[id]?.children ?? []) { if (!keep.has(c)) { gone(c); draft.drop(c) } } }
    const before = draft.nodes[inst.id].children
    for (const c of before) if (!keep.has(c)) { gone(c); draft.drop(c) }
    draft.set(inst.id, { children: kids })
  }
  return draft.done()
}

// ---- Boolean groups ----

/** A boolean group's box wraps its shapes; the shapes keep their places on the canvas */
function fitBooleans(d: Doc): Doc {
  const groups = Object.values(d.nodes).filter((n) => n.type === 'boolean')
  if (!groups.length) return d
  const draft = new Draft(d)
  for (const g0 of groups) {
    const g = draft.nodes[g0.id]
    const kids = g.children.map((c) => draft.nodes[c]).filter(Boolean)
    if (!kids.length) continue
    const x0 = Math.min(...kids.map((k) => k.x)), y0 = Math.min(...kids.map((k) => k.y))
    const x1 = Math.max(...kids.map((k) => k.x + k.w)), y1 = Math.max(...kids.map((k) => k.y + k.h))
    if (x0 === 0 && y0 === 0 && x1 === g.w && y1 === g.h) continue
    draft.set(g.id, { x: g.x + x0, y: g.y + y0, w: x1 - x0, h: y1 - y0 })
    if (x0 || y0) for (const k of kids) draft.set(k.id, { x: k.x - x0, y: k.y - y0 })
  }
  return draft.done()
}
