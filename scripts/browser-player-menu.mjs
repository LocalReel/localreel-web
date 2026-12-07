// Layout gate for player chrome: the speed menu must open upwards inside the
// picture, and the volume level must be a control, not just a mute toggle.
//
// Mock API + built UI, like the other browser checks: run `npm run build` first
// (the test scripts assume `dist/`).
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { startMockServer } from './mock-server.mjs'

const chromeCandidates = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean)
const chromePath = chromeCandidates.find(candidate => existsSync(candidate))
if (!chromePath) throw new Error('CHROME_PATH is required (or install Chrome/Chromium)')

const mock = await startMockServer()
const base = `http://127.0.0.1:${mock.port}`
const debugPort = 9413
const profile = await mkdtemp(join(tmpdir(), 'localreel-cdp-player-'))
const chrome = spawn(
  chromePath,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--window-size=1280,900',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profile}`,
    'about:blank',
  ],
  { stdio: ['ignore', 'ignore', 'pipe'] },
)

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
async function waitForJson(url, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url)
      if (response.ok) return await response.json()
    } catch {
      // Chrome is not listening yet; the deadline handles the retry.
    }
    await sleep(200)
  }
  throw new Error(`timed out waiting for ${url}`)
}

let socket
try {
  await waitForJson(`http://127.0.0.1:${debugPort}/json/version`)
  const targets = await waitForJson(`http://127.0.0.1:${debugPort}/json/list`)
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
    width: 1280,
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

  const volume = await evaluate(
    `!!document.querySelector('input[type="range"][aria-label="Volume"]')`,
  )
  if (!volume) throw new Error('the player has no volume slider')

  // A real pointer press, not `element.click()`. The menu primitive opens on
  // pointerdown, which a synthetic click never produces — and a pointer press
  // is what a user actually does.
  const box = await evaluate(`(() => {
    const button = document.querySelector('button[aria-label="Playback speed"]')
    if (!button) return null
    const rect = button.getBoundingClientRect()
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
  })()`)
  if (!box) throw new Error('no playback-speed button')
  for (const type of ['mousePressed', 'mouseReleased']) {
    await send('Input.dispatchMouseEvent', {
      type,
      x: box.x,
      y: box.y,
      button: 'left',
      buttons: type === 'mousePressed' ? 1 : 0,
      clickCount: 1,
    })
  }
  await sleep(400)

  const geometry = await evaluate(`(() => {
    const menu = document.querySelector('[role="menu"]')
    const button = document.querySelector('button[aria-label="Playback speed"]')
    if (!menu || !button) return null
    const m = menu.getBoundingClientRect()
    const b = button.getBoundingClientRect()
    return {
      menuTop: Math.round(m.top),
      menuBottom: Math.round(m.bottom),
      buttonTop: Math.round(b.top),
      viewport: window.innerHeight,
    }
  })()`)
  if (!geometry) throw new Error('the speed menu did not open')
  if (geometry.menuBottom > geometry.buttonTop + 1) {
    throw new Error(`the speed menu opens downwards: ${JSON.stringify(geometry)}`)
  }
  if (geometry.menuTop < 0) {
    throw new Error(`the speed menu is clipped above the viewport: ${JSON.stringify(geometry)}`)
  }

  console.log(JSON.stringify({ ok: true, geometry }))
} finally {
  socket?.close()
  chrome.kill()
  await mock.close()
}