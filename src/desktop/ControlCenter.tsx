import { useEffect, useState, type ReactNode } from 'react'
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  ArchiveRestore,
  Boxes,
  ChevronLeft,
  CircleHelp,
  Database,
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
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  UserCircle,
  Users,
  X,
  ArrowDownToLine,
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
import { ScanActivityBanner } from '../features/jobs/ScanActivityBanner'
import { PluginDetailPage } from '../features/plugins/PluginDetailPage'
import { PluginsPage } from '../features/plugins/PluginsPage'
import { DesktopStorageSection } from '../features/preferences/DesktopStorageSection'
import { DesktopUpdateSection } from '../features/preferences/DesktopUpdateSection'
import { useT } from '../i18n'
import { desktop, useCopy } from './desktop'
import { About, Account, Appearance, Playback, Shortcuts } from './Preferences'
import './controls.css'

type Area = 'settings' | 'admin' | 'plugins'
type Destination = {
  area: Area
  group: string
  to: string
  title: string
  icon: LucideIcon
  tags: string
  content: ReactNode
}

function useDestinations() {
  const { user, requireSignIn } = useAuth()
  const admin = user.role === 'admin'
  const c = useCopy()
  const items: Destination[] = []
  function group(area: Area, group: string) {
    return (to: string, title: string, icon: LucideIcon, tags: string, content: ReactNode) =>
      items.push({ area, group, to, title, icon, tags, content })
  }
  const personal = group('settings', c('使用偏好', 'Preferences'))
  personal(
    '/settings',
    c('播放', 'Playback'),
    Film,
    '声音 静音 连播 解码 速度 倍速 防休眠 转码 volume sound mute next speed hls awake',
    <Playback />,
  )
  personal(
    '/settings?panel=appearance',
    c('外观与语言', 'Appearance & language'),
    Paintbrush,
    '界面 主题 深色 浅色 颜色 强调色 动效 密度 中文 英文 亮色 暗色 theme light dark motion color density english',
    <Appearance />,
  )
  personal(
    '/settings?panel=shortcuts',
    c('快捷键', 'Keyboard shortcuts'),
    Keyboard,
    '键盘 操作 热键 keys hotkeys',
    <Shortcuts />,
  )
  const device = group('settings', c('此设备', 'This device'))
  if (desktop?.appPaths && (admin || !requireSignIn))
    device(
      '/settings?panel=storage',
      c('本机存储', 'Local storage'),
      HardDrive,
      '目录 路径 缓存 空间 清理 data cache path disk',
      <DesktopStorageSection />,
    )
  if (desktop?.update?.status)
    device(
      '/settings?panel=update',
      c('软件更新', 'Software updates'),
      ArrowDownToLine,
      '离线 升级 版本 检查 下载 version offline download',
      <DesktopUpdateSection />,
    )
  device(
    '/settings?panel=account',
    c('账户与登录', 'Account & sign-in'),
    UserCircle,
    '用户 身份 退出 登录 logout user',
    <Account />,
  )
  device(
    '/settings?panel=about',
    c('关于 LocalReel', 'About LocalReel'),
    CircleHelp,
    '版本 地址 version server',
    <About />,
  )
  if (!admin) return items
  const library = group('admin', c('媒体库', 'Library'))
  library(
    '/admin/overview',
    c('运行概览', 'Overview'),
    Activity,
    '监控 健康 数据库 状态 转码 ffmpeg status health dashboard',
    <OverviewPage view="overview" />,
  )
  library(
    '/admin/sources',
    c('媒体来源', 'Media sources'),
    FolderCog,
    '文件夹 目录 添加 路径 源 folder add path hls',
    <SourcesPage />,
  )
  library(
    '/admin/jobs',
    c('任务队列', 'Job queue'),
    ListChecks,
    '后台 进度 失败 重试 jobs progress failed',
    <JobsPage />,
  )
  library(
    '/admin/scans',
    c('扫描计划', 'Library scans'),
    ScanLine,
    '索引 定时 周期 schedule indexing',
    <ScansPage />,
  )
  library(
    '/admin/cache',
    c('缓存管理', 'Cache management'),
    Database,
    '缩略图 转码 清理 空间 thumbnails transcodes cleanup',
    <CachePage />,
  )
  const access = group('admin', c('连接与权限', 'Access'))
  access(
    '/admin/settings',
    c('服务与访问', 'Server & access'),
    Network,
    '局域网 地址 端口 开机自启 启动 远程 登录 网络 lan port autostart sign-in remote',
    <SettingsPage parts={['server', 'access', 'autostart']} />,
  )
  access(
    '/admin/settings?panel=devices',
    c('已连接设备', 'Connected devices'),
    MonitorSmartphone,
    '会话 撤销 session revoke',
    <DevicesPage />,
  )
  access(
    '/admin/accounts',
    c('用户管理', 'Users'),
    Users,
    '账号 账户 密码 管理员 权限 accounts password roles',
    <AccountsPage />,
  )
  const ops = group('admin', c('系统维护', 'Maintenance'))
  ops(
    '/admin/backup',
    c('备份与恢复', 'Backup & restore'),
    ArchiveRestore,
    '导出 导入 数据库 export import database',
    <BackupPage />,
  )
  ops('/admin/audit', c('操作日志', 'Audit log'), History, '记录 审计 活动 history events', <AuditPage />)
  ops(
    '/admin/settings?panel=system',
    c('服务信息', 'Server information'),
    Boxes,
    '元数据 匹配 更新 版本 路径 软件 metadata match update version paths',
    <>
      <OverviewPage view="system" />
      <SettingsPage parts={['about']} />
    </>,
  )
  ops(
    '/admin/settings?panel=danger',
    c('关闭服务', 'Shut down server'),
    Power,
    '停止 危险 stop shutdown',
    <SettingsPage parts={['danger']} />,
  )
  const extensions = group('plugins', c('扩展中心', 'Extensions'))
  extensions(
    '/plugins',
    c('已安装扩展', 'Installed extensions'),
    Puzzle,
    '插件 运行 沙箱 权限 安装 启用 plugins sandbox install',
    <PluginsPage view="installed" />,
  )
  extensions(
    '/plugins?panel=trust',
    c('签名与验证', 'Trust & verification'),
    ShieldCheck,
    '插件 签名 信任 包 审计 signature audit package',
    <PluginsPage view="trust" />,
  )
  extensions(
    '/plugins?panel=collections',
    c('推荐合集', 'Collections'),
    Layers,
    '分类 片单 审核 shelves categories',
    <PluginsPage view="collections" />,
  )
  extensions(
    '/plugins?panel=experiences',
    c('体验包', 'Experiences'),
    PanelsTopLeft,
    '发布 上传 界面 upload publish',
    <PluginsPage view="experiences" />,
  )
  return items
}

function FindSetting({ items }: { items: Destination[] }) {
  const c = useCopy(),
    t = useT()
  const [query, setQuery] = useState('')
  const matches = items.filter((item) =>
    `${item.title} ${item.group} ${item.tags} ${item.to}`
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
  const items = useDestinations()
  const area: Area =
    match.name === 'settings' ? 'settings' : match.name.startsWith('admin.') ? 'admin' : 'plugins'
  const pages = items.filter((item) => item.area === area)
  const panel = new URLSearchParams(location.search).get('panel')
  const path = match.path.replace(/\/$/, '')
  const current =
    pages.find((item) => item.to === `${path}?panel=${panel}`) ??
    pages.find((item) => item.to === path) ??
    pages[0]
  const sections = [
    ['settings', t('nav.settings'), Settings2],
    ['admin', c('管理', 'Manage'), SlidersHorizontal],
    ['plugins', c('扩展', 'Extensions'), Puzzle],
  ] as const
  const detail = match.name === 'plugin'
  useEffect(() => {
    document.querySelector('.lr-center .lr-links [aria-current]')?.scrollIntoView({ block: 'nearest' })
  }, [url])
  return (
    <div className="lr-desk lr-center" data-area={area}>
      <a href="#main" className="skip-link">
        {t('nav.skip')}
      </a>
      <aside className="lr-sidebar">
        <div className="lr-brand">
          <Link to={back} className="lr-return">
            <ChevronLeft size={17} />
            {c('返回片库', 'Back to library')}
          </Link>
        </div>
        <nav className="lr-links" aria-label={t('nav.section')}>
          {pages.map(({ group, to, title, icon: Icon }, index) => (
            <div key={to}>
              {pages[index - 1]?.group !== group && <p className="lr-group">{group}</p>}
              <Link className="lr-nav" to={to} aria-current={current.to === to ? 'page' : undefined}>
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
          <nav className="lr-areas" aria-label={t('nav.primary')}>
            {sections.map(([key, label, Icon]) => {
              const first = items.find((i) => i.area === key)
              return (
                first && (
                  <Link key={key} to={first.to} aria-current={key === area ? 'page' : undefined}>
                    <Icon size={16} />
                    {label}
                  </Link>
                )
              )
            })}
          </nav>
          <FindSetting items={items} key={url} />
        </header>
        <main id="main" tabIndex={-1} className="lr-content">
          <ScanActivityBanner />
          {current ? (
            <div className="lr-controls" key={current.to} data-page={current.to}>
              <h1>{detail ? c('扩展详情', 'Extension details') : current.title}</h1>
              {detail ? (
                <PluginDetailPage key={match.params.id} pluginId={match.params.id} />
              ) : (
                current.content
              )}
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
