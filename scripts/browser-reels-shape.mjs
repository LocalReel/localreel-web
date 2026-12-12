// The desktop Reels stage sizes itself from the media's aspect. This gate uses a
// landscape mock clip: the card must use most of a 1440px window, and the overlay
// type must grow with it instead of staying at telephone size.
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

const mock = await startMockServer({ landscape: true })
const base = `http://127.0.0.1:${mock.port}`
const debugPort = 9417
const profile = await mkdtemp(join(tmpdir(), 'localreel-reels-shape-'))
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
  const measure = () =>
    evaluate(`(() => {
      const frame =
        document.querySelector('section > div:nth-of-type(2)') ??
        [...document.querySelectorAll('section div')].find(
          el => getComputedStyle(el).aspectRatio !== 'auto',
        )
      const title = document.querySelector('section p')
      if (!frame) return null
      const rect = frame.getBoundingClientRect()
      return {
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        titleSize: title ? parseFloat(getComputedStyle(title).fontSize) : null,
        viewport: [window.innerWidth, window.innerHeight],
      }
    })()`)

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
      "try { localStorage.setItem('localreel.lang', 'en'); localStorage.setItem('localreel.ui', JSON.stringify({ lang: 'en', theme: 'paper' })) } catch {}",
  })
  await send('Page.navigate', { url: `${base}/reels` })
  await sleep(3500)

  const windowed = await measure()
  if (!windowed) throw new Error('no reel frame')
  if (windowed.width < 900) {
    throw new Error(`landscape card is only ${windowed.width}px wide in a 1440 window`)
  }
  if (windowed.titleSize < 24) {
    throw new Error(`landscape title is ${windowed.titleSize}px, telephone-sized`)
  }

  // The back control and the mute sit in the window's corners, not on the
  // card's column: in a wide window the card is a centred strip and a corner
  // control that floats at its edge looks misplaced.
  const header = await evaluate(`(() => {
    const back = document.querySelector('a[href="/library"]')
    const mute = [...document.querySelectorAll('button')].find(button => {
      const label = button.getAttribute('aria-label')
      return label === 'Mute' || label === 'Unmute'
    })
    const corner = node => {
      if (!node) return null
      const rect = node.getBoundingClientRect()
      return { left: Math.round(rect.left), right: Math.round(rect.right), top: Math.round(rect.top) }
    }
    return { back: corner(back), mute: corner(mute), viewport: innerWidth }
  })()`)
  if (!header.back || header.back.left > 24) {
    throw new Error(`the back control is not at the window's left edge: ${JSON.stringify(header.back)}`)
  }
  if (!header.mute || header.mute.right < header.viewport - 24) {
    throw new Error(`the mute control is not at the window's right edge: ${JSON.stringify(header.mute)}`)
  }

  // The portrait gutters are the clip's blurred poster, not black.
  const backdrop = await evaluate(`(() => {
    const element = [...document.querySelectorAll('section div')].find(node =>
      getComputedStyle(node).backgroundImage.includes('/thumbnails/'),
    )
    return element ? getComputedStyle(element).filter : null
  })()`)
  if (!backdrop || !backdrop.includes('blur(')) {
    throw new Error(`the reel backdrop is missing its blur: ${backdrop}`)
  }

  // A 1920x1080 window exercises the same frame-width scaling fullscreen uses.
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1920,
    height: 1080,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await evaluate('window.dispatchEvent(new Event("resize"))')
  await sleep(600)
  const large = await measure()
  if (!large) throw new Error('no large frame')
  if (large.width < 1400) throw new Error(`large card is only ${large.width}px wide`)
  if (large.titleSize < 28) throw new Error(`large title is ${large.titleSize}px`)

  console.log(JSON.stringify({ ok: true, windowed, large }))
} finally {
  socket?.close()
  chrome.kill()
  await mock.close()
}