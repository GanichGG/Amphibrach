// Home: every project in one place, and where a new one starts.
// Laid out like the file browsers of Figma and CapCut: a sidebar, cards that are mostly picture, one tile that makes a new project.
// The switchers ride a spring: the pill squashes while it moves and lands with a small overshoot.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { aspectName } from './model'
import { mediaUrl, projectApi } from './media'
import type { LibraryItem } from './media'
import logoUrl from './assets/logo.png'
import { setLang, useLang } from './i18n'

export interface NewProjectPreset { w: number; h: number }

interface Props {
  /** Whether the screen is shown; it stays mounted a moment after it closes, to fade out */
  open: boolean
  /** The project open in the editor: the screen can be closed back to it */
  current: string | null
  canClose: boolean
  onClose: () => void
  onNew: (preset: NewProjectPreset | null) => void
  onOpen: (path: string) => void | Promise<void>
  onOpenFile: () => void
  onRename: (path: string, name: string) => Promise<void>
  onDuplicate: (path: string) => Promise<void>
  onRemove: (path: string) => Promise<void>
  /** Bumped by the app when the list changes under the screen */
  version: number
}

const ago = (t: number): string => {
  const s = Math.max(0, (Date.now() - t) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`
  return new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })
}
const clock = (sec: number): string => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`

const FORMATS: { label: string; hint: string; w: number; h: number }[] = [
  { label: 'Vertical', hint: 'TikTok, Reels, Shorts', w: 1080, h: 1920 },
  { label: 'Wide', hint: 'YouTube, presentations', w: 1920, h: 1080 },
  { label: 'Square', hint: 'Feed posts', w: 1080, h: 1080 },
  { label: 'Portrait', hint: 'Instagram feed', w: 1080, h: 1350 },
  { label: '4K', hint: 'Ultra HD video', w: 3840, h: 2160 }
]
type Shapes = 'all' | 'vertical' | 'wide' | 'square'
const shapeOf = (it: LibraryItem): Shapes | null => (it.w <= 0 || it.h <= 0 ? null : it.w / it.h < 0.9 ? 'vertical' : it.w / it.h > 1.1 ? 'wide' : 'square')

// Small line icons in the app's weight
const Ico = ({ d, size = 18 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
)
const I = {
  home: 'M2.5 7.2 8 2.5l5.5 4.7V13a.5.5 0 0 1-.5.5H10V9.5H6v4H3a.5.5 0 0 1-.5-.5V7.2Z',
  star: 'M8 2l1.8 3.7 4 .6-2.9 2.8.7 4L8 11.2 4.4 13.1l.7-4L2.2 6.3l4-.6L8 2Z',
  folder: 'M2 4.5A1.5 1.5 0 0 1 3.5 3h2.4l1.4 1.5h5.2A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5v-7Z',
  search: 'M7 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm3.6-1.4L14 14',
  plus: 'M8 3v10M3 8h10',
  grid: 'M3 3h4v4H3zM9 3h4v4H9zM3 9h4v4H3zM9 9h4v4H9z',
  list: 'M3 4h10M3 8h10M3 12h10',
  more: 'M3.5 8h.01M8 8h.01M12.5 8h.01'
}

/** The mark: a pixel ring */
export function Logo({ size = 32 }: { size?: number }) {
  return <img src={logoUrl} width={size} height={size} alt="" draggable={false} />
}

// ---- Spring pill: a highlight that follows the chosen option on a spring ----
const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v))
interface Spr { x: number; v: number; t: number }
const stepSpr = (s: Spr, k: number, c: number, dt: number) => { s.v += (-k * (s.x - s.t) - c * s.v) * dt; s.x += s.v * dt }

/**
 * Moves `pill` under the child of `box` whose data-key is `active`. Position rides a spring; the pill stretches along the move
 * with its speed and lands with a small overshoot. The box needs position: relative and the options as its direct children.
 */
function useSpringPill(box: React.RefObject<HTMLElement | null>, pill: React.RefObject<HTMLElement | null>, active: string, axis: 'x' | 'y', deps: unknown[] = []) {
  const st = useRef({ p: { x: 0, v: 0, t: 0 } as Spr, s: { x: 0, v: 0, t: 0 } as Spr, init: false, raf: 0, last: 0 })
  useLayoutEffect(() => {
    const b = box.current, el = pill.current
    if (!b || !el) return
    const s = st.current
    const render = () => {
      const sp = clamp(Math.abs(s.p.v) / 9000, 0, 0.02)
      if (axis === 'x') { el.style.width = `${s.s.x}px`; el.style.transform = `translateX(${s.p.x.toFixed(2)}px) scale(${(1 + sp).toFixed(4)}, ${(1 - sp * 0.5).toFixed(4)})` }
      else { el.style.height = `${s.s.x}px`; el.style.transform = `translateY(${s.p.x.toFixed(2)}px) scale(${(1 - sp * 0.5).toFixed(4)}, ${(1 + sp).toFixed(4)})` }
    }
    const loop = (now: number) => {
      const dt = Math.min((now - s.last) / 1000, 1 / 30)
      s.last = now
      for (let i = 0; i < 4; i++) { stepSpr(s.p, 560, 46, dt / 4); stepSpr(s.s, 560, 48, dt / 4) }
      render()
      const rest = Math.abs(s.p.x - s.p.t) < 0.05 && Math.abs(s.p.v) < 0.5 && Math.abs(s.s.x - s.s.t) < 0.05 && Math.abs(s.s.v) < 0.5
      if (rest) { s.p.x = s.p.t; s.s.x = s.s.t; s.p.v = s.s.v = 0; render(); s.raf = 0 } else s.raf = requestAnimationFrame(loop)
    }
    const measure = () => {
      const a = b.querySelector<HTMLElement>(`[data-key="${CSS.escape(active)}"]`)
      if (!a) { el.style.opacity = '0'; return }
      el.style.opacity = '1'
      s.p.t = axis === 'x' ? a.offsetLeft : a.offsetTop
      s.s.t = axis === 'x' ? a.offsetWidth : a.offsetHeight
      if (!s.init) { s.p.x = s.p.t; s.s.x = s.s.t; s.init = true; render(); return }
      if (!s.raf) { s.last = performance.now(); s.raf = requestAnimationFrame(loop) }
    }
    measure()
    const ro = new ResizeObserver(() => { if (!s.raf) { const a = b.querySelector<HTMLElement>(`[data-key="${CSS.escape(active)}"]`); if (a) { s.p.x = s.p.t = axis === 'x' ? a.offsetLeft : a.offsetTop; s.s.x = s.s.t = axis === 'x' ? a.offsetWidth : a.offsetHeight; render() } } })
    ro.observe(b)
    return () => { ro.disconnect() }
  }, [active, axis, ...deps]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => cancelAnimationFrame(st.current.raf), [])
}

/** Options with a light pill that slides to the chosen one, like the reference */
export function Switch<T extends string>({ options, value, onChange, label, className = '' }: {
  options: { value: T; label: React.ReactNode; title?: string }[]
  value: T
  onChange: (v: T) => void
  label: string
  className?: string
}) {
  const box = useRef<HTMLDivElement>(null)
  const pill = useRef<HTMLSpanElement>(null)
  useSpringPill(box, pill, value, 'x', [options.length])
  return (
    <div className={`home-switch ${className}`} ref={box} role="tablist" aria-label={label}>
      <span className="home-pill" ref={pill} />
      {options.map((o) => (
        <button key={o.value} data-key={o.value} role="tab" aria-selected={o.value === value} title={o.title} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  )
}

/** A small frame drawn in the shape of the project's first frame */
function Shape({ w, h, box = 96 }: { w: number; h: number; box?: number }) {
  const r = w > 0 && h > 0 ? w / h : 16 / 9
  const bw = r >= 1 ? box : box * r
  const bh = r >= 1 ? box / r : box
  return <span className="home-shape" style={{ width: Math.round(bw), height: Math.round(bh) }} />
}

export function Home({ open, current, canClose, onClose, onNew, onOpen, onOpenFile, onRename, onDuplicate, onRemove, version }: Props) {
  const lang = useLang()
  const [mounted, setMounted] = useState(open)
  const [items, setItems] = useState<LibraryItem[] | null>(null)
  const [root, setRoot] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [nav, setNav] = useState<'all' | 'starred'>('all')
  const [shape, setShape] = useState<Shapes>('all')
  const [sort, setSort] = useState<'edited' | 'name'>('edited')
  const [view, setView] = useState<'grid' | 'list'>(() => (localStorage.getItem('amphibrach.home.view') === 'list' ? 'list' : 'grid'))
  const [menu, setMenu] = useState<{ x: number; y: number; item: LibraryItem } | null>(null)
  const [formats, setFormats] = useState<{ x: number; y: number } | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [leaving, setLeaving] = useState<string | null>(null)
  const [opening, setOpening] = useState<string | null>(null)
  const lib = projectApi()?.library
  const search = useRef<HTMLInputElement>(null)
  const navBox = useRef<HTMLElement>(null)
  const navPill = useRef<HTMLSpanElement>(null)
  useSpringPill(navBox, navPill, nav, 'y', [mounted])

  // Stays on screen while it fades out
  useEffect(() => {
    if (open) { setMounted(true); return }
    const t = window.setTimeout(() => setMounted(false), 260)
    return () => window.clearTimeout(t)
  }, [open])

  const reload = useCallback(() => {
    void lib?.list().then((r) => {
      if (r.ok) { setItems(r.items); setRoot(r.root); setError(null) } else setError(r.error ?? 'Could not read the projects')
    })
  }, [lib])
  useEffect(() => { if (open) reload() }, [open, reload, version])
  useEffect(() => { localStorage.setItem('amphibrach.home.view', view) }, [view])

  useEffect(() => {
    if (!open) return
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyF') { e.preventDefault(); search.current?.focus(); return }
      if (e.key !== 'Escape') return
      if (menu || formats) { setMenu(null); setFormats(null); return }
      if (renaming) return
      if (query) { setQuery(''); return }
      if (canClose) { e.stopImmediatePropagation(); onClose() }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [open, canClose, formats, menu, onClose, query, renaming])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    let list = (items ?? []).filter((i) => (!q || i.name.toLowerCase().includes(q)) && (nav === 'all' || i.starred) && (shape === 'all' || shapeOf(i) === shape))
    if (sort === 'name') list = [...list].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    return list
  }, [items, query, nav, shape, sort])
  const starredCount = (items ?? []).filter((i) => i.starred).length

  /** The card answers at once; the project loads behind it, and the screen leaves when the editor is ready */
  const openIt = (path: string) => {
    setOpening(path)
    void Promise.resolve(onOpen(path)).finally(() => setOpening(null))
  }
  const act = async (fn: () => Promise<void>) => { await fn(); reload() }
  /** A deleted card shrinks away first, then the rest close the gap */
  const removeWithFade = (it: LibraryItem) => {
    setLeaving(it.path)
    window.setTimeout(() => { void act(() => onRemove(it.path)).then(() => setLeaving(null)) }, 240)
  }
  const star = (it: LibraryItem) => {
    setItems((list) => list && list.map((x) => (x.path === it.path ? { ...x, starred: !it.starred } : x)))
    void lib?.star(it.path, !it.starred)
  }
  const nameField = useRef<HTMLInputElement>(null)
  useEffect(() => { nameField.current?.select() }, [renaming])
  const askFormats = (e: React.MouseEvent) => {
    const b = e.currentTarget.getBoundingClientRect()
    setFormats({ x: Math.max(8, Math.min(b.left, window.innerWidth - 360)), y: b.bottom + 8 })
  }

  if (!mounted) return null

  const rename = (it: LibraryItem) => renaming === it.path ? (
    <input ref={nameField} className="home-rename" defaultValue={it.name}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { const v = e.currentTarget.value.trim(); setRenaming(null); if (v && v !== it.name) void act(() => onRename(it.path, v)) }
        if (e.key === 'Escape') { e.stopPropagation(); setRenaming(null) }
      }}
      onBlur={(e) => { const v = e.currentTarget.value.trim(); setRenaming(null); if (v && v !== it.name) void act(() => onRename(it.path, v)) }} />
  ) : <div className="home-card-name" data-notr title={it.name} onDoubleClick={() => setRenaming(it.path)}>{it.name}</div>

  const cover = (it: LibraryItem, box = 96) => it.cover
    ? <img className="home-cover" alt="" draggable={false} src={`${mediaUrl(it.cover)}?v=${Math.round(it.modified)}`} />
    : <Shape w={it.w} h={it.h} box={box} />
  const meta = (it: LibraryItem) => `Edited ${ago(it.modified)}${it.inLibrary ? '' : ' · elsewhere'}`
  const openMore = (e: React.MouseEvent, it: LibraryItem) => {
    const b = e.currentTarget.getBoundingClientRect()
    setMenu({ x: Math.max(8, b.right - 220), y: b.bottom + 6, item: it })
  }
  const stagger = (i: number): React.CSSProperties => ({ ['--i' as string]: Math.min(i, 14) })

  return (
    <div className={`home${open ? '' : ' closing'}`} data-ui onPointerDown={() => { setMenu(null); setFormats(null) }}>
      <aside className="home-side">
        <div className="home-brand">
          <span title="Amphibrach"><Logo size={28} /></span>
          <span className="grow" />
          <span data-notr><Switch className="compact" label="Language" value={lang} onChange={setLang} options={[{ value: 'en', label: 'EN' }, { value: 'ru', label: 'RU' }]} /></span>
        </div>
        <label className="home-find">
          <Ico d={I.search} size={16} />
          <input ref={search} placeholder="Search projects" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <nav className="home-nav" ref={navBox}>
          <span className="home-nav-pill" ref={navPill} />
          <button data-key="all" className={nav === 'all' ? 'on' : ''} onClick={() => setNav('all')}><Ico d={I.home} />Projects<span className="meta">{items?.length ?? ''}</span></button>
          <button data-key="starred" className={nav === 'starred' ? 'on' : ''} onClick={() => setNav('starred')}><Ico d={I.star} />Starred<span className="meta">{starredCount || ''}</span></button>
        </nav>
        <button className="home-nav-plain" onClick={onOpenFile}><Ico d={I.folder} />Open file…</button>
        <span className="grow" />
        {canClose && <button className="home-nav-plain" onClick={onClose}>Back to editor<span className="kbd">Esc</span></button>}
        <div className="home-store">
          <span className="home-store-label">Stored in</span>
          <button className="home-store-path" title={`${root}\nClick to open`} onClick={() => void lib?.openRoot()}>{root ? root.split(/[\\/]/).slice(-3).join(' / ') : 'Amphibrach / Projects'}</button>
        </div>
      </aside>

      <main className="home-main"><div className="home-col">
        <header className="home-top">
          <h1 key={nav} className="home-title">{nav === 'all' ? 'Projects' : 'Starred'}</h1>
          <span className="grow" />
          <button className="button-primary home-create" onClick={askFormats} onPointerDown={(e) => e.stopPropagation()}><Ico d={I.plus} size={16} />New project</button>
        </header>

        <div className="home-bar">
          <Switch label="Format" value={shape} onChange={setShape} options={[
            { value: 'all', label: 'All' }, { value: 'vertical', label: 'Vertical' }, { value: 'wide', label: 'Wide' }, { value: 'square', label: 'Square' }
          ]} />
          <span className="grow" />
          <Switch label="Sort" value={sort} onChange={setSort} options={[{ value: 'edited', label: 'Last edited' }, { value: 'name', label: 'Name' }]} />
          <Switch label="View" value={view} onChange={setView} className="icons" options={[
            { value: 'grid', label: <Ico d={I.grid} />, title: 'Grid' }, { value: 'list', label: <Ico d={I.list} />, title: 'List' }
          ]} />
        </div>

        {error && <div className="meta versions-error">{error}</div>}
        {items === null && !error && <div className="meta">Loading…</div>}
        {items && items.length > 0 && shown.length === 0 && (
          <div className="home-empty"><b>{query ? `Nothing matches “${query}”` : nav === 'starred' ? 'No starred projects' : 'No projects in this format'}</b>{!query && <span className="meta">{nav === 'starred' ? 'Star a project to keep it here' : 'Pick another format above'}</span>}</div>
        )}

        <div key={`${view}-${nav}-${shape}-${sort}`} className="home-view">
          {view === 'grid' ? (
            <div className="home-grid">
              {nav === 'all' && !query && shape === 'all' && (
                <button className="home-new-tile" style={stagger(0)} onClick={askFormats} onPointerDown={(e) => e.stopPropagation()}>
                  <span className="home-new-plus"><Ico d={I.plus} size={22} /></span>
                  <span className="home-card-name">New project</span>
                  <span className="meta">Choose a format</span>
                </button>
              )}
              {shown.map((it, i) => (
                <div key={it.path} style={stagger(i + 1)} className={`home-card${it.path === current ? ' open' : ''}${leaving === it.path ? ' leaving' : ''}${opening === it.path ? ' opening' : ''}`}
                  onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setMenu({ x: e.clientX, y: e.clientY, item: it }) }}>
                  <div className="home-thumb">
                    <button className="home-thumb-hit" onClick={() => openIt(it.path)} aria-label={`Open ${it.name}`}>{cover(it)}</button>
                    {it.duration > 0 && <span className="home-badge">{clock(it.duration)}</span>}
                    <button className={`home-star${it.starred ? ' on' : ''}`} aria-label={it.starred ? 'Remove star' : 'Star'} onPointerDown={(e) => e.stopPropagation()} onClick={() => star(it)}><Ico d={I.star} size={16} /></button>
                  </div>
                  <div className="home-card-row">
                    <div className="home-card-text">
                      {rename(it)}
                      <div className="meta">{meta(it)}{it.path === current ? ' · open now' : ''}</div>
                    </div>
                    <button className="home-more" aria-label="Project actions" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => openMore(e, it)}><Ico d={I.more} /></button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="home-list">
              <div className="home-row head"><span /><span>Name</span><span>Format</span><span>Length</span><span>Edited</span><span /></div>
              {shown.map((it, i) => (
                <div key={it.path} style={stagger(i)} className={`home-row${it.path === current ? ' open' : ''}${leaving === it.path ? ' leaving' : ''}`}
                  onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setMenu({ x: e.clientX, y: e.clientY, item: it }) }}>
                  <button className="home-row-thumb" onClick={() => openIt(it.path)} aria-label={`Open ${it.name}`}>{cover(it, 30)}</button>
                  <span className="home-row-name">{rename(it)}{it.path === current && <span className="meta"> · open now</span>}</span>
                  <span className="meta">{aspectName(it.w, it.h) || '—'}{it.w ? ` · ${it.w} × ${it.h}` : ''}</span>
                  <span className="meta">{it.duration > 0 ? clock(it.duration) : '—'}</span>
                  <span className="meta">{ago(it.modified)}</span>
                  <span className="home-row-end">
                    <button className={`home-icon${it.starred ? ' on' : ''}`} aria-label="Star" onClick={() => star(it)}><Ico d={I.star} size={16} /></button>
                    <button className="home-icon" aria-label="Project actions" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => openMore(e, it)}><Ico d={I.more} /></button>
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
        {items?.length === 0 && (
          <div className="home-empty"><b>No projects yet</b><span className="meta">Pick a format with New project to begin</span></div>
        )}
      </div></main>

      {formats && (
        <div className="menu home-pop home-formats" style={{ left: formats.x, top: formats.y }} onPointerDown={(e) => e.stopPropagation()}>
          {FORMATS.map((f, i) => (
            <button key={f.label} className="home-format" style={stagger(i)} onClick={() => { setFormats(null); onNew({ w: f.w, h: f.h }) }}>
              <span className="home-format-art"><Shape w={f.w} h={f.h} box={26} /></span>
              <span className="home-format-text"><span>{f.label}</span><span className="meta">{f.hint}</span></span>
              <span className="meta">{aspectName(f.w, f.h)}</span>
            </button>
          ))}
          <div className="menu-sep" />
          <button className="home-format" style={stagger(FORMATS.length)} onClick={() => { setFormats(null); onNew(null) }}>
            <span className="home-format-art"><span className="home-shape blank" style={{ width: 26, height: 18 }} /></span>
            <span className="home-format-text"><span>Blank canvas</span><span className="meta">Frames of any size, added later</span></span>
          </button>
        </div>
      )}

      {menu && (
        <div className="menu home-pop home-actions" style={{ left: Math.min(menu.x, window.innerWidth - 248), top: Math.min(menu.y, window.innerHeight - 260) }} onPointerDown={(e) => e.stopPropagation()} onContextMenu={(e) => e.preventDefault()}>
          <button className="menu-item" onClick={() => { const it = menu.item; setMenu(null); openIt(it.path) }}>Open</button>
          <button className="menu-item" onClick={() => { const it = menu.item; setMenu(null); setRenaming(it.path) }}>Rename</button>
          <button className="menu-item" onClick={() => { const it = menu.item; setMenu(null); star(it) }}>{menu.item.starred ? 'Remove star' : 'Star'}</button>
          <button className="menu-item" disabled={!menu.item.inLibrary} onClick={() => { const it = menu.item; setMenu(null); void act(() => onDuplicate(it.path)) }}>Duplicate</button>
          <button className="menu-item" onClick={() => { const it = menu.item; setMenu(null); void lib?.reveal(it.path) }}>Show in folder</button>
          <div className="menu-sep" />
          <button className="menu-item" onClick={() => { const it = menu.item; setMenu(null); removeWithFade(it) }}>{menu.item.inLibrary ? 'Move to recycle bin' : 'Remove from list'}</button>
        </div>
      )}
    </div>
  )
}
