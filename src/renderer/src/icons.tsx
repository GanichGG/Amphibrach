// One place for every icon the app uses. The names are the app's own (they started as Phosphor names);
// each points at a Lucide icon. To go back to Phosphor, re-export these names from '@phosphor-icons/react' instead.
import {
  AlignCenterHorizontal as LAlignCenterHorizontal, AlignCenterVertical as LAlignCenterVertical, AlignEndHorizontal, AlignEndVertical,
  AlignStartHorizontal, AlignStartVertical, AudioWaveform, Blend, Check as LCheck, ChevronDown, ChevronRight, Circle as LCircle, Clapperboard,
  Contrast, Droplet, Ellipsis, Eye as LEye, EyeOff, Frame, Gauge as LGauge, Image, Link, Lock, LockOpen, MessageCircle, Minus as LMinus,
  Hand, Hash, MousePointer2, Pause as LPause, PenTool as PenTool_, Play as LPlay, Plus as LPlus, RectangleHorizontal, RotateCcw, RotateCw, Scissors as LScissors,
  Search, SkipBack as LSkipBack, SkipForward as LSkipForward, Smartphone, Square as LSquare, SquareRoundCorner, Sun as LSun, TextAlignCenter as LTextAlignCenter,
  TextAlignEnd, TextAlignStart, Thermometer, Timer as LTimer, Type, UnfoldHorizontal, Unlink, Volume2, VolumeX, X as LX, ZoomIn, ZoomOut,
  ArrowLeftToLine, ArrowRightToLine, ArrowLeftRight, Pipette as LPipette, RotateCwSquare, BetweenHorizontalStart, FolderOpen, Film, ChartNoAxesColumnIncreasing, ChartNoAxesColumnDecreasing, Magnet as LMagnet, Trash2,
  FlipHorizontal2, FlipVertical2, Sparkles, LogIn, LogOut, Layers2, Aperture, Group,
  UnfoldVertical, ALargeSmall, Scaling, Clock, Palette, StrokeWidth,
  Snowflake as LSnowflake, Captions as LCaptions, Diamond, Crop as LCrop, SquareDashed, Undo2, Vibrate, Pipette as LPipette2, FileText, Save, FolderInput, Shapes, Mic, MicOff, Bookmark, Music2, AudioLines, ArrowDownToLine,
  Component, SquaresUnite, SquaresSubtract, SquaresIntersect, SquaresExclude, ArrowRight as LArrowRight, ArrowDown as LArrowDown, MoveHorizontal, MoveVertical, BetweenVerticalStart, SwatchBook, Unlink2, Pin,
  type LucideIcon
} from 'lucide-react'

export interface IconProps { size?: number; weight?: 'regular' | 'bold' | 'fill'; className?: string; color?: string }

/** Phosphor-style props on a Lucide icon: weight="fill" fills it, "bold" thickens the stroke */
const wrap = (Icon: LucideIcon, defaultSize = 16) => {
  const C = ({ size = defaultSize, weight, className, color }: IconProps) => (
    <Icon size={size} className={className} color={color ?? 'currentColor'}
      strokeWidth={weight === 'bold' ? 2.5 : size >= 24 ? 1.5 : 1.75}
      fill={weight === 'fill' ? 'currentColor' : 'none'} aria-hidden />
  )
  C.displayName = Icon.displayName
  return C
}

export const AlignLeft = wrap(AlignStartVertical)
export const AlignCenterHorizontal = wrap(LAlignCenterVertical)
export const AlignRight = wrap(AlignEndVertical)
export const AlignTop = wrap(AlignStartHorizontal)
export const AlignCenterVertical = wrap(LAlignCenterHorizontal)
export const AlignBottom = wrap(AlignEndHorizontal)
export const Angle = wrap(RotateCw)
export const ArrowClockwise = wrap(RotateCcw)
export const ArrowsInLineHorizontal = wrap(UnfoldHorizontal)
export const CaretDown = wrap(ChevronDown)
export const CaretRight = wrap(ChevronRight)
export const ChatTeardrop = wrap(MessageCircle, 24)
export const Check = wrap(LCheck)
export const Circle = wrap(LCircle)
export const CircleHalf = wrap(Contrast)
export const CornersOut = wrap(SquareRoundCorner)
export const DeviceMobile = wrap(Smartphone)
export const DotsThree = wrap(Ellipsis)
export const Drop = wrap(Droplet)
export const DropHalf = wrap(Blend)
export const Eye = wrap(LEye)
export const EyeSlash = wrap(EyeOff)
export const FilmSlate = wrap(Clapperboard)
export const FrameCorners = wrap(Frame)
export const Gauge = wrap(LGauge)
export const ImageSquare = wrap(Image)
export const LinkSimple = wrap(Link)
export const LinkSimpleBreak = wrap(Unlink)
export const LockSimple = wrap(Lock)
export const LockSimpleOpen = wrap(LockOpen)
export const MagnifyingGlass = wrap(Search)
export const MagnifyingGlassMinus = wrap(ZoomOut)
export const MagnifyingGlassPlus = wrap(ZoomIn)
export const Minus = wrap(LMinus)
export const Pause = wrap(LPause)
export const PenNib = wrap(PenTool_)
export const Play = wrap(LPlay)
export const Plus = wrap(LPlus)
export const Rectangle = wrap(RectangleHorizontal)
export const Scissors = wrap(LScissors)
export const SkipBack = wrap(LSkipBack)
export const SkipForward = wrap(LSkipForward)
export const SpeakerHigh = wrap(Volume2)
export const SpeakerSlash = wrap(VolumeX)
export const Square = wrap(LSquare)
export const Sun = wrap(LSun)
export const TextAa = wrap(Type)
export const TextAlignCenter = wrap(LTextAlignCenter)
export const TextAlignLeft = wrap(TextAlignStart)
export const TextAlignRight = wrap(TextAlignEnd)
export const ThermometerSimple = wrap(Thermometer)
export const Timer = wrap(LTimer)
export const Waveform = wrap(AudioWaveform)
export const X = wrap(LX)
export const TrimStart = wrap(ArrowLeftToLine)
export const TrimEnd = wrap(ArrowRightToLine)
export const Magnet = wrap(LMagnet)
export const Trash = wrap(Trash2)
export const RippleDelete = wrap(BetweenHorizontalStart)
export const Folder = wrap(FolderOpen)
export const FilmIcon = wrap(Film)
export const Pipette = wrap(LPipette)
export const Swap = wrap(ArrowLeftRight)
export const RotateCw90 = wrap(RotateCwSquare)
export const PaintImage = wrap(Image)

// Fill kinds, drawn like Figma's: a filled square, a linear and a radial ramp
const paintIcon = (inner: (id: string) => React.ReactNode, name: string) => {
  const C = ({ size = 16, className }: IconProps) => {
    const id = `pi-${name}`
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" className={className} aria-hidden>
        {inner(id)}
        <rect x="2.5" y="2.5" width="11" height="11" rx="2" fill="none" stroke="currentColor" strokeWidth="1.25" />
      </svg>
    )
  }
  C.displayName = name
  return C
}
export const PaintSolid = paintIcon(() => <rect x="2.5" y="2.5" width="11" height="11" rx="2" fill="currentColor" />, 'PaintSolid')
export const PaintLinear = paintIcon((id) => (
  <>
    <defs><linearGradient id={id} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="currentColor" /><stop offset="1" stopColor="currentColor" stopOpacity="0" /></linearGradient></defs>
    <rect x="2.5" y="2.5" width="11" height="11" rx="2" fill={`url(#${id})`} />
  </>
), 'PaintLinear')
export const PaintRadial = paintIcon((id) => (
  <>
    <defs><radialGradient id={id}><stop offset="0" stopColor="currentColor" /><stop offset="1" stopColor="currentColor" stopOpacity="0" /></radialGradient></defs>
    <rect x="2.5" y="2.5" width="11" height="11" rx="2" fill={`url(#${id})`} />
  </>
), 'PaintRadial')
export const FadeIn = wrap(ChartNoAxesColumnIncreasing)
export const FadeOut = wrap(ChartNoAxesColumnDecreasing)

// Toolbar tools
export const CursorTool = wrap(MousePointer2, 24)
export const ShapeTool = wrap(LSquare, 24)
export const HandTool = wrap(Hand, 24)
export const FrameTool = wrap(Hash, 24)
export const VideoTool = wrap(Clapperboard, 24)
export const EllipseTool = wrap(LCircle, 24)
export const PenTool = wrap(PenTool_, 24)
export const TextTool = wrap(Type, 24)
export const CommentTool = wrap(MessageCircle, 24)
export const FlipH = wrap(FlipHorizontal2)
export const FlipV = wrap(FlipVertical2)
export const BlendIcon = wrap(Blend)
export const BlurIcon = wrap(Aperture)
export const ShadowIcon = wrap(Layers2)
export const CompoundIcon = wrap(Group)
export const AnimIn = wrap(LogIn)
export const AnimOut = wrap(LogOut)
export const Effects = wrap(Sparkles)

export const Snowflake = wrap(LSnowflake)
export const CaptionsIcon = wrap(LCaptions)
export const KeyIcon = wrap(Diamond)
export const CropIcon = wrap(LCrop)
export const MaskIcon = wrap(SquareDashed)
export const ReverseIcon = wrap(Undo2)
export const StabilizeIcon = wrap(Vibrate)
export const KeyColor = wrap(LPipette2)
export const FileIcon = wrap(FileText)
export const SaveIcon = wrap(Save)
export const OpenIcon = wrap(FolderInput)
export const OverlayIcon = wrap(Shapes)
export const CloseGaps = wrap(ArrowLeftToLine)
export const LineHeightIcon = wrap(UnfoldVertical)
export const LetterSpacingIcon = wrap(UnfoldHorizontal)
export const FontSizeIcon = wrap(ALargeSmall)
export const ScaleIcon = wrap(Scaling)
export const StartIcon = wrap(Clock)
export const StyleIcon = wrap(Palette)
export const StrokeWidthIcon = wrap(StrokeWidth)
export const Microphone = wrap(Mic)
export const MicrophoneOff = wrap(MicOff)
export const MarkerIcon = wrap(Bookmark)
export const BeatIcon = wrap(Music2)
export const DenoiseIcon = wrap(AudioLines)
export const DuckIcon = wrap(ArrowDownToLine)
export const ComponentIcon = wrap(Component)
export const InstanceIcon = wrap(Diamond)
export const UnionIcon = wrap(SquaresUnite)
export const SubtractIcon = wrap(SquaresSubtract)
export const IntersectIcon = wrap(SquaresIntersect)
export const ExcludeIcon = wrap(SquaresExclude)
export const ArrowRight = wrap(LArrowRight)
export const ArrowDown = wrap(LArrowDown)
export const GapH = wrap(BetweenHorizontalStart)
export const GapV = wrap(BetweenVerticalStart)
export const PadH = wrap(MoveHorizontal)
export const PadV = wrap(MoveVertical)
export const StylesIcon = wrap(SwatchBook)
export const DetachIcon = wrap(Unlink2)
export const PinIcon = wrap(Pin)
