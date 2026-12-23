// The extension's files (#3116): `pnpm extension:build` writes the unpacked
// folder and the ZIP for the Chrome Web Store in `dist/`. The e2e builds one
// for its own host (`frontend/e2e/extension.ts`).

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { manifest, PRODUCTION, rules, type Reach } from './manifest.ts'
import { zip } from './zip.ts'

const HOME = resolve(import.meta.dirname, '..')

const read = (file: string) => readFileSync(join(HOME, file))
const json = (value: unknown) =>
  Buffer.from(JSON.stringify(value, null, 2) + '\n')

export function extensionFiles(reach: Reach): Record<string, Buffer> {
  const { version } = JSON.parse(read('package.json').toString()) as {
    version: string
  }
  return {
    'manifest.json': json(manifest(reach, version)),
    'rules.json': json(rules(reach)),
    'presence.js': read('src/presence.js'),
    'icon-128.png': read('store/icon-128.png'),
  }
}

/** Writes the unpacked extension in `folder`. */
export function writeExtension(folder: string, reach: Reach) {
  mkdirSync(folder, { recursive: true })
  for (const [name, content] of Object.entries(extensionFiles(reach)))
    writeFileSync(join(folder, name), content)
}

if (import.meta.main) {
  const dist = join(HOME, 'dist')
  writeExtension(join(dist, 'unpacked'), PRODUCTION)
  writeFileSync(
    join(dist, 'finder-extension.zip'),
    zip(extensionFiles(PRODUCTION)),
  )
  console.log(`Wrote ${dist}`)
}
