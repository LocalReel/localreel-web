import type { ReactNode } from 'react'

export function PageHeader({
  kicker,
  title,
  note,
  actions,
}: {
  kicker?: ReactNode
  title: ReactNode
  note?: ReactNode
  actions?: ReactNode
}) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        {kicker ? (
          <p className="text-xs font-medium tracking-[var(--tracking-kicker)] text-[color:var(--accent)] uppercase">
            {kicker}
          </p>
        ) : null}
        <h1 className="mt-1 font-[family-name:var(--font-display)] text-[length:var(--text-display)] font-medium tracking-[-0.02em]">
          {title}
        </h1>
        {note ? (
          <p className="mt-2 max-w-[62ch] text-sm text-[color:var(--fg-muted)]">{note}</p>
        ) : null}
      </div>
      {actions ? <div className="flex flex-none items-center gap-2">{actions}</div> : null}
    </header>
  )
}

/** A rail heading: title on the left, one link on the right. */
export function SectionTitle({ title, action }: { title: ReactNode; action?: ReactNode }) {
  return (
    <div className="mt-8 mb-3 flex items-baseline justify-between gap-3 [&_h2]:text-lg [&_h2]:font-semibold">
      <h2>{title}</h2>
      {action}
    </div>
  )
}