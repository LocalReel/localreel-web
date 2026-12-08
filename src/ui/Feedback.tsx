import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'

import {
  Toast,
  ToastClose,
  ToastProvider as RadixToastProvider,
  ToastViewport,
} from '@/components/ui/toast'

import * as AlertDialogPrimitive from '@radix-ui/react-alert-dialog'

import { cn } from '@/lib/utils'

import { Button } from './Button'
import { Icon } from './Icons'

// --- toasts ----------------------------------------------------------------

export type ToastTone = 'info' | 'success' | 'danger'

interface ToastEntry {
  id: number
  message: ReactNode
  tone: ToastTone
}

interface ToastValue {
  push: (message: ReactNode, tone?: ToastTone) => void
}

const ToastContext = createContext<ToastValue | null>(null)

/** How long a toast stays up. Radix pauses the timer while it is hovered. */
const TOAST_DURATION_MS = 4200

/**
 * Toasts, on Radix.
 *
 * The public API is unchanged (`push(message, tone)`), but the announcement,
 * the pause-on-hover, the swipe-to-dismiss and the live region are Radix's
 * rather than ours. That matters under the CSP: Radix's toast inserts no
 * stylesheet, which is exactly why it replaced Sonner (see `lib/csp.ts`).
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [entries, setEntries] = useState<ToastEntry[]>([])
  const nextId = useRef(1)

  const push = useCallback((message: ReactNode, tone: ToastTone = 'info') => {
    const id = nextId.current++
    setEntries(current => [...current, { id, message, tone }])
  }, [])

  const dismiss = useCallback((id: number) => {
    setEntries(current => current.filter(entry => entry.id !== id))
  }, [])

  const value = useMemo(() => ({ push }), [push])

  return (
    <ToastContext.Provider value={value}>
      <RadixToastProvider swipeDirection="right">
        {children}
        {entries.map(entry => (
          <Toast
            key={entry.id}
            duration={TOAST_DURATION_MS}
            variant={entry.tone === 'danger' ? 'destructive' : 'default'}
            onOpenChange={open => {
              if (!open) dismiss(entry.id)
            }}
          >
            <span className="flex items-start gap-2">
              <Icon
                name={entry.tone === 'danger' ? 'alert' : entry.tone === 'success' ? 'check' : 'info'}
                size={16}
              />
              <span>{entry.message}</span>
            </span>
            <ToastClose />
          </Toast>
        ))}
        <ToastViewport />
      </RadixToastProvider>
    </ToastContext.Provider>
  )
}

export function useToast(): ToastValue {
  const value = useContext(ToastContext)
  if (!value) throw new Error('useToast must be used inside ToastProvider')
  return value
}

// --- confirmations ---------------------------------------------------------

export interface ConfirmOptions {
  title: string
  body?: ReactNode
  confirmLabel: string
  cancelLabel: string
  danger?: boolean
}

type ConfirmRequest = ConfirmOptions & { resolve: (value: boolean) => void }

const ConfirmContext = createContext<((options: ConfirmOptions) => Promise<boolean>) | null>(null)

/**
 * Promise-based confirmation.
 *
 * Replaces `window.confirm`, which cannot be styled, cannot be translated
 * completely and blocks the page while it is open.
 *
 * Requests queue. A second `confirm()` while one dialog is open used to replace
 * the first request, leaving that caller's promise pending forever — a button
 * that never finished loading. The queue answers them one at a time instead.
 *
 * It is an `alertdialog`, not a `dialog`: the role tells a screen reader to
 * announce the question immediately, and it is the role that says "this needs an
 * answer" rather than "here is some content". Escape still cancels — refusing to
 * leave a confirmation is a trap, not a safeguard — but an outside click cannot
 * dismiss it, so the promise never settles by accident.
 */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [queue, setQueue] = useState<ConfirmRequest[]>([])
  const request = queue[0] ?? null

  const confirm = useCallback(
    (options: ConfirmOptions) =>
      new Promise<boolean>(resolve => {
        setQueue(current => [...current, { ...options, resolve }])
      }),
    [],
  )

  const settle = useCallback((value: boolean) => {
    setQueue(current => {
      const [head, ...rest] = current
      // Resolving inside the updater keeps it to one commit; a resolver that
      // throws must not take the queue with it.
      if (head) head.resolve(value)
      return rest
    })
  }, [])

  // A pending promise outliving the provider would never settle; answer them
  // all so no caller is left waiting on a dialog that can no longer appear.
  useEffect(
    () => () => {
      setQueue(current => {
        for (const item of current) item.resolve(false)
        return []
      })
    },
    [],
  )

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <AlertDialogPrimitive.Root open={request != null}>
        <AlertDialogPrimitive.Portal>
          <AlertDialogPrimitive.Overlay
            className={cn(
              'fixed inset-0 z-[60] bg-[color:var(--scrim)] backdrop-blur-[6px]',
              'data-[state=open]:animate-in data-[state=open]:fade-in-0',
              'data-[state=closed]:animate-out data-[state=closed]:fade-out-0',
              'duration-[var(--dur-base)] ease-[var(--ease)]',
            )}
          />
          <AlertDialogPrimitive.Content
            className={cn(
              'fixed top-1/2 left-1/2 z-[60] flex w-[min(calc(100vw-2rem),34rem)] -translate-x-1/2 -translate-y-1/2 flex-col gap-4',
              'rounded-[var(--radius-lg)] border border-[color:var(--line)] bg-[color:var(--bg-raised)] p-5 shadow-[var(--shadow-3)]',
              'duration-[var(--dur-base)] ease-[var(--ease)]',
              'data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95',
              'data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95',
            )}
            onEscapeKeyDown={event => {
              event.preventDefault()
              settle(false)
            }}
            onOpenAutoFocus={event => {
              // A destructive question puts the caret on "cancel" so a stray
              // Enter does nothing; an ordinary one lands on the action the
              // caller is asking about.
              if (request?.danger) return
              const target = (event.currentTarget as HTMLElement).querySelector<HTMLElement>(
                '[data-confirm-action]',
              )
              if (!target) return
              event.preventDefault()
              target.focus()
            }}
          >
            <AlertDialogPrimitive.Title className="text-lg font-semibold">
              {request?.title ?? ''}
            </AlertDialogPrimitive.Title>
            {request?.body ? (
              <AlertDialogPrimitive.Description className="text-sm leading-[var(--leading-relaxed)] text-[color:var(--fg-muted)]">
                {request.body}
              </AlertDialogPrimitive.Description>
            ) : null}
            <div className="flex justify-end gap-2">
              <AlertDialogPrimitive.Cancel asChild>
                <Button variant="ghost" onClick={() => settle(false)}>
                  {request?.cancelLabel}
                </Button>
              </AlertDialogPrimitive.Cancel>
              <AlertDialogPrimitive.Action asChild>
                <Button
                  variant={request?.danger ? 'danger' : 'primary'}
                  data-confirm-action=""
                  onClick={() => settle(true)}
                >
                  {request?.confirmLabel}
                </Button>
              </AlertDialogPrimitive.Action>
            </div>
          </AlertDialogPrimitive.Content>
        </AlertDialogPrimitive.Portal>
      </AlertDialogPrimitive.Root>
    </ConfirmContext.Provider>
  )
}

export function useConfirm(): (options: ConfirmOptions) => Promise<boolean> {
  const value = useContext(ConfirmContext)
  if (!value) throw new Error('useConfirm must be used inside ConfirmProvider')
  return value
}
