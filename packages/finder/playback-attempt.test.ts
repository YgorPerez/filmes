import { strict as assert } from 'node:assert'
import { afterEach, beforeEach, mock, test } from 'node:test'
import { playbackAttempt, REST_MS } from './playback-attempt.ts'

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

/** A film whose first file is silent. `silent` opens beside it, and `all`
 * once the server converts. */
function film(silent: File[], all: File[]) {
  const asked: string[] = []
  const won: string[] = []
  const opens = new Map<string, (name?: string) => void>()
  let recovered = 0
  const attempt = playbackAttempt<File, string, string>({
    silent: () => silent,
    next: () => all,
    key: (file) => file.name,
    prepare: (file) => {
      asked.push(file.name)
      return new Promise((resolve) => opens.set(file.name, resolve))
    },
    rejected: () => true,
    won: (name) => won.push(name),
    playing: () => undefined,
  })
  return {
    attempt,
    asked,
    won,
    recovered: () => recovered,
    fails: () => attempt.failed('error', () => void recovered++),
    async open(name: string, opened = true) {
      opens.get(name)!(opened ? name : undefined)
      await settle()
    },
    async advance(ms: number) {
      mock.timers.tick(ms)
      await settle()
    },
  }
}

void test('a conversion that starts after the silence of a film has its own wait and files', async () => {
  const play = film([], [SD])
  await play.advance(3500)
  play.attempt.converting(true)
  await play.advance(1999)
  assert.deepEqual(play.asked, [])
  await play.advance(1)
  assert.deepEqual(play.asked, ['SD'])
  await play.open('SD')
  assert.deepEqual(play.won, ['SD'])
})

void test('a conversion that ends in its wait opens nothing more', async () => {
  const play = film([], [SD])
  await play.advance(3500)
  play.attempt.converting(true)
  await play.advance(1000)
  play.attempt.converting(false)
  await play.advance(10_000)
  assert.deepEqual(play.asked, [])
})

void test('the files beside the silence take no turn from the ones of the conversion', async () => {
  const beside = ['x', 'y', 'z'].map((name) => ({ name, height: 1080 }))
  const play = film(beside, [...beside, SD])
  await play.advance(3500)
  play.attempt.converting(true)
  await play.advance(2000)
  for (const { name } of beside) await play.open(name, false)
  assert.deepEqual(play.asked, ['x', 'y', 'z', 'SD'])
})

void test('a film that fails beside a silent file recovers at once, and once', async () => {
  const play = film([HD], [HD])
  await play.advance(3300)
  assert.deepEqual(play.asked, ['HD'])
  void play.fails()
  assert.equal(play.recovered(), 1)
  await play.open('HD')
  await play.advance(90_000)
  assert.deepEqual(play.won, [])
  assert.equal(play.recovered(), 1)
})

void test('in a film, data with no range renews the wait, and a range that stands does not', async () => {
  const play = film([HD], [HD])
  await play.advance(2900)
  play.attempt.progress(undefined)
  await play.advance(2900)
  play.attempt.progress(2)
  await play.advance(2900)
  play.attempt.progress(2)
  assert.deepEqual(play.asked, [])
  await play.advance(100)
  assert.deepEqual(play.asked, ['HD'])
})

void test('in a film, data counts again after the browser dropped a range', async () => {
  const play = film([HD], [HD])
  play.attempt.progress(60)
  await play.advance(2000)
  // She jumped: the range before it went, and the film comes at the new place.
  play.attempt.progress(1)
  await play.advance(900)
  play.attempt.progress(2)
  await play.advance(2900)
  play.attempt.progress(3)
  await play.advance(2900)
  assert.deepEqual(play.asked, [])
  await play.advance(100)
  assert.deepEqual(play.asked, ['HD'])
})

void test('a range that only shrinks is no data', async () => {
  const play = film([HD], [HD])
  play.attempt.progress(60)
  await play.advance(2000)
  play.attempt.progress(1)
  await play.advance(1000)
  assert.deepEqual(play.asked, ['HD'])
})

void test('the silence of a film does not count while the page waits for her gesture', async () => {
  const play = film([HD], [HD])
  await play.advance(1000)
  play.attempt.hold('refused')
  play.attempt.progress(undefined)
  await play.advance(20_000)
  assert.deepEqual(play.asked, [])
  play.attempt.hold(false)
  await play.advance(2999)
  assert.deepEqual(play.asked, [])
  await play.advance(1)
  assert.deepEqual(play.asked, ['HD'])
})

void test('with the gesture awaited again, no other file opens after the one that failed', async () => {
  const play = film([HD, SD], [])
  await play.advance(3000)
  play.attempt.hold('refused')
  await play.open('HD', false)
  await play.advance(5000)
  assert.deepEqual(play.asked, ['HD'])
  play.attempt.hold(false)
  await play.advance(3000)
  assert.deepEqual(play.asked, ['HD', 'SD'])
})

for (const [name, play] of [
  ['a film', () => film([HD], [HD])],
  ['an episode', () => episode(UHD, [HD])],
] as const)
  void test(`a browser that rests by itself holds the silence of ${name} for ten seconds`, async () => {
    const opened = play()
    await opened.advance(1000)
    opened.attempt.hold('rests')
    // Saying it again renews nothing.
    await opened.advance(REST_MS - 1)
    opened.attempt.hold('rests')
    assert.deepEqual(opened.asked, [])
    await opened.advance(1)
    assert.deepEqual(opened.asked, ['HD'])
  })

void test('a rest is no wait for her any more once its ten seconds passed', async () => {
  const play = film([HD, SD], [])
  play.attempt.hold('rests')
  await play.advance(REST_MS)
  play.attempt.hold('rests')
  await play.open('HD', false)
  assert.deepEqual(play.asked, ['HD', 'SD'])
})

void test('a rest that began after data has the whole wait of a silence', async () => {
  const play = film([HD], [HD])
  play.attempt.hold('rests')
  await play.advance(REST_MS - 500)
  play.attempt.hold(false)
  play.attempt.hold('rests')
  await play.advance(500)
  assert.deepEqual(play.asked, [])
  await play.advance(3000)
  assert.deepEqual(play.asked, ['HD'])
})

void test('a play that the browser refused waits for her with no limit, also after a rest', async () => {
  const play = film([HD], [HD])
  play.attempt.hold('rests')
  await play.advance(5000)
  play.attempt.hold('refused')
  await play.advance(60_000)
  assert.deepEqual(play.asked, [])
})

void test('a rest counts nothing once the film was left', async () => {
  const play = film([HD], [HD])
  play.attempt.hold('rests')
  play.attempt.cancel()
  play.attempt.hold(false)
  play.attempt.hold('rests')
  await play.advance(60_000)
  assert.deepEqual(play.asked, [])
})
