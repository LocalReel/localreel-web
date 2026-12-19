import { Component, type ReactNode } from 'react'

import { useLang, useT } from '../i18n'
import { Button } from '../ui/Button'

/**
 * The last line of defence for a render that throws.
 *
 * Without a boundary React unmounts the whole tree, which is a white window with
 * no way back except a manual reload — indistinguishable from the app crashing
 * and restarting. This keeps the shell of a message and one obvious action.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error }
  }

  componentDidCatch(error: Error, info: unknown): void {
    // Keep the details available for a bug report; the screen stays readable.
    console.error('LocalReel failed to render', error, info)
  }

  private reset = () => this.setState({ error: null })

  render(): ReactNode {
    if (this.state.error) {
      return <Failure error={this.state.error} onRetry={this.reset} />
    }
    return this.props.children
  }
}

function Failure({ error, onRetry }: { error: Error; onRetry: () => void }) {
  const t = useT()
  const { lang } = useLang()
  return (
    <main className="grid min-h-dvh place-items-center bg-[color:var(--bg)] p-6 text-[color:var(--fg)]">
      <div className="w-[min(520px,100%)] rounded-[var(--radius-lg)] border border-[color:var(--line-strong)] bg-[color:var(--bg-raised)] p-7">
        <p className="mb-2 font-[family-name:var(--font-mono)] text-xs tracking-[var(--tracking-kicker)] text-[color:var(--fg-faint)] uppercase">LocalReel</p>
        <h1 className="mb-2.5 font-[family-name:var(--font-display)] text-xl leading-[var(--leading-tight)]">{t('common.error')}</h1>
        <p className="mb-5 text-base leading-[var(--leading-normal)] text-[color:var(--fg-muted)] [overflow-wrap:anywhere]">{error.message}</p>
        <div className="flex flex-wrap gap-2.5">
          <Button variant="secondary" onClick={onRetry}>
            {t('common.retry')}
          </Button>
          <Button variant="secondary" onClick={() => window.location.assign('/?recover-ui=1')}>
            {lang === 'zh' ? '恢复界面' : 'Recover interface'}
          </Button>
          <Button variant="primary" onClick={() => window.location.reload()}>
            {t('common.refresh')}
          </Button>
        </div>
      </div>
    </main>
  )
}
