// The desktop player's seek bar has to sit where the picture ends.
//
// It used to be drawn at the bottom of a frame that stopped above the metadata
// column while a portrait video overflowed past it, so the bar floated in the
// middle of the screen. This gate opens the watch page in a 1282×821 window with
// a portrait clip (MOCK_SAMPLE=portrait.webm) and measures: the controls and the
// bar touch the bottom of the window, the bar spans the full width, the row sits
// above the bar, and the video stays inside its frame.
//
// Run with `npm run test:watch-player` (needs `npm run build` first); set SHOT to
// keep a PNG of the player.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.MOCK_SAMPLE = process.env.MOCK_SAMPLE ?? 'portrait.webm'
const { startMockServer } = await import('./mock-server.mjs')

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
const debugPort = 9425
const profile = await mkdtemp(join(tmpdir(), 'localreel-watch-'))
const chrome = spawn(
  chromePath,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--no-first-run',
    '--autoplay-policy=no-user-gesture-required',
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

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1282,
    height: 821,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source:
      "try { localStorage.setItem('localreel.lang', 'zh'); localStorage.setItem('localreel.ui', JSON.stringify({ lang: 'zh', theme: 'dark' })) } catch {}",
  })
  await send('Page.navigate', { url: `${base}/watch/1` })
  await sleep(2600)
  // The controls fade with the pointer; put it near the bottom of the window.
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 640, y: 800 })
  await sleep(700)

  const geometry = await evaluate(`(() => {
    const rect = selector => {
      const node = document.querySelector(selector)
      if (!node) return null
      const box = node.getBoundingClientRect()
      return {
        top: Math.round(box.top), bottom: Math.round(box.bottom),
        left: Math.round(box.left), right: Math.round(box.right),
        width: Math.round(box.width), height: Math.round(box.height),
      }
    }
    const video = document.querySelector('video')
    const track = document.querySelector('[class*="barTrack"]')
    const videoStyle = video ? getComputedStyle(video) : null
    return {
      viewport: { width: innerWidth, height: innerHeight },
      html: { clientWidth: document.documentElement.clientWidth },
      computed: (() => {
        const pick = (selector, props) => {
          const node = document.querySelector(selector)
          if (!node) return null
          const style = getComputedStyle(node)
          return Object.fromEntries(props.map(prop => [prop, style[prop]]))
        }
        return {
          video: videoStyle
            ? {
                width: videoStyle.width,
                height: videoStyle.height,
                objectFit: videoStyle.objectFit,
                maxHeight: videoStyle.maxHeight,
              }
            : null,
          stage: pick('[class*="stage"]', ['display', 'alignItems', 'width']),
          watchBody: pick('[class*="watchBody"]', [
            'display',
            'width',
            'maxWidth',
            'gridTemplateColumns',
            'alignSelf',
          ]),
          mainColumn: pick('[class*="mainColumn"]', ['width', 'maxWidth', 'flex']),
        }
      })(),
      stage: rect('[class*="stage"]'),
      watchBody: rect('[class*="watchBody"]'),
      mainColumn: rect('[class*="mainColumn"]'),
      frame: rect('[class*="frame"]'),
      video: rect('video'),
      videoSize: video ? { width: video.videoWidth, height: video.videoHeight } : null,
      controls: rect('[class*="controls"]'),
      bar: rect('[role="slider"]'),
      row: rect('[class*="row"]'),
      back: rect('[class*="backButton"]'),
      frameRadius: (() => {
        const node = document.querySelector('[class*="frame"]')
        return node ? getComputedStyle(node).borderRadius : null
      })(),
      track: track ? getComputedStyle(track) : null,
    }
  })()`)
  if (!geometry.frame || !geometry.bar || !geometry.row || !geometry.controls) {
    throw new Error(`player chrome is missing: ${JSON.stringify(geometry)}`)
  }
  const { frame, video, controls, bar, row } = geometry
  check('the player is inset from the top of the window', Math.abs(frame.top - 64) <= 2, `${frame.top} vs 64`)
  check('the player is inset from the left and right', Math.abs(frame.left - 24) <= 2, `${frame.left} vs 24`)
  check('the back control sits above the picture', geometry.back != null && geometry.back.bottom <= frame.top, `${JSON.stringify(geometry.back)} vs ${frame.top}`)
  check('the player is a rounded card', Number.parseFloat(String(geometry.frameRadius)) >= 8, String(geometry.frameRadius))
  check('the bar sits on the card’s bottom edge', Math.abs(bar.bottom - frame.bottom) <= 2, `${bar.bottom} vs ${frame.bottom}`)
  check('the controls sit on the card’s bottom edge', Math.abs(controls.bottom - frame.bottom) <= 2, `${controls.bottom} vs ${frame.bottom}`)
  check(
    'the bar spans the picture column',
    Math.abs(bar.left - frame.left) <= 1 && Math.abs(bar.right - frame.right) <= 1,
    `${bar.left}..${bar.right} of frame ${frame.left}..${frame.right}`,
  )
  check('the row sits above the bar', row.bottom <= bar.top + 1, `${row.bottom} vs ${bar.top}`)
  check('the video stays inside its frame', video.bottom <= frame.bottom + 1 && video.top >= frame.top - 1, `video ${video.top}..${video.bottom}, frame ${frame.top}..${frame.bottom}`)
  check('the frame ends with the picture', Math.abs(frame.bottom - video.bottom) <= 2, `frame ${frame.bottom}, video ${video.bottom}`)
  check('a portrait clip is letterboxed, not cropped', geometry.videoSize?.height > geometry.videoSize?.width, JSON.stringify(geometry.videoSize))

  // Fullscreen is a toggle: the same button that enters has to leave, or the
  // only way out is Esc. Headless Chrome will not honour the real Fullscreen
  // API, so the two calls are stubbed and the click is still a trusted one; what
  // this proves is the wiring — which call the button makes in which state.
  const clickAt = async point => {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y })
    // The controls fade back in on pointer movement; wait for the render before
    // pressing, or the click lands on the video overlay underneath.
    await sleep(350)
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 })
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 })
  }
  const controlAt = label => evaluate(`(() => {
    const button = [...document.querySelectorAll('button')].find(node => node.getAttribute('aria-label') === ${JSON.stringify(label)})
    if (!button) return null
    const rect = button.getBoundingClientRect()
    return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) }
  })()`)
  if (await evaluate('document.fullscreenEnabled')) {    const stubbed = await evaluate(`(() => {
      window.__fsCalls = []
      window.__fsState = null
      Element.prototype.requestFullscreen = function () {
        window.__fsCalls.push('enter')
        return Promise.resolve()
      }
      document.exitFullscreen = () => {
        window.__fsCalls.push('exit')
        return Promise.resolve()
      }
      try {
        Object.defineProperty(document, 'fullscreenElement', {
          configurable: true,
          get: () => window.__fsState,
        })
      } catch (error) {
        return String(error)
      }
      return true
    })()`)
    if (stubbed === true) {
      const enter = await controlAt('全屏')
      if (enter) {
        await clickAt(enter)
        await sleep(400)
        check('the button asks for fullscreen', (await evaluate('window.__fsCalls')).includes('enter'))
        // The browser would raise this event when it actually goes fullscreen.
        await evaluate(`(() => {
          window.__fsState = document.body
          document.dispatchEvent(new Event('fullscreenchange'))
        })()`)
        await sleep(300)
        const exit = await controlAt('退出全屏')
        check('the button becomes an exit control', exit != null)
        if (exit) {
          await clickAt(exit)
          await sleep(400)
          check('the same button asks to leave fullscreen', (await evaluate('window.__fsCalls')).includes('exit'))
        }
      }
    } else {
      console.log(`  fullscreen stub unavailable: ${stubbed}`)
    }
  }

  // A menu opened from the player is portalled to <body>, outside the player's
  // data-theme="dark" scope; it still has to come out dark.
  const rateButton = await controlAt('播放倍速')
  if (rateButton) {
    await clickAt(rateButton)
    await sleep(500)
    const menuBackground = await evaluate(`(() => {
      const menu = document.querySelector('[role="menu"]')
      return menu ? getComputedStyle(menu).backgroundColor : null
    })()`)
    const channels = String(menuBackground ?? '').match(/\d+/g)?.map(Number) ?? []
    const luminance = channels.length >= 3
      ? (0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]) / 255
      : 1
    check('the rate menu is dark like the player', luminance < 0.3, String(menuBackground))
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    await sleep(300)
  }

  const shot = process.env.SHOT
  if (shot) {
    const { data } = await send('Page.captureScreenshot', { format: 'png' })
    await writeFile(shot, Buffer.from(data, 'base64'))
    console.log(`  screenshot: ${shot}`)
  }
  // The metadata column starts below the picture; a second shot is the only way
  // to look at the title/actions row without a human scrolling for it.
  if (process.env.SHOT_META) {
    await evaluate('window.scrollTo(0, Math.min(900, document.body.scrollHeight))')
    await sleep(400)
    const { data } = await send('Page.captureScreenshot', { format: 'png' })
    await writeFile(process.env.SHOT_META, Buffer.from(data, 'base64'))
    console.log(`  meta screenshot: ${process.env.SHOT_META}`)
  }

  // A phone is the other place this row is drawn: the chips that do not fit
  // have to leave rather than push the fullscreen button off the screen.
  await send('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 2,
    mobile: true,
  })
  await sleep(900)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 195, y: 700 })
  await sleep(500)
  const phone = await evaluate(`(() => {
    const row = document.querySelector('[class*="row"]')
    const bar = document.querySelector('[role="slider"]')
    const frame = document.querySelector('[class*="frame"]')
    const box = frame ? frame.getBoundingClientRect() : null
    return {
      row: row ? { scrollWidth: row.scrollWidth, clientWidth: row.clientWidth } : null,
      barBottom: bar ? Math.round(bar.getBoundingClientRect().bottom) : null,
      frameBottom: box ? Math.round(box.bottom) : null,
      frameLeft: box ? Math.round(box.left) : null,
      frameTop: box ? Math.round(box.top) : null,
      height: innerHeight,
    }
  })()`)
  check('the controls fit a phone width', phone.row != null && phone.row.scrollWidth <= phone.row.clientWidth + 1, JSON.stringify(phone.row))
  // A phone has no window chrome to clear, so the picture stays edge to edge.
  check('the picture stays edge to edge on a phone', phone.frameLeft === 0 && phone.frameTop === 0, JSON.stringify({ left: phone.frameLeft, top: phone.frameTop }))
  // On a phone the picture ends above the window bottom (a portrait clip at full
  // width is shorter than the screen); the bar follows the picture.
  check('the bar ends with the picture on a phone', phone.barBottom != null && phone.frameBottom != null && Math.abs(phone.barBottom - phone.frameBottom) <= 2, `${phone.barBottom} vs frame ${phone.frameBottom}`)

  if (failures.length) {
    throw new Error(`${failures.length} check(s) failed:\n${failures.join('\n')}`)
  }
  console.log(JSON.stringify({ ok: true, bar, row, frame }))
} finally {
  socket?.close()
  chrome.kill()
  await mock.close()
}
