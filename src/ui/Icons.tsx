import type { SVGProps } from 'react'
import {
  Activity,
  AlertTriangle,
  Bookmark,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Copy,
  Database,
  Download,
  ExternalLink,
  Film,
  Folder,
  Globe,
  Heart,
  Home,
  Info,
  KeyRound,
  Layers,
  LayoutGrid,
  List,
  LogOut,
  Maximize,
  Minimize,
  Moon,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  Puzzle,
  RefreshCw,
  Search,
  Server,
  Settings,
  Shield,
  SlidersHorizontal,
  SquarePlay,
  Sun,
  Terminal,
  Trash2,
  Upload,
  User,
  Volume1,
  VolumeX,
  X,
  type LucideIcon,
} from 'lucide-react'

/**
 * The app's icon vocabulary, drawn by lucide.
 *
 * `IconName` is deliberately unchanged: 21 components and 152 buttons name an
 * icon by role ("the sign-out glyph"), and that name should not have to change
 * because the drawing did. This file is therefore the only place that knows
 * which lucide glyph fills which role — swap one by editing a line here.
 *
 * The stroke stays at 1.6 rather than lucide's default 2, because the hairline
 * language of the rest of the interface is built on it.
 */
export type IconName =
  | 'home'
  | 'library'
  | 'reels'
  | 'console'
  | 'search'
  | 'user'
  | 'signout'
  | 'chevron-left'
  | 'chevron-right'
  | 'chevron-down'
  | 'chevron-up'
  | 'close'
  | 'play'
  | 'pause'
  | 'volume'
  | 'mute'
  | 'heart'
  | 'bookmark'
  | 'expand'
  | 'collapse'
  | 'refresh'
  | 'plus'
  | 'more'
  | 'check'
  | 'alert'
  | 'info'
  | 'trash'
  | 'key'
  | 'shield'
  | 'puzzle'
  | 'server'
  | 'folder'
  | 'clock'
  | 'film'
  | 'list'
  | 'terminal'
  | 'settings'
  | 'globe'
  | 'sun'
  | 'moon'
  | 'external'
  | 'copy'
  | 'download'
  | 'upload'
  | 'database'
  | 'activity'
  | 'layers'

const GLYPHS: Record<IconName, LucideIcon> = {
  home: Home,
  library: LayoutGrid,
  reels: SquarePlay,
  console: SlidersHorizontal,
  search: Search,
  user: User,
  signout: LogOut,
  'chevron-left': ChevronLeft,
  'chevron-right': ChevronRight,
  'chevron-down': ChevronDown,
  'chevron-up': ChevronUp,
  close: X,
  play: Play,
  pause: Pause,
  volume: Volume1,
  mute: VolumeX,
  heart: Heart,
  bookmark: Bookmark,
  expand: Maximize,
  collapse: Minimize,
  refresh: RefreshCw,
  plus: Plus,
  more: MoreHorizontal,
  check: Check,
  alert: AlertTriangle,
  info: Info,
  trash: Trash2,
  key: KeyRound,
  shield: Shield,
  puzzle: Puzzle,
  server: Server,
  folder: Folder,
  clock: Clock,
  film: Film,
  list: List,
  terminal: Terminal,
  settings: Settings,
  globe: Globe,
  sun: Sun,
  moon: Moon,
  external: ExternalLink,
  copy: Copy,
  download: Download,
  upload: Upload,
  database: Database,
  activity: Activity,
  layers: Layers,
}

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'name'> {
  name: IconName
  /** Pixels; lucide also accepts a CSS length string. */
  size?: number | string
}

export function Icon({ name, size = 18, ...rest }: IconProps) {
  const Glyph = GLYPHS[name]
  return (
    <Glyph
      size={size}
      strokeWidth={1.6}
      aria-hidden="true"
      focusable="false"
      {...(rest as SVGProps<SVGSVGElement>)}
    />
  )
}