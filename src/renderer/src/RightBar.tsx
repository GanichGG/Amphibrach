import {
  AlignBottom, AlignCenterHorizontal, AlignCenterVertical, AlignLeft, AlignRight, AlignTop, Angle, ArrowClockwise,
  CircleHalf, CornersOut, DotsThree, Drop, DropHalf, Eye, EyeSlash, FrameCorners, Gauge, LinkSimple, LinkSimpleBreak,
  FadeIn, FadeOut, Minus, Plus, FlipH, FlipV, BlendIcon, BlurIcon, AnimIn, AnimOut, Scissors, CropIcon, MaskIcon, LineHeightIcon, LetterSpacingIcon, FontSizeIcon, ScaleIcon, StartIcon, StyleIcon, StrokeWidthIcon, ReverseIcon, StabilizeIcon, Snowflake, KeyColor, SpeakerHigh, SpeakerSlash, Sun, TextAlignCenter, TextAlignLeft, TextAlignRight, ThermometerSimple, Timer, BeatIcon, DenoiseIcon, DuckIcon,
  ComponentIcon, InstanceIcon, ArrowRight, ArrowDown, GapH, GapV, PadH, PadV, StylesIcon, DetachIcon
} from './icons'
import { memo, useMemo, useState } from 'react'
import type { AlignMode } from './actions'
import type { ExportFormat } from './export'
import { FORMATS, videoSize, type VideoCodec, type VideoQuality, type VideoSettings } from './exportVideo'

type Fmt = 'png' | 'jpg' | VideoCodec
import {
  ancestors, animated, aspectName, formatTime, frameDuration, framePresets, isClip, isTimed, keyAt, keyedChange, measureText, nodeDuration, parseTime, propAt, srcAt, trimTo, withKey, withoutKey, SPEED_PRESETS, LOOKS,
  uid, type AutoLayout, type Crop, type Doc, type HConstraint, type KeyProp, type MediaFile, type SceneNode, type Style, type VConstraint
} from './model'
import { useFonts } from './fonts'
import { ScrubField } from './ScrubField'
import { SpeedCurve } from './SpeedCurve'
import { Checkbox, Dropdown, IconButton, PaintRow, Section, Segmented } from './ui'
import type { AnimKind, BlendMode } from './model'

const BLENDS: (BlendMode | 'sep')[] = ['normal', 'sep', 'darken', 'multiply', 'color-burn', 'sep', 'lighten', 'screen', 'color-dodge', 'sep',
  'overlay', 'soft-light', 'hard-light', 'sep', 'difference', 'exclusion', 'sep', 'hue', 'saturation', 'color', 'luminosity']
const blendLabel = (b: BlendMode) => b.split('-').map((w, i) => (i ? w : w[0].toUpperCase() + w.slice(1))).join(' ')
const TEXT_ANIMS: { value: AnimKind; label: string }[] = [
  { value: 'typewriter', label: 'Typewriter' }, { value: 'wordPop', label: 'Word pop' }, { value: 'letterRise', label: 'Letters rise' }
]
const CROPS: { value: string; label: string; ratio: number | null }[] = [
  { value: 'free', label: 'Free', ratio: null }, { value: '16:9', label: '16:9', ratio: 16 / 9 }, { value: '9:16', label: '9:16', ratio: 9 / 16 },
  { value: '1:1', label: '1:1', ratio: 1 }, { value: '4:5', label: '4:5', ratio: 4 / 5 }, { value: '4:3', label: '4:3', ratio: 4 / 3 }, { value: '2.35:1', label: '2.35:1', ratio: 2.35 }
]
/** Text looks like CapCut's style row: fill, outline, box and shadow together */
const TEXT_STYLES: { label: string; look: Partial<SceneNode> }[] = [
  { label: 'Plain', look: { fill: { color: 'FFFFFF', opacity: 100, visible: true }, stroke: null, textBg: null, shadow: null } },
  { label: 'Outline', look: { fill: { color: 'FFFFFF', opacity: 100, visible: true }, stroke: { color: '000000', opacity: 100, visible: true, width: 4 }, textBg: null, shadow: null } },
  { label: 'Box', look: { fill: { color: 'FFFFFF', opacity: 100, visible: true }, stroke: null, textBg: { color: '000000', opacity: 70, pad: 16, radius: 10 }, shadow: null } },
  { label: 'Shadow', look: { fill: { color: 'FFFFFF', opacity: 100, visible: true }, stroke: null, textBg: null, shadow: { x: 0, y: 6, blur: 18, color: '000000', opacity: 70, visible: true } } },
  { label: 'Label', look: { fill: { color: '111111', opacity: 100, visible: true }, stroke: null, textBg: { color: 'FFFFFF', opacity: 100, pad: 14, radius: 8 }, shadow: null } }
]
const ANIMS: { value: AnimKind; label: string }[] = [
  { value: 'none', label: 'None' }, { value: 'fade', label: 'Fade' },
  { value: 'slideLeft', label: 'Slide left' }, { value: 'slideRight', label: 'Slide right' }, { value: 'slideUp', label: 'Slide up' }, { value: 'slideDown', label: 'Slide down' },
  { value: 'zoomIn', label: 'Zoom in' }, { value: 'zoomOut', label: 'Zoom out' }, { value: 'spin', label: 'Spin' }, { value: 'pop', label: 'Pop' }
]

export type ZoomCmd = 'in' | 'out' | 'fit' | 'selection' | number

interface Props {
  doc: Doc
  files: MediaFile[]
  zoom: number
  onPatch: (ids: string[], fn: Partial<SceneNode> | ((n: SceneNode) => Partial<SceneNode>), merge?: string) => void
  onAlign: (mode: AlignMode) => void
  onPageBg: (hex: string) => void
  onZoom: (cmd: ZoomCmd) => void
  onExport: (ids: string[], format: ExportFormat, scale: number, video?: VideoSettings) => void
  onMore: (e: React.MouseEvent) => void
  /** Adds an image to the project for an image fill; resolves to its file id */
  onImportImage: (file: File) => Promise<string | null>
  /** Playhead of the selection's frame: keyframes are set there */
  time: number
  onProcess: (id: string, op: 'reverse' | 'stabilize' | 'denoise') => void
  onAudioTool: (id: string, op: 'beats' | 'clearBeats' | 'duck' | 'unduck' | 'level') => void
  onFreeze: () => void
  onStyleCaptions: (id: string) => void
  /** Any document edit in one undo step (styles, which live on the document) */
  onDoc: (fn: (d: Doc) => Doc, merge?: string) => void
  onCommand: (cmd: 'autoLayout' | 'goToMain' | 'resetInstance' | 'detach' | 'component') => void
}

const H_CONS: { value: HConstraint; label: string }[] = [{ value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }, { value: 'leftRight', label: 'Left and right' }, { value: 'center', label: 'Center' }, { value: 'scale', label: 'Scale' }]
const V_CONS: { value: VConstraint; label: string }[] = [{ value: 'top', label: 'Top' }, { value: 'bottom', label: 'Bottom' }, { value: 'topBottom', label: 'Top and bottom' }, { value: 'center', label: 'Center' }, { value: 'scale', label: 'Scale' }]
/** Names of auto layout alignments along and across its direction */
const mainNames = (dir: 'h' | 'v') => ({ start: dir === 'h' ? 'Left' : 'Top', center: 'Center', end: dir === 'h' ? 'Right' : 'Bottom', between: 'Space between' })
const crossNames = (dir: 'h' | 'v') => ({ start: dir === 'h' ? 'Top' : 'Left', center: 'Center', end: dir === 'h' ? 'Bottom' : 'Right' })
const textStyleMeta = (t: NonNullable<Style['text']>) => `${t.fontFamily} · ${t.fontSize}/${t.lineHeight}`

const signed = (v: number): string => (v > 0 ? `+${v}` : v < 0 ? `−${Math.abs(v)}` : '0')
const typeTitle: Record<SceneNode['type'], string> = { frame: 'Frame', rect: 'Rectangle', ellipse: 'Ellipse', text: 'Text', path: 'Vector', video: 'Video', image: 'Image', audio: 'Audio', boolean: 'Boolean' }
const weights = [{ value: 100, label: 'Thin' }, { value: 200, label: 'Extra Light' }, { value: 300, label: 'Light' }, { value: 400, label: 'Regular' }, { value: 500, label: 'Medium' },
  { value: 600, label: 'Semi Bold' }, { value: 700, label: 'Bold' }, { value: 800, label: 'Extra Bold' }, { value: 900, label: 'Black' }]
const pct = (v: number) => `${Math.round(v)}%`
/** Which preset a speed curve is, or 'custom' */
const speedPreset = (c: [number, number][] | null | undefined): string =>
  !c?.length ? 'none' : SPEED_PRESETS.find((p) => JSON.stringify(p.points) === JSON.stringify(c))?.id ?? 'custom'
const speedLabel = (c: [number, number][] | null | undefined): string => {
  const id = speedPreset(c)
  return id === 'none' ? 'No curve' : id === 'custom' ? 'Custom curve' : SPEED_PRESETS.find((p) => p.id === id)!.label
}

/** The shared value of a property, or null when the selected layers differ */
function common<T>(nodes: SceneNode[], get: (n: SceneNode) => T): T | null {
  if (nodes.length === 0) return null
  const v = get(nodes[0])
  return nodes.every((n) => get(n) === v) ? v : null
}

function RightBarView({ doc, files, zoom, onPatch, onAlign, onPageBg, onZoom, onExport, onMore, onImportImage, time, onProcess, onAudioTool, onFreeze, onStyleCaptions, onDoc, onCommand }: Props) {
  const fonts = useFonts()
  // Solid colors used on the page, most used first, for the picker's swatches
  const docColors = useMemo(() => {
    const count = new Map<string, number>()
    for (const n of Object.values(doc.nodes)) {
      for (const p of [n.fill, n.stroke]) if (p && (p.kind ?? 'solid') === 'solid') count.set(p.color, (count.get(p.color) ?? 0) + 1)
    }
    return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c)
  }, [doc.nodes])
  const [withSound, setWithSound] = useState(true)
  const [linked, setLinked] = useState(false)
  const [format, setFormat] = useState<Fmt | null>(null)
  const [fps, setFps] = useState(30)
  const [quality, setQuality] = useState<VideoQuality>('high')
  const [exportOpen, setExportOpen] = useState(false)
  const [scale, setScale] = useState(1)

  // A video picked with its linked sound (selected together on the canvas) is edited as the video; time edits still reach both
  const picked = doc.selection.map((id) => doc.nodes[id]).filter(Boolean)
  const nodes = picked.some((n) => n.type !== 'audio') && picked.every((n) => n.type !== 'audio' || (n.linkId && picked.some((v) => v.type === 'video' && v.linkId === n.linkId)))
    ? picked.filter((n) => n.type !== 'audio') : picked
  const ids = nodes.map((n) => n.id)
  const one = nodes.length === 1 ? nodes[0] : null
  const types = new Set(nodes.map((n) => n.type))
  const only = (t: SceneNode['type']) => types.size === 1 && types.has(t)
  const all = (...t: SceneNode['type'][]) => nodes.length > 0 && nodes.every((n) => t.includes(n.type))
  const key = (field: string) => `props:${ids.join(',')}:${field}`
  const set = (field: string, fn: Partial<SceneNode> | ((n: SceneNode) => Partial<SceneNode>)) => onPatch(ids, fn, key(field))
  // Fades go to the clip and its linked video or sound together
  const setClip = (field: string, change: Partial<SceneNode> | ((n: SceneNode) => Partial<SceneNode>)) => {
    const links = new Set(nodes.map((n) => n.linkId).filter(Boolean))
    const all = Object.keys(doc.nodes).filter((id) => ids.includes(id) || (doc.nodes[id].linkId && links.has(doc.nodes[id].linkId)))
    onPatch(all, change, key(field))
  }
  const file = one?.fileId ? files.find((f) => f.id === one.fileId) : undefined

  // Text boxes follow their content: size changes re-measure them
  const setText = (field: string, change: Partial<SceneNode>) =>
    set(field, (n) => (n.type === 'text' ? { ...change, ...measureText({ ...n, ...change }) } : change))

  // ---- Keyframes: the diamond sets or removes a key at the playhead; animated fields show their value there ----
  const localT = (n: SceneNode) => time - (n.start ?? 0)
  const shown = (prop: KeyProp) => common(nodes, (n) => Math.round(propAt(n, prop, localT(n)) * 100) / 100)
  const keyState = (prop: KeyProp): 'off' | 'between' | 'on' => {
    if (!nodes.some((n) => animated(n, prop))) return 'off'
    return nodes.every((n) => keyAt(n, prop, localT(n))) ? 'on' : 'between'
  }
  /** Volume lives on the sound: a video's linked sound clip gets the same keys */
  const keyTargets = (prop: KeyProp) => {
    if (prop !== 'volume') return ids
    const links = new Set(nodes.map((n) => n.linkId).filter(Boolean))
    return Object.keys(doc.nodes).filter((id) => ids.includes(id) || (doc.nodes[id].linkId && links.has(doc.nodes[id].linkId)))
  }
  const toggleKey = (prop: KeyProp) => onPatch(keyTargets(prop), (n) => {
    const l = localT(n)
    return keyAt(n, prop, l) ? withoutKey(n, prop, l) : withKey(n, prop, l, propAt(n, prop, l))
  }, `${key('key')}:${prop}:${Date.now()}`)
  const setKeyed = (prop: KeyProp, v: number) => onPatch(keyTargets(prop), (n) => keyedChange(n, { [prop]: v }, localT(n)), key(prop))
  const keyProps = (prop: KeyProp) => ({ keyState: keyState(prop), onKey: () => toggleKey(prop) })
  /** Value, change and keyframe diamond of an animatable field */
  const kf = (prop: KeyProp) => ({ value: shown(prop), onChange: (v: number) => setKeyed(prop, v), ...keyProps(prop) })
  /** Text fields re-measure the box after the change */
  const kfText = (prop: KeyProp) => ({
    ...kf(prop),
    onChange: (v: number) => onPatch(ids, (n) => {
      const c = keyedChange(n, { [prop]: v }, localT(n))
      return n.type === 'text' ? { ...c, ...measureText({ ...n, ...c }) } : c
    }, key(prop))
  })

  const zoomMenu = (
    <Dropdown<ZoomCmd | 'pct'> value="pct" display={`${Math.round(zoom * 100)}%`} width={80}
      options={[
        { value: 'in', label: 'Zoom in', kbd: 'Ctrl+=' }, { value: 'out', label: 'Zoom out', kbd: 'Ctrl+−' }, 'sep',
        { value: 'fit', label: 'Zoom to fit', kbd: 'Shift+1' }, { value: 'selection', label: 'Zoom to selection', kbd: 'Shift+2', disabled: nodes.length === 0 }, 'sep',
        { value: 0.5, label: '50%' }, { value: 1, label: '100%', kbd: 'Shift+0' }, { value: 2, label: '200%' }
      ]}
      onChange={(v) => { if (v !== 'pct') onZoom(v) }} />
  )

  // Video and sound formats export the whole frame the selection is in; images export the selected layers
  const videoFrameId = nodes.length ? (ancestors(doc, nodes[0].id)[0] ?? nodes[0].id) : null
  const videoFrame = videoFrameId && doc.nodes[videoFrameId]?.type === 'frame' && frameDuration(doc, videoFrameId) > 0 ? doc.nodes[videoFrameId] : null
  const fmt: Fmt = format ?? (videoFrame ? 'h264' : 'png')
  const media = fmt !== 'png' && fmt !== 'jpg' ? FORMATS[fmt] : null
  const size = videoFrame ? videoSize(videoFrame) : null
  const exportBody = (
    <>
      <div className="row row-1">
        <Dropdown<Fmt> label="Format" value={fmt} display={media ? media.label : fmt.toUpperCase()} onChange={setFormat} options={[
          ...(Object.keys(FORMATS) as VideoCodec[]).map((c) => ({ value: c as Fmt, label: FORMATS[c].label, disabled: !videoFrame })),
          'sep', { value: 'png', label: 'PNG image' }, { value: 'jpg', label: 'JPG image' }
        ]} />
      </div>
      {media ? (
        (media.video || media.quality) && (
          <div className="row">
            {media.video && <Dropdown<number> label="FPS" value={fps} onChange={setFps} options={[24, 25, 30, 50, 60].map((v) => ({ value: v, label: String(v) }))} />}
            {media.quality && <Dropdown<VideoQuality> label="Quality" value={quality} onChange={setQuality}
              options={[{ value: 'high', label: 'High' }, { value: 'standard', label: 'Standard' }, { value: 'small', label: 'Small file' }]} />}
          </div>
        )
      ) : (
        <div className="row">
          <Dropdown<number> label="Size" value={scale} onChange={setScale} options={[{ value: 0.5, label: '0.5x' }, { value: 1, label: '1x' }, { value: 2, label: '2x' }, { value: 3, label: '3x' }]} />
        </div>
      )}
      {media ? (
        <>
          {media.video && media.audio && <Checkbox checked={withSound} onChange={setWithSound} label="Include sound" />}
          <button className="button-primary" disabled={!videoFrame} title={videoFrame ? `${videoFrame.name}.${media.ext}` : undefined}
            onClick={() => videoFrame && onExport([videoFrame.id], 'video', 1, { codec: fmt as VideoCodec, fps, quality, audio: !media.video || withSound })}>
            {videoFrame ? `Export ${media.ext.toUpperCase()}` : 'Select a frame with video'}
          </button>
        </>
      ) : (
        <button className="button-primary" disabled={nodes.length === 0 || all('audio')} onClick={() => onExport(ids, fmt as ExportFormat, scale)}>
          {nodes.length === 0 ? 'Select layers to export' : `Export ${nodes.length === 1 ? fmt.toUpperCase() : `${nodes.length} layers`}`}
        </button>
      )}
      {media && videoFrame && (
        <div className="meta hint">
          {formatTime(frameDuration(doc, videoFrame.id))}{media.video ? ` · ${size!.w}×${size!.h}, the frame's size` : ''} · {media.hint}
        </div>
      )}
    </>
  )
  // Collapsed by default, like Figma: the plus opens the settings
  const exportSection = (
    <Section title="Export" actions={
      <IconButton label={exportOpen ? 'Hide export settings' : 'Add export settings'} onClick={() => setExportOpen(!exportOpen)}>
        {exportOpen ? <Minus size={16} /> : <Plus size={16} />}
      </IconButton>}>
      {exportOpen && <div className="section-body">{exportBody}</div>}
    </Section>
  )

  // Design sections for layers on the canvas, clip sections for video and sound
  const visual = nodes.length > 0 && !all('audio')
  const timed = one && isTimed(one) && !one.freeze
  // Layers inside a video frame can be given a time on its timeline
  const inVideo = one && one.type !== 'frame' && !!one.parentId && frameDuration(doc, ancestors(doc, one.id)[0] ?? one.id) > 0
  const visualOne = one && one.type !== 'audio' ? one : null

  // ---- Figma design: components, auto layout, constraints, styles ----
  const parent = one?.parentId ? doc.nodes[one.parentId] : null
  const L = one?.type === 'frame' ? one.layout : null
  const setL = (layout: AutoLayout | null) => set('layout', { layout })
  const instanceCount = one?.component ? Object.values(doc.nodes).filter((n) => n.instanceOf === one.id).length : 0
  const sharedParent = nodes.length > 0 && nodes.every((n) => n.parentId === nodes[0].parentId) && parent ? parent : null
  const designSections = (
    <>
      {one?.component && (
        <Section title="Main component">
          <div className="field component-field"><span className="lead"><ComponentIcon size={16} /></span><span>{instanceCount ? `${instanceCount} instance${instanceCount > 1 ? 's' : ''}` : 'No instances yet'}</span></div>
          <div className="meta">Copies of it are instances and follow its changes</div>
        </Section>
      )}
      {one?.instanceOf && (
        <Section title="Instance" actions={<>
          <IconButton label="Reset instance" onClick={() => onCommand('resetInstance')}><ArrowClockwise size={16} /></IconButton>
          <IconButton label="Detach instance  Ctrl+Alt+B" onClick={() => onCommand('detach')}><DetachIcon size={16} /></IconButton>
        </>}>
          <button className="field component-field link" title="Go to main component" onClick={() => onCommand('goToMain')}>
            <span className="lead"><InstanceIcon size={16} /></span><span>{doc.nodes[one.instanceOf]?.name ?? 'Missing main'}</span>
          </button>
          {(one.overrides ?? []).length > 0 && <div className="meta">Changed here: {one.overrides.join(', ')}</div>}
        </Section>
      )}
      {one && one.srcId && !one.instanceOf && (
        <Section title="Instance layer" actions={(one.overrides ?? []).length ? <IconButton label="Reset changes" onClick={() => onCommand('resetInstance')}><ArrowClockwise size={16} /></IconButton> : undefined}>
          <div className="meta">{(one.overrides ?? []).length ? `Changed here: ${one.overrides.join(', ')}` : 'Text, fill and visibility can change per instance'}</div>
        </Section>
      )}

      {one?.type === 'frame' && !one.instanceOf && (
        <Section title="Auto layout" actions={L
          ? <IconButton label="Remove auto layout  Alt+Shift+A" onClick={() => setL(null)}><Minus size={16} /></IconButton>
          : <IconButton label="Add auto layout  Shift+A" onClick={() => onCommand('autoLayout')}><Plus size={16} /></IconButton>}>
          {L && (
            <>
              <div className="row">
                <Segmented<'h' | 'v'> size="sm" label="Direction" value={L.dir} onChange={(dir) => setL({ ...L, dir })}
                  options={[{ value: 'h', title: 'Horizontal', label: <ArrowRight size={14} /> }, { value: 'v', title: 'Vertical', label: <ArrowDown size={14} /> }]} />
                <ScrubField lead={L.dir === 'h' ? <GapH size={16} /> : <GapV size={16} />} title="Gap between items" value={L.gap} min={0} max={2000} onChange={(gap) => setL({ ...L, gap })} />
              </div>
              <div className="row">
                <ScrubField lead={<PadH size={16} />} title="Horizontal padding" value={L.pad[3]} min={0} max={2000} onChange={(v) => setL({ ...L, pad: [L.pad[0], v, L.pad[2], v] })} />
                <ScrubField lead={<PadV size={16} />} title="Vertical padding" value={L.pad[0]} min={0} max={2000} onChange={(v) => setL({ ...L, pad: [v, L.pad[1], v, L.pad[3]] })} />
              </div>
              <div className="row">
                <Dropdown<AutoLayout['justify']> title="Distribution along the direction" value={L.justify} display={mainNames(L.dir)[L.justify]}
                  options={(['start', 'center', 'end', 'between'] as const).map((v) => ({ value: v, label: mainNames(L.dir)[v] }))} onChange={(justify) => setL({ ...L, justify })} />
                <Dropdown<AutoLayout['align']> title="Alignment across the direction" value={L.align} display={crossNames(L.dir)[L.align]}
                  options={(['start', 'center', 'end'] as const).map((v) => ({ value: v, label: crossNames(L.dir)[v] }))} onChange={(align) => setL({ ...L, align })} />
              </div>
              <div className="row">
                <Checkbox label="Hug width" title="The width follows the content" checked={L.hugW} onChange={(hugW) => setL({ ...L, hugW })} />
                <Checkbox label="Hug height" title="The height follows the content" checked={L.hugH} onChange={(hugH) => setL({ ...L, hugH })} />
              </div>
            </>
          )}
        </Section>
      )}

      {sharedParent?.layout && (
        <Section title="Resizing">
          <div className="row">
            <Checkbox label={sharedParent.layout.dir === 'h' ? 'Fill width' : 'Fill height'} title="Takes the free space of the auto layout frame"
              checked={common(nodes, (n) => n.grow) === true} mixed={common(nodes, (n) => n.grow) === null} onChange={(grow) => set('grow', { grow })} />
            <Checkbox label={sharedParent.layout.dir === 'h' ? 'Fill height' : 'Fill width'} title="Stretches across the auto layout frame"
              checked={common(nodes, (n) => n.stretch) === true} mixed={common(nodes, (n) => n.stretch) === null} onChange={(stretch) => set('stretch', { stretch })} />
          </div>
        </Section>
      )}

      {sharedParent && !sharedParent.layout && sharedParent.type === 'frame' && (
        <Section title="Constraints">
          <div className="row">
            <Dropdown<HConstraint> icon={<PadH size={16} />} title="Horizontal: how the layer follows its frame's width"
              value={common(nodes, (n) => n.constraints?.h ?? 'left') ?? 'left'} display={H_CONS.find((c) => c.value === common(nodes, (n) => n.constraints?.h ?? 'left'))?.label ?? 'Mixed'}
              options={H_CONS} onChange={(h) => set('consH', (n) => ({ constraints: { v: n.constraints?.v ?? 'top', h } }))} />
            <Dropdown<VConstraint> icon={<PadV size={16} />} title="Vertical: how the layer follows its frame's height"
              value={common(nodes, (n) => n.constraints?.v ?? 'top') ?? 'top'} display={V_CONS.find((c) => c.value === common(nodes, (n) => n.constraints?.v ?? 'top'))?.label ?? 'Mixed'}
              options={V_CONS} onChange={(v) => set('consV', (n) => ({ constraints: { h: n.constraints?.h ?? 'left', v } }))} />
          </div>
        </Section>
      )}
    </>
  )

  /** Picks, creates or detaches a shared style for the selection */
  const styleRow = (kind: 'color' | 'text') => {
    if (!one) return null
    const field = kind === 'color' ? 'fillStyle' : 'textStyle'
    const cur = one[field] ? doc.styles.find((st) => st.id === one[field]) : undefined
    const list = doc.styles.filter((st) => st.kind === kind)
    return (
      <div className="row row-1">
        <Dropdown<string> icon={<StylesIcon size={16} />} title={kind === 'color' ? 'Color style: shared by every layer that uses it' : 'Text style: font, size and spacing shared by every text that uses it'}
          value={cur?.id ?? ''} display={cur ? cur.name : 'No style'}
          options={[
            ...list.map((st) => ({ value: st.id, label: kind === 'text' && st.text ? `${st.name} · ${textStyleMeta(st.text)}` : st.name })),
            ...(list.length ? ['sep' as const] : []),
            { value: '__new', label: kind === 'color' ? 'Create style from this fill' : 'Create style from this text', disabled: kind === 'color' && !one.fill },
            ...(cur ? [{ value: '__detach', label: 'Detach style' }] : [])
          ]}
          onChange={(v) => {
            if (v === '__detach') { set(field, { [field]: null }); return }
            if (v === '__new') {
              onDoc((d) => {
                const n = d.nodes[one.id]
                const count = d.styles.filter((st) => st.kind === kind).length + 1
                const st: Style = kind === 'color'
                  ? { id: uid(), name: `Color ${count}`, kind, paint: { ...n.fill! } }
                  : { id: uid(), name: `Text ${count}`, kind, text: { fontFamily: n.fontFamily, fontSize: n.fontSize, fontWeight: n.fontWeight, lineHeight: n.lineHeight, letterSpacing: n.letterSpacing } }
                return { ...d, styles: [...d.styles, st], nodes: { ...d.nodes, [one.id]: { ...n, [field]: st.id } } }
              })
              return
            }
            set(field, { [field]: v })
          }} />
      </div>
    )
  }

  /** The document's styles, edited in one place: every layer using one follows */
  const setStyle = (id: string, change: Partial<Style>) => onDoc((d) => ({ ...d, styles: d.styles.map((st) => (st.id === id ? { ...st, ...change } : st)) }), `style:${id}`)
  const localStyles = doc.styles.length > 0 && (
    <Section title="Local styles">
      {doc.styles.map((st) => (
        <div key={st.id} className="style-item">
          <div className="row style-head">
            <input className="style-name" defaultValue={st.name} key={st.name} aria-label="Style name"
              onBlur={(e) => { const v = e.currentTarget.value.trim(); if (v && v !== st.name) setStyle(st.id, { name: v }) }}
              onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur() }} />
            <IconButton label="Delete style: layers keep how they look" onClick={() => onDoc((d) => ({ ...d, styles: d.styles.filter((x) => x.id !== st.id) }))}><Minus size={16} /></IconButton>
          </div>
          {st.kind === 'color' && st.paint && <PaintRow paint={st.paint} docColors={docColors} onChange={(paint) => setStyle(st.id, { paint })} kinds={['solid', 'linear', 'radial']} />}
          {st.kind === 'text' && st.text && (
            <div className="row">
              <ScrubField lead={<FontSizeIcon size={16} />} title="Font size" value={st.text.fontSize} min={1} max={1000} onChange={(fontSize) => setStyle(st.id, { text: { ...st.text!, fontSize } })} />
              <ScrubField lead={<LineHeightIcon size={16} />} title="Line height" value={st.text.lineHeight} step={0.05} min={0.5} max={4} format={(v) => v.toFixed(2)} onChange={(lineHeight) => setStyle(st.id, { text: { ...st.text!, lineHeight } })} />
            </div>
          )}
        </div>
      ))}
    </Section>
  )

  const layoutTab = (
    <>
      <div className="align-row">
        {([['left', AlignLeft, 'Align left'], ['hcenter', AlignCenterHorizontal, 'Align horizontal centers'], ['right', AlignRight, 'Align right'],
          ['top', AlignTop, 'Align top'], ['vcenter', AlignCenterVertical, 'Align vertical centers'], ['bottom', AlignBottom, 'Align bottom']] as const).map(([m, Icon, label]) => (
          <IconButton key={m} label={label} onClick={() => onAlign(m)} disabled={nodes.length === 1 && !one?.parentId}><Icon size={16} /></IconButton>
        ))}
      </div>

      <Section
        title={one ? typeTitle[one.type] : types.size === 1 ? `${typeTitle[nodes[0].type]} · ${nodes.length}` : `Mixed · ${nodes.length}`}
        actions={<>
          <IconButton label="Flip horizontal  Shift+H" on={common(nodes, (n) => n.flipX) === true} onClick={() => set('flipX', (n) => ({ flipX: !n.flipX }))}><FlipH size={16} /></IconButton>
          <IconButton label="Flip vertical  Shift+V" on={common(nodes, (n) => n.flipY) === true} onClick={() => set('flipY', (n) => ({ flipY: !n.flipY }))}><FlipV size={16} /></IconButton>
          <IconButton label="More" onClick={onMore}><DotsThree size={16} /></IconButton>
          <IconButton label={linked ? 'Unlock proportions' : 'Lock proportions'} on={linked} onClick={() => setLinked(!linked)}>
            {linked ? <LinkSimple size={16} /> : <LinkSimpleBreak size={16} />}
          </IconButton>
        </>}
      >
        {only('frame') && (
          <Dropdown<string> icon={<FrameCorners size={16} />}
            value={common(nodes, (n) => `${n.w}x${n.h}`) ?? ''}
            display={(() => { const w = common(nodes, (n) => n.w), h = common(nodes, (n) => n.h); return w !== null && h !== null ? `${w} × ${h}${aspectName(w, h) ? ` · ${aspectName(w, h)}` : ''}` : 'Mixed' })()}
            options={framePresets.map((pr) => ({ value: `${pr.w}x${pr.h}`, label: pr.label }))}
            onChange={(v) => { const [w, h] = v.split('x').map(Number); set('preset', { w, h }) }} />
        )}
        <div className="row">
          <ScrubField lead="X" value={shown('x')} onChange={(x) => setKeyed('x', x)} {...keyProps('x')} />
          <ScrubField lead="Y" value={shown('y')} onChange={(y) => setKeyed('y', y)} {...keyProps('y')} />
        </div>
        <div className="row">
          <ScrubField lead="W" min={1} {...keyProps('w')} value={shown('w')}
            onChange={(w) => set('w', (n) => {
              const l = localT(n), cw = propAt(n, 'w', l), ch = propAt(n, 'h', l)
              if (n.type === 'text') return { ...keyedChange(n, { w, h: measureText({ ...n, w, autoWidth: false }).h }, l), autoWidth: false }
              return keyedChange(n, linked ? { w, h: Math.max(1, Math.round((w / cw) * ch)) } : { w }, l)
            })} />
          <ScrubField lead="H" min={1} disabled={only('text')} title={only('text') ? 'Text height follows its content' : undefined} {...(only('text') ? {} : keyProps('h'))} value={shown('h')}
            onChange={(h) => set('h', (n) => {
              const l = localT(n), cw = propAt(n, 'w', l), ch = propAt(n, 'h', l)
              return n.type === 'text' ? {} : keyedChange(n, linked ? { h, w: Math.max(1, Math.round((h / ch) * cw)) } : { h }, l)
            })} />
        </div>
        <div className="row">
          <ScrubField lead={<Angle size={16} />} title="Rotation" value={shown('rotation')} min={-180} max={180} format={(v) => `${v}°`} onChange={(r) => setKeyed('rotation', r)} {...keyProps('rotation')} />
          <ScrubField lead={<ScaleIcon size={16} />} title="Scale" value={shown('scale')} min={1} max={1000} format={pct} onChange={(v) => setKeyed('scale', v)} {...keyProps('scale')} />
        </div>
        {only('frame') && (
          <Checkbox label="Clip content" checked={common(nodes, (n) => n.clip) === true} mixed={common(nodes, (n) => n.clip) === null}
            onChange={(clip) => set('clip', { clip })} />
        )}
        {only('text') && (
          <Checkbox label="Auto width" title="The box grows with the text" checked={common(nodes, (n) => n.autoWidth) === true} mixed={common(nodes, (n) => n.autoWidth) === null}
            onChange={(autoWidth) => setText('autoWidth', { autoWidth })} />
        )}
      </Section>

      {designSections}

      <Section title="Appearance" actions={
        <IconButton label="Show or hide" onClick={() => set('visible', (n) => ({ visible: !n.visible }))}>
          {common(nodes, (n) => n.visible) === false ? <EyeSlash size={16} /> : <Eye size={16} />}
        </IconButton>
      }>
        <div className="row">
          <ScrubField lead={<DropHalf size={16} />} title="Opacity" value={shown('opacity')} min={0} max={100} format={(v) => `${v}%`} onChange={(v) => setKeyed('opacity', v)} {...keyProps('opacity')} />
          {all('frame', 'rect', 'video', 'image') && (
            <ScrubField lead={<CornersOut size={16} />} title="Corner radius" min={0} {...kf('radius')} />
          )}
        </div>
      </Section>

      {only('frame') && one && !one.parentId && !one.compound && frameDuration(doc, one.id) > 0 && (
        <Section title="Time">
          <div className="row">
            <ScrubField lead={<Timer size={16} />} title="Video length: set it to end the video there" value={Math.round(frameDuration(doc, one.id) * 10) / 10} step={0.1} min={0.1}
              format={(v) => formatTime(v) + (v % 1 ? `.${Math.round((v % 1) * 10)}` : '')}
              onChange={(length) => set('length', { length: Math.max(1 / 30, Math.round(length * 30) / 30) })} />
            <button className="button-secondary" disabled={!one.length} onClick={() => set('length', { length: 0 })}
              title="The video ends where its last clip ends, and grows with it">Fit to clips</button>
          </div>
          <span className="meta">{one.length ? 'Fixed length: clips past it are cut off' : 'Follows the clips: ends with the last one'}</span>
        </Section>
      )}
    </>
  )

  // ---- Picture tools: crop, mask, chroma key, blurred background, reverse, stabilize, freeze ----
  const srcSize = (n: SceneNode) => { const f = files.find((x) => x.id === n.fileId); return f && f.width && f.height ? { w: f.width, h: f.height } : null }
  /** A new crop keeps the layer's width; its height follows the cropped picture */
  const setCrop = (field: string, crop: Crop | null) => set(field, (n) => {
    const src = srcSize(n)
    if (!src) return { crop }
    const c = crop ?? { l: 0, t: 0, r: 0, b: 0 }
    const ratio = (src.w * (1 - c.l - c.r)) / (src.h * (1 - c.t - c.b))
    return { crop, h: Math.max(1, Math.round(n.w / ratio)) }
  })
  const cropTo = (ratio: number | null) => {
    if (!one) return
    const src = srcSize(one)
    if (ratio === null || !src) { setCrop('crop', ratio === null ? one.crop ?? { l: 0, t: 0, r: 0, b: 0 } : null); return }
    const a = src.w / src.h
    const c: Crop = a > ratio ? { l: (1 - ratio / a) / 2, r: (1 - ratio / a) / 2, t: 0, b: 0 } : { l: 0, r: 0, t: (1 - a / ratio) / 2, b: (1 - a / ratio) / 2 }
    setCrop('crop', c)
  }
  const videoTools = (n: SceneNode) => {
    const c = n.crop, k = n.chroma
    const onDisk = !!files.find((f) => f.id === n.fileId && f.path && !f.missing)
    const edge = (side: keyof Crop, label: string) => (
      <ScrubField lead={label} title={`Crop ${label}`} value={Math.round((c?.[side] ?? 0) * 100)} min={0} max={90} format={pct}
        onChange={(v) => { const next = { l: 0, t: 0, r: 0, b: 0, ...c, [side]: v / 100 }; if (next.l + next.r < 0.95 && next.t + next.b < 0.95) setCrop(`crop${side}`, next) }} />
    )
    return (
      <>
        <Section title="Crop" actions={c ? <IconButton label="Reset crop" onClick={() => setCrop('crop', null)}><ArrowClockwise size={16} /></IconButton> : undefined}>
          <div className="row row-1">
            <Dropdown<string> icon={<CropIcon size={16} />} title="Crop to a shape" value="" display={c ? 'Custom' : 'Original'}
              options={CROPS.map((o) => ({ value: o.value, label: o.label }))} onChange={(v) => cropTo(CROPS.find((o) => o.value === v)?.ratio ?? null)} />
          </div>
          {c && <>
            <div className="row">{edge('l', 'L')}{edge('r', 'R')}</div>
            <div className="row">{edge('t', 'T')}{edge('b', 'B')}</div>
          </>}
        </Section>

        <Section title="Chroma key" actions={k
          ? <IconButton label="Remove chroma key" onClick={() => set('chroma', { chroma: null })}><Minus size={16} /></IconButton>
          : <IconButton label="Add chroma key" onClick={() => set('chroma', { chroma: { color: '00B140', similarity: 40, smooth: 15, spill: 50 } })}><Plus size={16} /></IconButton>}>
          {k && <>
            <PaintRow docColors={docColors} paint={{ color: k.color, opacity: 100, visible: true }} onChange={(p) => set('chromaColor', { chroma: { ...k, color: p.color } })} />
            <div className="row">
              <ScrubField lead={<KeyColor size={16} />} title="Similarity: how much around the key color goes" value={k.similarity} min={0} max={100} onChange={(similarity) => set('chromaSim', { chroma: { ...k, similarity } })} />
              <ScrubField lead={<BlurIcon size={16} />} title="Smoothness of the edge" value={k.smooth} min={0} max={100} onChange={(smooth) => set('chromaSmooth', { chroma: { ...k, smooth } })} />
            </div>
            <div className="row">
              <ScrubField lead={<Drop size={16} />} title="Spill: takes the key color off edges" value={k.spill} min={0} max={100} onChange={(spill) => set('chromaSpill', { chroma: { ...k, spill } })} />
            </div>
          </>}
        </Section>

        {n.type === 'video' && (
          <Section title="Playback">
            <div className="row">
              <Checkbox label="Blur fill" title="Blurred copy of the video behind it" checked={n.bgBlur > 0} onChange={(on) => set('bgBlur', { bgBlur: on ? 40 : 0 })} />
              {n.bgBlur > 0 && <ScrubField lead={<BlurIcon size={16} />} title="Blur" value={n.bgBlur} min={1} max={100} onChange={(bgBlur) => set('bgBlur', { bgBlur })} />}
            </div>
            <div className="tool-buttons">
              <button className="button-secondary" disabled={!onDisk || n.freeze} title="Play backwards" onClick={() => onProcess(n.id, 'reverse')}><ReverseIcon size={16} />Reverse</button>
              <button className="button-secondary" disabled={!onDisk || n.freeze} title="Smooth out camera shake" onClick={() => onProcess(n.id, 'stabilize')}><StabilizeIcon size={16} />Stabilize</button>
              <button className="button-secondary" disabled={n.freeze} title="3 s still at the playhead" onClick={onFreeze}><Snowflake size={16} />Freeze</button>
            </div>
          </Section>
        )}
      </>
    )
  }

  const shadow = visualOne?.shadow ?? null
  // Masks are made on the canvas (Ctrl+Alt+M); here they are only named and released
  const maskLayer = one ? (one.isMask ? one : one.maskId && doc.nodes[one.maskId]?.isMask ? doc.nodes[one.maskId] : null) : null
  const cutLayers = maskLayer ? Object.values(doc.nodes).filter((n) => n.maskId === maskLayer.id) : []
  const maskSection = maskLayer && (
    <Section title="Mask" actions={<IconButton label="Release mask (Ctrl+Alt+M)" onClick={() => onPatch([maskLayer.id, ...cutLayers.map((n) => n.id)], (n) => (n.id === maskLayer.id ? { isMask: false } : { maskId: null }), key('release'))}><Minus size={16} /></IconButton>}>
      <div className="mask-note"><MaskIcon size={16} /><span>{one!.isMask ? `Cuts ${cutLayers.length === 1 ? cutLayers[0].name : `${cutLayers.length} layers`}` : `Cut by ${maskLayer.name}`}</span></div>
    </Section>
  )

  const styleTab = (
    <>
      {maskSection}
      {only('text') && (
        <Section title="Typography">
          {styleRow('text')}
          <div className="row row-1">
            <Dropdown<string> title="Font" value={common(nodes, (n) => n.fontFamily) ?? ''} display={common(nodes, (n) => n.fontFamily) ?? 'Mixed'}
              options={fonts.map((f) => ({ value: f, label: f }))} onChange={(fontFamily) => setText('font', { fontFamily })} />
          </div>
          <div className="row">
            <Dropdown<number> value={common(nodes, (n) => n.fontWeight) ?? 0} display={weights.find((w) => w.value === common(nodes, (n) => n.fontWeight))?.label ?? 'Mixed'}
              options={weights} onChange={(fontWeight) => setText('weight', { fontWeight })} />
            <ScrubField lead={<FontSizeIcon size={16} />} title="Font size" min={1} max={1000} {...kfText('fontSize')} />
          </div>
          <div className="row">
            <ScrubField lead={<LineHeightIcon size={16} />} title="Line height" step={0.05} min={0.5} max={4} format={(v) => v.toFixed(2)} {...kfText('lineHeight')} />
            <ScrubField lead={<LetterSpacingIcon size={16} />} title="Letter spacing" step={0.5} min={-50} max={200} {...kfText('letterSpacing')} />
          </div>
          <div className="row">
            <Dropdown<number> icon={<StyleIcon size={16} />} title="Text style: fill, outline, box and shadow together" value={-1} display="Style"
              options={TEXT_STYLES.map((st, i) => ({ value: i, label: st.label }))}
              onChange={(i) => { const st = TEXT_STYLES[i]; set('style', (n) => ({ ...st.look, stroke: st.look.stroke ? { ...st.look.stroke, width: Math.max(1, Math.round(n.fontSize * 0.06)) } : null, textBg: st.look.textBg ? { ...st.look.textBg, pad: Math.round(n.fontSize * 0.25), radius: Math.round(n.fontSize * 0.12) } : null })) }} />
            <Segmented<'left' | 'center' | 'right'> size="sm" label="Text align" value={common(nodes, (n) => n.align) ?? 'left'} onChange={(align) => set('align', { align })}
              options={([['left', TextAlignLeft], ['center', TextAlignCenter], ['right', TextAlignRight]] as const).map(([a, Icon]) => ({ value: a, title: `Align ${a}`, label: <Icon size={14} /> }))} />
          </div>
          {one?.caption && <button className="button-secondary" onClick={() => onStyleCaptions(one.id)}>Apply to all captions</button>}
        </Section>
      )}

      {only('text') && one && (
        <Section title="Text background" actions={one.textBg
          ? <IconButton label="Remove background" onClick={() => set('textBg', { textBg: null })}><Minus size={16} /></IconButton>
          : <IconButton label="Add background" onClick={() => set('textBg', { textBg: { color: '000000', opacity: 70, pad: Math.round(one.fontSize * 0.25), radius: Math.round(one.fontSize * 0.15) } })}><Plus size={16} /></IconButton>}>
          {one.textBg && (
            <>
              <PaintRow docColors={docColors} paint={{ color: one.textBg.color, opacity: one.textBg.opacity, visible: true }}
                onChange={(p) => set('textBgPaint', { textBg: { ...one.textBg!, color: p.color, opacity: p.opacity } })} />
              <div className="row">
                <ScrubField lead={<CornersOut size={16} />} title="Padding" min={0} max={400} {...kf('textBgPad')} />
                <ScrubField lead={<CircleHalf size={16} />} title="Corner radius" min={0} max={400} {...kf('textBgRadius')} />
              </div>
            </>
          )}
        </Section>
      )}

      {all('frame', 'rect', 'ellipse', 'text', 'path', 'boolean') && (
        <Section title="Fill" actions={one && !one.fill ? <IconButton label="Add fill" onClick={() => set('fill', { fill: { color: 'D9D9D9', opacity: 100, visible: true } })}><Plus size={16} /></IconButton> : undefined}>
          {one?.fill && styleRow('color')}
          {one?.fill && <PaintRow paint={one.fill} onChange={(fill) => set('fill', { fill })} onRemove={() => set('fill', { fill: null })}
            kinds={one.type === 'path' ? ['solid', 'linear', 'radial'] : ['solid', 'linear', 'radial', 'image']}
            files={files} docColors={docColors} onImportImage={onImportImage} />}
          {!one && <div className="meta">Select one layer to edit its fill</div>}
        </Section>
      )}

      {all('frame', 'rect', 'ellipse', 'path', 'video', 'image', 'text', 'boolean') && (
        <Section title={only('text') ? 'Outline' : 'Stroke'} actions={one && !one.stroke ? <IconButton label="Add stroke" onClick={() => set('stroke', { stroke: one.type === 'text' ? { color: '000000', opacity: 100, visible: true, width: Math.max(1, Math.round(one.fontSize * 0.06)) } : { color: 'F0F0E8', opacity: 100, visible: true, width: 1 } })}><Plus size={16} /></IconButton> : undefined}>
          {one?.stroke && (
            <>
              <PaintRow docColors={docColors} paint={one.stroke} onChange={(p) => set('stroke', { stroke: { ...one.stroke!, ...p } })} onRemove={() => set('stroke', { stroke: null })} />
              <div className="row">
                <ScrubField lead={<StrokeWidthIcon size={16} />} title="Width" min={0} max={200} {...kf('strokeWidth')} />
              </div>
            </>
          )}
        </Section>
      )}

      {one && (one.type === 'video' || one.type === 'image') && (
        <Section title="Adjust" actions={<IconButton label="Reset adjustments" onClick={() => set('adjustReset', { adjust: { exposure: 0, contrast: 0, saturation: 0, temperature: 0, look: null, lookAmount: 100 } })}><ArrowClockwise size={16} /></IconButton>}>
          <div className="row">
            <ScrubField lead={<Sun size={16} />} title="Exposure" min={-100} max={100} format={signed} {...kf('exposure')} />
            <ScrubField lead={<CircleHalf size={16} />} title="Contrast" min={-100} max={100} format={signed} {...kf('contrast')} />
          </div>
          <div className="row">
            <ScrubField lead={<Drop size={16} />} title="Saturation" min={-100} max={100} format={signed} {...kf('saturation')} />
            <ScrubField lead={<ThermometerSimple size={16} />} title="Temperature" min={-100} max={100} format={signed} {...kf('temperature')} />
          </div>
          <div className="row">
            <Dropdown<string> label="Filter" value={one.adjust.look ?? 'none'} title="Color filter"
              display={LOOKS.find((l) => l.id === one.adjust.look)?.label ?? 'No filter'}
              onChange={(look) => set('look', (n) => ({ adjust: { ...n.adjust, look: look === 'none' ? null : look, lookAmount: n.adjust.lookAmount ?? 100 } }))}
              options={[{ value: 'none', label: 'No filter' }, 'sep', ...LOOKS.map((l) => ({ value: l.id, label: l.label }))]} />
            {one.adjust.look && (
              <ScrubField lead={<CircleHalf size={16} />} title="Filter strength" value={one.adjust.lookAmount ?? 100} min={0} max={100} format={(v) => `${Math.round(v)}%`}
                onChange={(lookAmount) => set('lookAmount', (n) => ({ adjust: { ...n.adjust, lookAmount } }))} />
            )}
          </div>
        </Section>
      )}

      {one && (one.type === 'video' || one.type === 'image') && videoTools(one)}

      <Section title="Effects" actions={visualOne && !shadow
        ? <IconButton label="Add drop shadow" onClick={() => set('shadow', { shadow: { x: 0, y: 4, blur: 12, color: '000000', opacity: 35, visible: true } })}><Plus size={16} /></IconButton>
        : undefined}>
        <div className="row">
          <Dropdown<BlendMode> icon={<BlendIcon size={16} />} title="Blend mode" value={common(nodes, (n) => n.blend) ?? 'normal'}
            display={common(nodes, (n) => n.blend) ? blendLabel(common(nodes, (n) => n.blend)!) : 'Mixed'}
            options={BLENDS.map((b) => (b === 'sep' ? 'sep' : { value: b, label: blendLabel(b) }))} onChange={(blend) => set('blend', { blend })} />
          <ScrubField lead={<BlurIcon size={16} />} title="Layer blur" min={0} max={250} {...kf('blur')} />
        </div>
        {visualOne && shadow && (
          <div className="effect-block">
            <div className="effect-title meta">Drop shadow</div>
            <PaintRow docColors={docColors} paint={{ color: shadow.color, opacity: shadow.opacity, visible: shadow.visible }}
              onChange={(p) => set('shadowPaint', { shadow: { ...shadow, color: p.color, opacity: p.opacity, visible: p.visible } })}
              onRemove={() => set('shadow', { shadow: null })} />
            <div className="row row-3">
              <ScrubField lead="X" {...kf('shadowX')} />
              <ScrubField lead="Y" {...kf('shadowY')} />
              <ScrubField lead="B" title="Blur" min={0} max={500} {...kf('shadowBlur')} />
            </div>
          </div>
        )}
      </Section>
    </>
  )

  const animSection = (n: SceneNode) => (
    <Section title="Animation" actions={<IconButton label="Remove animations" onClick={() => set('animReset', { animIn: { kind: 'none', dur: 0.5 }, animOut: { kind: 'none', dur: 0.5 } })}><ArrowClockwise size={16} /></IconButton>}>
      {(['animIn', 'animOut'] as const).map((field) => {
        const a = n[field]
        const list = n.type === 'text' ? [...ANIMS, 'sep' as const, ...TEXT_ANIMS] : ANIMS
        return (
          <div className="row" key={field}>
            <Dropdown<AnimKind> icon={field === 'animIn' ? <AnimIn size={16} /> : <AnimOut size={16} />} title={field === 'animIn' ? 'In' : 'Out'}
              value={a.kind} display={[...ANIMS, ...TEXT_ANIMS].find((o) => o.value === a.kind)?.label} options={list} onChange={(kind) => set(field, { [field]: { ...a, kind } })} />
            <ScrubField lead={<Timer size={16} />} title={field === 'animIn' ? 'In length' : 'Out length'} value={a.dur} step={0.1} min={0.1} max={Math.max(0.1, nodeDuration(n))}
              disabled={a.kind === 'none'} format={(v) => `${v.toFixed(1)} s`} onChange={(dur) => set(`${field}Dur`, { [field]: { ...a, dur } })} />
          </div>
        )
      })}
    </Section>
  )

  const overlayTab = one && !timed && (isClip(one) || inVideo) ? (
    <>
      <Section title="Time">
        {one.type !== 'video' && (
          <Checkbox label="Show for part of the video" checked={isClip(one)}
            onChange={(on) => set('timed', on ? { start: Math.round(time * 1000) / 1000, dur: 3 } : { dur: 0, start: 0 })} />
        )}
        {isClip(one) && (
          <div className="row">
            <ScrubField lead={<StartIcon size={16} />} title="Start" value={one.start} step={0.1} min={0} format={formatTime} parse={parseTime} onChange={(start) => set('start', { start })} />
            <ScrubField lead={<Timer size={16} />} title="Length" value={one.dur} step={0.1} min={0.1} format={(v) => `${v.toFixed(1)} s`} onChange={(dur) => set('dur', { dur })} />
          </div>
        )}
      </Section>
      {isClip(one) && animSection(one)}
    </>
  ) : null

  const clipTab = one && timed ? (
    <>
      <Section title="Time" actions={<IconButton label="Reset trim and speed" onClick={() => setClip('timeReset', { inPoint: 0, outPoint: file?.duration ?? one.outPoint, speed: 1, speedCurve: null })}><ArrowClockwise size={16} /></IconButton>}>
        <div className="row">
          <ScrubField lead="In" value={one.inPoint} step={0.1} min={0} max={one.outPoint - 0.1} format={formatTime} parse={parseTime} onChange={(inPoint) => setClip('in', (n) => trimTo(n, inPoint, n.outPoint))} />
          <ScrubField lead="Out" value={one.outPoint} step={0.1} min={one.inPoint + 0.1} max={file?.duration || Infinity} format={formatTime} parse={parseTime} onChange={(outPoint) => setClip('out', (n) => trimTo(n, n.inPoint, outPoint))} />
        </div>
        <div className="row">
          <div className="field" title="Length after trim and speed"><span className="lead" style={{ cursor: 'default' }}><Scissors size={16} /></span><span>{formatTime(nodeDuration(one))}</span></div>
          {one.speedCurve?.length
            ? <div className="field" title="Speed follows the curve below"><span className="lead" style={{ cursor: 'default' }}><Gauge size={16} /></span><span>Curve</span></div>
            : <ScrubField lead={<Gauge size={16} />} title="Speed" value={one.speed} step={0.05} min={0.25} max={4} format={(v) => `${v.toFixed(2).replace(/0$/, '')}×`} onChange={(speed) => setClip('speed', { speed })} />}
        </div>
        <div className="row">
          <Dropdown<string> icon={<Gauge size={16} />} title="Speed curve: speeds up and slows down along the clip"
            value={speedPreset(one.speedCurve)} display={speedLabel(one.speedCurve)}
            options={[{ value: 'none', label: 'No speed curve' }, 'sep', ...SPEED_PRESETS.map((p) => ({ value: p.id, label: p.label })), 'sep', { value: 'custom', label: 'Custom' }]}
            onChange={(id) => setClip('speedCurve', {
              speedCurve: id === 'none' ? null
                : id === 'custom' ? (one.speedCurve?.length ? one.speedCurve : [[0, one.speed], [0.5, one.speed], [1, one.speed]])
                : SPEED_PRESETS.find((p) => p.id === id)!.points
            })} />
        </div>
        {one.speedCurve?.length ? (
          <SpeedCurve points={one.speedCurve}
            at={(() => { const l = time - one.start, len = nodeDuration(one); return l >= 0 && l <= len ? srcAt(one, l) / Math.max(1e-6, one.outPoint - one.inPoint) : null })()}
            onChange={(speedCurve, gesture) => {
              const links = new Set([one.linkId].filter(Boolean))
              const targets = Object.keys(doc.nodes).filter((id) => id === one.id || (doc.nodes[id].linkId && links.has(doc.nodes[id].linkId)))
              onPatch(targets, { speedCurve }, gesture ?? `${key('speedCurve')}:${Date.now()}`)
            }} />
        ) : null}
        <div className="row">
          <ScrubField lead={<FadeIn size={16} />} title="Fade in" value={one.fadeIn} step={0.1} min={0} max={Math.max(0, nodeDuration(one) - one.fadeOut)}
            format={(v) => `${v.toFixed(1)} s`} onChange={(fadeIn) => set('fadeIn', { fadeIn })} />
          <ScrubField lead={<FadeOut size={16} />} title="Fade out" value={one.fadeOut} step={0.1} min={0} max={Math.max(0, nodeDuration(one) - one.fadeIn)}
            format={(v) => `${v.toFixed(1)} s`} onChange={(fadeOut) => set('fadeOut', { fadeOut })} />
        </div>
      </Section>

      {one.type === 'video' && animSection(one)}

      {/* A video whose sound has its own clip: the sound's settings are on that clip */}
      {!(one.type === 'video' && one.linkId) && (
      <Section title="Audio" actions={
          <IconButton label={one.muted ? 'Unmute' : 'Mute'} on={one.muted} onClick={() => set('mute', { muted: !one.muted })}>
            {one.muted ? <SpeakerSlash size={16} /> : <SpeakerHigh size={16} />}
          </IconButton>
        }>
          <div className="row">
            <ScrubField lead={<SpeakerHigh size={16} />} title="Volume" value={shown('volume')} step={0.5} min={-60} max={0} format={(v) => `${v} dB`} onChange={(v) => setKeyed('volume', v)} {...keyProps('volume')} />
          </div>
          {(() => {
            // The clip that carries the sound: the clip itself, or a video's linked sound
            const snd = one.type === 'audio' ? one : Object.values(doc.nodes).find((x) => x.type === 'audio' && !!one.linkId && x.linkId === one.linkId)
            if (!snd) return null
            const sf = files.find((f) => f.id === snd.fileId)
            const beats = (snd.beats?.length ?? 0) > 0
            const ducked = (snd.keys?.volume?.length ?? 0) > 0
            return (
              <div className="tool-buttons two">
                <button className="button-secondary" disabled={!sf?.path || !!sf?.missing} title="Take steady background noise out: hum, hiss, fans" onClick={() => onProcess(snd.id, 'denoise')}><DenoiseIcon size={16} />Reduce noise</button>
                <button className="button-secondary" title={beats ? 'Remove the beat marks' : 'Mark the beats of the music: clips and the playhead snap to them'}
                  onClick={() => onAudioTool(snd.id, beats ? 'clearBeats' : 'beats')}><BeatIcon size={16} />{beats ? 'Clear beats' : 'Find beats'}</button>
                <button title={ducked ? 'Remove the volume keys' : 'Lower this music wherever someone speaks in other clips, with volume keys you can adjust'}
                  className="button-secondary wide" onClick={() => onAudioTool(snd.id, ducked ? 'unduck' : 'duck')}><DuckIcon size={16} />{ducked ? 'Clear volume keys' : 'Lower under voice'}</button>
              </div>
            )
          })()}
          <div className="tool-buttons">
            <button className="button-secondary wide" title="Every clip with sound in this video plays about as loud as the others: louder ones come down"
              onClick={() => onAudioTool(one.id, 'level')}><SpeakerHigh size={16} />Even out loudness</button>
          </div>
        </Section>
      )}
    </>
  ) : null

  return (
    <aside className="bar bar-right">
      <div className="panel-head">
        <span className="grow" />
        {zoomMenu}
      </div>

      {nodes.length === 0 ? (
        <Section title="Background">
          <PaintRow docColors={docColors} paint={{ color: doc.pageBg, opacity: 100, visible: true }} onChange={(p) => onPageBg(p.color)} />
        </Section>
      ) : null}
      {nodes.length === 0 ? (
        localStyles
      ) : (
        <>
          {visual && layoutTab}
          {visual && styleTab}
          {clipTab}
          {overlayTab}
        </>
      )}
      {exportSection}
    </aside>
  )
}

export const RightBar = memo(RightBarView)
