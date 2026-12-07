import type { ReactNode } from 'react'

const SPIN = 'block rounded-full border-2 border-[color:var(--line-strong)] border-t-[color:var(--accent)] motion-safe:animate-[spin_800ms_linear_infinite]'

export function Spinner({ large = false }: { large?: boolean }) {
  return (
    <span
      className={`${SPIN} ${large ? 'size-7' : 'size-[1.1rem]'}`}
      role="status"
      aria-label="Loading"
    />
  )
}

/** A spinner plus a line of text, for section-level loading. */
export function LoadingRow({ children }: { children: ReactNode }) {
  return (
    <div
      className="flex items-center gap-3 px-5 py-8 text-sm text-[color:var(--fg-muted)]"
      role="status"
    >
      <span className={`${SPIN} size-[1.1rem]`} aria-hidden="true" />
      <span>{children}</span>
    </div>
  )
}