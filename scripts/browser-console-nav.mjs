// The console lives in the rail's foot: one row when closed, four pages when
// open, and the old standalone 管理 item is gone from the primary nav.
//
// Run with `npm run test:console-nav` (needs `npm run build` first); set SHOT to
// keep a PNG of the console.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { startMockServer } from './mock-server.mjs'

const chromePath = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
]
  .filter(Boolean)
  .find(candidate => existsSync(candidate))
if (!chromePath) throw new Error('CHROME_PATH is required (or install Chrome/Chromium)')

const mock = await startMockServer()
const base = `http://127.0.0.1:${mock.port}`
const debugPort = 9427
const profile = await mkdtemp(join(tmpdir(), 'localreel-console-'))
const chrome = spawn(
  chromePath,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--no-first-run',
    '--window-size=1282,821',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profile}`,
    'about:blank',
  ],
  { stdio: ['ignore', 'ignore', 'pipe'] },
)
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
async function waitJson(url) {
  for (let i = 0; i < 150; i += 1) {
    try {
      const response = await fetch(url)
      if (response.ok) return response.json()
    } catch {
      // Chrome is not listening yet.
    }
    await sleep(200)
  }
  throw new Error(`timeout ${url}`)
}

let socket
const failures = []
const check = (name, ok, detail) => {
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ''}`)
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${name}${ok || !detail ? '' : `  (${detail})`}`)
}

try {
  await waitJson(`http://127.0.0.1:${debugPort}/json/version`)
  const targets = await waitJson(`http://127.0.0.1:${debugPort}/json/list`)
  const target = targets.find(item => item.type === 'page')
  socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true })
    socket.addEventListener('error', reject, { once: true })
  })
  let nextId = 0
  const pending = new Map()
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data)
    if (message.id == null || !pending.has(message.id)) return
    const { resolve, reject } = pending.get(message.id)
    pending.delete(message.id)
    if (message.error) reject(new Error(JSON.stringify(message.error)))
    else resolve(message.result)
  })
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++nextId
      pending.set(id, { resolve, reject })
      socket.send(JSON.stringify({ id, method, params }))
    })
  const evaluate = async expression => {
    const result = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    })
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails))
    return result.result?.value
  }
  const bodyText = () => evaluate('document.body.textContent')
  async function waitForPath(path) {
    for (let i = 0; i < 40; i += 1) {
      if ((await evaluate('location.pathname')) === path) return
      await sleep(200)
    }
    throw new Error(`timed out waiting for ${path}`)
  }

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source:
      "try { localStorage.setItem('localreel.lang', 'zh'); localStorage.setItem('localreel.ui', JSON.stringify({ lang: 'zh', theme: 'light' })) } catch {}",
  })
  await send('Page.navigate', { url: `${base}/admin/overview` })
  await sleep(2200)

  check('the overview page has its own heading', (await bodyText()).includes('这台机器正在做什么'))
  const nav = await evaluate(`(() => {
    const toggle = document.querySelector('button[aria-controls="console-nav"]')
    const links = [...document.querySelectorAll('#console-nav a')]
    const primary = [...document.querySelectorAll('nav[aria-label] a, aside a')].map(link => ({
      href: link.getAttribute('href'),
      text: link.textContent.trim(),
    }))
    return {
      hasToggle: !!toggle,
      expanded: toggle?.getAttribute('aria-expanded'),
      links: links.map(link => ({ href: link.getAttribute('href'), text: link.textContent.trim() })),
      current: links.filter(link => link.getAttribute('aria-current') === 'page').map(link => link.textContent.trim()),
      standaloneAdmin: primary.some(entry => entry.href === '/admin'),
    }
  })()`)
  check('the rail has a console toggle', nav.hasToggle)
  check('it starts open on a console page', nav.expanded === 'true', String(nav.expanded))
  check('the four sections are listed', nav.links.length === 4, JSON.stringify(nav.links))
  check(
    'the sections link to their own pages',
    nav.links.map(link => link.href).join(',') ===
      '/admin/overview,/admin/sources,/admin/jobs,/admin/settings',
    JSON.stringify(nav.links.map(link => link.href)),
  )
  check('the current section is marked', nav.current.join(',') === '总览', nav.current.join(','))
  check('the primary nav no longer holds a standalone 管理 item', !nav.standaloneAdmin)

  // Collapse and reopen: the toggle is the only way in and out.
  await evaluate(`document.querySelector('button[aria-controls="console-nav"]').click()`)
  await sleep(300)
  check('collapsing hides the sections', (await evaluate(`document.querySelectorAll('#console-nav a').length`)) === 0)
  await evaluate(`document.querySelector('button[aria-controls="console-nav"]').click()`)
  await sleep(300)
  check('reopening shows them again', (await evaluate(`document.querySelectorAll('#console-nav a').length`)) === 4)

  // Switching sections is a page change, not a tab.
  await evaluate(`[...document.querySelectorAll('#console-nav a')].find(link => link.getAttribute('href') === '/admin/sources').click()`)
  await waitForPath('/admin/sources')
  await sleep(900)
  check('the sources page is a real destination', (await evaluate('location.pathname')) === '/admin/sources')
  check('the sources heading is its own', (await bodyText()).includes('这台机器读取的目录'))
  const current = await evaluate(
    `[...document.querySelectorAll('#console-nav a')].filter(link => link.getAttribute('aria-current') === 'page').map(link => link.textContent.trim())`,
  )
  check('the panel light follows the page', current.join(',') === '来源', current.join(','))

  // The bare `/admin` link (bookmarks, the old nav) still lands somewhere.
  await send('Page.navigate', { url: `${base}/admin` })
  await sleep(1600)
  check('the old /admin path redirects to the overview', (await evaluate('location.pathname')) === '/admin/overview', await evaluate('location.pathname'))

  // The account menu is portalled out of the rail. On Windows the rail's drag
  // region is resolved per window, so a portalled menu without an explicit
  // no-drag exception is drawn over a drag region and never receives a click.
  await evaluate("document.documentElement.dataset.shell = 'desktop'")
  const clickAt = async point => {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y })
    await sleep(200)
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 })
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 })
  }
  const trigger = await evaluate(`(() => {
    const button = [...document.querySelectorAll('button')].find(node => String(node.className).includes('accountButton'))
    if (!button) return null
    const rect = button.getBoundingClientRect()
    return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) }
  })()`)
  if (trigger) {
    await clickAt(trigger)
    await sleep(700)
    const menu = await evaluate(`(() => {
      const content = document.querySelector('[role="menu"]')
      if (!content) return null
      const items = [...content.querySelectorAll('[role="menuitem"]')]
      const second = items[1]?.getBoundingClientRect()
      return {
        count: items.length,
        dragExempt: content.matches('[data-shell="desktop"] [role="menu"]'),
        second: second ? { x: Math.round(second.left + second.width / 2), y: Math.round(second.top + second.height / 2) } : null,
      }
    })()`)
    check('the account menu opens', menu != null)
    check('the portalled menu is exempt from the window drag region', menu?.dragExempt === true)
    check('it holds language, preferences and sign out', menu?.count === 3, JSON.stringify(menu?.count))
    if (menu?.second) {
      await clickAt(menu.second)
      await sleep(700)
      check('a menu item is clickable', (await evaluate('location.pathname')) === '/settings', await evaluate('location.pathname'))
    }
  }

  const shot = process.env.SHOT
  if (shot) {
    const { data } = await send('Page.captureScreenshot', { format: 'png' })
    await writeFile(shot, Buffer.from(data, 'base64'))
    console.log(`  screenshot: ${shot}`)
  }

  if (failures.length) {
    throw new Error(`${failures.length} check(s) failed:\n${failures.join('\n')}`)
  }
  console.log(JSON.stringify({ ok: true, links: nav.links }))
} finally {
  socket?.close()
  chrome.kill()
  await mock.close()
}
