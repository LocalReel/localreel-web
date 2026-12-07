import {
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react'

const SHELL = 'flex min-w-0 flex-col gap-2'
const LABEL_CLASS = 'text-sm font-medium text-[color:var(--fg-muted)]'
const HINT_CLASS = 'text-xs text-[color:var(--fg-faint)]'

/** The shared look of a text control: the border, the fill and the focus ring. */
const CONTROL =
  'w-full min-h-[2.375rem] rounded-[var(--radius-sm)] border border-[color:var(--line-strong)] bg-[color:var(--bg)] px-3 text-base text-[color:var(--fg)] transition-colors duration-[var(--dur-fast)] ease-[var(--ease)] placeholder:text-[color:var(--fg-faint)] hover:border-[color:var(--fg-faint)] focus-visible:border-[color:var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--accent)]'

interface FieldShellProps {
  label: ReactNode
  hint?: ReactNode
  htmlFor: string
  children: ReactNode
}

function FieldShell({ label, hint, htmlFor, children }: FieldShellProps) {
  return (
    <div className={SHELL}>
      <label className={LABEL_CLASS} htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {hint ? <p className={HINT_CLASS}>{hint}</p> : null}
    </div>
  )
}

export interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: ReactNode
  hint?: ReactNode
}

export function TextField({ label, hint, id, className, ...rest }: TextFieldProps) {
  const generated = useId()
  const fieldId = id ?? generated
  return (
    <FieldShell label={label} hint={hint} htmlFor={fieldId}>
      <input id={fieldId} className={`${CONTROL} ${className ?? ''}`} {...rest} />
    </FieldShell>
  )
}

export interface SelectFieldProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: ReactNode
  hint?: ReactNode
  options: Array<{ value: string; label: string }>
}

export function SelectField({ label, hint, id, options, className, ...rest }: SelectFieldProps) {
  const generated = useId()
  const fieldId = id ?? generated
  return (
    <FieldShell label={label} hint={hint} htmlFor={fieldId}>
      <select id={fieldId} className={`${CONTROL} ${className ?? ''}`} {...rest}>
        {options.map(option => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </FieldShell>
  )
}

export interface TextAreaFieldProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: ReactNode
  hint?: ReactNode
}

export function TextAreaField({ label, hint, id, className, ...rest }: TextAreaFieldProps) {
  const generated = useId()
  const fieldId = id ?? generated
  return (
    <FieldShell label={label} hint={hint} htmlFor={fieldId}>
      <textarea id={fieldId} className={`${CONTROL} py-2 ${className ?? ''}`} {...rest} />
    </FieldShell>
  )
}