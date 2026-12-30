import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { expect, it, vi } from 'vite-plus/test'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'
import {
  parseManifest,
  installLibrary,
  verifyLibrary,
  type LibraryManifest,
} from './index.ts'

function fixture() {
  const root = tempFolder('lab-library')
  const cache = join(root, 'cache')
  const source = join(root, 'media')
  mkdirSync(join(source, 'clips'), { recursive: true })
  const entries = ['one', 'two'].map((id) => {
    const path = 'clips/' + id + '.bin'
    const data = Buffer.alloc(1024 * 1024 + 3, id)
    writeFileSync(join(source, path), data)
    return {
      id,
      path,
      bytes: data.length,
      sha256: createHash('sha256').update(data).digest('hex'),
      license: 'CC0',
      source: 'https://example.invalid/' + id,
    }
  })
  const manifest: LibraryManifest = { version: 1, entries }
  return { cache, source, manifest, entries }
}

it('publishes a single complete copy across concurrent installers', async () => {
  const { manifest, source, cache, entries } = fixture()
  const run = () =>
    new Promise<string>((resolve, reject) => {
      const worker = new Worker(
        `
      const {workerData, parentPort} = require('node:worker_threads')
      import(workerData.url).then(({installLibrary})=>{
        parentPort.postMessage(installLibrary(...workerData.args))
      })
    `,
        {
          eval: true,
          workerData: {
            url: new URL('./index.ts', import.meta.url).href,
            args: [manifest, source, cache],
          },
        },
      )
      worker.on('error', reject)
      let directory: string
      worker.on('message', (value) => {
        directory = value
      })
      worker.on('exit', (code) =>
        code === 0 ? resolve(directory) : reject(new Error('worker-failed')),
      )
    })
  const directories = await Promise.all([run(), run(), run()])
  const installed = verifyLibrary(manifest, cache)
  expect(directories).toEqual([installed, installed, installed])
  expect(
    readdirSync(cache, { withFileTypes: true }).filter((item) =>
      item.isDirectory(),
    ),
  ).toHaveLength(1)
  for (const { path } of entries)
    expect(
      readFileSync(join(installed, path)).equals(
        readFileSync(join(source, path)),
      ),
    ).toBe(true)
})

it('reuses warm files without the source and never fetches on cold or warm runs', () => {
  const { manifest, source, cache, entries } = fixture()
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
    throw new Error('unexpected-download')
  })
  try {
    expect(() => verifyLibrary(manifest, cache)).toThrow(/ENOENT/u)
    expect(existsSync(cache)).toBe(false)
    const installed = installLibrary(manifest, source, cache)
    const file = join(installed, entries[0].path)
    const before = statSync(file)
    rmSync(source, { recursive: true })
    entries.reverse()
    expect(installLibrary(manifest, source, cache)).toBe(installed)
    expect(verifyLibrary(manifest, cache)).toBe(installed)
    expect(statSync(file).mtimeMs).toBe(before.mtimeMs)
    writeFileSync(file, Buffer.alloc(before.size))
    expect(() => verifyLibrary(manifest, cache)).toThrow('hash-mismatch')
    rmSync(file)
    expect(() => verifyLibrary(manifest, cache)).toThrow(/ENOENT/u)
    expect(fetch).not.toHaveBeenCalled()
  } finally {
    fetch.mockRestore()
  }
})

it('leaves no partial library after a bad hash or missing input', () => {
  const { manifest, source, cache, entries } = fixture()
  entries[1].sha256 = '0'.repeat(64)
  expect(() => installLibrary(manifest, source, cache)).toThrow('hash-mismatch')
  rmSync(join(source, entries[1].path))
  expect(() => installLibrary(manifest, source, cache)).toThrow(/ENOENT/u)
  expect(readdirSync(cache)).toEqual(['install.sqlite'])
})

it('checks the total host budget before reading another version', () => {
  const { manifest, source, cache, entries } = fixture()
  installLibrary(manifest, source, cache)
  entries[0].bytes = 20_000_000_000 - entries[1].bytes
  expect(() => installLibrary(manifest, source, cache)).toThrow('cache-full')
  entries[0].bytes++
  expect(() => installLibrary(manifest, source, cache)).toThrow(
    'library-too-large',
  )
})

it('requires versioned attribution and unique portable paths', () => {
  const { manifest, source, cache, entries } = fixture()
  for (const change of [
    { path: '../outside' },
    { path: 'C:\\media' },
    { path: entries[1].path.toUpperCase() },
    { id: entries[1].id },
    { license: '' },
    { source: '' },
    { bytes: -1 },
  ]) {
    const invalid = {
      ...manifest,
      entries: [{ ...entries[0], ...change }, entries[1]],
    }
    expect(() => installLibrary(invalid, source, cache)).toThrow(/entry/u)
  }
  expect(() =>
    verifyLibrary(
      { ...manifest, version: 2 } as unknown as LibraryManifest,
      cache,
    ),
  ).toThrow('invalid-manifest')
  expect(existsSync(cache)).toBe(false)
})

it('validates untrusted JSON before returning a typed manifest', () => {
  const { manifest, entries } = fixture()
  expect(parseManifest(manifest)).toEqual(manifest)
  for (const value of [
    null,
    [],
    {},
    { version: 1, entries: 'clips' },
    { version: 2, entries },
  ])
    expect(() => parseManifest(value)).toThrow('invalid-manifest')
  for (const entry of [
    null,
    42,
    {},
    { ...entries[0], path: 123 },
    { ...entries[0], bytes: '1' },
  ])
    expect(() => parseManifest({ version: 1, entries: [entry] })).toThrow(
      'invalid-entry',
    )
})
