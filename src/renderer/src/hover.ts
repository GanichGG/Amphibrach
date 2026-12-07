// Hovered layer, shared by the canvas and the layers panel without re-rendering the whole app on every pointer move
import { useSyncExternalStore } from 'react'

let current: string | null = null
const subs = new Set<() => void>()

export const getHover = (): string | null => current
export function setHover(id: string | null): void {
  if (id === current) return
  current = id
  subs.forEach((f) => f())
}
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
export const useHover = (): string | null => useSyncExternalStore(subscribe, getHover)
