#!/usr/bin/env node
// Verify the vendored design output before it is used.
//
// The web repository cannot regenerate these files — the token sources live in
// `localreel-design` — so the only thing it can do is prove that what it ships
// is exactly what the generator emitted: no hand edit, no truncated copy, no
// forgotten file.
//
//   node scripts/check-design.mjs

import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const vendor = join(root, 'vendor', 'design')

const manifest = JSON.parse(await readFile(join(vendor, 'manifest.json'), 'utf8'))

const problems = []
for (const [name, expected] of Object.entries(manifest.files)) {
  const actual = await readFile(join(vendor, name), 'utf8').catch(() => null)
  if (actual === null) {
    problems.push(`missing: ${name}`)
    continue
  }
  const digest = createHash('sha256').update(actual).digest('hex')
  if (digest !== expected) problems.push(`modified: ${name}`)
}

// The faces are binary, so they are absent from the text manifest. A missing one
// fails quietly at runtime — the wordmark just falls back to a sans face — so
// check them here, by name, against the stylesheet that references them.
const fontCss = await readFile(join(vendor, 'css', 'fonts.css'), 'utf8').catch(() => '')
const faces = [...fontCss.matchAll(/url\('\.\/([^']+\.woff2)'\)/g)].map(match => match[1])
for (const face of faces) {
  const file = await readFile(join(vendor, 'css', face)).catch(() => null)
  if (file === null) problems.push(`missing face: ${face}`)
  else if (file.length < 1024) problems.push(`truncated face: ${face} (${file.length} bytes)`)
}

if (problems.length > 0) {
  console.error('vendor/design does not match its manifest:')
  for (const problem of problems) console.error(`  ${problem}`)
  console.error('\nRe-vendor from localreel-design (`node build.mjs`, then copy dist/).')
  process.exit(1)
}

console.log(
  `vendor/design verified: ${Object.keys(manifest.files).length} files, ` +
    `${faces.length} faces, token hash ${manifest.tokenHash.slice(0, 12)}`,
)
