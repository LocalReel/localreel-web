// The library navigates by the folders the person made, not by the guessed
// `series_key` kinds. This gate drives the built UI against the mock server:
// the chips must exist, clicking one must put the folder in the URL, and the
// request must carry it — including the empty value that means "the files
// sitting directly in a source root".
//
// Run with `npm run test:library-folders` (needs `npm run build` first).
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
const debugPort = 9419
const profile = await mkdtemp(join(tmpdir(), 'localreel-library-folders-'))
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

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source:
      "try { localStorage.setItem('localreel.lang', 'en'); localStorage.setItem('localreel.ui', JSON.stringify({ lang: 'en', theme: 'dark' })) } catch {}",
  })
  await send('Page.navigate', { url: `${base}/library` })
  await sleep(3000)

  // A screenshot is evidence a person can read; pass SHOT to keep one.
  if (process.env.SHOT) {
    const shot = await send('Page.captureScreenshot', { format: 'png' })
    await writeFile(process.env.SHOT, Buffer.from(shot.data, 'base64'))
  }

  const labels = name =>
    `(() => {
      const tablist = [...document.querySelectorAll('[role="tablist"]')].find(list =>
        list.getAttribute('aria-label') === '${name}',
      )
      if (!tablist) return null
      return [...tablist.querySelectorAll('[role="tab"]')].map(tab => ({
        label: [...tab.childNodes].filter(node => node.nodeType === 3).map(node => node.textContent).join('').trim(),
        count: tab.querySelector('span')?.textContent ?? null,
        selected: tab.getAttribute('aria-selected') === 'true',
      }))
    })()`

  const folders = await evaluate(labels('Folders'))
  if (!folders) throw new Error('the library has no folder tablist')
  const names = folders.map(tab => tab.label)
  check('folders are the chips', ['All', 'Show', 'Season 1/Show', 'Inside the source folder'].every(name => names.includes(name)), JSON.stringify(names))
  check('the guessed kind tabs are gone', !names.includes('Series') && !names.includes('Videos'), JSON.stringify(names))
  check('each folder shows its size', folders.find(tab => tab.label === 'Show')?.count === '2', JSON.stringify(folders))

  const note = await evaluate(
    `([...document.querySelectorAll('p')].map(node => node.textContent).find(text => /videos/.test(text ?? '')) ?? '')`,
  )
  check('the header counts clips and hours', /4 videos/.test(note), note)

  const click = async label =>
    evaluate(`(() => {
      const tablist = [...document.querySelectorAll('[role="tablist"]')].find(list =>
        list.getAttribute('aria-label') === 'Folders',
      )
      const tab = [...tablist.querySelectorAll('[role="tab"]')].find(node =>
        [...node.childNodes].filter(child => child.nodeType === 3).map(child => child.textContent).join('').trim() === ${JSON.stringify(label)},
      )
      if (!tab) return false
      tab.click()
      return true
    })()`)

  const lastMediaRequest = () => {
    const calls = mock.requests.filter(entry => entry.path === '/api/v1/media')
    return calls.at(-1)?.query ?? null
  }
  const search = () => evaluate('location.search')

  if (!(await click('Show'))) throw new Error('the Show chip could not be clicked')
  await sleep(900)
  check('the URL names the folder', (await search()) === '?folder=Show', await search())
  const showQuery = lastMediaRequest()
  check('the request carries the folder', showQuery?.includes('folder=Show') === true, String(showQuery))
  const selected = await evaluate(labels('Folders'))
  check('the chip is selected', selected?.find(tab => tab.label === 'Show')?.selected === true)
  const cards = await evaluate(`document.querySelectorAll('a[href^="/watch/"]').length`)
  check('the grid is the folder', cards === 1, String(cards))

  if (!(await click('Inside the source folder'))) throw new Error('the root chip could not be clicked')
  await sleep(900)
  check('the root folder has its own URL', (await search()) === '?folder=.', await search())
  const rootQuery = lastMediaRequest()
  check('the root folder travels as an empty value', rootQuery?.endsWith('folder=') === true, String(rootQuery))

  const mediaCalls = () => mock.requests.filter(entry => entry.path === '/api/v1/media')
  const beforeAll = mediaCalls().length
  if (!(await click('All'))) throw new Error('the All chip could not be clicked')
  await sleep(900)
  check('All drops the folder', (await search()) === '', await search())
  // The first page is already cached from the initial load, so clicking All may
  // legitimately issue no request at all; any request it does issue must be the
  // whole-library one.
  const afterAll = mediaCalls().slice(beforeAll).map(entry => entry.query ?? '')
  check(
    'All asks for the whole library',
    afterAll.every(query => !query.includes('folder=')),
    JSON.stringify(afterAll),
  )

  // The installed application uses the same service with a separate workspace.
  // Inject only the window capability here. File selection stays inside the test.
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: "window.localreelDesktop = { platform: 'win32', pickFolder: async () => null }",
  })
  await send('Emulation.setDeviceMetricsOverride', {
    width: 960, height: 600, deviceScaleFactor: 1, mobile: false,
  })
  async function until(expression) {
    for (let attempt = 0; attempt < 80; attempt++) {
      if (await evaluate(expression)) return
      await sleep(100)
    }
    throw new Error(`Desktop did not reach ${expression}`)
  }
  await send('Page.navigate', { url: `${base}/library?folder=Show&sort=title%3Aasc` })
  await until("!!document.querySelector('.lr-library .lr-tile-link')")
  check('desktop fits at minimum width', await evaluate('document.documentElement.scrollWidth <= innerWidth'))
  check('native window buttons have space', await evaluate(
    "document.querySelector('.lr-add').getBoundingClientRect().right <= innerWidth - 138",
  ))
  const writes = () => mock.requests.filter(r => r.method === 'PUT' && r.path.endsWith('/state')).length
  const beforePreview = writes()
  await evaluate("document.querySelector('.lr-peek').click()")
  await until("document.querySelector('dialog[open] video')?.readyState >= 2")
  check('quick look is muted', await evaluate("document.querySelector('dialog video').muted"))
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await until("!document.querySelector('dialog[open]')")
  check('quick look does not write progress', writes() === beforePreview)
  await evaluate("document.querySelector('.lr-heading a').click()")
  await until("location.pathname === '/reels' && !!document.querySelector('main video')")
  const scope = new URLSearchParams(lastMediaRequest())
  check('reels keep the chosen folder and order', scope.get('folder') === 'Show' && scope.get('sort') === 'title:asc')
  await evaluate("document.querySelector('main a').click()")
  await until("!!document.querySelector('.lr-library .lr-tile-link')")
  check('return keeps the exact library query', (await search()) === '?folder=Show&sort=title%3Aasc')

  // Stay at the minimum desktop size while switching across all three areas.
  const openDesktopPage = async path => {
    await evaluate(`document.querySelector('a[href="${path}"]').click()`)
    await until(`document.querySelector('.lr-controls')?.dataset.page === '${path}'`)
    check(`${path} fits in the window`, await evaluate('document.documentElement.scrollWidth <= innerWidth'))
  }
  await openDesktopPage('/settings')
  await evaluate("document.querySelector('.lr-choices button:last-child').click()")
  check('compatible playback persists', await evaluate(
    "JSON.parse(localStorage.getItem('localreel.player')).playbackMode === 'compatible'",
  ))
  await openDesktopPage('/settings?panel=appearance')
  await evaluate("document.querySelector('.lr-themes button:last-child').click()")
  await until("document.documentElement.dataset.theme === 'light'")
  await openDesktopPage('/admin/overview')
  await openDesktopPage('/admin/sources')
  await openDesktopPage('/admin/settings?panel=danger')
  await evaluate("document.querySelector('main [data-panel] button').click()")
  await until("!!document.querySelector('[role=alertdialog]')")
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await until("!document.querySelector('[role=alertdialog]')")
  check('Escape cancels shutdown', !mock.requests.some(r => r.method === 'POST' && r.path.endsWith('/shutdown')))
  await openDesktopPage('/plugins')
  await until("!!document.querySelector('a[href=\"/plugins/demo-storage\"]')")
  await evaluate("document.querySelector('.lr-plugin-tools button').click()")
  await until("!!document.querySelector('[role=dialog]')")
  await evaluate("document.querySelector('[role=dialog] button').click()")
  await until("!document.querySelector('[role=dialog]')")
  await openDesktopPage('/plugins?panel=trust')
  await evaluate("document.querySelector('#global-search').focus()")
  await send('Input.insertText', {text:'thumbnail'})
  await until("!!document.querySelector('.lr-results a')")
  await evaluate("document.querySelector('.lr-results a').click()")
  await until("location.pathname === '/admin/cache'")
  await evaluate("document.querySelector('.lr-return').click()")
  await until("!!document.querySelector('.lr-library .lr-tile-link')")
  check('leaving controls preserves the library query', (await search()) === '?folder=Show&sort=title%3Aasc')

  if (failures.length) {
    throw new Error(`${failures.length} check(s) failed:\n${failures.join('\n')}`)
  }
  console.log(JSON.stringify({ ok: true, folders: names }))
} finally {
  socket?.close()
  chrome.kill()
  await mock.close()
}
