import { Component, type ReactNode } from 'react'

import { useT } from '../i18n'
import { Button } from '../ui/Button'
import styles from './ErrorBoundary.module.css'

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
  return (
    <main className={styles.screen}>
      <div className={styles.card}>
        <p className={styles.kicker}>LocalReel</p>
        <h1 className={styles.title}>{t('common.error')}</h1>
        <p className={styles.body}>{error.message}</p>
        <div className={styles.actions}>
          <Button variant="secondary" onClick={onRetry}>
            {t('common.retry')}
          </Button>
          <Button variant="primary" onClick={() => window.location.reload()}>
            {t('common.refresh')}
          </Button>
        </div>
      </div>
    </main>
  )
}
