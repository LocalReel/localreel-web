import { useEffect, useState, type ReactNode } from 'react'
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  ArchiveRestore,
  ChevronLeft,
  CircleHelp,
  Film,
  FolderCog,
  HardDrive,
  History,
  Keyboard,
  Layers,
  ListChecks,
  MonitorSmartphone,
  Network,
  Paintbrush,
  PanelsTopLeft,
  Power,
  Puzzle,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  UserCircle,
  Users,
  X,
  ScanLine,
  type LucideIcon,
} from 'lucide-react'
import type { RouteMatch } from '../app/match'
import { Link, navigate, useLocation } from '../app/router'
import { useAuth } from '../features/auth/context'
import { AccountsPage } from '../features/admin/AccountsPage'
import { AuditPage } from '../features/admin/AuditPage'
import { BackupPage } from '../features/admin/BackupPage'
import { CachePage } from '../features/admin/CachePage'
import { DevicesPage } from '../features/admin/DevicesPage'
import { JobsPage } from '../features/admin/JobsPage'
import { OverviewPage } from '../features/admin/OverviewPage'
import { ScansPage } from '../features/admin/ScansPage'
import { SettingsPage } from '../features/admin/SettingsPage'
import { SourcesPage } from '../features/admin/SourcesPage'
import { pickLocalFile } from '../features/direct/DirectPlaybackHost'
import { orderedSettingsSections, pageAllowsSection, useExperienceComposition } from '../features/experience/composition'
import { ScanActivityBanner } from '../features/jobs/ScanActivityBanner'
import { PluginDetailPage } from '../features/plugins/PluginDetailPage'
import { PluginsPage } from '../features/plugins/PluginsPage'
import { DesktopUpdateSection } from '../features/preferences/DesktopUpdateSection'
import { useT } from '../i18n'
import { desktop, useCopy } from './desktop'
import { About, Account, Appearance, Playback, Shortcuts } from './Preferences'
import './controls.css'

type Destination = {
  group: string
  to: string
  title: string
  icon: LucideIcon
  tags: string
  content: ReactNode
  parent?: string
}

// Secondary views stay addressable and searchable without occupying another rail row.
function useDestinations() {
  const { user } = useAuth()
  const admin = user.role === 'admin'
  const composition = useExperienceComposition()
  const hasExtensions = composition?.extensions != null
  const settings = (section: string) => pageAllowsSection(composition, 'settings', section)
  const plugins = (section: string) => pageAllowsSection(composition, 'plugins', section)
  const personalOrder = orderedSettingsSections(composition, !!desktop)
  const settingsRoot = personalOrder[0] ?? null
  const personalTo = (panel: string) => panel === settingsRoot ? '/settings' : `/settings?panel=${panel}`
  const c = useCopy()
  const items: Destination[] = []
  function group(group: string) {
    return (to: string, title: string, icon: LucideIcon, tags: string, content: ReactNode, parent?: string) =>
      items.push({ group, to, title, icon, tags, content, parent })
  }

  const personal = group(c('使用偏好', 'Preferences'))
  if (settings('playback')) {
    personal(personalTo('playback'), c('播放设置', 'Playback'), Film,
      '声音 静音 连播 解码 速度 倍速 防休眠 转码 volume sound mute next speed hls awake', <Playback />)
  }
  if (settings('appearance')) {
    personal(personalTo('appearance'), c('外观与语言', 'Appearance & language'), Paintbrush,
      '界面 主题 深色 浅色 颜色 强调色 动效 密度 中文 英文 亮色 暗色 theme light dark motion color density english', <Appearance />)
  }
  if (desktop && settings('shortcuts')) {
    personal(personalTo('shortcuts'), c('快捷键', 'Keyboard shortcuts'), Keyboard,
      '键盘 操作 热键 keys hotkeys', <Shortcuts />)
  }
  if (settings('account')) {
    personal(personalTo('account'), c('我的账户', 'My account'), UserCircle,
      '身份 退出 logout profile', <Account />)
  }

  if (admin) {
    const library = group(c('媒体库', 'Library'))
    library('/admin/sources', c('媒体来源', 'Media sources'), FolderCog,
      '文件夹 目录 添加 路径 源 folder add path hls', <SourcesPage />)
    library('/admin/scans', c('扫描记录', 'Scan history'), ScanLine,
      '索引 扫描计划 问题 错误 失败 schedule indexing issues', <ScansPage />)
    library('/admin/jobs', c('后台任务', 'Background jobs'), ListChecks,
      '任务队列 转码 进度 失败 重试 queue progress failed', <JobsPage />)
    library('/admin/cache', c('存储与缓存', 'Storage & cache'), HardDrive,
      '本机存储 缓存管理 目录 路径 缩略图 转码 清理 空间 thumbnails transcodes cleanup data disk',
      <CachePage />)

    const access = group(c('服务与安全', 'Server & security'))
    access('/admin/settings', c('网络与访问', 'Network & access'), Network,
      '服务与访问 局域网 地址 端口 远程 登录 网络 lan port sign-in remote',
      <SettingsPage parts={['server', 'access']} />)
    access('/admin/accounts', c('用户与设备', 'Users & devices'), Users,
      '用户管理 账号 账户 密码 管理员 权限 accounts password roles', <AccountsPage />)
    access('/admin/settings?panel=devices', c('已连接设备', 'Connected devices'), MonitorSmartphone,
      '会话 撤销 session revoke', <DevicesPage />, '/admin/accounts')
    access('/admin/backup', c('备份与恢复', 'Backup & restore'), ArchiveRestore,
      '导出 导入 数据库 export import database', <BackupPage />)

    // The extension center is itself removable. After removing it, settings
    // must not offer links that the host will only answer with its recovery
    // screen. Recovery stays reachable from the host's explicit entry points.
    if (hasExtensions) {
      const extensions = group(c('扩展', 'Extensions'))
      if (plugins('installed')) {
        extensions('/plugins', c('扩展管理', 'Manage extensions'), Puzzle,
          '已安装扩展 插件 运行 沙箱 权限 安装 启用 plugins sandbox install', <PluginsPage view="installed" />)
      }
      if (plugins('trust')) {
        extensions('/plugins?panel=trust', c('签名与验证', 'Trust & verification'), ShieldCheck,
          '插件 签名 信任 包 审计 signature audit package', <PluginsPage view="trust" />, '/plugins')
      }
      if (plugins('experiences')) {
        extensions('/plugins?panel=experiences', c('体验包', 'Experiences'), PanelsTopLeft,
          '发布 上传 界面 upload publish', <PluginsPage view="experiences" />, '/plugins')
      }
      if (plugins('collections')) {
        extensions('/plugins?panel=collections', c('推荐合集', 'Collections'), Layers,
          '分类 片单 审核 shelves categories', <PluginsPage view="collections" />)
      }
    }
  }

  const system = group(c('系统', 'System'))
  if (admin) {
    system('/admin/overview', c('运行状态', 'Status'), Activity,
      '运行概览 监控 健康 数据库 状态 转码 ffmpeg health dashboard overview', <OverviewPage view="overview" />)
    system('/admin/settings?panel=system', c('高级设置', 'Advanced'), SlidersHorizontal,
      '服务信息 元数据 匹配 开机自启 启动 后台运行 托盘 隐藏图标 metadata match autostart tray background',
      <><SettingsPage parts={['autostart']} /><OverviewPage view="system" /></>)
    system('/admin/audit', c('操作日志', 'Audit log'), History,
      '记录 审计 活动 history events', <AuditPage />, '/admin/settings?panel=system')
    system('/admin/settings?panel=danger', c('关闭服务', 'Shut down server'), Power,
      '停止 危险 stop shutdown', <SettingsPage parts={['danger']} />, '/admin/settings?panel=system')
  }
  if (settings('about')) {
    const canUpdate = desktop ? !!desktop.update?.status : admin
    system(settingsRoot === 'about' ? '/settings' : '/settings?panel=about', canUpdate ? c('关于与更新', 'About & updates') : c('关于 LocalReel', 'About LocalReel'),
      CircleHelp, '软件更新 桌面更新 离线 升级 版本 检查 下载 地址 version offline download server',
      <><About />{desktop ? (canUpdate && <DesktopUpdateSection />) : (admin && <OverviewPage view="update" />)}</>)
  }
  return { items, settingsRootPanel: settingsRoot }
}

function FindSetting({ items }: { items: Destination[] }) {
  const c = useCopy(),
    t = useT()
  const [query, setQuery] = useState('')
  const matches = items.filter((item) =>
    `${item.title} ${item.group} ${item.tags}`
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  )
  const label = c('搜索设置与功能', 'Search settings and tools')
  return (
    <form
      className="lr-search lr-finder"
      role="search"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setQuery('')
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          setQuery('')
          document.getElementById('global-search')?.focus()
        }
      }}
      onSubmit={(event) => {
        event.preventDefault()
        if (query.trim() && matches.length) {
          navigate(matches[0].to)
          setQuery('')
        }
      }}
    >
      <Search size={16} />
      <input
        id="global-search"
        type="search"
        aria-label={label}
        placeholder={label}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {query ? (
        <button type="button" aria-label={c('清空', 'Clear')} onClick={() => setQuery('')}>
          <X size={15} />
        </button>
      ) : (
        <kbd>Ctrl K</kbd>
      )}
      {query.trim() && (
        <div className="lr-results">
          {matches.length === 0 ? (
            <p role="status">{t('settings.searchEmpty')}</p>
          ) : (
            matches.map(({ icon: Icon, title, group, to }) => (
              <Link key={to} to={to} onClick={() => setQuery('')}>
                <Icon size={16} />
                {title}
                <small>{group}</small>
              </Link>
            ))
          )}
        </div>
      )}
    </form>
  )
}

export function ControlCenter({ match, back }: { match: RouteMatch; back: string }) {
  const c = useCopy(),
    t = useT(),
    url = useLocation()
  const { items, settingsRootPanel } = useDestinations()
  const backLabel = back.startsWith('/library') ? c('返回片库', 'Back to library') : c('返回', 'Back')
  const pages = items.filter(item => !item.parent)
  const panel = new URLSearchParams(location.search).get('panel')
  const path = match.path.replace(/\/$/, '')
  const detail = match.name === 'plugin'
  const target = detail ? '/plugins' : path + (panel ? '?panel=' + panel : '')
  const aliases: Record<string, string> = {
    '/settings?panel=update': '/settings?panel=about',
    '/settings?panel=storage': '/admin/cache',
    '/admin': '/admin/overview',
    ...(settingsRootPanel ? { [`/settings?panel=${settingsRootPanel}`]: '/settings' } : {}),
  }
  const current = items.find(item => item.to === (aliases[target] ?? target))
  // A deep link to a panel the selected package does not declare must not
  // silently render the base panel (or the admin-only notice for an admin).
  const unavailable = path === '/settings' || path === '/plugins'
  const active = current?.parent ?? current?.to
  const related = items.filter(item => active && item.parent === active)
  const root = pages.find(item => item.to === active)
  const firstLabel = active === '/plugins' ? c('已安装', 'Installed') :
    active === '/admin/accounts' ? c('用户管理', 'Users') : c('常规', 'General')
  useEffect(() => {
    function search(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.defaultPrevented ||
          document.querySelector('[aria-modal="true"], [role="menu"], dialog[open]')) return
      if (desktop && event.key.toLowerCase() === 'o') {
        event.preventDefault()
        pickLocalFile()
      } else if (event.key.toLowerCase() === 'k') {
        event.preventDefault()
        const input = document.querySelector<HTMLInputElement>('#global-search')
        input?.focus()
        input?.select()
      }
    }
    window.addEventListener('keydown', search)
    return () => window.removeEventListener('keydown', search)
  }, [])
  useEffect(() => {
    document.querySelector('.lr-center .lr-links [aria-current]')?.scrollIntoView({ block: 'nearest' })
  }, [url])
  useEffect(() => {
    if (path === '/settings' && panel && settingsRootPanel && panel === settingsRootPanel) {
      navigate('/settings', { replace: true })
    }
  }, [path, panel, settingsRootPanel])
  return (
    <div className="lr-desk lr-center" data-area={active?.startsWith('/settings') ? 'settings' : 'admin'}>
      <a href="#main" className="skip-link">
        {t('nav.skip')}
      </a>
      <aside className="lr-sidebar">
        <div className="lr-brand">
          <Link to={back} className="lr-return">
            <ChevronLeft size={17} />
            {backLabel}
          </Link>
        </div>
        <nav className="lr-links" aria-label={t('nav.section')}>
          {pages.map(({ group, to, title, icon: Icon }, index) => (
            <div key={to}>
              {pages[index - 1]?.group !== group && <p className="lr-group">{group}</p>}
              <Link className="lr-nav" to={to} aria-current={active === to ? 'page' : undefined}>
                <Icon size={17} />
                <span>{title}</span>
              </Link>
            </div>
          ))}
        </nav>
      </aside>
      <div className="lr-page">
        <header className="lr-toolbar">
          <button className="lr-icon" aria-label={t('common.back')} onClick={() => history.back()}>
            <ArrowLeft size={17} />
          </button>
          <button className="lr-icon" aria-label={c('前进', 'Forward')} onClick={() => history.forward()}>
            <ArrowRight size={17} />
          </button>
          <strong className="lr-center-title">{t('nav.settings')}</strong>
          <Link to={back} className="lr-mobile-back" aria-label={backLabel}>
            <ChevronLeft size={20} />
          </Link>
          <select className="lr-mobile-pages" aria-label={t('nav.settings')} value={active ?? ''}
            onChange={event => navigate(event.target.value)}>
            {!active && <option value="" disabled>{t('nav.settings')}</option>}
            {[...new Set(pages.map(item => item.group))].map(group =>
              <optgroup key={group} label={group}>
                {pages.filter(item => item.group === group).map(item =>
                  <option key={item.to} value={item.to}>{item.title}</option>)}
              </optgroup>)}
          </select>
          <FindSetting items={items} key={url} />
        </header>
        <main id="main" tabIndex={-1} className="lr-content">
          {match.name !== 'admin.jobs' && <ScanActivityBanner />}
          {current ? (
            <div className="lr-controls" key={current.to} data-page={current.to}>
              <h1>{detail ? c('扩展详情', 'Extension details') : root?.title}</h1>
              {!detail && root && related.length > 0 && (
                <nav className="lr-subpages" aria-label={root.title}>
                  {[root, ...related].map(item => (
                    <Link key={item.to} to={item.to} aria-current={current === item ? 'page' : undefined}>
                      {item === root ? firstLabel : item.title}
                    </Link>
                  ))}
                </nav>
              )}
              {detail ? (
                <PluginDetailPage key={match.params.id} pluginId={match.params.id} />
              ) : (
                current.content
              )}
            </div>
          ) : unavailable ? (
            <div className="lr-controls" data-page="unavailable">
              <h1>{c('此界面未提供该面板', 'This interface does not provide this panel')}</h1>
              <p>{c('当前选择的主体验或扩展中心没有声明这个面板。请返回可用页面，或在“本机界面与恢复”中显式切换或安装。',
                'The selected main interface or extension center does not declare this panel. Return to an available page, or use Interface and recovery to switch or install explicitly.')}</p>
            </div>
          ) : (
            <div className="lr-controls">
              <h1>{t('admin.adminOnly')}</h1>
              <p>{t('admin.viewerNotice')}</p>
            </div>
          )}
        </main>
      </div>
    </div>
  )
}
