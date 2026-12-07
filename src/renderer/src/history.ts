import { useCallback, useRef, useState } from 'react'

export interface CommitOptions {
  /**
   * Changes with the same key that follow each other within a short time merge into one undo step,
   * so a drag or a scrub is undone in one go instead of pixel by pixel
   */
  merge?: string
  /** false: change the state without making an undo step (UI state such as an expanded layer) */
  record?: boolean
  /** A step of a drag in progress: timelines are tidied once it ends, not on every step */
  live?: boolean
}

const MERGE_WINDOW_MS = 800
const LIMIT = 200

export function useHistory<T>(initial: T) {
  const [state, setState] = useState({ past: [] as T[], present: initial, future: [] as T[] })
  const last = useRef<{ key: string; time: number } | null>(null)

  const commit = useCallback((fn: (current: T) => T, opts: CommitOptions = {}) => {
    const now = Date.now()
    // Keys starting with "g:" belong to one pointer gesture and merge however long it lasts
    const merge = opts.merge !== undefined && last.current?.key === opts.merge &&
      (opts.merge.startsWith('g:') || now - last.current.time < MERGE_WINDOW_MS)
    last.current = opts.merge !== undefined ? { key: opts.merge, time: now } : null
    setState((h) => {
      const next = fn(h.present)
      if (next === h.present) return h
      if (opts.record === false) return { ...h, present: next }
      if (merge) return { ...h, present: next, future: [] }
      return { past: [...h.past, h.present].slice(-LIMIT), present: next, future: [] }
    })
  }, [])

  const undo = useCallback(() => {
    last.current = null
    setState((h) => (h.past.length === 0 ? h : {
      past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future]
    }))
  }, [])

  const redo = useCallback(() => {
    last.current = null
    setState((h) => (h.future.length === 0 ? h : {
      past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1)
    }))
  }, [])

  /** Replace the whole history, e.g. after loading a saved project */
  const reset = useCallback((value: T) => { last.current = null; setState({ past: [], present: value, future: [] }) }, [])

  return { state: state.present, commit, undo, redo, reset, canUndo: state.past.length > 0, canRedo: state.future.length > 0 }
}
