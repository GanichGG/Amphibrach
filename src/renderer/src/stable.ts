import { useRef } from 'react'

/**
 * Returns the props with every function replaced by a wrapper that never changes identity
 * but always calls the latest one, so memoized panels skip renders when only handlers were re-created
 */
export function useStableHandlers<T extends object>(props: T): T {
  const latest = useRef(props)
  latest.current = props
  const cache = useRef<Record<string, (...a: unknown[]) => unknown>>({})
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(props)) {
    if (typeof v === 'function') {
      cache.current[k] ??= (...a: unknown[]) => ((latest.current as Record<string, unknown>)[k] as (...a: unknown[]) => unknown)(...a)
      out[k] = cache.current[k]
    } else out[k] = v
  }
  return out as T
}
