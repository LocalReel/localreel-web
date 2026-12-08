import type { ReactNode } from 'react'
import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu'

import { Icon, type IconName } from './Icons'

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
  /** Replace the default icon button content with custom trigger content. */
  trigger?: ReactNode
}

const CONTENT =
  'z-40 min-w-[13rem] max-w-[20rem] rounded-[var(--radius-md)] border border-[color:var(--line)] bg-[color:var(--bg-raised)] p-2 shadow-[var(--shadow-2)] outline-none'
const ITEM =
  'flex w-full items-center gap-2 rounded-[var(--radius-xs)] px-3 py-2 text-left text-sm text-[color:var(--fg)] outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-[color:var(--bg-hover)] data-[state=checked]:text-[color:var(--accent)]'
const LABEL =
  'px-3 pt-2 pb-1 text-xs uppercase tracking-[0.06em] text-[color:var(--fg-faint)]'
const HINT = 'px-3 pt-1 pb-2 text-xs leading-[var(--leading-normal)] text-[color:var(--fg-faint)]'

/**
 * A disclosure menu: a button that opens a panel of items.
 *
 * On Radix, so arrow keys, Home/End, type-ahead, Escape, outside press and
 * focus return all come from the library instead of a keydown listener on the
 * document. The panel is portalled now, which means it is no longer clipped by
 * an ancestor's `overflow` — the reason the player's rate menu could previously
 * be cut off at the bottom of the control bar.
 *
 * The trigger keeps the caller's `className`: that is where a page styles its
 * own button, and the old component put it there too.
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
  return (
    <DropdownMenuPrimitive.Root>
      <DropdownMenuPrimitive.Trigger
        className={className}
        // An icon-only trigger has no text of its own, so it needs the label.
        // A custom trigger usually does have text, and a label that disagrees
        // with that text is a WCAG 2.5.3 mismatch: voice control says what it
        // sees, so the visible words must be part of the accessible name.
        {...(trigger ? {} : { 'aria-label': label })}
        title={label}
        type="button"
      >
        {trigger ?? <Icon name={icon} size={17} />}
      </DropdownMenuPrimitive.Trigger>
      <DropdownMenuPrimitive.Portal>
        <DropdownMenuPrimitive.Content
          className={CONTENT}
          align={align === 'left' ? 'start' : 'end'}
          side={side}
          sideOffset={8}
          collisionPadding={8}
        >
          {children}
        </DropdownMenuPrimitive.Content>
      </DropdownMenuPrimitive.Portal>
    </DropdownMenuPrimitive.Root>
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
  const content = (
    <>
      {icon ? <Icon name={icon} size={15} /> : null}
      <span>{children}</span>
    </>
  )

  // A selected value is a checkbox item: `role="menuitemcheckbox"` is the role
  // that actually carries `aria-checked`, which a plain menu item cannot.
  if (checked === undefined) {
    return (
      <DropdownMenuPrimitive.Item
        className={ITEM}
        disabled={disabled}
        onSelect={() => onClick?.()}
      >
        {content}
      </DropdownMenuPrimitive.Item>
    )
  }

  return (
    <DropdownMenuPrimitive.CheckboxItem
      className={ITEM}
      disabled={disabled}
      checked={checked}
      onCheckedChange={() => onClick?.()}
    >
      {content}
    </DropdownMenuPrimitive.CheckboxItem>
  )
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return <DropdownMenuPrimitive.Label className={LABEL}>{children}</DropdownMenuPrimitive.Label>
}

export function MenuHint({ children }: { children: ReactNode }) {
  return <p className={HINT}>{children}</p>
}