import assert from 'node:assert/strict'
import test from 'node:test'

import {
  DEFAULT_PLAYER_PREFERENCES,
  normalizePlayerPreferences,
} from './preferences.ts'

test('an empty store gets the shipped defaults', () => {
  assert.deepEqual(normalizePlayerPreferences(null), DEFAULT_PLAYER_PREFERENCES)
  assert.deepEqual(normalizePlayerPreferences({}), DEFAULT_PLAYER_PREFERENCES)
})

test('a valid store survives normalisation', () => {
  const stored = {
    feedMuted: false,
    watchMuted: true,
    watchRate: 1.5,
    watchVolume: 0.4,
    playbackMode: 'compatible',
    autoFallback: false,
    autoNext: false,
    keepAwake: false,
  }
  assert.deepEqual(normalizePlayerPreferences(stored), stored)
})

test('the volume stays inside 0–1', () => {
  assert.equal(normalizePlayerPreferences({ watchVolume: 2 }).watchVolume, 1)
  assert.equal(normalizePlayerPreferences({ watchVolume: -1 }).watchVolume, 0)
  assert.equal(normalizePlayerPreferences({ watchVolume: 'loud' }).watchVolume, 1)
  assert.equal(normalizePlayerPreferences({ watchVolume: 0.35 }).watchVolume, 0.35)
})

test('unknown playback modes and non-boolean switches fall back', () => {
  const normalized = normalizePlayerPreferences({
    playbackMode: 'hls-everything',
    feedMuted: 'yes',
    autoNext: 0,
  })
  assert.equal(normalized.playbackMode, 'auto')
  assert.equal(normalized.feedMuted, DEFAULT_PLAYER_PREFERENCES.feedMuted)
  assert.equal(normalized.autoNext, DEFAULT_PLAYER_PREFERENCES.autoNext)
})

test('a rate the player does not offer falls back to 1x', () => {
  assert.equal(normalizePlayerPreferences({ watchRate: 3 }).watchRate, 1)
  assert.equal(normalizePlayerPreferences({ watchRate: 'fast' }).watchRate, 1)
  assert.equal(normalizePlayerPreferences({ watchRate: 2 }).watchRate, 2)
})
