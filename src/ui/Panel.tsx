import type { ReactNode } from 'react'

/**
 * A bordered section with a title and optional toolbar.
 *
 * Used for every admin block: one visual container, one heading level, so the
 * console reads as a set of tasks instead of a long scroll of everything.
 */
export function Panel({
  title,
  note,
  tools,
  children,
  flush = false,
  id,
}: {
  title: ReactNode
  note?: ReactNode
  tools?: ReactNode
  children: ReactNode
  flush?: boolean
  id?: string
}) {
  return (
    <section data-panel=""
      className="rounded-[var(--radius-md)] border border-[color:var(--line)] bg-[color:var(--bg-raised)]"
      id={id}
      aria-label={typeof title === 'string' ? title : undefined}
    >
      <header className="flex items-start justify-between gap-4 border-b border-[color:var(--line)] px-5 py-4">
        <div>
          <h2 className="text-base font-semibold">{title}</h2>
          {note ? (
            <p className="mt-1 max-w-[62ch] text-sm leading-[var(--leading-normal)] text-[color:var(--fg-muted)]">
              {note}
            </p>
          ) : null}
        </div>
        {tools ? <div className="flex flex-none items-center gap-2">{tools}</div> : null}
      </header>
      <div className={flush ? 'p-0' : 'p-5'}>{children}</div>
    </section>
  )
}