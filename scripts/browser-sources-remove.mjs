// The console's Remove has to remove.
//
// The server distinguishes the two on purpose: `delete_media=false` archives a
// source (rows kept, hidden from the library), which is what the Archive button
// is for, and the row stays in this list so it can be un-archived. Remove must
// send `delete_media=true`, or the person sees their removed source still
// sitting there as "Archived (hidden)" — the bug this test was written for.
//
// Run with `npm run test:sources-remove` (needs `npm run build` first).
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
const profile = await mkdtemp(join(tmpdir(), 'localreel-sources-remove-'))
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
      const button = [...document.querySelectorAll('button')].find(node =>
        node.textContent.trim() === ${JSON.stringify(text)},
      )
      if (!button) return false
      button.click()
      return true
    })()`)

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source:
      "try { localStorage.setItem('localreel.lang', 'en'); localStorage.setItem('localreel.ui', JSON.stringify({ lang: 'en', theme: 'dark' })) } catch {}",
  })
  await send('Page.navigate', { url: `${base}/admin/sources` })
  await sleep(2500)

  const uri = 'file:///F:/Media/Show'
  const rowVisible = () => evaluate(`document.body.textContent.includes(${JSON.stringify(uri)})`)
  check('the source is listed', await rowVisible())

  if (!(await clickByText('Remove'))) throw new Error('no Remove button in the row')
  await sleep(600)
  const dialog = await evaluate(
    `document.querySelector('[role="alertdialog"]')?.textContent ?? ''`,
  )
  check('the confirmation names what leaves', dialog.includes('3 entries'), dialog.slice(0, 120))

  const before = mock.requests.length
  await evaluate(`(() => {
    const action = document.querySelector('[role="alertdialog"] [data-confirm-action]')
    if (!action) return false
    action.click()
    return true
  })()`)
  await sleep(1500)

  const deletes = mock.requests
    .slice(before)
    .filter(entry => entry.method === 'DELETE' && entry.path === '/api/v1/sources/1')
  const query = deletes.at(-1)?.query ?? ''
  check('Remove asks to delete, not archive', query.includes('delete_media=true'), query)
  check('Remove is not a dry run', !query.includes('dry_run=true'), query)
  check('the source left the list', !(await rowVisible()))
  check('nothing tried to archive it', !query.includes('delete_media=false'), query)

  if (failures.length) {
    throw new Error(`${failures.length} check(s) failed:\n${failures.join('\n')}`)
  }
  console.log(JSON.stringify({ ok: true, query }))
} finally {
  socket?.close()
  chrome.kill()
  await mock.close()
}
