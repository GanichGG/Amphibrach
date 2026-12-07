// Pure document edits. Each takes a Doc and returns a new one; nothing is mutated.
import {
  absPos, absRect, ancestors, childrenOf, clipEnd, descendants, isTimed, nodeDuration, topmost, uid, unionRect,
  type Doc, type SceneNode
} from './model'

const withNodes = (doc: Doc, nodes: SceneNode[]): Doc => {
  const next = { ...doc.nodes }
  for (const n of nodes) next[n.id] = n
  return { ...doc, nodes: next }
}

const setChildren = (doc: Doc, parentId: string | null, ids: string[]): Doc =>
  parentId ? withNodes(doc, [{ ...doc.nodes[parentId], children: ids }]) : { ...doc, root: ids }

export const select = (doc: Doc, ids: string[]): Doc =>
  ids.length === doc.selection.length && ids.every((id, i) => doc.selection[i] === id) ? doc : { ...doc, selection: ids }

export function patch(doc: Doc, ids: string[], fn: Partial<SceneNode> | ((n: SceneNode) => Partial<SceneNode>)): Doc {
  return withNodes(doc, ids.filter((id) => doc.nodes[id]).map((id) => {
    const n = doc.nodes[id]
    return { ...n, ...(typeof fn === 'function' ? fn(n) : fn) }
  }))
}

/** Adds a node (with its subtree already in `extra`) to a parent at an index (default: on top) */
export function insert(doc: Doc, node: SceneNode, parentId: string | null, index?: number, extra: SceneNode[] = []): Doc {
  let d = withNodes(doc, [{ ...node, parentId }, ...extra])
  const list = [...childrenOf(d, parentId)]
  list.splice(index ?? list.length, 0, node.id)
  d = setChildren(d, parentId, list)
  return d
}

export function remove(doc: Doc, ids: string[]): Doc {
  let d = doc
  for (const id of topmost(doc, ids)) {
    const n = d.nodes[id]
    if (!n) continue
    d = setChildren(d, n.parentId, childrenOf(d, n.parentId).filter((c) => c !== id))
    const nodes = { ...d.nodes }
    for (const k of [id, ...descendants(d, id)]) delete nodes[k]
    d = { ...d, nodes }
  }
  return { ...d, selection: d.selection.filter((s) => d.nodes[s]) }
}

/**
 * Deletes clips and closes the gaps they leave: later clips in the same frame slide left.
 * A clip's linked video or sound goes with it.
 */
export function rippleDelete(doc: Doc, ids: string[]): Doc {
  const links = new Set(ids.map((id) => doc.nodes[id]?.linkId).filter(Boolean))
  const gone = Object.values(doc.nodes).filter((n) => isTimed(n) && (ids.includes(n.id) || (n.linkId && links.has(n.linkId))))
  if (gone.length === 0) return remove(doc, ids)
  const frameOf = (id: string) => ancestors(doc, id)[0] ?? id
  // Spans removed per frame, merged where they overlap
  const spans = new Map<string, [number, number][]>()
  for (const n of gone) {
    const f = frameOf(n.id)
    spans.set(f, [...(spans.get(f) ?? []), [n.start, n.start + nodeDuration(n)]])
  }
  let d = remove(doc, [...new Set([...ids, ...gone.map((n) => n.id)])])
  for (const [f, list] of spans) {
    list.sort((a, b) => a[0] - b[0])
    const merged: [number, number][] = []
    for (const s of list) {
      const last = merged.at(-1)
      if (last && s[0] <= last[1]) last[1] = Math.max(last[1], s[1])
      else merged.push([...s])
    }
    const rest = descendants(d, f).map((id) => d.nodes[id]).filter((n) => n && isTimed(n))
    // A gap closes only where no remaining clip still plays
    const open = merged.filter(([a, b]) => !rest.some((n) => n.start < b - 0.001 && clipEnd(n) > a + 0.001))
    d = patch(d, rest.map((n) => n.id), (n) => {
      const shift = open.filter(([, b]) => n.start >= b - 0.001).reduce((sum, [a, b]) => sum + (b - a), 0)
      return shift > 0 ? { start: Math.round(Math.max(0, n.start - shift) * 1000) / 1000 } : {}
    })
  }
  return d
}

/** Moves a node to another parent, keeping where it is on the canvas */
export function reparent(doc: Doc, id: string, parentId: string | null, index?: number): Doc {
  const n = doc.nodes[id]
  if (!n || id === parentId || (parentId && ancestors(doc, parentId).includes(id))) return doc
  const abs = absPos(doc, id)
  const pAbs = parentId ? absPos(doc, parentId) : { x: 0, y: 0 }
  let d = setChildren(doc, n.parentId, childrenOf(doc, n.parentId).filter((c) => c !== id))
  // Keyframed places are relative to the parent too: they shift with the layer
  const dx = abs.x - pAbs.x - n.x, dy = abs.y - pAbs.y - n.y
  const keys = { ...n.keys }
  if (keys.x?.length) keys.x = keys.x.map((k) => ({ ...k, v: k.v + dx }))
  if (keys.y?.length) keys.y = keys.y.map((k) => ({ ...k, v: k.v + dy }))
  d = withNodes(d, [{ ...d.nodes[id], parentId, x: abs.x - pAbs.x, y: abs.y - pAbs.y, keys }])
  const list = [...childrenOf(d, parentId)]
  list.splice(index ?? list.length, 0, id)
  return setChildren(d, parentId, list)
}

/**
 * Deep copy of a node and its subtree with fresh ids.
 * A copy of a main component is an instance of it; a copy of an instance is another instance of the same main.
 */
export function cloneTree(doc: Doc, id: string): { root: SceneNode; all: SceneNode[] } {
  const all: SceneNode[] = []
  const top = doc.nodes[id]
  const mainId = top.component ? top.id : top.instanceOf
  if (mainId) {
    const root: SceneNode = { ...top, id: uid(), component: false, instanceOf: mainId, srcId: mainId, children: [], points: top.points.map((p) => [p[0], p[1]] as [number, number]) }
    // An instance's layers keep their overrides under the new instance's ids
    if (top.instanceOf) {
      const copy = (srcId: string, parentId: string): string => {
        const s = doc.nodes[srcId]
        const nid = root.id + srcId.slice(srcId.indexOf('~'))
        const n: SceneNode = { ...s, id: nid, parentId, children: [], points: s.points.map((p) => [p[0], p[1]] as [number, number]) }
        n.children = s.children.map((c) => copy(c, nid))
        all.push(n)
        return nid
      }
      root.children = top.children.map((c) => copy(c, root.id))
    }
    return { root, all }
  }
  const copy = (srcId: string, parentId: string | null): SceneNode => {
    const src = doc.nodes[srcId]
    const n: SceneNode = { ...src, id: uid(), parentId, children: [], points: src.points.map((p) => [p[0], p[1]] as [number, number]) }
    // Layers lifted out of an instance become plain layers
    if (n.srcId && !n.instanceOf) { n.srcId = null; n.overrides = [] }
    n.children = src.children.map((c) => copy(c, n.id).id)
    all.push(n)
    return n
  }
  const root = copy(id, top.parentId)
  return { root, all: all.filter((n) => n.id !== root.id) }
}

/** Turns instances back into plain layers; their contents stay as they look now */
export function detach(doc: Doc, ids: string[]): Doc {
  let d = doc
  for (const id of ids) {
    const n = d.nodes[id]
    if (!n?.instanceOf) continue
    const map = new Map<string, string>()
    const walk = (cid: string) => { map.set(cid, uid()); for (const c of d.nodes[cid].children) walk(c) }
    for (const c of n.children) walk(c)
    const nodes = { ...d.nodes }
    for (const [old, nid] of map) {
      const c = d.nodes[old]
      delete nodes[old]
      nodes[nid] = { ...c, id: nid, parentId: map.get(c.parentId ?? '') ?? id, srcId: null, overrides: [], component: false, instanceOf: null, children: c.children.map((k) => map.get(k)!) }
    }
    nodes[id] = { ...n, instanceOf: null, srcId: null, overrides: [], children: n.children.map((k) => map.get(k)!) }
    d = { ...d, nodes, selection: d.selection.map((s) => map.get(s) ?? s) }
  }
  return d
}

/** Clears an instance's own changes, so it matches its main again */
export function resetOverrides(doc: Doc, ids: string[]): Doc {
  const all = new Set<string>()
  for (const id of ids) { if (doc.nodes[id]?.instanceOf || doc.nodes[id]?.srcId) { all.add(id); for (const c of descendants(doc, id)) all.add(c) } }
  return patch(doc, [...all], { overrides: [] })
}

/** Duplicates nodes next to the originals; returns the doc with the copies selected */
export function duplicate(doc: Doc, ids: string[], dx = 0, dy = 0): Doc {
  let d = doc
  const created: string[] = []
  for (const id of topmost(doc, ids)) {
    const src = d.nodes[id]
    const { root, all } = cloneTree(d, id)
    const index = childrenOf(d, src.parentId).indexOf(id) + 1
    d = insert(d, { ...root, x: src.x + dx, y: src.y + dy }, src.parentId, index, all)
    created.push(root.id)
  }
  return { ...d, selection: created }
}

export type Order = 'forward' | 'backward' | 'front' | 'back'

export function reorder(doc: Doc, ids: string[], order: Order): Doc {
  let d = doc
  for (const id of topmost(doc, ids)) {
    const pid = d.nodes[id].parentId
    const list = childrenOf(d, pid).filter((c) => c !== id)
    const i = childrenOf(d, pid).indexOf(id)
    const at = order === 'front' ? list.length : order === 'back' ? 0 : order === 'forward' ? Math.min(list.length, i + 1) : Math.max(0, i - 1)
    list.splice(at, 0, id)
    d = setChildren(d, pid, list)
  }
  return d
}

export type AlignMode = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom'

/** One node aligns to its parent frame, several align to their common box */
export function align(doc: Doc, ids: string[], mode: AlignMode): Doc {
  const list = topmost(doc, ids)
  if (list.length === 0) return doc
  const parent = list.length === 1 ? doc.nodes[list[0]].parentId : null
  const target = list.length === 1 ? (parent ? absRect(doc, parent) : null) : unionRect(list.map((id) => absRect(doc, id)))
  if (!target) return doc
  return patch(doc, list, (n) => {
    const r = absRect(doc, n.id)
    let x = r.x, y = r.y
    if (mode === 'left') x = target.x
    if (mode === 'hcenter') x = target.x + (target.w - r.w) / 2
    if (mode === 'right') x = target.x + target.w - r.w
    if (mode === 'top') y = target.y
    if (mode === 'vcenter') y = target.y + (target.h - r.h) / 2
    if (mode === 'bottom') y = target.y + target.h - r.h
    return { x: Math.round(n.x + x - r.x), y: Math.round(n.y + y - r.y) }
  })
}

/** Layers panel drop: above/below a row (higher/lower in z) or inside a frame */
export function moveLayer(doc: Doc, id: string, targetId: string, where: 'above' | 'below' | 'inside'): Doc {
  if (id === targetId || ancestors(doc, targetId).includes(id)) return doc
  const target = doc.nodes[targetId]
  if (!target) return doc
  if (where === 'inside') return reparent(doc, id, targetId)
  const parentId = target.parentId
  const without = childrenOf(doc, parentId).filter((c) => c !== id)
  const index = without.indexOf(targetId) + (where === 'above' ? 1 : 0)
  if (doc.nodes[id].parentId === parentId) {
    without.splice(index, 0, id)
    return setChildren(doc, parentId, without)
  }
  return reparent(doc, id, parentId, index)
}

export const allIds = (doc: Doc): string[] => Object.keys(doc.nodes)

export const siblingsOf = (doc: Doc, id: string): string[] => childrenOf(doc, doc.nodes[id]?.parentId ?? null)

export { descendants }
