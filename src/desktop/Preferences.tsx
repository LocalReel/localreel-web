import { useState, type ReactNode } from 'react'
import {
  Check,
  ChevronRight,
  CirclePlay,
  Monitor,
  RefreshCw,
  UserRound,
  Video,
  type LucideIcon,
} from 'lucide-react'
import { Link } from '../app/router'
import { useSettings } from '../app/settings'
import { fetchHealth } from '../data/client'
import { useQuery } from '../data/hooks'
import { useAuth } from '../features/auth/context'
import {
  loadPlayerPreferences,
  savePlayerPreferences,
  PLAYBACK_RATES,
  type PlayerPreferences,
} from '../features/player/preferences'
import { useT } from '../i18n'
import { Toggle } from '../ui/Toggle'
import { desktop, useCopy } from './desktop'

function Row({ label, body, children }: { label: string; body?: string; children: ReactNode }) {
  return (
    <div className="lr-row">
      <div>
        <strong>{label}</strong>
        {body && <p>{body}</p>}
      </div>
      {children}
    </div>
  )
}
function Options<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: [T, string][]
  value: T
  onChange: (next: T) => void
}) {
  return (
    <Row label={label}>
      <div className="lr-options" role="group" aria-label={label}>
        {options.map(([id, name]) => (
          <button key={id} aria-pressed={value === id} onClick={() => onChange(id)}>
            {name}
          </button>
        ))}
      </div>
    </Row>
  )
}
export function Playback() {
  const c = useCopy(),
    t = useT()
  const [prefs, setPrefs] = useState(loadPlayerPreferences)
  function patch(next: Partial<PlayerPreferences>) {
    savePlayerPreferences(next)
    setPrefs((prev) => ({ ...prev, ...next }))
  }
  const toggle = (
    key: 'autoFallback' | 'autoNext' | 'watchMuted' | 'feedMuted' | 'keepAwake',
    label: string,
    body?: string,
  ) => (
    <Row label={label} body={body}>
      <Toggle label={label} checked={prefs[key]} onChange={(value) => patch({ [key]: value })} />
    </Row>
  )
  const modes = [
    [
      'auto',
      CirclePlay,
      c('优先直接播放，必要时转码。', 'Play directly when possible and convert when needed.'),
    ],
    [
      'compatible',
      Video,
      c('使用 HLS 播放，启动可能较慢。', 'Always prepare an HLS stream. Startup may take longer.'),
    ],
  ] as const
  const speed = c('播放速度', 'Playback speed')
  return (
    <div id="preferences-playback" className="lr-preferences">
      <h2>{t('preferences.playback.mode')}</h2>
      <div className="lr-choices" role="group" aria-label={t('preferences.playback.mode')}>
        {modes.map(([id, Icon, note]) => (
          <button
            key={id}
            aria-pressed={prefs.playbackMode === id}
            onClick={() => patch({ playbackMode: id })}
          >
            <Icon size={23} />
            <span>
              <strong>{t(`preferences.playback.mode.${id}`)}</strong>
              <small>{note}</small>
            </span>
            <i>
              <Check size={13} />
            </i>
          </button>
        ))}
      </div>
      <div className="lr-sheet">
        {toggle(
          'autoFallback',
          t('preferences.playback.fallback'),
          t('preferences.playback.fallback.body'),
        )}
      </div>
      <h2>{c('观看习惯', 'Viewing preferences')}</h2>
      <div className="lr-sheet">
        <Row label={speed}>
          <select
            aria-label={speed}
            value={prefs.watchRate}
            onChange={(e) => patch({ watchRate: Number(e.target.value) })}
          >
            {PLAYBACK_RATES.map((rate) => (
              <option value={rate} key={rate}>
                {rate}×
              </option>
            ))}
          </select>
        </Row>
        {toggle('autoNext', t('preferences.playback.autoNext'), t('preferences.playback.autoNext.body'))}
        {toggle('watchMuted', c('打开视频时静音', 'Mute opened videos'))}
        {toggle('feedMuted', c('发现页静音', 'Mute Discover'))}
        {toggle('keepAwake', t('preferences.playback.keepAwake'), t('preferences.playback.keepAwake.body'))}
      </div>
    </div>
  )
}
export function Appearance() {
  const { settings, update, reset } = useSettings(),
    t = useT(),
    c = useCopy()
  return (
    <div className="lr-preferences" id="preferences-appearance">
      <h2>{t('settings.theme')}</h2>
      <div className="lr-choices lr-themes" role="group" aria-label={t('settings.theme')}>
        {(['dark', 'light'] as const).map((theme) => (
          <button key={theme} aria-pressed={theme === settings.theme} onClick={() => update({ theme })}>
            <span aria-hidden="true" className="lr-sample" data-sample={theme}>
              <span />
              <b />
              <em />
              <em />
              <em />
            </span>
            <strong>{t(`preferences.theme.${theme}`)}</strong>
            <i>
              <Check size={13} />
            </i>
          </button>
        ))}
      </div>
      <div className="lr-sheet">
        <Row label={t('settings.accent')} body={t(`settings.accent.${settings.accent}`)}>
          <div className="lr-swatches" role="group" aria-label={t('settings.accent')}>
            {(['tungsten', 'mint', 'rose', 'steel'] as const).map((accent) => (
              <button
                key={accent}
                title={t(`settings.accent.${accent}`)}
                aria-label={t(`settings.accent.${accent}`)}
                data-swatch={accent}
                aria-pressed={settings.accent === accent}
                onClick={() => update({ accent })}
              >
                {settings.accent === accent && <Check size={15} />}
              </button>
            ))}
          </div>
        </Row>
        <Options
          label={t('settings.density')}
          value={settings.density}
          options={[
            ['comfortable', t('settings.density.comfortable')],
            ['compact', t('settings.density.compact')],
          ]}
          onChange={(density) => update({ density })}
        />
        <Options
          label={t('settings.motion')}
          value={settings.motion}
          options={[
            ['full', t('settings.motion.full')],
            ['reduced', t('settings.motion.reduced')],
          ]}
          onChange={(motion) => update({ motion })}
        />
        <Options
          label={t('settings.language')}
          value={settings.lang}
          options={[
            ['zh', '中文'],
            ['en', 'English'],
          ]}
          onChange={(lang) => update({ lang })}
        />
      </div>
      <footer>
        <span>{c('外观和语言仅保存在本机。', 'Appearance and language are saved on this device.')}</span>
        <button className="lr-btn" onClick={reset}>
          <RefreshCw size={14} />
          {t('settings.reset')}
        </button>
      </footer>
    </div>
  )
}
export function Shortcuts() {
  const t = useT(),
    c = useCopy()
  const groups: [string, string[][]][] = [
    [
      c('窗口', 'Window'),
      [
        ['Ctrl K', c('搜索片库或设置', 'Search library or settings')],
        ['Ctrl O', c('打开视频', 'Open videos')],
        ['Ctrl Shift N', c('新建窗口', 'New window')],
        ['F11', c('切换窗口全屏', 'Toggle window fullscreen')],
      ],
    ],
    [
      c('浏览', 'Library'),
      [
        ['Ctrl ' + c('滚轮', 'Wheel'), t('library.zoom')],
        ['← ↑ ↓ →', c('移动焦点', 'Move between videos')],
        ['Space', c('快速预览', 'Quick look')],
        ['Enter', c('播放选中的视频', 'Play selection')],
      ],
    ],
    [
      c('播放', 'Player'),
      [
        ['Space', c('暂停或继续', 'Pause or resume')],
        ['← →', c('快退或快进 10 秒', 'Seek 10 seconds')],
        ['↑ ↓', c('发现页切换视频', 'Change video in Discover')],
        ['F', c('全屏播放', 'Full-screen video')],
        ['Esc', c('关闭预览或返回浏览', 'Close preview or return')],
      ],
    ],
  ]
  return (
    <div className="lr-preferences lr-keys">
      {groups.map(([title, rows]) => (
        <section key={title}>
          <h2>{title}</h2>
          <div className="lr-sheet">
            {rows.map(([key, label]) => (
              <Row key={key} label={label}>
                <span>
                  {key.split(' ').map((cap) => (
                    <kbd key={cap}>{cap}</kbd>
                  ))}
                </span>
              </Row>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
function Identity({
  icon: Icon,
  name,
  description,
}: {
  icon: LucideIcon
  name: string
  description: string
}) {
  return (
    <div className="lr-identity">
      <Icon size={30} />
      <div>
        <strong>{name}</strong>
        <p>{description}</p>
      </div>
    </div>
  )
}
export function Account() {
  const { user, requireSignIn, signOut } = useAuth(),
    t = useT(),
    c = useCopy()
  const admin = user.role === 'admin'
  return (
    <div className="lr-sheet">
      <Identity
        icon={requireSignIn ? UserRound : Monitor}
        name={requireSignIn ? user.username : t('auth.localComputer')}
        description={requireSignIn ? t(admin ? 'auth.role.admin' : 'auth.role.user') : t('auth.localOnly')}
      />
      {admin && (
        <>
          <Link to="/admin/accounts">
            {c('管理用户', 'Manage users')}
            <ChevronRight size={16} />
          </Link>
          <Link to="/admin/settings">
            {c('登录与访问权限', 'Sign-in and access')}
            <ChevronRight size={16} />
          </Link>
        </>
      )}
      {requireSignIn && <button onClick={() => void signOut()}>{t('nav.signOut')}</button>}
    </div>
  )
}
export function About() {
  const t = useT(),
    c = useCopy(),
    health = useQuery('health', fetchHealth, { staleTime: 15000 })
  return (
    <div className="lr-sheet">
      <Identity icon={CirclePlay} name="LocalReel" description={c('桌面版', 'Desktop')} />
      <Row label={c('服务版本', 'Server version')}>
        <code>{health.data?.version ?? '—'}</code>
      </Row>
      <Row label={t('preferences.about.server')}>
        <code>{location.origin}</code>
      </Row>
      <Row label={t('preferences.about.local')}>
        <span>{t('preferences.about.localValue')}</span>
      </Row>
      {desktop?.update?.status && (
        <Link to="/settings?panel=update">
          {t('desktop.update.title')}
          <ChevronRight size={16} />
        </Link>
      )}
    </div>
  )
}
