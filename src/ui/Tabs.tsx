import { useRef, type ReactNode } from 'react'

export interface TabItem {
  id: string
  label: ReactNode
  /** Optional trailing count, rendered dimmer. */
  count?: number
}

export interface TabsProps {
  items: TabItem[]
  value: string
  onChange: (id: string) => void
  label: string
  /** Let the row wrap instead of scrolling when it holds many chips. */
  wrap?: boolean
}

/**
 * Segmented control for switching one view.
 *
 * Deliberately still hand-written, unlike Dialog, Menu and Toggle. Radix's Tabs
 * gives every trigger an `aria-controls` that points at a tab panel; here the
 * switched view is rendered by the *page*, outside this component, so adopting
 * it would publish a reference to an element that never exists. The keyboard
 * contract below is the ARIA one (arrows move and select, Home and End jump to
 * the ends) and the browser suites already assert on `role="tab"`.
 *
 * The styling is Tailwind now, so this component no longer needs
 * `primitives.module.css`.
 */
export function Tabs({ items, value, onChange, label, wrap = false }: TabsProps) {
  const refs = useRef<Array<HTMLButtonElement | null>>([])

  const move = (delta: number) => {
    const index = items.findIndex(item => item.id === value)
    const next = (index + delta + items.length) % items.length
    onChange(items[next].id)
    refs.current[next]?.focus()
  }

  return (
    <div
      className={`${wrap ? 'flex flex-wrap' : 'inline-flex'} gap-1 rounded-[var(--radius-sm)] border border-[color:var(--line)] bg-[color:var(--bg-raised)] p-1`}
      role="tablist"
      aria-label={label}
    >
      {items.map((item, index) => (
        <button
          key={item.id}
          ref={element => {
            refs.current[index] = element
          }}
          type="button"
          role="tab"
          aria-selected={item.id === value}
          tabIndex={item.id === value ? 0 : -1}
          className="inline-flex min-h-8 items-center gap-2 rounded-[var(--radius-xs)] px-3 text-sm font-medium text-[color:var(--fg-muted)] transition-colors duration-[var(--dur-fast)] ease-[var(--ease)] hover:text-[color:var(--fg)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--accent)] aria-selected:bg-[color:var(--bg-active)] aria-selected:text-[color:var(--fg)]"
          onClick={() => onChange(item.id)}
          onKeyDown={event => {
            if (event.key === 'ArrowRight') {
              event.preventDefault()
              move(1)
            } else if (event.key === 'ArrowLeft') {
              event.preventDefault()
              move(-1)
            } else if (event.key === 'Home') {
              event.preventDefault()
              onChange(items[0].id)
              refs.current[0]?.focus()
            } else if (event.key === 'End') {
              event.preventDefault()
              onChange(items[items.length - 1].id)
              refs.current[items.length - 1]?.focus()
            }
          }}
        >
          {item.label}
          {item.count != null ? (
            <span className="text-[color:var(--fg-faint)] [font-variant-numeric:tabular-nums]">
              {item.count}
            </span>
          ) : null}
        </button>
      ))}
    </div>
  )
}