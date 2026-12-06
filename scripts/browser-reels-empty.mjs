// The Reels page is always a dark surface. Its empty states used to inherit the
// app theme, so on the paper theme the title was near-black on black. This gate
// renders the empty feed with the light app theme and checks the text is light.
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

const mock = await startMockServer({ emptyFeed: true })
const base = `http://127.0.0.1:${mock.port}`
const debugPort = 9414
const profile = await mkdtemp(join(tmpdir(), 'localreel-cdp-empty-'))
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
      // Chrome is not listening yet.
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
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source:
      "try { localStorage.setItem('localreel.lang', 'en'); localStorage.setItem('localreel.ui', JSON.stringify({ lang: 'en', theme: 'paper' })) } catch {}",
  })
  await send('Page.navigate', { url: `${base}/reels` })
  await sleep(3000)

  const result = await evaluate(`(() => {
    const shell = document.querySelector('[data-theme="dark"]')
    const title = shell?.querySelector('p')
    if (!shell || !title) return { error: 'no dark empty state' }
    const style = getComputedStyle(title)
    const colour = style.color.match(/\\d+/g)?.map(Number) ?? []
    return {
      theme: shell.getAttribute('data-theme'),
      title: title.textContent,
      colour,
      sum: colour[0] + colour[1] + colour[2],
    }
  })()`)
  if (result?.error) throw new Error(result.error)
  if (!result.title) throw new Error('the empty state has no title')
  if (result.sum < 360) {
    throw new Error(`empty-state text is dark on a dark surface: ${JSON.stringify(result)}`)
  }
  console.log(JSON.stringify({ ok: true, ...result }))
} finally {
  socket?.close()
  chrome.kill()
  await mock.close()
}