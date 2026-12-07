// The watch page's right rail: Douyin-style tabs, the episode list with the
// current episode marked, the category chips, and a collapse that gives the
// picture the full width back.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp } from 'node:fs/promises'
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
const debugPort = 9421
const profile = await mkdtemp(join(tmpdir(), 'localreel-watch-rail-'))
const chrome = spawn(
  chromePath,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--no-first-run',
    '--window-size=1440,900',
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

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source:
      "try { localStorage.setItem('localreel.lang', 'en'); localStorage.setItem('localreel.ui', JSON.stringify({ lang: 'en' })) } catch {}",
  })
  await send('Page.navigate', { url: `${base}/watch/1` })
  await sleep(4500)

  const rail = await evaluate(`(() => {
    const element = document.querySelector('[aria-label="Series panel"]')
    if (!element) return null
    const rect = element.getBoundingClientRect()
    return {
      width: Math.round(rect.width),
      tabs: [...element.querySelectorAll('[role="tab"]')].map(b => b.textContent),
      episodes: element.querySelectorAll('ol li').length,
      playing: element.textContent.includes('Playing'),
    }
  })()`)
  if (!rail) throw new Error('the watch page has no series rail')
  if (rail.width < 330 || rail.width > 410) {
    throw new Error(`the rail is ${rail.width}px wide, expected 340–400`)
  }
  if (rail.tabs.join('|') !== 'Episodes|Details|Categories') {
    throw new Error(`unexpected rail tabs: ${rail.tabs.join('|')}`)
  }
  if (rail.episodes < 2) throw new Error('the rail lists no episodes')
  if (!rail.playing) throw new Error('the current episode is not marked as playing')

  const categories = await evaluate(`(() => {
    const element = document.querySelector('[aria-label="Series panel"]')
    const tab = [...element.querySelectorAll('[role="tab"]')].find(b => b.textContent === 'Categories')
    tab.click()
    return true
  })()`)
  if (!categories) throw new Error('the Categories tab is missing')
  await sleep(500)
  const chips = await evaluate(`(() => {
    const element = document.querySelector('[aria-label="Series panel"]')
    return [...element.querySelectorAll('button[aria-pressed]')].map(b => b.textContent)
  })()`)
  if (chips.slice(0, 3).join('|') !== 'All|Watching|Finished') {
    throw new Error(`unexpected category chips: ${chips.join('|')}`)
  }
  if (!chips.some(label => label.startsWith('Mock picks'))) {
    throw new Error(`plugin collection chip missing: ${chips.join('|')}`)
  }

  // Collapsing hands the width back to the picture.
  await evaluate(`(() => {
    const button = document.querySelector('button[aria-label="Hide the series panel"]')
    if (!button) return false
    button.click()
    return true
  })()`)
  await sleep(400)
  const collapsed = await evaluate(`(() => ({
    rail: Boolean(document.querySelector('[aria-label="Series panel"]')),
    video: Math.round(document.querySelector('video')?.getBoundingClientRect().width ?? 0),
    reopen: Boolean(document.querySelector('button[aria-label="Show the series panel"]')),
  }))()`)
  if (collapsed.rail) throw new Error('the rail stayed open after collapsing')
  if (!collapsed.reopen) throw new Error('no way to reopen the rail')
  if (collapsed.video <= 1000) {
    throw new Error(`the picture did not take the rail's width: ${collapsed.video}px`)
  }

  // Narrow windows reach the same three panels through the bottom sheet.
  await send('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true,
  })
  await send('Page.reload')
  await sleep(3500)
  const opened = await evaluate(`(() => {
    const button = [...document.querySelectorAll('button')].find(b => b.textContent === 'Details')
    if (!button) return false
    button.click()
    return true
  })()`)
  if (!opened) throw new Error('no Details button on a narrow watch page')
  await sleep(500)
  const sheet = await evaluate(`(() => {
    const dialog = document.querySelector('[role="dialog"]')
    if (!dialog) return null
    return {
      tabs: [...dialog.querySelectorAll('[role="tab"]')].map(b => b.textContent),
      hasDetails: dialog.textContent.includes('Demo series'),
    }
  })()`)
  if (!sheet) throw new Error('the mobile sheet did not open')
  if (sheet.tabs.join('|') !== 'Episodes|Details|Categories') {
    throw new Error(`unexpected sheet tabs: ${sheet.tabs.join('|')}`)
  }
  if (!sheet.hasDetails) throw new Error('the details sheet is empty')

  console.log(JSON.stringify({ ok: true, rail, chips, collapsed, sheet }))
} finally {
  socket?.close()
  chrome.kill()
  await mock.close()
}