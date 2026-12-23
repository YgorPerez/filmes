import { symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'
import type { BuiltMap } from '../server/source-maps.ts'
import { closeMap, openMap, publicKeyOf, sealClosed } from './map-box.ts'

const MAP: BuiltMap = {
  version: 3,
  file: 'page.js',
  sourceRoot: '',
  mappings: 'AAAA',
  sources: ['frontend/src/a-page.tsx'],
  sourcesContent: [],
  names: [],
  functions: {},
}

test('a map that crosses a run of a public repository opens only with the secret, whole', () => {
  const box = closeMap(MAP, publicKeyOf('the secret'))
  expect(box.toString('latin1')).not.toContain('a-page')
  expect(openMap(box, 'the secret')).toEqual(MAP)
  expect(() => openMap(box, 'another')).toThrow(/authenticate/)
  // What the job holding the public key has: it is no key to open with.
  expect(() => openMap(box, publicKeyOf('the secret'))).toThrow(/authenticate/)
  box[50]! ^= 1
  expect(() => openMap(box, 'the secret')).toThrow(/authenticate/)
})

test('a link that the build left is not followed', () => {
  const [folder, outside] = [tempFolder('maps'), tempFolder('outside')]
  writeFileSync(join(outside, 'file'), 'private')
  symlinkSync(join(outside, 'file'), join(folder, 'page.js'))
  expect(() => sealClosed(folder, 'the secret')).toThrow(/not a plain file/)
})
