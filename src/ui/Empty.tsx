import type { ReactNode } from 'react'

/** Empty state: a title, one sentence, and at most one action. */
export function Empty({
  title,
  body,
  action,
}: {
  title: ReactNode
  body?: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="grid justify-items-start gap-2 px-5 py-10 text-[color:var(--fg-muted)]">
      <p className="text-base font-semibold text-[color:var(--fg)]">{title}</p>
      {body ? (
        <p className="max-w-[46ch] text-sm leading-[var(--leading-relaxed)]">{body}</p>
      ) : null}
      {action}
    </div>
  )
}