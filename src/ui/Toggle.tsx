import * as SwitchPrimitive from '@radix-ui/react-switch'

/**
 * A switch for a setting that takes effect immediately.
 *
 * Radix owns the semantics: a real button with `role="switch"` and
 * `aria-checked`, plus `data-state` for styling. The geometry is the same one
 * the hand-written control had, expressed with the tokens instead of a module.
 */
export function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  label: string
}) {
  return (
    <SwitchPrimitive.Root
      checked={checked}
      onCheckedChange={onChange}
      aria-label={label}
      className="relative inline-flex h-[1.625rem] w-[2.75rem] flex-none items-center rounded-[var(--radius-pill)] bg-[color:var(--bg-active)] shadow-[inset_0_0_0_1px_var(--line-strong)] transition-colors duration-[var(--dur-fast)] ease-[var(--ease)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--accent)] data-[state=checked]:bg-[color:var(--accent)] data-[state=checked]:shadow-none"
    >
      <SwitchPrimitive.Thumb className="block size-5 translate-x-[3px] rounded-full bg-[color:var(--fg-muted)] transition-transform duration-[var(--dur-fast)] ease-[var(--ease)] data-[state=checked]:translate-x-[1.125rem] data-[state=checked]:bg-[color:var(--accent-ink)]" />
    </SwitchPrimitive.Root>
  )
}