import { strict as assert } from 'node:assert'
import { afterEach, beforeEach, mock, test } from 'node:test'
import { playbackAttempt } from './playback-attempt.ts'

type File = { name: string; height: number; hers?: boolean }
const UHD = { name: 'UHD', height: 2160 }
const HD = { name: 'HD', height: 1080 }
const SD = { name: 'SD', height: 720 }

beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }))
afterEach(() => mock.timers.reset())

const settle = () => new Promise<void>((done) => setImmediate(done))

/** An episode whose `first` file is silent, with `others` that open when told. */
function episode(first: File, others: File[]) {
  let now = 0
  const asked: string[] = []
  const won: string[] = []
  const discarded: string[] = []
  const opens = new Map<string, (name: string) => void>()
  let playing = false
  const attempt = playbackAttempt<File, string, string>({
    episode: {
      elapsed: () => now,
      foreground: first.height,
      height: (file) => file.height,
      hers: ({ hers = true }) => hers,
      needed: 1080,
    },
    next: () => others,
    key: (file) => file.name,
    prepare: (file) => {
      asked.push(file.name)
      return new Promise((resolve) => opens.set(file.name, resolve))
    },
    rejected: () => true,
    discard: (name) => discarded.push(name),
    won: (name) => won.push(name),
    playing: () => (playing = true),
  })
  return {
    attempt,
    asked,
    won,
    discarded,
    playing: () => playing,
    async open(name: string) {
      opens.get(name)!(name)
      await settle()
    },
    async advance(ms: number) {
      now += ms
      mock.timers.tick(ms)
      await settle()
    },
  }
}

void test('a ready 1080p takes the place of a 4K that has not opened', async () => {
  const play = episode(UHD, [HD])
  await play.advance(3000)
  await play.advance(500)
  await play.open('HD')
  assert.deepEqual(play.won, ['HD'])
  // One playback: what the 4K does now changes nothing.
  play.attempt.ready()
  await play.advance(10_000)
  assert.deepEqual(play.won, ['HD'])
  assert.equal(play.playing(), false)
})

void test('the 1080p is opened beside a silent 4K, and not another 4K', async () => {
  const play = episode(UHD, [{ ...UHD, name: 'UHD2' }, SD, HD])
  await play.advance(3000)
  assert.deepEqual(play.asked, ['HD'])
})

void test('a 4K that opened has one second to move', async () => {
  const play = episode(UHD, [HD])
  await play.advance(3200)
  play.attempt.ready(false)
  await play.advance(100)
  await play.open('HD')
  await play.advance(899)
  assert.deepEqual(play.won, [])
  await play.advance(1)
  assert.deepEqual(play.won, ['HD'])
})

void test('a 4K that moves in that second plays, and the 1080p goes', async () => {
  const play = episode(UHD, [HD])
  await play.advance(3200)
  play.attempt.ready(false)
  await play.open('HD')
  await play.advance(300)
  play.attempt.ready()
  await play.advance(10_000)
  assert.deepEqual(play.won, [])
  assert.deepEqual(play.discarded, ['HD'])
  assert.equal(play.playing(), true)
})

void test('a 4K that fails gives way to the 1080p that is ready', async () => {
  const play = episode(UHD, [HD])
  await play.advance(3000)
  play.attempt.ready(false)
  await play.open('HD')
  void play.attempt.failed('error', () => assert.fail('asked again'))
  assert.deepEqual(play.won, ['HD'])
})

void test('a 720p waits for the 4K until eight seconds from the tap', async () => {
  const play = episode(UHD, [SD])
  await play.advance(3000)
  await play.open('SD')
  await play.advance(4999)
  assert.deepEqual(play.won, [])
  await play.advance(1)
  assert.deepEqual(play.won, ['SD'])
})

void test('a 720p in hers is opened beside before a 1080p in another language', async () => {
  const play = episode({ ...UHD, hers: false }, [{ ...HD, hers: false }, SD])
  await play.advance(3000)
  assert.deepEqual(play.asked, ['SD'])
})
