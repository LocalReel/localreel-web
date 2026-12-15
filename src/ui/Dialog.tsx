import type { ReactNode } from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'

import { cn } from '@/lib/utils'

import { Icon } from './Icons'

/** Fields a dialog opening for input should focus before anything else. */
const EDITABLE =
  '[data-dialog-autofocus], input:not([disabled]), select:not([disabled]), textarea:not([disabled])'

/**
 * Put focus somewhere inside the panel, and report whether it took.
 *
 * Candidates are tried in order and verified rather than assumed: a field can
 * be present but not focusable (a file input inside a collapsed `<details>`
 * is the case in this app), and a dialog that "focused" something invisible
 * leaves the caret out on the page behind.
 *
 * The panel itself is the last candidate, so there is always something to land
 * on — and if even that fails, the caller lets Radix try its own default.
 */
function focusInto(panel: HTMLElement): boolean {
  const candidates = [...panel.querySelectorAll<HTMLElement>(EDITABLE), panel]
  for (const candidate of candidates) {
    if (candidate !== panel && candidate.getClientRects().length === 0) continue
    candidate.focus()
    if (panel.contains(document.activeElement)) return true
  }
  return false
}

export interface DialogProps {
  open: boolean
  title: string
  description?: ReactNode
  children?: ReactNode
  footer?: ReactNode
  onClose: () => void
  /** Set false for destructive confirmations that must be answered. */
  dismissible?: boolean
  wide?: boolean
  /**
   * Where the panel sits. `bottom` is the sheet shape: a panel that rises from
   * the edge and can hold a long list without covering the whole page.
   */
  placement?: 'center' | 'bottom'
  labelledBy?: string
  /** Accessible name for the close button; translated by the caller. */
  closeLabel?: string
}

/**
 * Modal dialog, on Radix.
 *
 * Everything the old hand-written version promised — focus moves in, Tab cycles
 * inside, Escape closes, the background stops scrolling, focus returns to
 * whatever opened it — now comes from Radix, which also keeps it working when a
 * second dialog opens on top of the first.
 *
 * `role` stays `"dialog"`, not `"alertdialog"`: the browser suites select on
 * that role, and a confirmation that has a Cancel is a dialog, not an alert.
 */
export function Dialog({
  open,
  title,
  description,
  children,
  footer,
  onClose,
  dismissible = true,
  wide = false,
  placement = 'center',
  closeLabel = 'Close',
}: DialogProps) {
  // Radix fires `onOpenChange` for Escape and for an outside click; when the
  // question must be answered, neither may settle it.
  const block = (event: Event) => {
    if (!dismissible) event.preventDefault()
  }
  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={next => {
        if (!next) onClose()
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          className={cn(
            'fixed inset-0 z-[60] bg-[color:var(--scrim)] backdrop-blur-[6px]',
            'data-[state=open]:animate-in data-[state=open]:fade-in-0',
            'data-[state=closed]:animate-out data-[state=closed]:fade-out-0',
            'duration-[var(--dur-base)] ease-[var(--ease)]',
          )}
        />
        <DialogPrimitive.Content data-surface="dialog"
          className={cn(
            'fixed z-[60] flex flex-col overflow-hidden',
            'border border-[color:var(--line)] bg-[color:var(--bg-raised)] shadow-[var(--shadow-3)]',
            'duration-[var(--dur-base)] ease-[var(--ease)]',
            'data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=open]:slide-in-from-bottom-2',
            'data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95',
            placement === 'center'
              ? cn(
                  'top-1/2 left-1/2 max-h-[min(85dvh,44rem)] -translate-x-1/2 -translate-y-1/2',
                  'w-[min(calc(100vw-2rem),34rem)] rounded-[var(--radius-lg)]',
                  wide && 'w-[min(calc(100vw-2rem),52rem)]',
                )
              : cn(
                  'bottom-0 left-1/2 max-h-[min(78dvh,46rem)] w-[min(100%,40rem)] -translate-x-1/2',
                  'rounded-t-[var(--radius-lg)] border-b-0 pb-[env(safe-area-inset-bottom)]',
                ),
          )}
          onEscapeKeyDown={block}
          onPointerDownOutside={block}
          onInteractOutside={block}
          // Radix marks the dialog modal by hiding the rest of the document
          // rather than by the attribute, and its content is not focusable
          // unless told to be. The old component promised both, so state them.
          role="dialog"
          aria-modal="true"
          tabIndex={-1}
          onOpenAutoFocus={event => {
            const panel = event.currentTarget as HTMLElement
            // The panel has just been inserted, so nothing in it has a layout
            // box yet and `focus()` is a no-op; a second attempt in a later task
            // is what actually lands. Answer the event only once it has, so an
            // un-focusable candidate still lets Radix try its own default.
            if (!focusInto(panel)) {
              window.setTimeout(() => {
                focusInto(panel)
              }, 0)
              return
            }
            event.preventDefault()
          }}
        >
          <div className="flex items-start justify-between gap-4 px-5 pt-5">
            <div>
              <DialogPrimitive.Title className="text-lg font-semibold">{title}</DialogPrimitive.Title>
              {description ? (
                <DialogPrimitive.Description className="mt-2 text-sm leading-[var(--leading-relaxed)] text-[color:var(--fg-muted)]">
                  {description}
                </DialogPrimitive.Description>
              ) : null}
            </div>
            {dismissible ? (
              <DialogPrimitive.Close
                aria-label={closeLabel}
                className="-mr-2 -mt-2 grid size-8 place-items-center rounded-[var(--radius-sm)] text-[color:var(--fg-muted)] transition-colors hover:bg-[color:var(--bg-hover)] hover:text-[color:var(--fg)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--accent)]"
              >
                <Icon name="close" size={18} />
              </DialogPrimitive.Close>
            ) : null}
          </div>
          {children ? <div className="overflow-auto p-5">{children}</div> : null}
          {footer ? (
            <div className="flex justify-end gap-2 px-5 pt-4 pb-5">{footer}</div>
          ) : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}