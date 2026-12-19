import { lazy, Suspense, useEffect, useState } from 'react'

import catalog from '../../../vendor/experiences/catalog.json'
import { choose, deviceSelection, selected, type Selection, type Slot } from '../../../vendor/experiences/selection'
import { navigate, useLocation, useRoute } from '../../app/router'
import { desktop } from '../../desktop/desktop'
import { useLang } from '../../i18n'
import { Button } from '../../ui/Button'
import { ExperienceContext, initialLanding } from './composition'
import {
  applyWorkspaceSelection,
  exportSelectionWorkspace,
  parseWorkspace,
  planWorkspaceImport,
  serializeWorkspace,
  WORKSPACE_KEY,
  type WorkspacePreview,
} from './workspace'

// Recovery has no dependency on a session, the plugin catalog API or the main UI.
const Product = lazy(() => import('./Product'))
const key = `localreel.interface.${desktop ? 'desktop' : 'web'}`
const startAtHome = window.location.pathname === '/' && !window.location.search

interface DesktopStore {
  read(): Promise<string | null>
  save(expected: string | null, value: string): Promise<boolean>
  onChange(callback: () => void): () => void
  workspaceRead?(): Promise<string | null>
  workspaceSave?(value: string): Promise<boolean>
}

const native = (desktop as { interfaceStore?: DesktopStore } | undefined)?.interfaceStore

async function readWorkspaceSnapshot() {
  if (native?.workspaceRead) return native.workspaceRead()
  return localStorage.getItem(WORKSPACE_KEY)
}

async function writeWorkspaceSnapshot(value: string) {
  if (native?.workspaceSave) await native.workspaceSave(value)
  else localStorage.setItem(WORKSPACE_KEY, value)
}

async function write(expected: string | null, next: string) {
  if (native) return native.save(expected, next)
  if (localStorage.getItem(key) !== expected) return false
  localStorage.setItem(key, next)
  return true
}

async function readDevice() {
  const raw = native ? await native.read() : localStorage.getItem(key)
  if (raw !== null) return raw
  const defaults = JSON.stringify(deviceSelection(null, catalog))
  if (await write(null, defaults)) return defaults
  // Another window won first boot. Respect its saved choices.
  return (native ? await native.read() : localStorage.getItem(key)) ?? ''
}

function subscribe(update: () => void) {
  if (native) return native.onChange(update)
  const listener = (event: StorageEvent) => {
    if (event.key === key || event.key === null) update()
  }
  window.addEventListener('storage', listener)
  return () => window.removeEventListener('storage', listener)
}

export function ExperienceHost() {
  const [raw, setRaw] = useState<string>()
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)
  const [workspaceText, setWorkspaceText] = useState('')
  const [workspaceNotice, setWorkspaceNotice] = useState<string | null>(null)
  const [workspacePreview, setWorkspacePreview] = useState<WorkspacePreview | null>(null)
  const selection = deviceSelection(raw ?? '', catalog)
  const { lang } = useLang()
  const zh = lang === 'zh'
  const route = useRoute()
  const url = useLocation()
  const main = selected(catalog, selection, 'main')
  const center = selected(catalog, selection, 'extensions')
  const manage = new URL(url, window.location.origin).searchParams.get('recover-ui') === '1'
  const needsCenter = route.name === 'plugins' || route.name === 'plugin'
  const module = needsCenter ? center : main
  const landing = initialLanding(route.name, main?.web.start)
  const allowed = route.name.startsWith('admin.') || route.name === 'notfound' ||
    module?.web.routes.includes(route.name) || landing !== null
  const recover = editing || manage || !main || !allowed

  useEffect(() => {
    let revision = 0
    const refresh = () => {
      const current = ++revision
      readDevice().then(value => {
        if (revision === current) { setRaw(value); setFailed(false) }
      }).catch(() => {
        if (revision === current) { setFailed(true); setRaw('') }
      })
    }
    const unsubscribe = subscribe(refresh)
    refresh()
    return () => { revision++; unsubscribe() }
  }, [])

  useEffect(() => {
    let live = true
    void readWorkspaceSnapshot().then(saved => {
      if (live && saved) setWorkspaceText(saved)
    }).catch(() => { /* Storage may be unavailable on a locked-down profile. */ })
    return () => { live = false }
  }, [])

  async function save(next: Selection) {
    if (busy || raw === undefined) return
    setEditing(true)
    setBusy(true)
    try {
      const saved = await write(raw, JSON.stringify(next))
      setRaw(await readDevice())
      setFailed(!saved)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  const [launch, setLaunch] = useState(startAtHome)
  const redirect = launch && !manage && !editing && landing !== null
  useEffect(() => {
    if (raw === undefined) return
    if (redirect && landing) navigate(landing, { replace: true })
    setLaunch(false)
  }, [landing, redirect, raw])

  if (raw === undefined || redirect) return null
  if (!recover) {
    return (
      <ExperienceContext.Provider value={{ routes: main.web.routes, start: main.web.start ?? 'home' }}>
        <Suspense fallback={null}><Product /></Suspense>
        {main.web.start === 'reels' && route.name === 'reels' && (
          <div className="fixed right-4 top-4 z-50">
            <Button variant="secondary" onClick={() => window.location.assign('/?recover-ui=1')}>
              {zh ? '本机界面与恢复' : 'Interface and recovery'}
            </Button>
          </div>
        )}
      </ExperienceContext.Provider>
    )
  }

  const toggle = (slot: Slot, digest: string) => {
    const current = selected(catalog, selection, slot)
    void save(choose(selection, slot, current?.digest === digest ? null : digest))
  }

  const exportLayout = () => {
    const text = serializeWorkspace(exportSelectionWorkspace(selection, catalog))
    setWorkspaceText(text)
    setWorkspacePreview(null)
    setWorkspaceNotice(zh ? '已导出当前布局快照' : 'Current layout snapshot prepared')
    void writeWorkspaceSnapshot(text).catch(() => { /* storage optional */ })
  }

  const previewLayout = () => {
    const parsed = parseWorkspace(workspaceText)
    if (!parsed.ok) {
      setWorkspacePreview(null)
      setWorkspaceNotice(parsed.error)
      return
    }
    const plan = planWorkspaceImport(parsed.value, catalog)
    if (plan.missing.length || plan.digestMismatch.length || plan.mainMissing) {
      setWorkspacePreview(null)
      setWorkspaceNotice(zh
        ? `缺少 ${plan.missing.length}，摘要不符 ${plan.digestMismatch.length}，主体验不可用 ${plan.mainMissing ? '是' : '否'}`
        : `missing ${plan.missing.length}, digest mismatch ${plan.digestMismatch.length}, main missing ${plan.mainMissing ? 'yes' : 'no'}`)
      return
    }
    setWorkspacePreview(plan)
    setWorkspaceNotice(zh
      ? `可应用：${plan.resolved.length} 个包可解析，主体验 ${plan.mainId ?? '无'}`
      : `Ready: ${plan.resolved.length} packages resolve, main ${plan.mainId ?? 'none'}`)
    void writeWorkspaceSnapshot(workspaceText).catch(() => { /* storage optional */ })
  }

  const applyLayout = async () => {
    if (!workspacePreview || !workspaceText) return
    const parsed = parseWorkspace(workspaceText)
    if (!parsed.ok) {
      setWorkspacePreview(null)
      setWorkspaceNotice(parsed.error)
      return
    }
    const applied = applyWorkspaceSelection(parsed.value, workspacePreview, selection, catalog)
    if (!applied.ok) {
      setWorkspaceNotice(applied.error)
      return
    }
    await save(applied.selection)
    const label = selected(catalog, applied.selection, 'main')?.name
    setWorkspaceNotice(zh
      ? `已应用：${label ? label.zh : '无主体验'}`
      : `Applied: ${label ? label.en : 'no main experience'}`)
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-[color:var(--bg)] px-5 py-10 text-[color:var(--fg)]">
      <section className="w-full max-w-xl" aria-labelledby="interface-title">
        <p className="text-xs font-semibold tracking-widest text-[color:var(--accent)] uppercase">
          LocalReel · {desktop ? 'Desktop' : 'Web'}
        </p>
        <h1 id="interface-title" className="mt-3 font-[family-name:var(--font-display)] text-3xl">
          {zh ? '本机界面与恢复' : 'Interface and recovery'}
        </h1>
        <p className="mt-2 text-[color:var(--fg-muted)]">
          {zh ? '仅更改这台设备的界面，保留媒体、进度、布局和授权。' :
            'Changes apply to this device only. Your media, progress, layout and permissions stay intact.'}
        </p>
        {failed && <p role="alert">{zh ? '无法读写本机存储。请允许存储后重试。' :
          'Device storage is unavailable. Allow storage and try again.'}</p>}
        {!selection && !failed && <p role="alert">{zh ? '无法读取已保存的选择，请重新选择。' :
          'Saved selection is unreadable. Choose a layout to recover.'}</p>}
        {(['main', 'extensions'] as const).map(slot => (
          <section key={slot} className="mt-7">
            <h2 className="mb-2 text-sm font-semibold text-[color:var(--fg-muted)]">
              {slot === 'main' ? (zh ? '主体验' : 'Main interface') : (zh ? '可选组件' : 'Optional component')}
            </h2>
            <ul className="divide-y divide-[color:var(--line)] rounded-[var(--radius-lg)] border border-[color:var(--line)] bg-[color:var(--bg-raised)]">
              {catalog.filter(item => item.slot === slot).map(item => {
                const active = selected(catalog, selection, slot) === item
                const label = zh ? item.name.zh : item.name.en
                const action = active ? (zh ? '移除' : 'Remove') :
                  slot === 'main' && main ? (zh ? '切换' : 'Switch') : (zh ? '安装' : 'Install')
                return (
                  <li key={item.id} className="flex items-center justify-between gap-4 p-4">
                    <div>
                      <strong>{label}</strong>
                      <p className="mt-1 text-sm text-[color:var(--fg-muted)]">
                        {item.version} · {active ? (zh ? '已启用' : 'Active') : (zh ? '可安装' : 'Available')}
                      </p>
                    </div>
                    <Button disabled={busy} variant="secondary" aria-label={`${action} ${label}`} onClick={() => toggle(slot, item.digest)}>
                      {action}
                    </Button>
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
        <div className="mt-7 flex flex-wrap items-center gap-3">
          <Button disabled={!main || busy} onClick={() => window.location.replace('/')}>
            {zh ? '进入 LocalReel' : 'Open LocalReel'}
          </Button>
          {!main && <span role="status">{zh ? '请选择一个主体验。' : 'Choose a main interface to continue.'}</span>}
        </div>
        <section className="mt-8 border-t border-[color:var(--line)] pt-6" aria-label="Layout workspace">
          <h2 className="text-sm font-semibold text-[color:var(--fg-muted)]">
            {zh ? '布局工作空间' : 'Layout workspace'}
          </h2>
          <p className="mt-2 text-sm text-[color:var(--fg-muted)]">
            {zh
              ? '仅预览和应用已安装且摘要匹配的官方包；不安装、不授权，不携带路径、令牌或账号。'
              : 'Preview and apply only installed official packages with matching digests. Nothing is installed or granted, and the snapshot never carries paths, tokens or accounts.'}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="secondary" onClick={exportLayout}>
              {zh ? '导出当前布局' : 'Export current layout'}
            </Button>
            <Button variant="secondary" onClick={previewLayout}>
              {zh ? '预览导入' : 'Preview import'}
            </Button>
            <Button disabled={!workspacePreview || busy} onClick={() => void applyLayout()}>
              {zh ? '应用预览' : 'Apply preview'}
            </Button>
          </div>
          {workspaceNotice && <p role="status" className="mt-3 text-sm">{workspaceNotice}</p>}
          <textarea
            aria-label={zh ? '工作空间 JSON' : 'Workspace JSON'}
            value={workspaceText}
            onChange={event => {
              setWorkspaceText(event.target.value)
              setWorkspacePreview(null)
            }}
            rows={8}
            spellCheck={false}
            className="mt-3 w-full resize-y rounded-[var(--radius-md)] border border-[color:var(--line)] bg-[color:var(--bg-raised)] p-3 font-mono text-xs text-[color:var(--fg)]"
          />
        </section>
      </section>
    </main>
  )
}
