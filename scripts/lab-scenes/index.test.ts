import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vite-plus/test'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'
import { cuts, originals, sceneManifest, selectScenes } from './index.ts'

it('pins the NASA originals, credits and distinct offline files', () => {
  expect(sceneManifest.map(({ id }) => id)).toEqual([
    'motion',
    'dark',
    'gradient',
    'speech',
  ])
  expect(new Set(sceneManifest.map(({ path }) => path)).size).toBe(4)
  for (const entry of [...Object.values(originals), ...sceneManifest]) {
    expect(entry.license).toContain('NASA media guidelines')
    expect(new URL(entry.source).hostname).toMatch(/\.nasa\.gov$/)
    expect(entry.sha256).toMatch(/^[a-f0-9]{64}$/)
    expect(entry.bytes).toBeGreaterThan(0)
  }
  expect(cuts.map(({ start }) => start * 12)).toEqual([225, 75, 150])
})

const fixture = {
  ...sceneManifest[0],
  path: 'sample',
  bytes: 3,
  sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
}

it('reads only requested local files and never falls back to acquisition', () => {
  const root = tempFolder('scenes')
  const manifest = [fixture, { ...fixture, id: 'missing', path: 'missing' }]
  writeFileSync(join(root, fixture.path), 'abc')
  expect(selectScenes(root, [fixture.id], manifest)).toEqual([fixture])
  expect(() => selectScenes(root, ['missing'], manifest)).toThrow(/ENOENT/)
  expect(() => selectScenes(root, ['../sample'], manifest)).toThrow(
    'Unknown scene',
  )
})

it('rejects truncation and same-size damage', () => {
  const root = tempFolder('scenes')
  const read = () => selectScenes(root, [fixture.id], [fixture])
  writeFileSync(join(root, fixture.path), 'ab')
  expect(read).toThrow('size mismatch')
  writeFileSync(join(root, fixture.path), 'abd')
  expect(read).toThrow('SHA-256 mismatch')
})
