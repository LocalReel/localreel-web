/** A determinate bar; `value` is a 0–1 fraction. */
export function Progress({ value, label }: { value: number; label?: string }) {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0))
  return (
    <div
      className="relative h-[3px] w-full overflow-hidden rounded-[var(--radius-pill)] bg-[color:var(--line-strong)]"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped * 100)}
      aria-label={label}
    >
      <span
        className="absolute inset-y-0 left-0 rounded-[inherit] bg-[color:var(--accent)] transition-[width] duration-[var(--dur-base)] ease-[var(--ease)]"
        style={{ width: `${clamped * 100}%` }}
      />
    </div>
  )
}