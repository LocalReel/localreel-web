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
import { DesktopUpdateSection } from './DesktopUpdateSection'
import { DesktopStorageSection } from './DesktopStorageSection'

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
      // The frame is shared; the two variants differ in `display` as well, so
      // each states its own rather than relying on which utility Tailwind emits
      // last (`inline-grid` and `grid` set the same property at equal weight).
      className={`ml-auto shrink-0 grid-flow-col gap-0.5 rounded-[var(--radius-sm)] border border-[color:var(--line)] bg-[color:var(--bg)] p-[3px] ${
        block ? 'grid w-full auto-cols-fr' : 'inline-grid'
      }`}
      role="group"
      aria-label={label}
    >
      {options.map(option => (
        <button
          key={option.value}
          type="button"
          // These carried their styling through a `.segmented button` descendant
          // selector. Utilities cannot reach into a child, so the button states
          // them itself — including the pressed look, which `aria-pressed:`
          // expresses directly instead of via a class-name modifier.
          className="min-h-[1.875rem] rounded-[var(--radius-xs)] px-3 text-sm leading-[var(--leading-normal)] font-medium whitespace-nowrap text-[color:var(--fg-muted)] transition-[background-color,color] duration-[var(--dur-fast)] ease-[var(--ease)] hover:text-[color:var(--fg)] aria-pressed:bg-[color:var(--accent-soft)] aria-pressed:text-[color:var(--accent)] max-[26rem]:px-2"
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
    <div className="flex flex-wrap items-center gap-3 p-4 max-[26rem]:gap-2 max-[26rem]:p-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[color:var(--accent-soft)] text-[color:var(--accent)]" aria-hidden="true">
        <Icon name={icon} size={17} />
      </span>
      <div className="min-w-0 flex-1 basis-24">
        <p className="text-base leading-[var(--leading-snug)] font-semibold">{label}</p>
        <p className="mt-0.5 text-xs leading-[var(--leading-normal)] text-[color:var(--fg-muted)]">{body}</p>
      </div>
      <Toggle checked={checked} onChange={onChange} label={label} />
    </div>
  )
}

export function PreferencesPage() {
  const t = useT()
  const { settings, update, reset } = useSettings()
  const { user, signOut, requireSignIn } = useAuth()
  const [prefs, setPrefs] = useState<PlayerPreferences>(() => loadPlayerPreferences())
  const admin = user.role === 'admin'
  const displayName = requireSignIn ? user.username : t('auth.localComputer')
  const displayRole = requireSignIn
    ? t(user.role === 'admin' ? 'auth.role.admin' : 'auth.role.user')
    : t('auth.localOnly')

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
    <div className="mx-auto w-full max-w-[44rem]">
      <PageHeader
        kicker={t('preferences.kicker')}
        title={t('preferences.title')}
        note={t('preferences.note')}
      />

      <section className="mt-6" aria-labelledby="preferences-playback">
        <h2 id="preferences-playback" className="m-0 mb-2 ml-1 text-xs leading-[var(--leading-tight)] font-medium tracking-[var(--tracking-kicker)] text-[color:var(--accent)] uppercase">
          {t('preferences.playback')}
        </h2>
        <div className="overflow-hidden rounded-[var(--radius-md)] border border-[color:var(--line)] bg-[color:var(--bg-raised)]">
          <div className="grid gap-3 p-4">
            <div className="flex items-start gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[color:var(--accent-soft)] text-[color:var(--accent)]" aria-hidden="true">
                <Icon name="film" size={17} />
              </span>
              <div className="min-w-0 flex-1 basis-24">
                <p className="text-base leading-[var(--leading-snug)] font-semibold">{t('preferences.playback.mode')}</p>
                <p className="mt-0.5 text-xs leading-[var(--leading-normal)] text-[color:var(--fg-muted)]">{t('preferences.playback.mode.body')}</p>
              </div>
            </div>
            <Segmented
              label={t('preferences.playback.mode')}
              value={prefs.playbackMode}
              options={modeOptions}
              onChange={value => patch({ playbackMode: value })}
              block
            />
            <p className="mx-1 mt-2 text-xs leading-[var(--leading-normal)] text-[color:var(--fg-faint)]">{t('preferences.playback.mode.hint')}</p>
          </div>

          <div className="h-[var(--line-hair)] ml-[calc(var(--space-4)+2.25rem+var(--space-3))] bg-[color:var(--line)] max-[26rem]:ml-[calc(var(--space-3)+2.25rem+var(--space-2))]" />
          <SwitchRow
            icon="refresh"
            label={t('preferences.playback.fallback')}
            body={t('preferences.playback.fallback.body')}
            checked={prefs.autoFallback}
            onChange={value => patch({ autoFallback: value })}
          />
          <div className="h-[var(--line-hair)] ml-[calc(var(--space-4)+2.25rem+var(--space-3))] bg-[color:var(--line)] max-[26rem]:ml-[calc(var(--space-3)+2.25rem+var(--space-2))]" />
          <SwitchRow
            icon="chevron-right"
            label={t('preferences.playback.autoNext')}
            body={t('preferences.playback.autoNext.body')}
            checked={prefs.autoNext}
            onChange={value => patch({ autoNext: value })}
          />
          <div className="h-[var(--line-hair)] ml-[calc(var(--space-4)+2.25rem+var(--space-3))] bg-[color:var(--line)] max-[26rem]:ml-[calc(var(--space-3)+2.25rem+var(--space-2))]" />
          <SwitchRow
            icon="mute"
            label={t('preferences.playback.muted')}
            body={t('preferences.playback.muted.body')}
            checked={prefs.watchMuted}
            onChange={value => patch({ watchMuted: value })}
          />
          <div className="h-[var(--line-hair)] ml-[calc(var(--space-4)+2.25rem+var(--space-3))] bg-[color:var(--line)] max-[26rem]:ml-[calc(var(--space-3)+2.25rem+var(--space-2))]" />
          <SwitchRow
            icon="sun"
            label={t('preferences.playback.keepAwake')}
            body={t('preferences.playback.keepAwake.body')}
            checked={prefs.keepAwake}
            onChange={value => patch({ keepAwake: value })}
          />
        </div>
      </section>

      <section className="mt-6" aria-labelledby="preferences-appearance">
        <h2 id="preferences-appearance" className="m-0 mb-2 ml-1 text-xs leading-[var(--leading-tight)] font-medium tracking-[var(--tracking-kicker)] text-[color:var(--accent)] uppercase">
          {t('preferences.appearance')}
        </h2>
        <div className="overflow-hidden rounded-[var(--radius-md)] border border-[color:var(--line)] bg-[color:var(--bg-raised)]">
          <div className="flex flex-wrap items-center gap-3 p-4 max-[26rem]:gap-2 max-[26rem]:p-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[color:var(--accent-soft)] text-[color:var(--accent)]" aria-hidden="true">
              <Icon name="moon" size={17} />
            </span>
            <div className="min-w-0 flex-1 basis-24">
              <p className="text-base leading-[var(--leading-snug)] font-semibold">{t('settings.theme')}</p>
              <p className="mt-0.5 text-xs leading-[var(--leading-normal)] text-[color:var(--fg-muted)]">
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
          <div className="h-[var(--line-hair)] ml-[calc(var(--space-4)+2.25rem+var(--space-3))] bg-[color:var(--line)] max-[26rem]:ml-[calc(var(--space-3)+2.25rem+var(--space-2))]" />
          <div className="flex flex-wrap items-center gap-3 p-4 max-[26rem]:gap-2 max-[26rem]:p-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[color:var(--accent-soft)] text-[color:var(--accent)]" aria-hidden="true">
              <Icon name="sun" size={17} />
            </span>
            <div className="min-w-0 flex-1 basis-24">
              <p className="text-base leading-[var(--leading-snug)] font-semibold">{t('settings.accent')}</p>
              <p className="mt-0.5 text-xs leading-[var(--leading-normal)] text-[color:var(--fg-muted)]">
                {t(ACCENTS.find(accent => accent.value === settings.accent)?.label ?? 'settings.accent.tungsten')}
              </p>
            </div>
            <div className="ml-auto flex shrink-0 gap-2" role="group" aria-label={t('settings.accent')}>
              {ACCENTS.map(accent => (
                <button
                  key={accent.value}
                  type="button"
                  className="grid size-7 place-items-center rounded-full bg-[color:var(--accent)] text-[color:var(--accent-ink)] transition-transform duration-[var(--dur-fast)] ease-[var(--ease)] hover:scale-[1.06] aria-pressed:shadow-[0_0_0_2px_var(--bg-raised),0_0_0_4px_var(--accent)]"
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
          <div className="h-[var(--line-hair)] ml-[calc(var(--space-4)+2.25rem+var(--space-3))] bg-[color:var(--line)] max-[26rem]:ml-[calc(var(--space-3)+2.25rem+var(--space-2))]" />
          <div className="flex flex-wrap items-center gap-3 p-4 max-[26rem]:gap-2 max-[26rem]:p-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[color:var(--accent-soft)] text-[color:var(--accent)]" aria-hidden="true">
              <Icon name="list" size={17} />
            </span>
            <div className="min-w-0 flex-1 basis-24">
              <p className="text-base leading-[var(--leading-snug)] font-semibold">{t('settings.density')}</p>
            </div>
            <Segmented
              label={t('settings.density')}
              value={settings.density}
              options={densityOptions}
              onChange={density => update({ density })}
            />
          </div>
          <div className="h-[var(--line-hair)] ml-[calc(var(--space-4)+2.25rem+var(--space-3))] bg-[color:var(--line)] max-[26rem]:ml-[calc(var(--space-3)+2.25rem+var(--space-2))]" />
          <div className="flex flex-wrap items-center gap-3 p-4 max-[26rem]:gap-2 max-[26rem]:p-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[color:var(--accent-soft)] text-[color:var(--accent)]" aria-hidden="true">
              <Icon name="activity" size={17} />
            </span>
            <div className="min-w-0 flex-1 basis-24">
              <p className="text-base leading-[var(--leading-snug)] font-semibold">{t('settings.motion')}</p>
            </div>
            <Segmented
              label={t('settings.motion')}
              value={settings.motion}
              options={motionOptions}
              onChange={motion => update({ motion })}
            />
          </div>
          <div className="h-[var(--line-hair)] ml-[calc(var(--space-4)+2.25rem+var(--space-3))] bg-[color:var(--line)] max-[26rem]:ml-[calc(var(--space-3)+2.25rem+var(--space-2))]" />
          <div className="flex flex-wrap items-center gap-3 p-4 max-[26rem]:gap-2 max-[26rem]:p-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[color:var(--accent-soft)] text-[color:var(--accent)]" aria-hidden="true">
              <Icon name="globe" size={17} />
            </span>
            <div className="min-w-0 flex-1 basis-24">
              <p className="text-base leading-[var(--leading-snug)] font-semibold">{t('settings.language')}</p>
            </div>
            <Segmented
              label={t('settings.language')}
              value={settings.lang}
              options={languageOptions}
              onChange={lang => update({ lang })}
            />
          </div>
          <div className="flex border-t border-[color:var(--line)] px-4 pt-3 pb-4">
            <Button variant="ghost" icon="refresh" onClick={reset}>
              {t('settings.reset')}
            </Button>
          </div>
        </div>
        <p className="mx-1 mt-2 text-xs leading-[var(--leading-normal)] text-[color:var(--fg-faint)]">{t('preferences.appearance.note')}</p>
      </section>

      <section className="mt-6" aria-labelledby="preferences-account">
        <h2 id="preferences-account" className="m-0 mb-2 ml-1 text-xs leading-[var(--leading-tight)] font-medium tracking-[var(--tracking-kicker)] text-[color:var(--accent)] uppercase">
          {t('preferences.account')}
        </h2>
        <div className="overflow-hidden rounded-[var(--radius-md)] border border-[color:var(--line)] bg-[color:var(--bg-raised)]">
          <div className="flex items-center gap-3 p-4">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[color:var(--accent-soft)] text-md leading-[var(--leading-normal)] text-[color:var(--accent)] font-semibold uppercase" aria-hidden="true">
              {displayName.slice(0, 1)}
            </span>
            <div className="min-w-0 flex-1 basis-24">
              <p className="text-base leading-[var(--leading-snug)] font-semibold">{displayName}</p>
              <p className="mt-0.5 text-xs leading-[var(--leading-normal)] text-[color:var(--fg-muted)]">
                {displayRole}
              </p>
            </div>
          </div>
          {admin ? (
            <button
              type="button"
              className="flex w-full items-center gap-3 border-t border-[color:var(--line)] px-4 py-3 text-left text-base leading-[var(--leading-normal)] text-[color:var(--fg)] hover:bg-[color:var(--bg-hover)]"
              onClick={() => navigate('/admin/settings')}
            >
              <Icon name="console" size={17} />
              <span>{t('preferences.account.console')}</span>
              <Icon name="chevron-right" size={16} className="ml-auto text-[color:var(--fg-faint)]" />
            </button>
          ) : null}
          {requireSignIn ? (
            <div className="flex border-t border-[color:var(--line)] px-4 pt-3 pb-4">
              <Button variant="secondary" icon="signout" block onClick={() => void signOut()}>
                {t('nav.signOut')}
              </Button>
            </div>
          ) : null}
        </div>
      </section>

      <div className="mt-6">
        <DesktopUpdateSection />
      </div>

      <div className="mt-6">
        <DesktopStorageSection />
      </div>

      <section className="mt-6" aria-labelledby="preferences-about">
        <h2 id="preferences-about" className="m-0 mb-2 ml-1 text-xs leading-[var(--leading-tight)] font-medium tracking-[var(--tracking-kicker)] text-[color:var(--accent)] uppercase">
          {t('preferences.about')}
        </h2>
        <div className="overflow-hidden rounded-[var(--radius-md)] border border-[color:var(--line)] bg-[color:var(--bg-raised)]">
          <div className="flex items-baseline justify-between gap-4 border-t border-[color:var(--line)] px-4 py-3 first:border-t-0">
            <span className="text-sm leading-[var(--leading-normal)] text-[color:var(--fg-muted)]">{t('preferences.about.server')}</span>
            <span className="text-right font-[family-name:var(--font-mono)] text-xs leading-[var(--leading-normal)] text-[color:var(--fg)] [overflow-wrap:anywhere]">{window.location.origin}</span>
          </div>
          <div className="flex items-baseline justify-between gap-4 border-t border-[color:var(--line)] px-4 py-3 first:border-t-0">
            <span className="text-sm leading-[var(--leading-normal)] text-[color:var(--fg-muted)]">{t('preferences.about.local')}</span>
            <span className="text-right font-[family-name:var(--font-mono)] text-xs leading-[var(--leading-normal)] text-[color:var(--fg)] [overflow-wrap:anywhere]">{t('preferences.about.localValue')}</span>
          </div>
        </div>
      </section>

      <footer className="mt-8 text-center text-xs leading-[var(--leading-relaxed)] text-[color:var(--fg-faint)]">
        <p>{t('preferences.footer')}</p>
      </footer>
    </div>
  )
}
