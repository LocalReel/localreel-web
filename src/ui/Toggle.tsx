import styles from './Toggle.module.css'

/**
 * A switch for a setting that takes effect immediately.
 *
 * A real button with `role="switch"` instead of a styled checkbox: the settings
 * rows carry their label as text, so the control only needs its accessible name
 * and pressed state, and keyboard behaviour comes for free.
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
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={styles.toggle}
      onClick={() => onChange(!checked)}
    >
      <span className={styles.knob} aria-hidden="true" />
    </button>
  )
}
