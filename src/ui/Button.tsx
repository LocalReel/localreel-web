import type { ButtonHTMLAttributes, ReactNode } from 'react'

import { Icon, type IconName } from './Icons'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'quiet'
export type ButtonSize = 'sm' | 'md' | 'lg'

const BASE =
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[var(--radius-sm)] border border-transparent font-[family-name:var(--font-sans)] text-base leading-none font-medium transition-[background-color,border-color,color,transform] duration-[var(--dur-fast)] ease-[var(--ease)] active:translate-y-px disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--accent)]'

const SIZES: Record<ButtonSize, string> = {
  sm: 'min-h-8 px-3 text-[length:var(--text-sm)]',
  md: 'min-h-[2.375rem] px-4',
  lg: 'min-h-[2.75rem] px-5 text-[length:var(--text-md)]',
}

/** Square, for a button whose whole label is an icon. */
const ICON_SIZES: Record<ButtonSize, string> = {
  sm: 'size-8 p-0',
  md: 'size-[2.375rem] p-0',
  lg: 'size-[2.75rem] p-0',
}

const VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'bg-[color:var(--accent)] font-semibold text-[color:var(--accent-ink)] hover:[background-color:color-mix(in_oklab,var(--accent)_86%,white)]',
  secondary:
    'border-[color:var(--line-strong)] bg-[color:var(--bg-raised)] text-[color:var(--fg)] hover:border-[color:var(--fg-faint)] hover:bg-[color:var(--bg-hover)]',
  ghost:
    'bg-transparent text-[color:var(--fg-muted)] hover:bg-[color:var(--bg-hover)] hover:text-[color:var(--fg)]',
  danger:
    'border-[color:color-mix(in_oklab,var(--danger)_45%,transparent)] bg-transparent text-[color:var(--danger)] hover:bg-[color:var(--danger-soft)]',
  quiet:
    'bg-[color:var(--bg-active)] text-[color:var(--fg)] hover:[background-color:color-mix(in_oklab,var(--fg)_12%,transparent)]',
}

/**
 * The classes of a button, for an `<a>` or a `<label>` that must look like one.
 *
 * Exported so there is exactly one definition of "a secondary button" — a page
 * that needs a download link does not get to spell the styling out again.
 */
export function buttonClass(variant: ButtonVariant = 'secondary', size: ButtonSize = 'md'): string {
  return `${BASE} ${VARIANTS[variant]} ${SIZES[size]}`
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  icon?: IconName
  iconAfter?: IconName
  loading?: boolean
  block?: boolean
  children?: ReactNode
}

export function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  iconAfter,
  loading = false,
  block = false,
  children,
  className,
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  const iconOnly = children == null
  const classes = [
    BASE,
    VARIANTS[variant],
    iconOnly ? ICON_SIZES[size] : SIZES[size],
    block ? 'w-full' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ')

  const glyph = size === 'sm' ? 15 : 17

  return (
    <button
      type={type}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? (
        <span
          className="size-[0.9em] rounded-full border-2 border-current border-t-transparent motion-safe:animate-[spin_700ms_linear_infinite]"
          aria-hidden="true"
        />
      ) : null}
      {!loading && icon ? <Icon name={icon} size={glyph} /> : null}
      {children}
      {iconAfter ? <Icon name={iconAfter} size={glyph} /> : null}
    </button>
  )
}