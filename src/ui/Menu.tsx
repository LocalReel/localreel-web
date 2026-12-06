import { useEffect, useRef, useState, type ReactNode } from 'react'

import { Icon, type IconName } from './Icons'
import styles from './primitives.module.css'

export interface MenuProps {
  label: string
  icon?: IconName
  children: ReactNode
  /** Align the panel to the left edge instead of the right. */
  align?: 'left' | 'right'
  /**
   * Open above the trigger instead of below it. A menu at the bottom of a
   * fixed-height surface (the player's control bar) has nowhere to grow
   * downwards, so it would otherwise open over — and below — the page.
   */
  side?: 'top' | 'bottom'
  className?: string
  /** Replace the default icon button content with a custom trigger. */
  trigger?: ReactNode
}

/**
 * A disclosure menu: a button that opens a panel of items.
 *
 * Closes on outside press and on Escape, and puts focus on the first item so
 * the keyboard order matches the visual order.
 */
export function Menu({
  label,
  icon = 'more',
  children,
  align = 'right',
  side = 'bottom',
  className,
  trigger,
}: MenuProps) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const items = () =>
      [...(panelRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? [])]
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        wrapRef.current?.querySelector('button')?.focus()
        return
      }
      // `role="menu"` promises arrow navigation; without it the menu is only
      // reachable by tabbing, which is not what the role tells a screen reader.
      const entries = items()
      if (entries.length === 0) return
      const index = entries.findIndex(entry => entry === document.activeElement)
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        entries[(index + 1) % entries.length].focus()
      } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        entries[(index - 1 + entries.length) % entries.length].focus()
      } else if (event.key === 'Home') {
        event.preventDefault()
        entries[0].focus()
      } else if (event.key === 'End') {
        event.preventDefault()
        entries[entries.length - 1].focus()
      } else if (event.key === 'Tab') {
        // Leaving the menu the way the keyboard expects closes it.
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    panelRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')?.focus()
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return (
    <div className={styles.menuWrap} ref={wrapRef}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={label}
        className={className}
        onClick={() => setOpen(value => !value)}
      >
        {trigger ?? <Icon name={icon} size={17} />}
      </button>
      {open ? (
        <div
          ref={panelRef}
          className={[
            styles.menu,
            align === 'left' ? styles.menuLeft : '',
            side === 'top' ? styles.menuTop : '',
          ]
            .filter(Boolean)
            .join(' ')}
          role="menu"
          onClick={event => {
            // A menu item that navigates should close the menu.
            if ((event.target as HTMLElement).closest('button, a')) setOpen(false)
          }}
        >
          {children}
        </div>
      ) : null}
    </div>
  )
}

export function MenuItem({
  children,
  onClick,
  checked,
  disabled,
  icon,
}: {
  children: ReactNode
  onClick?: () => void
  checked?: boolean
  disabled?: boolean
  icon?: IconName
}) {
  return (
    <button
      type="button"
      role="menuitem"
      className={styles.menuItem}
      onClick={onClick}
      disabled={disabled}
      aria-checked={checked}
      aria-disabled={disabled || undefined}
    >
      {icon ? <Icon name={icon} size={15} /> : null}
      <span>{children}</span>
    </button>
  )
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return <p className={styles.menuLabel}>{children}</p>
}

export function MenuHint({ children }: { children: ReactNode }) {
  return <p className={styles.menuHint}>{children}</p>
}
