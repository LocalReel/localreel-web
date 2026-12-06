import { useState } from 'react'

import { navigate } from '../../app/router'
import { useSettings, type Accent, type Density, type Motion, type Theme } from '../../app/settings'
import { useAuth } from '../auth/context'
import { useT, type Lang, type TranslationKey } from '../../i18n'
import {
  loadPlayerPreferences,
  savePlayerPreferences,
  type PlaybackMode,
  type PlayerPreferences,
} from '../player/preferences'
import { Button } from '../../ui/Button'
import { Icon, type IconName } from '../../ui/Icons'
import { PageHeader } from '../../ui/PageHeader'
import { Toggle } from '../../ui/Toggle'
import styles from './Preferences.module.css'

/**
 * The device settings page.
 *
 * The console's Settings page is about the server and is administrator-only;
 * this one is the household's side of the app: playback behaviour, appearance
 * and the account, in a mobile-first list that works just as well on a desktop.
 * Everything except the account lives in this browser, so nothing here changes
 * what another phone sees.
 */

const ACCENTS: Array<{ value: Accent; label: TranslationKey }> = [
  { value: 'tungsten', label: 'settings.accent.tungsten' },
  { value: 'mint', label: 'settings.accent.mint' },
  { value: 'rose', label: 'settings.accent.rose' },
  { value: 'steel', label: 'settings.accent.steel' },
]

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  block = false,
}: {
  label: string
  value: T
  options: Array<{ value: T; label: string }>
  onChange: (value: T) => void
  block?: boolean
}) {
  return (
    <div
      className={block ? `${styles.segmented} ${styles.segmentedBlock}` : styles.segmented}
      role="group"
      aria-label={label}
    >
      {options.map(option => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

function SwitchRow({
  icon,
  label,
  body,
  checked,
  onChange,
}: {
  icon: IconName
  label: string
  body: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <div className={styles.row}>
      <span className={styles.rowIcon} aria-hidden="true">
        <Icon name={icon} size={17} />
      </span>
      <div className={styles.rowText}>
        <p className={styles.rowLabel}>{label}</p>
        <p className={styles.rowBody}>{body}</p>
      </div>
      <Toggle checked={checked} onChange={onChange} label={label} />
    </div>
  )
}

export function PreferencesPage() {
  const t = useT()
  const { settings, update, reset } = useSettings()
  const { user, signOut } = useAuth()
  const [prefs, setPrefs] = useState<PlayerPreferences>(() => loadPlayerPreferences())
  const admin = user.role === 'admin'

  const patch = (next: Partial<PlayerPreferences>) => {
    savePlayerPreferences(next)
    setPrefs(current => ({ ...current, ...next }))
  }

  const themeOptions: Array<{ value: Theme; label: string }> = [
    { value: 'dark', label: t('preferences.theme.dark') },
    { value: 'light', label: t('preferences.theme.light') },
  ]
  const densityOptions: Array<{ value: Density; label: string }> = [
    { value: 'comfortable', label: t('settings.density.comfortable') },
    { value: 'compact', label: t('settings.density.compact') },
  ]
  const motionOptions: Array<{ value: Motion; label: string }> = [
    { value: 'full', label: t('settings.motion.full') },
    { value: 'reduced', label: t('settings.motion.reduced') },
  ]
  const languageOptions: Array<{ value: Lang; label: string }> = [
    { value: 'zh', label: '中文' },
    { value: 'en', label: 'English' },
  ]
  const modeOptions: Array<{ value: PlaybackMode; label: string }> = [
    { value: 'auto', label: t('preferences.playback.mode.auto') },
    { value: 'compatible', label: t('preferences.playback.mode.compatible') },
  ]

  return (
    <div className={styles.page}>
      <PageHeader
        kicker={t('preferences.kicker')}
        title={t('preferences.title')}
        note={t('preferences.note')}
      />

      <section className={styles.section} aria-labelledby="preferences-playback">
        <h2 id="preferences-playback" className={styles.sectionTitle}>
          {t('preferences.playback')}
        </h2>
        <div className={styles.card}>
          <div className={styles.choiceBlock}>
            <div className={styles.choiceHead}>
              <span className={styles.rowIcon} aria-hidden="true">
                <Icon name="film" size={17} />
              </span>
              <div className={styles.rowText}>
                <p className={styles.rowLabel}>{t('preferences.playback.mode')}</p>
                <p className={styles.rowBody}>{t('preferences.playback.mode.body')}</p>
              </div>
            </div>
            <Segmented
              label={t('preferences.playback.mode')}
              value={prefs.playbackMode}
              options={modeOptions}
              onChange={value => patch({ playbackMode: value })}
              block
            />
            <p className={styles.hint}>{t('preferences.playback.mode.hint')}</p>
          </div>

          <div className={styles.divider} />
          <SwitchRow
            icon="refresh"
            label={t('preferences.playback.fallback')}
            body={t('preferences.playback.fallback.body')}
            checked={prefs.autoFallback}
            onChange={value => patch({ autoFallback: value })}
          />
          <div className={styles.divider} />
          <SwitchRow
            icon="chevron-right"
            label={t('preferences.playback.autoNext')}
            body={t('preferences.playback.autoNext.body')}
            checked={prefs.autoNext}
            onChange={value => patch({ autoNext: value })}
          />
          <div className={styles.divider} />
          <SwitchRow
            icon="mute"
            label={t('preferences.playback.muted')}
            body={t('preferences.playback.muted.body')}
            checked={prefs.watchMuted}
            onChange={value => patch({ watchMuted: value })}
          />
          <div className={styles.divider} />
          <SwitchRow
            icon="sun"
            label={t('preferences.playback.keepAwake')}
            body={t('preferences.playback.keepAwake.body')}
            checked={prefs.keepAwake}
            onChange={value => patch({ keepAwake: value })}
          />
        </div>
      </section>

      <section className={styles.section} aria-labelledby="preferences-appearance">
        <h2 id="preferences-appearance" className={styles.sectionTitle}>
          {t('preferences.appearance')}
        </h2>
        <div className={styles.card}>
          <div className={styles.row}>
            <span className={styles.rowIcon} aria-hidden="true">
              <Icon name="moon" size={17} />
            </span>
            <div className={styles.rowText}>
              <p className={styles.rowLabel}>{t('settings.theme')}</p>
              <p className={styles.rowBody}>
                {t(settings.theme === 'dark' ? 'settings.theme.dark' : 'settings.theme.light')}
              </p>
            </div>
            <Segmented
              label={t('settings.theme')}
              value={settings.theme}
              options={themeOptions}
              onChange={theme => update({ theme })}
            />
          </div>
          <div className={styles.divider} />
          <div className={styles.row}>
            <span className={styles.rowIcon} aria-hidden="true">
              <Icon name="sun" size={17} />
            </span>
            <div className={styles.rowText}>
              <p className={styles.rowLabel}>{t('settings.accent')}</p>
              <p className={styles.rowBody}>
                {t(ACCENTS.find(accent => accent.value === settings.accent)?.label ?? 'settings.accent.tungsten')}
              </p>
            </div>
            <div className={styles.swatches} role="group" aria-label={t('settings.accent')}>
              {ACCENTS.map(accent => (
                <button
                  key={accent.value}
                  type="button"
                  className={styles.swatch}
                  data-accent={accent.value}
                  aria-pressed={settings.accent === accent.value}
                  aria-label={t(accent.label)}
                  title={t(accent.label)}
                  onClick={() => update({ accent: accent.value })}
                >
                  {settings.accent === accent.value ? <Icon name="check" size={13} /> : null}
                </button>
              ))}
            </div>
          </div>
          <div className={styles.divider} />
          <div className={styles.row}>
            <span className={styles.rowIcon} aria-hidden="true">
              <Icon name="list" size={17} />
            </span>
            <div className={styles.rowText}>
              <p className={styles.rowLabel}>{t('settings.density')}</p>
            </div>
            <Segmented
              label={t('settings.density')}
              value={settings.density}
              options={densityOptions}
              onChange={density => update({ density })}
            />
          </div>
          <div className={styles.divider} />
          <div className={styles.row}>
            <span className={styles.rowIcon} aria-hidden="true">
              <Icon name="activity" size={17} />
            </span>
            <div className={styles.rowText}>
              <p className={styles.rowLabel}>{t('settings.motion')}</p>
            </div>
            <Segmented
              label={t('settings.motion')}
              value={settings.motion}
              options={motionOptions}
              onChange={motion => update({ motion })}
            />
          </div>
          <div className={styles.divider} />
          <div className={styles.row}>
            <span className={styles.rowIcon} aria-hidden="true">
              <Icon name="globe" size={17} />
            </span>
            <div className={styles.rowText}>
              <p className={styles.rowLabel}>{t('settings.language')}</p>
            </div>
            <Segmented
              label={t('settings.language')}
              value={settings.lang}
              options={languageOptions}
              onChange={lang => update({ lang })}
            />
          </div>
          <div className={styles.cardFoot}>
            <Button variant="ghost" icon="refresh" onClick={reset}>
              {t('settings.reset')}
            </Button>
          </div>
        </div>
        <p className={styles.hint}>{t('preferences.appearance.note')}</p>
      </section>

      <section className={styles.section} aria-labelledby="preferences-account">
        <h2 id="preferences-account" className={styles.sectionTitle}>
          {t('preferences.account')}
        </h2>
        <div className={styles.card}>
          <div className={styles.accountRow}>
            <span className={styles.avatar} aria-hidden="true">
              {user.username.slice(0, 1)}
            </span>
            <div className={styles.rowText}>
              <p className={styles.rowLabel}>{user.username}</p>
              <p className={styles.rowBody}>
                {t(user.role === 'admin' ? 'auth.role.admin' : 'auth.role.user')}
              </p>
            </div>
          </div>
          {admin ? (
            <button
              type="button"
              className={styles.linkRow}
              onClick={() => navigate('/admin/settings')}
            >
              <Icon name="console" size={17} />
              <span>{t('preferences.account.console')}</span>
              <Icon name="chevron-right" size={16} className={styles.chevron} />
            </button>
          ) : null}
          <div className={styles.cardFoot}>
            <Button variant="secondary" icon="signout" block onClick={() => void signOut()}>
              {t('nav.signOut')}
            </Button>
          </div>
        </div>
      </section>

      <section className={styles.section} aria-labelledby="preferences-about">
        <h2 id="preferences-about" className={styles.sectionTitle}>
          {t('preferences.about')}
        </h2>
        <div className={styles.card}>
          <div className={styles.fact}>
            <span className={styles.factLabel}>{t('preferences.about.server')}</span>
            <span className={styles.factValue}>{window.location.origin}</span>
          </div>
          <div className={styles.fact}>
            <span className={styles.factLabel}>{t('preferences.about.local')}</span>
            <span className={styles.factValue}>{t('preferences.about.localValue')}</span>
          </div>
        </div>
      </section>

      <footer className={styles.footer}>
        <p>{t('preferences.footer')}</p>
      </footer>
    </div>
  )
}
