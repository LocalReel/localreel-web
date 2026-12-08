import type { ReactNode } from 'react'

export type BadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'outline'

/**
 * A small status pill.
 *
 * The tone lives in a Tailwind variant rather than a `data-tone` attribute and
 * a stylesheet rule, so a tone that does not exist is a type error instead of a
 * silent default.
 */
const TONES: Record<BadgeTone, string> = {
  neutral: 'bg-[color:var(--bg-active)] text-[color:var(--fg-muted)]',
  accent: 'bg-[color:var(--accent-soft)] text-[color:var(--accent)]',
  success: 'bg-[color:var(--success-soft)] text-[color:var(--success)]',
  warning: 'bg-[color:var(--warning-soft)] text-[color:var(--warning)]',
  danger: 'bg-[color:var(--danger-soft)] text-[color:var(--danger)]',
  outline:
    'bg-transparent text-[color:var(--fg-muted)] shadow-[inset_0_0_0_1px_var(--line-strong)]',
}

export function Badge({
  children,
  tone = 'neutral',
  title,
}: {
  children: ReactNode
  tone?: BadgeTone
  title?: string
}) {
  return (
    <span
      data-tone={tone}
      title={title}
      className={`inline-flex items-center gap-1 rounded-[var(--radius-pill)] px-2 py-[0.15rem] text-xs font-medium leading-[1.4] whitespace-nowrap ${TONES[tone]}`}
    >
      {children}
    </span>
  )
}