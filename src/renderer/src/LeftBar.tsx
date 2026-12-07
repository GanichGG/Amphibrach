import {
  CaretDown, CaretRight, Circle, DeviceMobile, Eye, EyeSlash, FilmSlate, ImageSquare, LockSimple, LockSimpleOpen,
  MagnifyingGlass, PenNib, Play, Pause, Plus, Rectangle, Square, TextAa, Waveform, X, MaskIcon,
  ComponentIcon, InstanceIcon, OverlayIcon, Effects, BeatIcon, GapH, GapV, UnionIcon, SubtractIcon, IntersectIcon, ExcludeIcon } from './icons'
import { memo, useRef, useState } from 'react'
import logoUrl from './assets/logo.png'
import { Segmented } from './ui'
import { STICKERS, SOUNDS, TEXT_PRESETS, renderSound } from './library'
import { TRANSITIONS } from './Timeline'
import { setHover, useHover } from './hover'
import {
  aspectName, formatSize, formatTime, frameDuration, nodeDuration, type Doc, type MediaFile, type SceneNode
} from './model'

interface Props {
  doc: Doc
  files: MediaFile[]
  renamingId: string | null
  /** The project file on disk, and the last save error */
  fileState: { path: string | null; error: string | null }
  onProjectMenu: (e: React.MouseEvent) => void
  /** Back to the home screen with all projects */
  onHome: () => void
  onSelect: (id: string, mode: 'set' | 'toggle' | 'range') => void
  onToggle: (id: string) => void
  onPatch: (id: string, patch: Partial<SceneNode>) => void
  onStartRename: (id: string | null) => void
  onRename: (id: string, name: string) => void
  onRenameProject: (name: string) => void
  onMoveLayer: (id: string, targetId: string, where: 'above' | 'below' | 'inside') => void
  onContextMenu: (e: React.MouseEvent, id: string) => void
  onImport: (files: File[]) => void
  onPlaceFile: (fileId: string) => void
  onRemoveFile: (fileId: string) => void
  /** Adds a library item to the open video, at the playhead */
  onLibrary: (kind: LibKind, id: string) => void
}

export type LibKind = 'text' | 'sticker' | 'sound' | 'transition'

/** Plays a library sound once, for a listen before adding it */
async function preview(id: string) {
  const bytes = await renderSound(id)
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'audio/wav' }))
  const a = new Audio(url)
  a.onended = () => URL.revokeObjectURL(url)
  void a.play()
}

/** Ready-made text styles, stickers, sound effects and transitions; a click adds one at the playhead */
/** The stickers, sounds and text presets panel is switched off for now; flip this to bring it back */
const SHOW_LIBRARY = false

function Library({ onAdd }: { onAdd: (kind: LibKind, id: string) => void }) {
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<LibKind>('text')
  const items: { id: string; label: string; meta?: string }[] =
    tab === 'text' ? TEXT_PRESETS : tab === 'sticker' ? STICKERS
      : tab === 'sound' ? SOUNDS.map((s) => ({ ...s, meta: `${s.dur.toFixed(1)} s` }))
        : TRANSITIONS.map((t) => ({ id: t.value, label: t.label }))
  const Icon = tab === 'text' ? TextAa : tab === 'sticker' ? OverlayIcon : tab === 'sound' ? BeatIcon : Effects
  return (
    <section className="section library">
      <div className="section-head">
        <button className="section-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
          <CaretRight size={10} className={open ? 'caret-icon open' : 'caret-icon'} />
          <span className="section-title">Library</span>
        </button>
      </div>
      {open && (
        <>
          <Segmented<LibKind> size="sm" value={tab} onChange={setTab} options={[
            { value: 'text', label: 'Text' }, { value: 'sticker', label: 'Stickers' }, { value: 'sound', label: 'Sounds' }, { value: 'transition', label: 'Transitions' }
          ]} />
          <div className="library-list">
            {items.map((it) => (
              <div key={it.id} className="list-row library-row" onClick={() => onAdd(tab, it.id)}
                title={tab === 'transition' ? 'Apply to the selected clips: they come in with it' : 'Add to the video at the playhead'}>
                <span className="ico"><Icon size={16} /></span>
                <span className="grow name">{it.label}</span>
                {it.meta && <span className="meta">{it.meta}</span>}
                {tab === 'sound' && (
                  <button className="row-btn" aria-label="Listen" title="Listen" onClick={(e) => { e.stopPropagation(); void preview(it.id) }}><Play size={12} /></button>
                )}
                <button className="row-btn" aria-label="Add" title={tab === 'transition' ? 'Apply' : 'Add'} onClick={(e) => { e.stopPropagation(); onAdd(tab, it.id) }}><Plus size={12} /></button>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  )
}

const fileIcon = { video: FilmSlate, audio: Waveform, image: ImageSquare }

function NodeIcon({ n }: { n: SceneNode }) {
  if (n.isMask) return <MaskIcon size={16} />
  if (n.component) return <ComponentIcon size={16} />
  if (n.instanceOf) return <InstanceIcon size={16} />
  if (n.type === 'boolean') { const B = { union: UnionIcon, subtract: SubtractIcon, intersect: IntersectIcon, exclude: ExcludeIcon }[n.boolOp ?? 'union']; return <B size={16} /> }
  if (n.layout) return n.layout.dir === 'h' ? <GapH size={16} /> : <GapV size={16} />
  const Icon = n.type === 'frame' ? (n.w >= n.h ? Rectangle : DeviceMobile)
    : n.type === 'rect' ? Square : n.type === 'ellipse' ? Circle : n.type === 'text' ? TextAa
    : n.type === 'path' ? PenNib : n.type === 'video' ? FilmSlate : n.type === 'audio' ? Waveform : ImageSquare
  return <Icon size={16} />
}

function FileCard({ file }: { file: MediaFile }) {
  const video = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  const toggle = () => {
    const v = video.current
    if (!v) return
    if (v.paused) { v.play().catch(() => {}); setPlaying(true) } else { v.pause(); setPlaying(false) }
  }
  return (
    <div className="file-body">
      {file.kind !== 'audio' && !file.missing && (
        <div className="thumb">
          {file.kind === 'video'
            ? <video ref={video} src={`${file.url}#t=0.1`} preload="metadata" muted={false} onEnded={() => setPlaying(false)} />
            : <img src={file.url} alt="" draggable={false} />}
          {file.kind === 'video' && (
            <button className="thumb-play" aria-label={playing ? 'Pause' : 'Play'} onClick={toggle}>
              {playing ? <Pause size={24} weight="fill" /> : <Play size={24} />}
            </button>
          )}
          {file.duration > 0 && <span className="dur">{formatTime(file.duration)}</span>}
        </div>
      )}
      <div className="params">
        {file.width > 0 && <div className="param"><span>Resolution</span><span>{file.width} × {file.height}</span></div>}
        {file.duration > 0 && <div className="param"><span>Duration</span><span>{formatTime(file.duration)}</span></div>}
        <div className="param"><span>Size</span><span>{formatSize(file.size)}</span></div>
        <div className="param"><span>Type</span><span>{file.name.split('.').pop()?.toUpperCase()}</span></div>
        {file.missing && <div className="param"><span>Status</span><span className="warn">File not found</span></div>}
      </div>
    </div>
  )
}

function LeftBarView(p: Props) {
  const hoverId = useHover()
  const { doc, files } = p
  const input = useRef<HTMLInputElement>(null)
  const [openFile, setOpenFile] = useState<string | null>(null)
  const [search, setSearch] = useState<string | null>(null)
  const [drag, setDrag] = useState<{ id: string; over: string | null; where: 'above' | 'below' | 'inside' } | null>(null)
  const [renamingProject, setRenamingProject] = useState(false)
  const [filesDrop, setFilesDrop] = useState(false)

  const shown = search ? files.filter((f) => f.name.toLowerCase().includes(search.toLowerCase())) : files
  const frames = doc.root.filter((id) => doc.nodes[id]?.type === 'frame').length

  const selectedAncestors = new Set<string>()
  for (const s of doc.selection) { let q = doc.nodes[s]?.parentId; while (q) { selectedAncestors.add(q); q = doc.nodes[q]?.parentId } }

  const row = (id: string, depth: number, dimmed: boolean): React.ReactNode => {
    const n = doc.nodes[id]
    if (!n) return null
    const selected = doc.selection.includes(id)
    const hasKids = n.children.length > 0
    // Selecting a layer inside a collapsed frame opens it, as Figma does
    const open = n.expanded || selectedAncestors.has(id)
    const hidden = dimmed || !n.visible
    const meta = n.type === 'frame' ? (frameDuration(doc, id) ? formatTime(frameDuration(doc, id)) : '') : nodeDuration(n) ? formatTime(nodeDuration(n)) : ''
    const dropCls = drag?.over === id ? ` drop-${drag.where}` : ''
    return (
      <div key={id}>
        <div
          className={`list-row layer${selected ? ' selected' : ''}${hoverId === id ? ' hover' : ''}${hidden ? ' hidden' : ''}${n.locked ? ' locked' : ''}${dropCls}`}
          style={{ paddingLeft: 4 + depth * 16 }}
          draggable={p.renamingId !== id}
          onMouseEnter={() => setHover(id)}
          onMouseLeave={() => setHover(null)}
          onMouseDown={(e) => { if (e.button === 0) p.onSelect(id, e.shiftKey ? 'range' : e.ctrlKey || e.metaKey ? 'toggle' : 'set') }}
          onContextMenu={(e) => { e.preventDefault(); if (!selected) p.onSelect(id, 'set'); p.onContextMenu(e, id) }}
          onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('application/x-amphibrach-layer', id); setDrag({ id, over: null, where: 'above' }) }}
          onDragOver={(e) => {
            if (!drag || drag.id === id) return
            e.preventDefault()
            const r = e.currentTarget.getBoundingClientRect()
            const t = (e.clientY - r.top) / r.height
            const where = n.type === 'frame' && t > 0.25 && t < 0.75 ? 'inside' : t < 0.5 ? 'above' : 'below'
            if (drag.over !== id || drag.where !== where) setDrag({ ...drag, over: id, where })
          }}
          onDrop={(e) => { e.preventDefault(); if (drag?.over) p.onMoveLayer(drag.id, drag.over, drag.where); setDrag(null) }}
          onDragEnd={() => setDrag(null)}
        >
          <button className="caret" aria-label={open ? 'Collapse' : 'Expand'} style={{ visibility: hasKids ? 'visible' : 'hidden' }}
            onMouseDown={(e) => e.stopPropagation()} onClick={() => p.onToggle(id)}>
            <CaretRight size={10} className={open ? 'caret-icon open' : 'caret-icon'} />
          </button>
          <span className="ico"><NodeIcon n={n} /></span>
          {p.renamingId === id ? (
            <input className="rename" autoFocus defaultValue={n.name} onFocus={(e) => e.currentTarget.select()}
              onMouseDown={(e) => e.stopPropagation()}
              onBlur={(e) => p.onRename(id, e.currentTarget.value)}
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.key === 'Enter') e.currentTarget.blur()
                if (e.key === 'Escape') { e.currentTarget.value = n.name; e.currentTarget.blur() }
              }} />
          ) : (
            <span className="grow name" onDoubleClick={() => p.onStartRename(id)}>
              {n.name}{n.type === 'frame' && aspectName(n.w, n.h) ? <span className="meta"> · {aspectName(n.w, n.h)}</span> : null}
            </span>
          )}
          <span className="row-actions">
            <button className={`row-btn${n.locked ? ' on' : ''}`} aria-label={n.locked ? 'Unlock' : 'Lock'} onMouseDown={(e) => e.stopPropagation()}
              onClick={() => p.onPatch(id, { locked: !n.locked })}>
              {n.locked ? <LockSimple size={14} /> : <LockSimpleOpen size={14} />}
            </button>
            <button className={`row-btn${!n.visible ? ' on' : ''}`} aria-label={n.visible ? 'Hide' : 'Show'} onMouseDown={(e) => e.stopPropagation()}
              onClick={() => p.onPatch(id, { visible: !n.visible })}>
              {n.visible ? <Eye size={14} /> : <EyeSlash size={14} />}
            </button>
          </span>
          {meta && <span className="dur">{meta}</span>}
        </div>
        {hasKids && open && (
          <div className={selected ? 'layer-group selected-group' : 'layer-group'}>
            {[...n.children].reverse().map((c) => row(c, depth + 1, hidden))}
          </div>
        )}
      </div>
    )
  }

  return (
    <aside className="bar bar-left">
      <div className="project">
        <button className="project-home" aria-label="All projects" title="All projects (Ctrl+Shift+H)" onClick={p.onHome}><img src={logoUrl} width={18} height={18} alt="" draggable={false} /></button>
        <div className="grow">
          {renamingProject ? (
            <input className="rename" autoFocus defaultValue={doc.name} onFocus={(e) => e.currentTarget.select()}
              onBlur={(e) => { setRenamingProject(false); const v = e.currentTarget.value.trim(); if (v && v !== doc.name) p.onRenameProject(v) }}
              onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.currentTarget.value = doc.name; e.currentTarget.blur() } }} />
          ) : (
            <div className="project-name" onDoubleClick={() => setRenamingProject(true)} title="Double-click to rename">{doc.name}</div>
          )}
          <div className="meta project-file" title={p.fileState.error ?? p.fileState.path ?? 'Ctrl+S saves the project to a file'}>
            {p.fileState.error ? <span className="save-error">Not saved</span> : p.fileState.path ? p.fileState.path.split(/[\\/]/).pop() : 'Not saved to a file'} · {`${frames} ${frames === 1 ? 'frame' : 'frames'}`}
          </div>
        </div>
        <button className="icon-btn" aria-label="Project menu" title="Project" onClick={p.onProjectMenu}><CaretDown size={16} /></button>
      </div>

      <section
        className={`section files${filesDrop ? ' drop' : ''}`}
        onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setFilesDrop(true) } }}
        onDragLeave={() => setFilesDrop(false)}
        onDrop={(e) => { e.preventDefault(); setFilesDrop(false); p.onImport(Array.from(e.dataTransfer.files)) }}
      >
        <div className="section-head">
          <span className="section-title">Files</span>
          <button className={`icon-btn${search !== null ? ' on' : ''}`} aria-label="Search files" title="Search files"
            onClick={() => setSearch(search === null ? '' : null)}><MagnifyingGlass size={16} /></button>
          <button className="icon-btn" aria-label="Import files" title="Import files" onClick={() => input.current?.click()}><Plus size={16} /></button>
          <input ref={input} type="file" multiple accept="video/*,audio/*,image/*" hidden
            onChange={(e) => { if (e.target.files) p.onImport(Array.from(e.target.files)); e.target.value = '' }} />
        </div>
        {search !== null && (
          <div className="field search">
            <span className="lead" style={{ cursor: 'default' }}><MagnifyingGlass size={14} /></span>
            <input autoFocus placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') setSearch(null) }} />
            {search && <button className="row-btn on" aria-label="Clear" onClick={() => setSearch('')}><X size={12} /></button>}
          </div>
        )}
        {files.length === 0 && <div className="meta empty-files">Drop video, audio or images here, or press +</div>}
        {shown.map((f) => {
          const Icon = fileIcon[f.kind]
          const open = openFile === f.id
          return (
            <div key={f.id} className={open ? 'file-card' : 'file-item'}>
              <div className={`list-row file-row${open ? ' selected' : ''}${f.missing ? ' missing' : ''}`} draggable={!f.missing}
                onClick={() => setOpenFile(open ? null : f.id)}
                onDoubleClick={() => !f.missing && p.onPlaceFile(f.id)}
                onDragStart={(e) => { e.dataTransfer.setData('application/x-amphibrach-file', f.id); e.dataTransfer.effectAllowed = 'copy' }}
                title={f.missing ? 'File not found on disk' : 'Drag onto the canvas, or double-click to place'}>
                <span className="ico"><Icon size={16} /></span>
                <span className="grow name">{f.name}</span>
                <span className="meta">{formatSize(f.size)}</span>
                <button className="row-btn" aria-label="Remove file" title="Remove file"
                  onClick={(e) => { e.stopPropagation(); if (openFile === f.id) setOpenFile(null); p.onRemoveFile(f.id) }}><X size={12} /></button>
              </div>
              {open && <FileCard file={f} />}
            </div>
          )
        })}
      </section>

      {SHOW_LIBRARY && <Library onAdd={p.onLibrary} />}

      <section className="section layers" style={{ borderBottom: 0, gap: 0 }}
        onDragOver={(e) => { if (drag) e.preventDefault() }}>
        <div className="section-head" style={{ marginBottom: 4 }}><span className="section-title">Layers</span></div>
        {doc.root.length === 0 && <div className="meta empty-files">No layers yet</div>}
        {[...doc.root].reverse().map((id) => row(id, 0, false))}
      </section>
    </aside>
  )
}

/** Re-renders only when the document, files or save state change, not on every playback frame */
export const LeftBar = memo(LeftBarView)
