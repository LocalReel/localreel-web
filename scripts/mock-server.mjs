// Tiny mock LocalReel server used by the browser resume smoke test.
// It serves the built web UI, one mock media row/state, and a 1450s WebM
// fixture, so CI can exercise the real Reels component without a core build.

import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
const distRoot = resolve(here, '..', 'dist')
const fixture = resolve(here, 'fixtures', process.env.MOCK_SAMPLE ?? 'sample.webm')
const posterFixture = resolve(here, 'fixtures', 'sample.jpg')

const media = {
  id: 1,
  uid: 'mock-uid',
  source_id: 1,
  uri: 'file:///mock/sample.webm',
  canonical_path: 'sample.webm',
  filename: 'sample.webm',
  title: 'Mock Reel',
  duration: 1450,
  width: 720,
  height: 1280,
  codec_video: 'vp9',
  codec_audio: null,
  size_bytes: 35526,
  created_at: 0,
  updated_at: 0,
}

const stagedPackages = [
  {
    id: 'demo-storage',
    version: '0.2.0',
    path: 'data/plugins/packages/demo-storage/0.2.0.lrplug',
    metadata: {
      sha256: 'a'.repeat(64),
      publisher: 'acme',
      signature_verified: true,
      staged_at: 0,
    },
  },
]

const series = {
  id: 'demo-series',
  key: 'demo-series',
  title: 'Demo series',
  episode_count: 3,
  watched_count: 0,
  last_media_id: 1,
  last_position: 0,
  last_duration: 1450,
}

/** The folders the library page offers, root last. */
const libraryFolders = [
  { path: 'Show', count: 2, duration: 2900 },
  { path: 'Season 1/Show', count: 1, duration: 1450 },
  { path: '', count: 1, duration: 1450 },
]

/** The console's source list: one folder that the delete test removes. */
const sources = [
  {
    id: 1,
    uri: 'file:///F:/Media/Show',
    kind: 'local',
    enabled: true,
    created_at: 0,
    updated_at: 0,
    archived_at: null,
  },
]

/** Devices paired from this mock; a pairing minted below adds one after a beat. */
const pairedDevices = []
let pairingMints = 0

const seriesEpisodes = [
  { ...media, id: 1, episode: 1, series_id: 'demo-series', series_title: 'Demo series' },
  {
    ...media,
    id: 2,
    title: 'Episode two',
    episode: 2,
    series_id: 'demo-series',
    series_title: 'Demo series',
  },
  {
    ...media,
    id: 3,
    title: 'Episode three',
    episode: 3,
    series_id: 'demo-series',
    series_title: 'Demo series',
  },
]

const state = {
  media_id: 1,
  liked: false,
  favorite: false,
  position: 165,
  duration: 1450,
  updated_at: 0,
}

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webm': 'video/webm',
  '.json': 'application/json',
}

function sendJson(response, status, value) {
  const body = JSON.stringify(value)
  response.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(body),
  })
  response.end(body)
}

async function serveFile(request, response, path, contentType) {
  const info = await stat(path)
  const range = request.headers.range
  if (range && /^bytes=\d*-\d*$/.test(range)) {
    const [startText, endText] = range.slice(6).split('-')
    const start = startText ? Number(startText) : 0
    const end = endText ? Math.min(Number(endText), info.size - 1) : info.size - 1
    if (start > end || start >= info.size) {
      response.writeHead(416, { 'Content-Range': `bytes */${info.size}` })
      response.end()
      return
    }
    response.writeHead(206, {
      'Content-Type': contentType,
      'Content-Length': end - start + 1,
      'Content-Range': `bytes ${start}-${end}/${info.size}`,
      'Accept-Ranges': 'bytes',
    })
    createReadStream(path, { start, end }).pipe(response)
    return
  }
  response.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': info.size,
    'Accept-Ranges': 'bytes',
  })
  createReadStream(path).pipe(response)
}

export async function startMockServer({
  playbackDelay = 0,
  hlsRoot = null,
  emptyFeed = false,
  landscape = false,
} = {}) {
  if (landscape) {
    media.width = 1920
    media.height = 1080
  }
  const requests = []
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1')
    requests.push({
      method: request.method,
      path: url.pathname,
      query: url.search,
      headers: request.headers,
    })
    response.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self' blob:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    )
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('X-Frame-Options', 'DENY')

    try {
      // Since ADR-013 the UI renders a sign-in gate first; without this the
      // smoke test would only ever see the login screen.
      if (url.pathname === '/api/v1/auth/status') {
        sendJson(response, 200, {
          setup_required: false,
            require_sign_in: true,
          authenticated: true,
          user: { id: 1, username: 'owner', role: 'admin' },
          mode: 'server',
        })
        return
      }
      if (url.pathname === '/api/v1/plugins') {
        sendJson(response, 200, {
          plugins: [
            {
              id: 'demo-storage',
              name: 'Demo storage',
              version: '0.1.0',
              permissions: ['fs.read'],
              network: false,
              running: true,
              state: 'running',
              enabled: true,
              restarts: 0,
              generation: 1,
              package: 'demo-storage-0.1.0.lrplug',
              transport: 'stdio',
              sandbox: 'appcontainer',
            },
          ],
        })
        return
      }
      if (url.pathname === '/api/v1/plugins/sandbox-status') {
        sendJson(response, 200, {
          platform: process.platform === 'win32' ? 'windows' : process.platform,
          app_container: true,
          wrapper_present: true,
          unshare_present: false,
        })
        return
      }
      if (url.pathname === '/api/v1/plugins/verifications') {
        sendJson(response, 200, {
          entries: [
            {
              id: 2,
              plugin_id: 'demo-storage',
              plugin_version: '0.1.0',
              package_sha256: 'a'.repeat(64),
              publisher: 'acme',
              public_key_fingerprint: 'b'.repeat(64),
              signature_verified: true,
              at: 0,
              chain_hash: 'c'.repeat(64),
            },
          ],
        })
        return
      }
      if (url.pathname === '/api/v1/plugins/verifications/verify') {
        sendJson(response, 200, {
          checked: 1,
          valid: true,
          broken_at: null,
          anchored: true,
          anchor_valid: true,
        })
        return
      }
      if (url.pathname === '/api/v1/plugins/verifications/anchor') {
        sendJson(response, 200, {
          anchor: {
            chain_hash: 'd'.repeat(64),
            signature: 'e'.repeat(128),
            public_key: 'f'.repeat(64),
            at: 0,
          },
        })
        return
      }
      if (url.pathname === '/api/v1/plugin-schedules') {
        if (request.method === 'DELETE') {
          sendJson(response, 200, { deleted: true })
          return
        }
        sendJson(response, 200, {
          schedules: [
            {
              id: 1,
              plugin_id: 'demo-storage',
              plugin_version: '0.1.0',
              interval_secs: 3600,
              payload: 'null',
              next_run_at: Math.floor(Date.now() / 1000) + 3600,
              last_run_at: Math.floor(Date.now() / 1000) - 3600,
              last_error: null,
              enabled: true,
            },
          ],
        })
        return
      }
      if (url.pathname.startsWith('/api/v1/plugin-schedules/')) {
        sendJson(response, 200, { deleted: true })
        return
      }
      if (/^\/api\/v1\/plugins\/[^/]+\/blobs$/.test(url.pathname)) {
        sendJson(response, 200, {
          blobs: [
            { name: 'library.json', size: 2048, digest: 'a'.repeat(64), updated_at: 0 },
          ],
          usage: 2048,
        })
        return
      }
      if (/^\/api\/v1\/plugins\/[^/]+\/(enable|disable)$/.test(url.pathname)) {
        sendJson(response, 200, { ok: true, persisted: true })
        return
      }
      if (/^\/api\/v1\/plugins\/[^/]+$/.test(url.pathname) && request.method === 'DELETE') {
        sendJson(response, 200, { ok: true, config_removed: true, package_removed: true })
        return
      }
      if (/^\/api\/v1\/plugins\/[^/]+\/restart$/.test(url.pathname)) {
        sendJson(response, 200, { ok: true })
        return
      }
      if (url.pathname === '/api/v1/plugins/packages') {
        sendJson(response, 200, { packages: stagedPackages })
        return
      }
      if (url.pathname === '/api/v1/plugins/packages/install') {
        if (request.method === 'POST') {
          sendJson(response, 200, { restart_required: true })
          return
        }
      }
      if (url.pathname === '/api/v1/plugins/packages/upload') {
        sendJson(response, 200, {
          // A real manifest declares what it wants; the install summary shows
          // those requests before anything is granted.
          manifest: {
            id: 'upload-demo',
            version: '0.1.0',
            capabilities: [{ name: 'fs.read', scope: {} }],
            permissions: ['fs.read'],
          },
          signature_verified: false,
        })
        return
      }
      if (url.pathname.startsWith('/api/v1/plugins/packages/')) {
        if (request.method === 'DELETE') {
          const [, , , , , id, version] = url.pathname.split('/')
          const index = stagedPackages.findIndex(
            item => item.id === id && item.version === version,
          )
          if (index >= 0) stagedPackages.splice(index, 1)
        }
        sendJson(response, 200, { deleted: true })
        return
      }
      if (url.pathname === '/api/v1/plugins/audit') {
        sendJson(response, 200, {
          entries: [
            {
              id: 1,
              plugin_id: 'demo-storage',
              permission: null,
              action: 'package.install',
              detail: 'version=0.2.0 signature_verified=true',
              at: 0,
              capability: null,
              scope_digest: null,
              result: 'installed',
              bytes_in: null,
              bytes_out: null,
              duration_ms: null,
              request_id: null,
              job_id: null,
              user_id: 1,
            },
          ],
        })
        return
      }
      if (url.pathname === '/api/v1/feed') {
        if (emptyFeed) {
          sendJson(response, 200, { items: [] })
          return
        }
        sendJson(response, 200, {
          items: [
            {
              id: media.id,
              title: media.title,
              filename: media.filename,
              series_key: null,
              series_title: null,
              episode: null,
              width: media.width,
              height: media.height,
              duration: media.duration,
              position: state.position,
              finished: false,
              favorite: state.favorite,
              liked: state.liked,
              playback: 'direct',
              next_id: 2,
              created_at: 0,
              thumbnail_path: 'sample.jpg',
            },
          ],
          total: 1,
        })
        return
      }
      if (url.pathname === '/api/v1/media') {
        // The library page asks by folder. `folder` present with an empty value
        // is the root folder, which is a different question from no folder.
        const folder = url.searchParams.get('folder')
        if (folder === null) {
          sendJson(response, 200, { items: [media], total: 1, next_cursor: null })
          return
        }
        const match = libraryFolders.find(entry => entry.path === folder)
        sendJson(response, 200, {
          items: match ? [media] : [],
          total: match ? match.count : 0,
          next_cursor: null,
        })
        return
      }
      if (url.pathname === '/api/v1/admin/config' && request.method === 'GET') {
        sendJson(response, 200, {
          host: '0.0.0.0', port: 3001, mode: 'server', allow_remote: true,
          require_sign_in: true, require_sign_in_forced: true,
          lan: true, loopback_only: false, lan_address: '192.0.2.7:3001',
        })
        return
      }
      if (url.pathname === '/api/v1/pairing' && request.method === 'POST') {
        pairingMints += 1
        const now = Math.floor(Date.now() / 1000)
        // The phone is not the browser: a real pairing arrives a moment later,
        // from a different device, which is exactly what the page has to notice.
        setTimeout(() => {
          pairedDevices.push({
            id: 900 + pairingMints,
            name: 'Pixel 8',
            username: 'owner',
            role: 'member',
            created_at: now,
            expires_at: now + 2_592_000,
            last_used_at: now,
            user_agent: 'LocalReel · Android',
          })
        }, 1200)
        sendJson(response, 200, {
          code: 'NVEP-QUFX',
          expires_at: now + 120,
          url: 'http://192.0.2.7:3001',
          address: 'http://192.0.2.7:3001',
          user: { id: 1, username: 'owner' },
          qr_svg:
            '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="120" height="120" fill="#000"/></svg>',
        })
        return
      }
      if (url.pathname === '/api/v1/admin/devices' && request.method === 'GET') {
        sendJson(response, 200, { items: pairedDevices })
        return
      }
      // The console's sources page: one folder, and the delete flow that has to
      // empty the list when it removes rather than archives.
      if (url.pathname === '/api/v1/sources' && request.method === 'GET') {
        sendJson(response, 200, sources)
        return
      }
      const sourceMatch = url.pathname.match(/^\/api\/v1\/sources\/(\d+)$/)
      if (sourceMatch && request.method === 'DELETE') {
        const id = Number(sourceMatch[1])
        const index = sources.findIndex(entry => entry.id === id)
        const dryRun = url.searchParams.get('dry_run') === 'true'
        const deleteMedia = url.searchParams.get('delete_media') === 'true'
        const report = {
          source_id: id,
          source_uri: index >= 0 ? sources[index].uri : '',
          dry_run: dryRun,
          archived: !deleteMedia,
          media_count: 3,
          state_count: 2,
          variant_count: 2,
          deleted_files: 0,
        }
        if (!dryRun && index >= 0) {
          if (deleteMedia) sources.splice(index, 1)
          else sources[index].archived_at = 1790000000
        }
        sendJson(response, 200, report)
        return
      }
      if (url.pathname === '/api/v1/library/folders') {
        sendJson(response, 200, {
          folders: libraryFolders,
          total: { clips: 4, duration: 5800 },
        })
        return
      }
      if (url.pathname === '/api/v1/media/1/state') {
        if (request.method === 'POST' || request.method === 'PUT') {
          let body = ''
          for await (const chunk of request) body += chunk
          if (body) Object.assign(state, JSON.parse(body))
        }
        sendJson(response, 200, state)
        return
      }
      if (/^\/api\/v1\/media\/[12]$/.test(url.pathname)) {
        // The player reads `series_id` from here to fill its episode sheet, so
        // the fixture answers as a member of the demo series.
        const mediaId = Number(url.pathname.split('/').at(-1))
        sendJson(response, 200, {
          ...media,
          id: mediaId,
          series_id: series.id,
          series_key: series.key,
          series_title: series.title,
          episode: mediaId,
        })
        return
      }
      if (url.pathname === '/api/v1/media/2/state') {
        sendJson(response, 200, { ...state, media_id: 2, position: 40 })
        return
      }
      if (url.pathname === '/api/v1/media/2/tracks') {
        sendJson(response, 200, [])
        return
      }
      if (/^\/api\/v1\/media\/[12]\/playback$/.test(url.pathname)) {
        if (playbackDelay) await new Promise(resolve => setTimeout(resolve, playbackDelay))
        sendJson(response, 200, hlsRoot
          ? { mode: 'hls', url: '/fixture-hls/index.m3u8' }
          : { mode: 'direct', url: '/sample.webm' })
        return
      }
      if (url.pathname === '/api/v1/health') {
        sendJson(response, 200, { status: 'ok', version: 'mock', media_count: 1 })
        return
      }
      if (url.pathname === '/api/v1/media/1/tracks') {
        sendJson(response, 200, [])
        return
      }
      if (hlsRoot && /^\/fixture-hls\/(index\.m3u8|segment\d+\.ts)$/.test(url.pathname)) {
        await serveFile(request, response, join(hlsRoot, url.pathname.split('/').at(-1)),
          url.pathname.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : 'video/mp2t')
        return
      }
      if (url.pathname === '/sample.webm') {
        await serveFile(request, response, fixture, 'video/webm')
        return
      }
      if (url.pathname === '/api/v1/collections') {
        sendJson(response, 200, {
          collections: [
            {
              id: 'demo-plugin:mock-picks',
              plugin_id: 'demo-plugin',
              title: 'Mock picks',
              order: 10,
              count: 1,
              enabled: true,
            },
          ],
        })
        return
      }
      if (url.pathname === '/api/v1/admin/collections') {
        sendJson(response, 200, {
          collections: [
            {
              id: 'demo-plugin:mock-picks',
              plugin_id: 'demo-plugin',
              title: 'Mock picks',
              order: 10,
              count: 1,
              enabled: true,
            },
          ],
        })
        return
      }
      if (url.pathname.startsWith('/api/v1/admin/collections/')) {
        sendJson(response, 200, { ok: true, changed: true, removed: true })
        return
      }
      if (url.pathname === '/api/v1/series') {
        sendJson(response, 200, { items: [series], total: 1 })
        return
      }
      // The player asks for the series behind the current item to fill its
      // episode sheet; without this the panel has nothing to list.
      if (url.pathname.startsWith('/api/v1/series/')) {
        sendJson(response, 200, { series, episodes: seriesEpisodes })
        return
      }
      if (url.pathname === '/api/v1/events') {
        // The real server keeps this open; a 204 tells EventSource to stop
        // retrying, which is what a smoke test wants.
        response.writeHead(204)
        response.end()
        return
      }
      if (url.pathname === '/api/v1/admin/devices') {
        sendJson(response, 200, {
          items: [
            {
              id: 'mock-device',
              user_id: 1,
              username: 'owner',
              role: 'admin',
              name: 'Pixel · LocalReel Android',
              created_at: 0,
              expires_at: 4102444800,
              last_used_at: 0,
              user_agent: 'LocalReel Android',
            },
          ],
          total: 1,
        })
        return
      }
      if (url.pathname.startsWith('/api/v1/admin/devices/')) {
        sendJson(response, 200, { revoked: true })
        return
      }
      if (url.pathname === '/api/v1/admin/health') {
        sendJson(response, 200, {
          name: 'LocalReel',
          status: 'ok',
          version: 'mock',
          mode: 'server',
          database: true,
          ffmpeg: true,
          ffmpeg_capability: 'full',
          hwaccel: null,
          media_count: 1,
          data_dir: '/tmp',
          thumbnail_dir: '/tmp',
          transcode_dir: '/tmp',
          watchers: { enabled: true, active: 0, skipped: [] },
          transcodes: { running: 0, queued: 0, limit: 2, sessions: 0 },
          jobs: [],
        })
        return
      }
      if (url.pathname.startsWith('/api/')) {
        sendJson(response, 404, { error: { code: 'not_found', message: `${url.pathname} not found` } })
        return
      }

      // A real poster for the Reels backdrop; without one the layout checks
      // would only ever see the black fallback.
      if (url.pathname === '/thumbnails/sample.jpg') {
        await serveFile(request, response, posterFixture, 'image/jpeg')
        return
      }

      // SPA fallback: the server answers any HTML path with the shell, so a
      // client route survives a reload. Mirrors `spa_fallback` in the core.
      const hasExtension = /\.[a-z0-9]{2,5}$/i.test(url.pathname)
      const pathname = hasExtension ? url.pathname : '/index.html'
      const file = resolve(distRoot, `.${pathname}`)
      if (!file.startsWith(distRoot + sep) && file !== join(distRoot, 'index.html')) {
        sendJson(response, 403, { error: 'forbidden' })
        return
      }
      await serveFile(request, response, file, mime[extname(file)] ?? 'application/octet-stream')
    } catch (error) {
      sendJson(response, 404, { error: String(error) })
    }
  })

  await new Promise((resolveListen, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolveListen)
  })
  const { port } = server.address()
  return {
    server,
    port,
    requests,
    close: () => new Promise(resolveClose => server.close(resolveClose)),
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { port } = await startMockServer()
  console.log(`mock LocalReel listening on http://127.0.0.1:${port}/reels`)
}
