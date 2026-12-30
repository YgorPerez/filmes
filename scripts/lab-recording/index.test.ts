import { spawnSync } from 'node:child_process'
import {
  linkSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vite-plus/test'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'
import { labRecordings } from './index.ts'

const header = Buffer.from('P6\n1 1\n255\n')
const red = Uint8Array.of(255, 0, 0)
function fixture(limit?: number) {
  const parent = tempFolder('lab-recording')
  let time = 0
  function open() {
    const store = labRecordings(parent, () => time, limit)
    onTestFinished(store.close)
    return store
  }
  return {
    parent,
    open,
    store: open(),
    advance: (ms: number) => {
      time += ms
    },
  }
}

it('keeps the first byte through the last pixel only for failures', async () => {
  const { store, open } = fixture()
  for (const result of ['passed', 'playback'] as const) {
    await store.capture(5733, [header, red], async (media) => {
      const pixels = []
      for await (const block of media) pixels.push(block)
      expect(pixels).toEqual([header, red])
      return result
    })
  }
  const reader = open()
  const [passed, failed] = reader.summaries()
  expect(passed.removal).toBe('success')
  expect([...reader.replay(passed.runId)]).toEqual([])
  expect(Buffer.concat([...reader.replay(failed.runId)])).toEqual(
    Buffer.concat([header, red]),
  )
  expect(failed).toEqual({
    runId: expect.any(String),
    ticket: 5733,
    started: 0,
    bytes: header.length + red.length,
    result: 'playback',
    removal: null,
  })
})

it('expires at five days or on earlier resolution without losing the reason', () => {
  const { store, advance } = fixture()
  for (const ticket of [1, 2]) {
    const run = store.start(ticket)
    run.append(red)
    run.finish('source')
  }
  advance(5 * 86400000 - 1)
  store.maintain([1])
  expect(store.summaries().map((row) => row.removal)).toEqual([
    'resolved',
    null,
  ])
  advance(1)
  expect(store.summaries().map((row) => row.removal)).toEqual([
    'resolved',
    'expired',
  ])
  for (const row of store.summaries())
    expect([...store.replay(row.runId)]).toEqual([])
})

it('shares the byte limit across writers, breaking ties by start order', () => {
  const { store, open } = fixture(6)
  const first = store.start(1)
  first.append(red)
  const second = open().start(2)
  second.append(red)
  second.finish('playback')
  expect(store.summaries().map((row) => row.removal)).toEqual([null, null])
  first.append(Uint8Array.of(1))
  first.append(red)
  first.finish('source')
  expect(store.summaries().map((row) => row.removal)).toEqual([
    'capacity',
    null,
  ])
  expect([...store.replay(first.runId)]).toEqual([])
  expect([...store.replay(second.runId)]).toEqual([red])
})

it('evicts completed failures oldest first and never keeps an oversized fragment', () => {
  const { store, advance } = fixture(6)
  for (const size of [3, 3, 1]) {
    const run = store.start(1)
    run.append(red.slice(0, size))
    run.finish('source')
    advance(1)
  }
  expect(store.summaries().map((row) => row.removal)).toEqual([
    'capacity',
    null,
    null,
  ])
  const big = store.start(2)
  big.append(header)
  big.finish('incomplete')
  expect([...store.replay(big.runId)]).toEqual([])
  expect(store.summaries().every((row) => row.removal === 'capacity')).toBe(
    true,
  )
})

it('recovers a partial run without interrupting another lane', () => {
  const { store, parent } = fixture()
  const active = store.start(1)
  const writer = labRecordings(parent, () => 0)
  try {
    const partial = writer.start(2)
    partial.append(header)
  } finally {
    writer.close()
  }
  const [live, interrupted] = store.summaries()
  expect(live.result).toBe('recording')
  expect(interrupted.result).toBe('interrupted')
  expect(Buffer.concat([...store.replay(interrupted.runId)])).toEqual(header)
  active.finish('passed')
})

it('rejects private text, paths, directory redirects and hard-linked databases', () => {
  const { store } = fixture()
  const privateText = '../outside'
  expect(() => store.start(Number(privateText))).toThrow('Invalid ticket')
  const run = store.start(1)
  expect(() => run.finish(privateText as 'source')).toThrow(
    'Invalid recording result',
  )
  expect(() => run.append(privateText as unknown as Uint8Array)).toThrow(
    'Invalid test media',
  )
  expect([...store.replay(privateText)]).toEqual([])
  expect(JSON.stringify(store.summaries())).not.toContain(privateText)

  const outside = tempFolder('outside')
  const target = join(outside, 'test')
  writeFileSync(target, 'untouched')
  const parent = tempFolder('redirect')
  symlinkSync(outside, join(parent, 'finder-lab-recordings'), 'junction')
  expect(() => labRecordings(parent)).toThrow('Unsafe recording directory')
  expect(readdirSync(outside)).toEqual(['test'])
  const linked = tempFolder('linked')
  labRecordings(linked).close()
  linkSync(
    join(linked, 'finder-lab-recordings', 'evidence.sqlite'),
    join(outside, 'alias'),
  )
  expect(() => labRecordings(linked)).toThrow('Unsafe recording file')
  expect(readFileSync(target, 'utf8')).toBe('untouched')
})

it('recovers committed bytes when a writer exits without closing', () => {
  const { parent, store } = fixture()
  const child = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
    import { labRecordings } from './index.ts'
    labRecordings(process.argv[1], () => 0).start(1).append(Uint8Array.of(255, 0, 0))
    process.exit(17)
  `,
      parent,
    ],
    { cwd: import.meta.dirname, windowsHide: true },
  )
  expect(child.status).toBe(17)
  const [row] = store.summaries()
  expect(row.result).toBe('interrupted')
  expect([...store.replay(row.runId)]).toEqual([red])
})

it('records the block before playback throws and omits the error text', async () => {
  const { store } = fixture()
  await expect(
    store.capture(1, [header, red], async (media) => {
      await media[Symbol.asyncIterator]().next()
      throw new Error('private')
    }),
  ).rejects.toThrow('private')
  const [row] = store.summaries()
  expect(row.result).toBe('interrupted')
  expect(JSON.stringify(row)).not.toContain('private')
  expect(Buffer.concat([...store.replay(row.runId)])).toEqual(header)
})
