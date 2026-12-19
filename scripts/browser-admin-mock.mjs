// Node 22 CDP smoke for the Admin plugin page: mock API + built UI.
// Verifies that the transport/sandbox badges and the verification chain render.

import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { startMockServer } from './mock-server.mjs'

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
if (!chromePath) {
  throw new Error('CHROME_PATH is required (or install Chrome/Chromium)')
}

const mock = await startMockServer()
const base = `http://127.0.0.1:${mock.port}`
const debugPort = 9400 + (process.pid % 100)
const profile = await mkdtemp(join(tmpdir(), 'localreel-cdp-admin-'))
const chrome = spawn(
  chromePath,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--disable-dev-shm-usage',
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
try {
  const version = await waitForJson(`http://127.0.0.1:${debugPort}/json/version`).catch(error => {
    throw new Error(`${error.message}\nchrome stderr:\n${chromeStderr}`)
  })
  if (!version.webSocketDebuggerUrl) throw new Error('Chrome exposed no browser target')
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

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source:
      "try { localStorage.setItem('localreel.lang', 'en'); localStorage.setItem('localreel.ui', JSON.stringify({ lang: 'en' })) } catch {}",
  })
  await send('Page.navigate', { url: `${base}/admin/plugins` })

  // The page is about what is installed; installing is a header button and the
  // package pipeline lives inside it, so the collapsed state must stand alone.
  const expected = [
    'Demo storage',
    'Running',
    'Transport: stdio',
    'OS isolated',
    // A schedule a plugin asked the host for is visible on the card: it is the
    // one part of a plugin's behaviour an operator must be able to audit.
    'Every 1h 00m',
  ]
  const deadline = Date.now() + 20000
  let text = ''
  while (Date.now() < deadline) {
    await sleep(250)
    const result = await send('Runtime.evaluate', {
      expression: 'document.body.innerText',
      returnByValue: true,
    })
    text = result.result?.value ?? ''
    if (expected.every(item => text.includes(item))) break
  }
  const missing = expected.filter(item => !text.includes(item))
  if (missing.length > 0) {
    throw new Error(`admin page is missing ${JSON.stringify(missing)}\nbody:\n${text.slice(0, 2000)}`)
  }

  const evaluate = async expression => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true })
    return result.result?.value
  }
  const clickButton = label =>
    evaluate(
      `(() => {
        const button = [...document.querySelectorAll('button')].find(
          item => item.textContent.trim() === ${JSON.stringify(label)},
        )
        if (!button || button.disabled) return false
        button.click()
        return true
      })()`,
    )
  const waitForText = async needle => {
    const until = Date.now() + 10000
    while (Date.now() < until) {
      const body = await evaluate('document.body.innerText')
      if (typeof body === 'string' && body.includes(needle)) return
      await sleep(200)
    }
    throw new Error(`admin page never showed ${JSON.stringify(needle)}`)
  }
  // A plugin-proposed collection appears in the review panel, not only in the
  // consumer shelf.
  const openSection = async path => {
    await evaluate('Array.from(document.querySelectorAll(".lr-center a")).find(a => a.getAttribute("href") === ' + JSON.stringify(path) + ').click()')
    await sleep(350)
  }
  await openSection('/plugins?panel=collections')
  await waitForText('Plugin categories')
  await waitForText('Mock picks')
  await openSection('/plugins')
  await waitForText('Demo storage')
  // Two dialogs can be open at once (the install one and a confirmation), so
  // pick the dialog that carries the text being answered, and prefer the enabled
  // button when the same label appears in both the body and the footer.
  const clickDialogButton = (label, withinText) =>
    evaluate(
      `(() => {
        // Confirmations are alertdialog, forms and pickers are dialog; a screen
        // reader treats them differently, so the query must name both.
        const panels = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')]
        const needle = ${JSON.stringify(withinText ?? null)}
        const panel = needle
          ? panels.find(item => item.innerText.includes(needle))
          : panels[0]
        if (!panel) return false
        const button = [...panel.querySelectorAll('button')].filter(
          item => item.textContent.trim() === ${JSON.stringify(label)},
        ).find(item => !item.disabled)
        if (!button) return false
        button.click()
        return true
      })()`,
    )

  if (!(await clickButton('Install a plugin'))) {
    throw new Error('the plugin header had no install button')
  }
  await waitForText('Choose a .lrplug file')
  await waitForText('Already uploaded but not installed')

  // The mock ships one staged package; install it from the dialog, which is the
  // only place that flow exists now.
  if (!(await clickDialogButton('Install'))) {
    throw new Error('the dialog did not offer the staged package to install')
  }
  await waitForText('restart the server to load it')

  // Deleting asks through the console's own dialog, not window.confirm: confirm
  // inside the dialog so the assertion sees the result of the write.
  if (!(await clickDialogButton('Delete'))) {
    throw new Error('the Delete button was missing')
  }
  await waitForText('from staging?')
  if (!(await clickDialogButton('Delete', 'from staging?'))) {
    throw new Error('the delete confirmation did not offer a Delete button')
  }
  const cleared = Date.now() + 8000
  let stillListed = true
  while (Date.now() < cleared) {
    stillListed = await evaluate(
      `document.body.innerText.includes('Already uploaded but not installed')`,
    )
    if (!stillListed) break
    await sleep(200)
  }
  if (stillListed) throw new Error('the staged list still lists a package after deleting it')

  // An unsigned package needs the two headers, which live under "advanced".
  const signature = 'a'.repeat(128)
  await evaluate(`(() => {
    const details = document.querySelector('[role="dialog"] details')
    if (!details) throw new Error('the install dialog has no advanced section')
    details.open = true
  })()`)
  await evaluate(`(() => {
    const set = (placeholder, value) => {
      const input = [...document.querySelectorAll('[role="dialog"] input')].find(
        item => item.placeholder === placeholder,
      )
      if (!input) throw new Error('missing input ' + placeholder)
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      ).set
      setter.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    set('acme', 'acme')
    set('128 hex', ${JSON.stringify(signature)})
  })()`)

  const uploadPath = join(tmpdir(), `localreel-upload-${process.pid}.lrplug`)
  await writeFile(uploadPath, 'mock package bytes')
  try {
    await send('DOM.enable')
    const document = await send('DOM.getDocument')
    const input = await send('DOM.querySelector', {
      nodeId: document.root.nodeId,
      selector: '[role="dialog"] input[type=file]',
    })
    if (!input.nodeId) throw new Error('the upload input was missing')
    await send('DOM.setFileInputFiles', { nodeId: input.nodeId, files: [uploadPath] })
    await waitForText('uploaded to staging')
    // The mock reports the package unsigned, so the summary must say so and the
    // install action must stay closed: that is the gate the old form enforced.
    await waitForText('Unsigned')
    // Installing is informed consent: the dialog names what the package asks
    // for before any of it can be granted.
    await waitForText('This package asks for')
    await waitForText('fs.read')
  } finally {
    await unlink(uploadPath).catch(() => {})
  }

  if (!(await clickDialogButton('Close'))) {
    throw new Error('the install dialog did not close')
  }
  await openSection('/plugins?panel=trust')
  await waitForText('Trust and activity')
  await waitForText('All installed packages are verified.')
  await waitForText('Verification log')
  await waitForText('Package activity')
  await waitForText('package.install')
  await waitForText('Chain valid')
  await waitForText('Signed by host')

  // The plugin's own page is where its storage and its schedules live; the list
  // page is the index and must not grow a second surface for them.
  await openSection('/plugins')
  await waitForText('Demo storage')
  const openedDetail = await evaluate(`(() => {
    const link = [...document.querySelectorAll('main a')].find(item =>
      item.textContent.trim().startsWith('Manage'),
    )
    if (!link) return false
    link.click()
    return true
  })()`)
  if (!openedDetail) throw new Error('the plugin card had no Manage link')
  await waitForText('Plugin storage')
  await waitForText('2.00 KB')
  await waitForText('2.00 KB')

  if (!(await clickButton('Schedules'))) {
    throw new Error('the plugin page has no Schedules tab')
  }
  await waitForText('1h 00m')
  await waitForText('Revoke')

  // Revoking is the one write a schedule has, and it goes through the console's
  // own confirmation, not window.confirm.
  if (!(await clickButton('Revoke'))) {
    throw new Error('the schedule row had no Revoke button')
  }
  await waitForText('runs every')
  if (!(await clickDialogButton('Revoke', 'runs every'))) {
    throw new Error('the revoke confirmation did not offer a Revoke button')
  }
  const revokedDeadline = Date.now() + 8000
  let revoked = false
  while (Date.now() < revokedDeadline) {
    revoked = mock.requests.some(
      entry =>
        entry.method === 'DELETE' &&
        entry.path === '/api/v1/plugin-schedules/demo-storage/0.1.0',
    )
    if (revoked) break
    await sleep(200)
  }
  if (!revoked) throw new Error('revoking the schedule did not reach the server')

  // Disabling persists to the config file. The page has to say so: a switch
  // that silently returns on the next restart is the trap this avoids.
  if (!(await clickButton('Disable'))) {
    throw new Error('the plugin page had no Disable button')
  }
  await waitForText('Disabled in localreel.toml')

  // Uninstalling is the one admin action that removes files. It must go through
  // the console's confirmation, reach the server as a DELETE on the plugin, and
  // come back to the list with a receipt.
  if (!(await clickButton('Uninstall'))) {
    throw new Error('the plugin page had no Uninstall button')
  }
  await waitForText('Demo storage”?')
  if (!(await clickDialogButton('Uninstall', 'Demo storage'))) {
    throw new Error('the uninstall confirmation did not offer an Uninstall button')
  }
  const uninstalledDeadline = Date.now() + 8000
  let uninstalled = false
  while (Date.now() < uninstalledDeadline) {
    uninstalled = mock.requests.some(
      entry => entry.method === 'DELETE' && entry.path === '/api/v1/plugins/demo-storage',
    )
    if (uninstalled) break
    await sleep(200)
  }
  if (!uninstalled) throw new Error('uninstalling did not reach the server')
  await waitForText('Plugin uninstalled.')

  // Layout gate: a field that carries a hint is taller than the button beside it,
  // so the action used to sit one line below the control it belongs to. A text
  // assertion cannot see that, so measure the boxes.
  await send('Page.navigate', { url: `${base}/admin/sources` })
  await waitForText('Add a media folder')
  // The kind selector has to say what the values mean, not print `local`.
  await waitForText('Local folder')
  await waitForText('HLS stream')
  await waitForText('Auto-detect reads the path')
  const geometry = await evaluate(`(() => {
    // The shell's search box is a form too; take the one with a submit button.
    const form = [...document.querySelectorAll('form')].find(
      candidate => candidate.querySelector('button[type="submit"]'),
    )
    if (!form) return { error: 'no submit form on the sources page' }
    const input = form.querySelector('input')
    const submit = form.querySelector('button[type="submit"]')
    if (!input || !submit) return { error: 'the add-folder form has no input or submit button' }
    const field = input.getBoundingClientRect()
    const action = submit.getBoundingClientRect()
    return {
      inputTop: Math.round(field.top),
      inputBottom: Math.round(field.bottom),
      buttonTop: Math.round(action.top),
      buttonBottom: Math.round(action.bottom),
    }
  })()`)
  if (geometry?.error) throw new Error(`sources layout: ${geometry.error}`)
  for (const edge of ['Top', 'Bottom']) {
    const delta = Math.abs(geometry[`input${edge}`] - geometry[`button${edge}`])
    if (delta > 1) {
      throw new Error(
        `the add-folder button is ${delta}px off its field vertically (${edge.toLowerCase()} edges): ${JSON.stringify(geometry)}`,
      )
    }
  }

  // The settings finder sits on the right edge of the content column.
  const measureColumn = `(() => {
    const search = document.querySelector('form[role="search"]')
    const main = document.querySelector('main')
    if (!search || !main) return null
    const style = getComputedStyle(main)
    const rect = main.getBoundingClientRect()
    return {
      search: Math.round(search.getBoundingClientRect().right),
      content: Math.round(rect.right - parseFloat(style.paddingRight)),
    }
  })()`
  const checkColumn = (label, measured) => {
    if (!measured) throw new Error(`no search field or main region to measure (${label})`)
    const delta = Math.abs(measured.search - measured.content)
    if (delta > 1) {
      throw new Error(
        `the search field is ${delta}px off the content column (${label}): ${JSON.stringify(measured)}`,
      )
    }
  }

  checkColumn('default window', await evaluate(measureColumn))
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1920,
    height: 1080,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await sleep(300)
  checkColumn('1920 wide', await evaluate(measureColumn))
  await send('Emulation.clearDeviceMetricsOverride')
  await sleep(200)

  const requested = [
    '/api/v1/plugins',
    '/api/v1/plugins/sandbox-status',
    '/api/v1/plugins/verifications/verify',
    '/api/v1/plugins/packages',
    '/api/v1/plugins/audit',
    '/api/v1/plugin-schedules',
  ]
  const missingRequests = requested.filter(
    path => !mock.requests.some(entry => entry.method === 'GET' && entry.path === path),
  )
  if (missingRequests.length > 0) {
    throw new Error(`admin page did not request ${JSON.stringify(missingRequests)}`)
  }
  const mutations = [
    { method: 'POST', path: '/api/v1/plugins/packages/install' },
    { method: 'DELETE', path: '/api/v1/plugins/packages/demo-storage/0.2.0' },
    { method: 'POST', path: '/api/v1/plugins/packages/upload' },
    { method: 'DELETE', path: '/api/v1/plugins/demo-storage' },
  ]
  const missingMutations = mutations.filter(
    expected => !mock.requests.some(entry => entry.method === expected.method && entry.path === expected.path),
  )
  if (missingMutations.length > 0) {
    throw new Error(`admin page did not send ${JSON.stringify(missingMutations)}`)
  }
  // The switch must carry `persist=true`; without it the server only changes the
  // running process and the plugin comes back after a restart.
  const persisted = mock.requests.find(
    entry =>
      entry.method === 'POST' &&
      entry.path === '/api/v1/plugins/demo-storage/disable' &&
      entry.query?.includes('persist=true'),
  )
  if (!persisted) {
    throw new Error('the disable switch did not ask the server to persist the change')
  }
  const upload = mock.requests.find(
    entry => entry.method === 'POST' && entry.path === '/api/v1/plugins/packages/upload',
  )
  if (!upload) throw new Error('admin page did not upload the package')
  if (upload.headers['x-localreel-publisher'] !== 'acme') {
    throw new Error(`publisher header was ${upload.headers['x-localreel-publisher']}`)
  }
  if (upload.headers['x-localreel-signature'] !== signature) {
    throw new Error('signature header did not match the form value')
  }
  console.log(JSON.stringify({ ok: true, route: '/admin/plugins', expected, requests: mock.requests.length }))
} finally {
  try {
    if (socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ id: 9999, method: 'Browser.close', params: {} }))
    }
  } catch {
    // best effort
  }
  await sleep(500)
  if (chrome.pid) {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' })
    } else {
      chrome.kill('SIGKILL')
      spawnSync('pkill', ['-f', `user-data-dir=${profile}`], { stdio: 'ignore' })
    }
  }
  await mock.close()
  await rm(profile, { recursive: true, force: true })
}
