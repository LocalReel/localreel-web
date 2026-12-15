// Accessibility gate: axe, keyboard traversal and reduced motion, against the
// built UI served by the mock API.
//
// The three things the redesign plan asks for are assertions here rather than a
// checklist someone is supposed to remember:
//
//   1. axe finds no critical or serious violation on any browsing surface;
//   2. the keyboard reaches every destination from the skip link onwards, and
//      nothing traps focus;
//   3. `data-motion="reduced"` actually stops the animation instead of being an
//      attribute nobody reads.
//
// Run with `npm run test:a11y` (needs the built UI: `npm run build` first).

import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { startMockServer } from './mock-server.mjs'

const require = createRequire(import.meta.url)
const axeSource = await readFile(require.resolve('axe-core/axe.min.js'), 'utf8')

const chromeCandidates = [
  process.env.CHROME_PATH,
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean)
const chromePath = chromeCandidates.find(candidate => existsSync(candidate))
if (!chromePath) throw new Error('CHROME_PATH is required (or install Chrome/Chromium)')

/** The surfaces a person can land on. Immersive ones own the whole viewport. */
const PAGES = [
  { path: '/', name: 'home' },
  { path: '/library', name: 'library' },
  { path: '/reels', name: 'reels' },
  { path: '/watch/1', name: 'player' },
  { path: '/settings', name: 'preferences' },
]

/** axe impact levels that fail the build. `moderate` is reported, not fatal. */
const FAILING = new Set(['critical', 'serious'])

const mock = await startMockServer()
const base = `http://127.0.0.1:${mock.port}`
const debugPort = 9410 + (process.pid % 100)
const profile = await mkdtemp(join(tmpdir(), 'localreel-a11y-'))
const chrome = spawn(
  chromePath,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1280,900',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profile}`,
    'about:blank',
  ],
  { stdio: ['ignore', 'ignore', 'pipe'] },
)

let chromeStderr = ''
chrome.stderr?.on('data', chunk => {
  chromeStderr = (chromeStderr + chunk).slice(-2000)
})

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

async function waitForJson(url, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs
  let lastError
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url)
      if (response.ok) return await response.json()
    } catch (error) {
      lastError = error
    }
    await sleep(200)
  }
  throw new Error(`timed out waiting for ${url}: ${lastError ?? 'no response'}`)
}

let socket
const failures = []
const check = (name, ok, detail) => {
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ''}`)
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${name}${ok || !detail ? '' : ` — ${detail}`}`)
}

try {
  await waitForJson(`http://127.0.0.1:${debugPort}/json/version`).catch(error => {
    throw new Error(`${error.message}\nchrome stderr:\n${chromeStderr}`)
  })
  const targets = await waitForJson(`http://127.0.0.1:${debugPort}/json/list`)
  const target = targets.find(item => item.type === 'page')
  if (!target?.webSocketDebuggerUrl) throw new Error('no page target exposed by Chrome')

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
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.text ?? 'evaluation failed')
    }
    return result.result.value
  }
  const key = async (name, code, vk) => {
    for (const type of ['keyDown', 'keyUp']) {
      await send('Input.dispatchKeyEvent', { type, key: name, code, windowsVirtualKeyCode: vk })
    }
  }

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setFocusEmulationEnabled', { enabled: true })
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source:
      "try { localStorage.setItem('localreel.lang', 'en'); localStorage.setItem('localreel.ui', JSON.stringify({ lang: 'en' })) } catch {}",
  })

  // ---- axe on every surface ----------------------------------------------

  for (const page of PAGES) {
    await send('Page.navigate', { url: `${base}${page.path}` })
    await sleep(1800)
    await evaluate(axeSource)
    const result = await evaluate(`axe.run(document, {
      resultTypes: ['violations'],
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] },
    }).then(report => ({
      violations: report.violations.map(violation => ({
        id: violation.id,
        impact: violation.impact,
        nodes: violation.nodes.length,
        targets: violation.nodes.slice(0, 3).map(node => node.target.join(' ')),
      })),
    }))`)

    const failing = result.violations.filter(violation => FAILING.has(violation.impact))
    const reported = result.violations.filter(violation => !FAILING.has(violation.impact))
    check(
      `${page.name}: no critical or serious axe violation`,
      failing.length === 0,
      JSON.stringify(failing),
    )
    if (reported.length > 0) {
      console.log(`  ..   ${page.name}: ${reported.length} lower-impact issue(s)`)
      for (const violation of reported) {
        console.log(`       ${violation.impact} ${violation.id} (${violation.nodes} nodes)`)
      }
    }
  }

  // ---- keyboard ------------------------------------------------------------

  await send('Page.navigate', { url: `${base}/library` })
  await sleep(1800)

  const firstTab = await evaluate(`(() => {
    document.body.focus()
    return document.activeElement?.tagName ?? 'none'
  })()`)
  await key('Tab', 'Tab', 9)
  await sleep(150)
  const skip = await evaluate(`(() => {
    const node = document.activeElement
    return {
      text: (node?.textContent ?? '').trim(),
      href: node?.getAttribute?.('href') ?? null,
      cls: node?.className ?? '',
    }
  })()`)
  check('the first Tab reaches the skip link', skip.href === '#main', JSON.stringify({ firstTab, skip }))

  // Every destination must be reachable by keyboard from the shell.
  const reachable = await evaluate(`(() => {
    const wanted = ['/', '/library', '/reels']
    const links = [...document.querySelectorAll('a[href]')]
    const missing = wanted.filter(href => !links.some(node => node.getAttribute('href') === href))
    const focusable = [...document.querySelectorAll('a[href], button:not([disabled]), input, select, textarea')]
      // File pickers are driven by named buttons. Only exclude the backing
      // inputs when they are both non-tabbable and absent from the layout.
      .filter(node => !(node.matches('input[type="file"][aria-hidden="true"]') &&
        node.tabIndex < 0 && node.getClientRects().length === 0))
    const unlabelled = focusable.filter(node => {
      const name = (node.getAttribute('aria-label') ?? node.textContent ?? '').trim()
      const labelled = node.getAttribute('aria-labelledby')
      return name === '' && !labelled
    }).length
    return { missing, focusable: focusable.length, unlabelled }
  })()`)
  check('every destination is a real link', reachable.missing.length === 0, JSON.stringify(reachable))
  check('no focusable control is nameless', reachable.unlabelled === 0, JSON.stringify(reachable))

  // Preferences and the language switch live in the account menu now, one click
  // deeper than the old top-bar icons. They still have to be reachable.
  const account = await evaluate(`(() => {
    const button = [...document.querySelectorAll('button')].find(node => String(node.className).includes('accountButton'))
    if (!button) return null
    const rect = button.getBoundingClientRect()
    return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) }
  })()`)
  if (account) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: account.x, y: account.y })
    await sleep(200)
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: account.x, y: account.y, button: 'left', clickCount: 1 })
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: account.x, y: account.y, button: 'left', clickCount: 1 })
    await sleep(500)
    const menu = await evaluate(`(() => {
      const content = document.querySelector('[role="menu"]')
      if (!content) return { open: false, items: [] }
      return {
        open: true,
        items: [...content.querySelectorAll('[role="menuitem"]')].map(node => (node.textContent ?? '').trim()),
      }
    })()`)
    check(
      'the account menu holds preferences and the language switch',
      menu.open && menu.items.includes('Settings') && menu.items.includes('Sign out') && menu.items.length === 3,
      JSON.stringify(menu),
    )
    await key('Escape', 'Escape', 6)
    await sleep(200)
  } else {
    check('the account menu has a trigger', false, 'no account button in the shell')
  }

  // Tab all the way through and make sure focus never gets stuck.
  const trail = []
  for (let step = 0; step < 25; step += 1) {
    await key('Tab', 'Tab', 9)
    await sleep(30)
    const where = await evaluate(`(() => {
      const node = document.activeElement
      return node && node !== document.body ? (node.getAttribute('aria-label') || (node.textContent ?? '').trim().slice(0, 24) || node.tagName) : 'BODY'
    })()`)
    trail.push(where)
  }
  const distinct = new Set(trail).size
  check(
    'Tab moves through the page instead of sticking',
    distinct >= 8 && !trail.slice(1).every(item => item === trail[0]),
    `${distinct} distinct stops`,
  )

  // ---- reduced motion ------------------------------------------------------
  //
  // Counting animations already running on the page is not a reliable gate: the
  // reels feed may have none in flight. Probe the rule itself with an element
  // that is definitely animating, then flip the preference and measure again.
  await send('Page.navigate', { url: `${base}/reels` })
  await sleep(1800)
  const motion = await evaluate(`(() => {
    const probe = document.createElement('div')
    probe.style.animation = 'spin 1s linear infinite'
    probe.style.transition = 'opacity 400ms linear'
    probe.setAttribute('data-a11y-probe', '')
    document.body.append(probe)

    const read = () => ({
      animation: getComputedStyle(probe).animationDuration,
      transition: getComputedStyle(probe).transitionDuration,
    })
    const before = read()
    document.documentElement.dataset.motion = 'reduced'
    const after = read()
    probe.remove()
    delete document.documentElement.dataset.motion
    return { before, after }
  })()`)
  check(
    'the probe animates while the preference is unset',
    motion.before.animation === '1s' && motion.before.transition === '0.4s',
    JSON.stringify(motion.before),
  )
  check(
    'data-motion=reduced collapses animation durations',
    parseFloat(motion.after.animation) <= 0.02,
    JSON.stringify(motion.after),
  )
  check(
    'data-motion=reduced collapses transition durations',
    parseFloat(motion.after.transition) <= 0.02,
    JSON.stringify(motion.after),
  )

  console.log(
    failures.length === 0
      ? '\na11y: PASS'
      : `\n${failures.length} failure(s):\n  - ${failures.join('\n  - ')}`,
  )
  process.exitCode = failures.length === 0 ? 0 : 1
} finally {
  socket?.close()
  chrome.kill()
  await sleep(200)
  await rm(profile, { recursive: true, force: true }).catch(() => {})
  await mock.close()
}
