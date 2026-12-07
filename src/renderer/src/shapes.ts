// Shape outlines shared by the canvas and export: boolean groups, flatten and point editing
import type { BoolOp, SceneNode } from './model'

const f = (v: number) => Math.round(v * 100) / 100

/** A shape's outline as an SVG path, in its own box (0,0 to w,h) */
export function shapeD(n: SceneNode): string {
  const { w, h } = n
  if (n.type === 'ellipse') {
    const rx = w / 2, ry = h / 2
    return `M0 ${f(ry)} A${f(rx)} ${f(ry)} 0 1 0 ${f(w)} ${f(ry)} A${f(rx)} ${f(ry)} 0 1 0 0 ${f(ry)} Z`
  }
  if (n.type === 'path') {
    if (n.points.length < 2) return ''
    return n.points.map(([x, y], i) => `${i ? 'L' : 'M'}${f(x * w)} ${f(y * h)}`).join(' ') + ' Z'
  }
  if (n.type === 'boolean') return ''
  const r = Math.max(0, Math.min(n.radius, w / 2, h / 2))
  if (!r) return `M0 0 H${f(w)} V${f(h)} H0 Z`
  return `M${f(r)} 0 H${f(w - r)} A${f(r)} ${f(r)} 0 0 1 ${f(w)} ${f(r)} V${f(h - r)} A${f(r)} ${f(r)} 0 0 1 ${f(w - r)} ${f(h)} H${f(r)} A${f(r)} ${f(r)} 0 0 1 0 ${f(h - r)} V${f(r)} A${f(r)} ${f(r)} 0 0 1 ${f(r)} 0 Z`
}

/** Where a shape sits in its boolean group: SVG transform */
export const shapeTransform = (n: SceneNode) =>
  `translate(${f(n.x)} ${f(n.y)})${n.rotation ? ` rotate(${n.rotation} ${f(n.w / 2)} ${f(n.h / 2)})` : ''}${n.flipX || n.flipY ? ` translate(${n.flipX ? n.w : 0} ${n.flipY ? n.h : 0}) scale(${n.flipX ? -1 : 1} ${n.flipY ? -1 : 1})` : ''}`

/** Layers that can take part in a boolean */
export const isShape = (n: SceneNode | undefined) => !!n && (n.type === 'rect' || n.type === 'ellipse' || (n.type === 'path' && n.closed) || n.type === 'boolean')

export const BOOL_LABEL: Record<BoolOp, string> = { union: 'Union', subtract: 'Subtract', intersect: 'Intersect', exclude: 'Exclude' }

/** Canvas compositing for each operation, painted shape by shape onto an alpha mask */
export const BOOL_COMPOSITE: Record<BoolOp, GlobalCompositeOperation> = { union: 'source-over', subtract: 'destination-out', intersect: 'destination-in', exclude: 'xor' }

/** A rectangle or ellipse as editable points (Figma's Flatten) */
export function flattenPoints(n: SceneNode): [number, number][] {
  if (n.type === 'ellipse') return Array.from({ length: 32 }, (_, i) => { const a = (i / 32) * Math.PI * 2; return [f((0.5 + Math.cos(a) / 2) * 1e4) / 1e4, f((0.5 + Math.sin(a) / 2) * 1e4) / 1e4] as [number, number] })
  return [[0, 0], [1, 0], [1, 1], [0, 1]]
}

/** A path from points given in its parent's space: the box wraps the points, the points go back to 0..1 */
export function fitPoints(pts: [number, number][]): Pick<SceneNode, 'x' | 'y' | 'w' | 'h' | 'points'> {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1])
  const x = Math.min(...xs), y = Math.min(...ys)
  const w = Math.max(1, Math.max(...xs) - x), h = Math.max(1, Math.max(...ys) - y)
  return { x: f(x), y: f(y), w: f(w), h: f(h), points: pts.map(([px, py]) => [Math.round(((px - x) / w) * 1e4) / 1e4, Math.round(((py - y) / h) * 1e4) / 1e4]) }
}
