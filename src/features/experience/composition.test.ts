import { test } from 'node:test'
import assert from 'node:assert/strict'

import { initialLanding, landingPath, navAllowed } from './composition.ts'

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
