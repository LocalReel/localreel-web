import type { CSSProperties, ReactNode } from 'react'

import { Link } from '../app/router'

/**
 * The card anatomy every browsing surface shares.
 *
 * A poster, the badges that sit on it (a duration, an episode count, what is
 * left, whether the file is gone), the progress bar along its bottom edge, and
 * two lines of text underneath. Library and home each used to carry their own
 * copy of that anatomy — with slightly different badge colours, different bar
 * heights and different corner radii — so the same film looked like two
 * different objects depending on which page shelved it.
 *
 * Everything on the picture reads from the `media.*` tokens: picture chrome is
 * light-on-dark whatever theme the app is in, which is exactly what those
 * tokens exist for.
 */

export function CardGrid({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return (
    <div
      style={style}
      className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-x-3 gap-y-4 max-md:grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] max-md:gap-x-2 max-md:gap-y-3 max-sm:grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))]"
    >
      {children}
    </div>
  )
}

export function CardRail({ children }: { children: ReactNode }) {
  return (
    <div className="grid snap-x snap-proximity grid-flow-col auto-cols-[minmax(9rem,12rem)] gap-3 overflow-x-auto pb-2 [&>*]:snap-start max-md:auto-cols-[minmax(8.5rem,11rem)]">
      {children}
    </div>
  )
}

export interface PosterFrameProps {
  to: string
  /** The image, already resolved. `null` renders the placeholder instead. */
  poster: string | null
  placeholder: ReactNode
  /**
   * A season of short episodes is shelved like a drama, not like a landscape
   * video thumbnail; the continue rail keeps the wide crop because it is a
   * shelf of "resume this", not a library.
   */
  shape?: 'portrait' | 'wide'
  /** Badges and the progress bar. */
  children?: ReactNode
  className?: string
}

export function PosterFrame({ to, poster, placeholder, shape = 'portrait', children, className }: PosterFrameProps) {
  return (
    <Link to={to} className={`group block w-full text-left ${className ?? ''}`}>
      <div
        className={`relative overflow-hidden rounded-[var(--radius-md)] bg-[color:var(--bg-sunken)] shadow-[inset_0_0_0_1px_var(--line)] ${
          shape === 'portrait' ? 'aspect-[3/4]' : 'aspect-[16/10]'
        }`}
      >
        {poster ? (
          <img
            src={poster}
            alt=""
            loading="lazy"
            decoding="async"
            className="size-full object-cover transition-transform duration-[var(--dur-slow)] ease-[var(--ease)] group-hover:scale-[1.035]"
          />
        ) : (
          <div className="grid h-full place-items-center font-[family-name:var(--font-display)] text-lg tracking-[0.08em] text-[color:var(--fg-faint)] uppercase">
            {placeholder}
          </div>
        )}
        {children}
      </div>
    </Link>
  )
}

const CORNERS = {
  'top-left': 'top-2 left-2',
  'top-right': 'top-2 right-2',
  'bottom-right': 'right-2 bottom-2',
  'bottom-left': 'bottom-2 left-2',
} as const

const TONES = {
  plain: 'text-[color:var(--media-fg)]',
  danger: 'text-[color:var(--danger)] font-semibold',
} as const

/** A label on the picture: how long, how many, how much left, or "missing". */
export function CardBadge({
  corner,
  tone = 'plain',
  children,
}: {
  corner: keyof typeof CORNERS
  tone?: keyof typeof TONES
  children: ReactNode
}) {
  return (
    <span
      className={`absolute rounded-[var(--radius-xs)] bg-[color:var(--media-scrim-strong)] px-[0.35rem] py-[0.1rem] [font-variant-numeric:tabular-nums] ${CORNERS[corner]} ${TONES[tone]}`}
    >
      {children}
    </span>
  )
}

/** The progress bar along the poster's bottom edge. */
export function PlayedBar({ ratio }: { ratio: number }) {
  const percent = Math.round(Math.max(0, Math.min(1, ratio)) * 100)
  return (
    <div
      className="absolute inset-x-0 bottom-0 h-1 bg-[color:var(--media-scrim-strong)]"
      aria-hidden="true"
    >
      <span className="block h-full bg-[color:var(--accent)]" style={{ width: `${percent}%` }} />
    </div>
  )
}

/** The two lines under a poster. */
export function CardMeta({
  title,
  sub,
  clamp = true,
}: {
  title: ReactNode
  sub?: ReactNode
  /** The library clamps a long title to two lines; a rail truncates it. */
  clamp?: boolean
}) {
  return (
    <div className="grid gap-[2px] pt-2">
      <span
        title={typeof title === 'string' ? title : undefined}
        className={
          clamp
            ? 'line-clamp-2 text-sm leading-[var(--leading-snug)] font-medium text-[color:var(--fg)] max-sm:text-xs'
            : 'overflow-hidden text-sm font-medium text-[color:var(--fg)] text-ellipsis whitespace-nowrap'
        }
      >
        {title}
      </span>
      {sub ? (
        <span className="overflow-hidden text-xs text-[color:var(--fg-faint)] text-ellipsis whitespace-nowrap">
          {sub}
        </span>
      ) : null}
    </div>
  )
}
