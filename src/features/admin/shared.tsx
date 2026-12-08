import { useCallback, useState, type ReactNode } from 'react'

import { describeError } from '../../data/client'
import type { AdminHealth, PluginState } from '../../data/types'
import { useT, type TranslationKey } from '../../i18n'
import { apiErrorText } from '../../i18n/api-error'
import type { BadgeTone } from '../../ui/Badge'
import { buttonClass } from '../../ui/Button'
import { Icon } from '../../ui/Icons'

/**
 * Shared console building blocks.
 *
 * The pages are all "one panel, one task"; what they have in common is the
 * shape of a pending write, the inline error with the server's diagnostics, and
 * the stat/fact presentations. Keeping those here is what lets each page stay
 * readable instead of repeating try/catch and markup nine times.
 */

/** The classes of a `Button`, for an anchor that must look like one. */
export { buttonClass }

export interface ActionRunner {
  /** Identifier of the write in flight, so a row can show its own spinner. */
  pending: string | null
  error: unknown
  /** Resolves to the task's value, or undefined when it threw (see `error`). */
  run: <T>(key: string, task: () => Promise<T>, settle?: () => void) => Promise<T | undefined>
  reset: () => void
}

/**
 * One write at a time, with its error kept for an inline notice.
 *
 * `settle` runs after success only, which is where a page reloads its query —
 * a failed write leaves the table as it was.
 */
export function useAction(): ActionRunner {
  const [pending, setPending] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)

  const run = useCallback(
    async <T,>(key: string, task: () => Promise<T>, settle?: () => void) => {
      setPending(key)
      setError(null)
      try {
        const result = await task()
        settle?.()
        return result
      } catch (cause) {
        setError(cause)
        return undefined
      } finally {
        setPending(null)
      }
    },
    [],
  )

  const reset = useCallback(() => setError(null), [])

  return { pending, error, run, reset }
}

/**
 * An error, inline, where the action was.
 *
 * `ApiError.detail` is admin-only diagnostics (a refused path, a plugin stderr
 * tail); it goes in a disclosure so it is available without shouting.
 */
export function Notice({
  error,
  onDismiss,
}: {
  error: unknown
  onDismiss?: () => void
}) {
  const t = useT()
  const message = apiErrorText(error, t)
  const { detail } = describeError(error)

  return (
    <div
      className="grid gap-2 rounded-[var(--radius-sm)] border border-[color:color-mix(in_oklab,var(--danger)_35%,transparent)] bg-[color:var(--danger-soft)] px-4 py-3 text-sm text-[color:var(--danger)]"
      role="alert"
    >
      <div className="flex items-start gap-2">
        <Icon name="alert" size={15} />
        <p>{message}</p>
        {onDismiss ? (
          <button
            type="button"
            className="ml-auto grid size-6 place-items-center rounded-[var(--radius-xs)] text-inherit hover:bg-[color:var(--bg-hover)]"
            onClick={onDismiss}
            aria-label={t('common.dismiss')}
          >
            <Icon name="close" size={14} />
          </button>
        ) : null}
      </div>
      {detail ? (
        <details className="text-xs">
          <summary className="cursor-pointer text-inherit">{t('common.details')}</summary>
          <pre className="mt-2 max-h-56 overflow-auto rounded-[var(--radius-xs)] bg-[color:var(--bg-sunken)] px-3 py-2 font-[family-name:var(--font-mono)] text-2xs whitespace-pre-wrap text-[color:var(--fg-muted)] [overflow-wrap:anywhere]">
            {detail}
          </pre>
        </details>
      ) : null}
    </div>
  )
}

const TILE_VALUE_TONE = {
  neutral: '',
  success: 'text-[color:var(--success)]',
  warning: 'text-[color:var(--warning)]',
  danger: 'text-[color:var(--danger)]',
} as const

export function StatTile({
  label,
  value,
  note,
  alert,
  tone = 'neutral',
}: {
  label: ReactNode
  value: ReactNode
  note?: ReactNode
  alert?: ReactNode
  tone?: keyof typeof TILE_VALUE_TONE
}) {
  return (
    <div
      data-tone={tone}
      className="grid min-w-0 content-start gap-1 rounded-[var(--radius-sm)] border border-[color:var(--line)] bg-[color:var(--bg)] p-4"
    >
      <p className="text-xs tracking-[0.06em] text-[color:var(--fg-faint)] uppercase">{label}</p>
      <p
        className={`font-[family-name:var(--font-display)] text-2xl leading-[var(--leading-tight)] font-medium tracking-[-0.02em] [font-variant-numeric:tabular-nums] [overflow-wrap:anywhere] max-[44rem]:text-xl ${TILE_VALUE_TONE[tone]}`}
      >
        {value}
      </p>
      {note ? (
        <p className="text-xs leading-[var(--leading-normal)] text-[color:var(--fg-muted)] [overflow-wrap:anywhere]">
          {note}
        </p>
      ) : null}
      {alert ? (
        <p className="flex items-start gap-1 text-xs leading-[var(--leading-normal)] text-[color:var(--warning)]">
          <Icon name="alert" size={13} />
          <span>{alert}</span>
        </p>
      ) : null}
    </div>
  )
}

export interface Fact {
  key: string
  label: ReactNode
  value: ReactNode
  mono?: boolean
}

export function FactList({ items }: { items: Fact[] }) {
  return (
    <dl className="grid gap-3">
      {items.map(item => (
        <div
          key={item.key}
          className="grid grid-cols-[minmax(8rem,12rem)_minmax(0,1fr)] items-baseline gap-3 border-b border-[color:var(--line)] pb-3 last:border-0 last:pb-0 max-[44rem]:grid-cols-1 max-[44rem]:gap-1"
        >
          <dt className="text-xs tracking-[0.06em] text-[color:var(--fg-faint)] uppercase">
            {item.label}
          </dt>
          <dd
            className={
              item.mono
                ? 'min-w-0 font-[family-name:var(--font-mono)] text-xs [overflow-wrap:anywhere]'
                : 'min-w-0 text-sm [overflow-wrap:anywhere]'
            }
          >
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** The three directories the server reports; shared by Overview and About. */
export function PathList({ health }: { health: AdminHealth }) {
  const t = useT()
  return (
    <FactList
      items={[
        { key: 'data', label: t('overview.paths.data'), value: health.data_dir, mono: true },
        {
          key: 'thumbnails',
          label: t('overview.paths.thumbnails'),
          value: health.thumbnail_dir,
          mono: true,
        },
        {
          key: 'transcodes',
          label: t('overview.paths.transcodes'),
          value: health.transcode_dir,
          mono: true,
        },
      ]}
    />
  )
}

/** A labelled group of pressed-state buttons (real buttons, `aria-pressed`). */
export function ChoiceGroup<T extends string>({
  label,
  value,
  options,
  onChange,
  hint,
}: {
  label: string
  value: T
  options: Array<{ value: T; label: ReactNode }>
  onChange: (value: T) => void
  hint?: ReactNode
}) {
  return (
    <div className="grid min-w-0 gap-2">
      <p className="text-sm font-medium text-[color:var(--fg-muted)]">{label}</p>
      <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
        {options.map(option => (
          <button
            key={option.value}
            type="button"
            className="min-h-9 rounded-[var(--radius-sm)] border border-[color:var(--line-strong)] bg-[color:var(--bg-raised)] px-3 text-sm text-[color:var(--fg-muted)] transition-[border-color,background-color,color] duration-[var(--dur-fast)] ease-[var(--ease)] aria-pressed:border-[color:var(--accent)] aria-pressed:bg-[color:var(--accent-soft)] aria-pressed:font-medium aria-pressed:text-[color:var(--accent)]"
            aria-pressed={option.value === value}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
      {hint ? (
        <p className="text-xs leading-[var(--leading-normal)] text-[color:var(--fg-faint)]">{hint}</p>
      ) : null}
    </div>
  )
}

/** Stable, readable rendering of a capability scope. */
export function scopeText(scope: unknown): string {
  if (scope == null) return '—'
  try {
    return JSON.stringify(scope) ?? String(scope)
  } catch {
    return String(scope)
  }
}

/** Lifecycle state of a plugin, as the two plugin screens present it. */
export const PLUGIN_STATE_KEY: Record<PluginState, TranslationKey> = {
  disabled: 'plugins.state.disabled',
  starting: 'plugins.state.starting',
  running: 'plugins.state.running',
  unhealthy: 'plugins.state.unhealthy',
  failed: 'plugins.state.failed',
  stopped: 'plugins.state.stopped',
}

export const PLUGIN_STATE_TONE: Record<PluginState, BadgeTone> = {
  disabled: 'neutral',
  starting: 'warning',
  running: 'success',
  unhealthy: 'warning',
  failed: 'danger',
  stopped: 'outline',
}

/**
 * A plugin state this build does not know (an older console meeting a newer
 * server) is shown verbatim instead of as "undefined", and gets neutral styling.
 */
export function pluginStateLabel(
  state: string,
  t: (key: TranslationKey) => string,
): string {
  const key = PLUGIN_STATE_KEY[state as PluginState]
  return key ? t(key) : state
}

export function pluginStateTone(state: string): BadgeTone {
  return PLUGIN_STATE_TONE[state as PluginState] ?? 'neutral'
}
