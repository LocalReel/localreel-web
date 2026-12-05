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

import { Button } from './Button'
import { Dialog } from './Dialog'
import { Icon } from './Icons'
import { useT } from '../i18n'
import styles from './primitives.module.css'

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

export function ToastProvider({ children }: { children: ReactNode }) {
  const [entries, setEntries] = useState<ToastEntry[]>([])
  const nextId = useRef(1)

  const push = useCallback((message: ReactNode, tone: ToastTone = 'info') => {
    const id = nextId.current++
    setEntries(current => [...current, { id, message, tone }])
    window.setTimeout(() => {
      setEntries(current => current.filter(entry => entry.id !== id))
    }, 4200)
  }, [])

  const value = useMemo(() => ({ push }), [push])

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className={styles.toastLayer} role="status" aria-live="polite">
        {entries.map(entry => (
          <div key={entry.id} className={styles.toast} data-tone={entry.tone}>
            <Icon
              name={entry.tone === 'danger' ? 'alert' : entry.tone === 'success' ? 'check' : 'info'}
              size={16}
            />
            <span>{entry.message}</span>
          </div>
        ))}
      </div>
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
 */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const t = useT()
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
      <Dialog
        open={request != null}
        title={request?.title ?? ''}
        description={request?.body}
        onClose={() => settle(false)}
        dismissible
        closeLabel={t('common.close')}
        footer={
          <>
            {/* A destructive question puts the caret on "cancel" so a stray
                Enter does nothing; an ordinary one lands on the action the
                caller is asking about. */}
            <Button
              variant="ghost"
              onClick={() => settle(false)}
              {...(request?.danger ? { 'data-dialog-autofocus': '' } : {})}
            >
              {request?.cancelLabel}
            </Button>
            <Button
              variant={request?.danger ? 'danger' : 'primary'}
              onClick={() => settle(true)}
              {...(request?.danger ? {} : { 'data-dialog-autofocus': '' })}
            >
              {request?.confirmLabel}
            </Button>
          </>
        }
      />
    </ConfirmContext.Provider>
  )
}

export function useConfirm(): (options: ConfirmOptions) => Promise<boolean> {
  const value = useContext(ConfirmContext)
  if (!value) throw new Error('useConfirm must be used inside ConfirmProvider')
  return value
}
