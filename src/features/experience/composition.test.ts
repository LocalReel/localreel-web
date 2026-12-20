import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  initialLanding,
  landingPath,
  navAllowed,
  pageAllowsSection,
  searchDestination,
  visibleNavItems,
} from './composition.ts'

test('package composition drives landing and navigation, never an unknown startup route', () => {
  assert.equal(landingPath('home'), '/')
  assert.equal(landingPath('library'), '/library')
  assert.equal(landingPath('reels'), '/reels')
  assert.equal(landingPath(undefined), '/')
  assert.equal(initialLanding('home', 'library'), '/library')
  assert.equal(initialLanding('home', 'reels'), '/reels')
  assert.equal(initialLanding('library', 'library'), null)
  assert.equal(initialLanding('home', 'home'), null)
  assert.equal(navAllowed(undefined, 'home'), true)
  const library = ['library', 'show', 'watch', 'settings']
  assert.equal(navAllowed(library, 'home'), false)
  assert.equal(navAllowed(library, 'reels'), false)
  assert.equal(navAllowed(library, 'library'), true)
  assert.equal(navAllowed(['reels', 'show', 'watch', 'settings'], 'library'), false)
})

test('navigation and search only expose routes rendered by the selected package', () => {
  const items = [
    { route: 'home', to: '/' },
    { route: 'library', to: '/library' },
    { route: 'reels', to: '/reels' },
    { route: 'settings', to: '/settings' },
    { route: 'admin.jobs', to: '/admin/jobs', adminOnly: true },
  ]
  const reels = ['reels', 'show', 'watch', 'settings']
  assert.deepEqual(visibleNavItems(items, reels, false).map(item => item.route), ['reels', 'settings'])
  assert.deepEqual(visibleNavItems(items, reels, true).map(item => item.route), ['reels', 'settings', 'admin.jobs'])
  assert.deepEqual(visibleNavItems(items, undefined, false).map(item => item.route), ['home', 'library', 'reels', 'settings'])
  assert.equal(searchDestination(reels, 'reels'), '/reels')
  assert.equal(searchDestination(['library', 'watch', 'settings'], 'library'), '/library')
  assert.equal(searchDestination(['home', 'library', 'settings'], 'home'), '/library')
  assert.equal(searchDestination(undefined, 'home'), '/library')
})

test('package page sections control rendered settings and plugin panels', () => {
  const full = { routes: ['settings', 'plugins'], start: 'settings', extensions: ['plugins'], pages: {} }
  assert.equal(pageAllowsSection(full, 'settings', 'playback'), true)
  assert.equal(pageAllowsSection(null, 'plugins', 'trust'), true)
  assert.equal(pageAllowsSection(null, 'watch', 'meta'), true)
  const restricted = {
    ...full,
    pages: {
      home: { sections: ['newest'], desktopSections: ['recent'] },
      library: { sections: ['results'] },
      reels: { sections: ['feed'] },
      settings: { sections: ['playback', 'account'] },
      show: { sections: ['episodes'] },
      watch: { sections: ['player', 'rail'] },
      plugins: { sections: ['installed', 'trust'] },
    },
  }
  assert.equal(pageAllowsSection(restricted, 'home', 'newest'), true)
  assert.equal(pageAllowsSection(restricted, 'home', 'continue'), false)
  assert.equal(pageAllowsSection(restricted, 'home', 'spotlight', 'desktop'), false)
  assert.equal(pageAllowsSection(restricted, 'home', 'recent', 'desktop'), true)
  assert.equal(pageAllowsSection(restricted, 'library', 'results'), true)
  assert.equal(pageAllowsSection(restricted, 'library', 'filters'), false)
  assert.equal(pageAllowsSection(restricted, 'reels', 'feed'), true)
  assert.equal(pageAllowsSection(restricted, 'reels', 'navigation'), false)
  assert.equal(pageAllowsSection(restricted, 'settings', 'playback'), true)
  assert.equal(pageAllowsSection(restricted, 'settings', 'appearance'), false)
  assert.equal(pageAllowsSection(restricted, 'show', 'episodes'), true)
  assert.equal(pageAllowsSection(restricted, 'show', 'details'), false)
  assert.equal(pageAllowsSection(restricted, 'watch', 'player'), true)
  assert.equal(pageAllowsSection(restricted, 'watch', 'meta'), false)
  assert.equal(pageAllowsSection(restricted, 'watch', 'rail'), true)
  assert.equal(pageAllowsSection(restricted, 'plugins', 'installed'), true)
  assert.equal(pageAllowsSection(restricted, 'plugins', 'experiences'), false)
})
