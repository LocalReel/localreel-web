// A phone pairs in another device, so the pairing card has to notice it alone.
//
// The bug this covers: the code was shown, the phone scanned and connected, and
// the console kept showing the code and an empty device list until the person
// navigated away and back. It now re-reads the list while a code is on screen
// and replaces the (now spent) code with what just paired.
//
// Run with `npm run test:pairing-refresh` (needs `npm run build` first).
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
const debugPort = 9423
const profile = await mkdtemp(join(tmpdir(), 'localreel-pairing-refresh-'))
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
  const clickByText = text =>
    evaluate(`(() => {
      const node = [...document.querySelectorAll('button, [role="tab"], a')].find(
        candidate => candidate.textContent.trim() === ${JSON.stringify(text)},
      )
      if (!node) return false
      node.click()
      return true
    })()`)
  const bodyText = () => evaluate('document.body.textContent')

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source:
      "try { localStorage.setItem('localreel.lang', 'en'); localStorage.setItem('localreel.ui', JSON.stringify({ lang: 'en', theme: 'dark' })) } catch {}",
  })
  await send('Page.navigate', { url: `${base}/admin/settings` })
  await sleep(2200)

  if (!(await clickByText('Users & devices'))) throw new Error('missing user management')
  await sleep(350)
  if (!(await clickByText('Connected devices'))) throw new Error('the settings rail has no Devices group')
  await sleep(800)
  if (!(await clickByText('Show a code'))) throw new Error('no pairing button on the Devices pane')
  await sleep(1200)

  check('the code is on screen', (await bodyText()).includes('NVEP-QUFX'))
  const before = mock.requests.filter(entry => entry.path === '/api/v1/admin/devices').length
  check('the device list starts empty', (await bodyText()).includes('No device is paired yet.'))

  // The phone pairs out of band; the page has to show it on its own.
  let paired = false
  for (let i = 0; i < 12; i += 1) {
    await sleep(700)
    if ((await bodyText()).includes('Pixel 8 is paired.')) {
      paired = true
      break
    }
  }
  const text = await bodyText()
  check('the page notices the pairing without a navigation', paired, text.slice(0, 160))
  check('the spent code is replaced', !text.includes('NVEP-QUFX'))
  check('the device is in the list', text.includes('Pixel 8') && !text.includes('No devices are paired yet'))
  check(
    'the location never changed',
    (await evaluate('location.pathname')) === '/admin/settings',
    await evaluate('location.pathname'),
  )
  const calls = mock.requests.filter(entry => entry.path === '/api/v1/admin/devices').length
  // One read per poll; the loop above stops as soon as the device shows up, so
  // the bar is "the page asked again", not a fixed number of ticks.
  check('the list was polled while the code lived', calls > before, `${before} -> ${calls}`)

  if (failures.length) {
    throw new Error(`${failures.length} check(s) failed:\n${failures.join('\n')}`)
  }
  console.log(JSON.stringify({ ok: true, polls: calls }))
} finally {
  socket?.close()
  chrome.kill()
  await mock.close()
}
