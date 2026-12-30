// The files that the device's network carries go first (#5448), by the public
// playback API: a file's size over the title's length, with room to spare.
import { deliveryOf, readBy, readFilm } from '@filmes/finder/media-reading'
import { deliveryMeasurement } from '@filmes/finder/playback-outcome'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import {
  ask,
  casa,
  idOf,
  order,
  services,
  TV,
  type Files,
} from '../../test/direct-resume'
import { compareRoutes } from '../../scripts/compare-routes'
import { closeFileTracks } from '../../server/file-tracks'
import { personalPlayback } from '../../test/finder'
import { forgetKeyFailures } from '../../server/key-rests'
import { playbackFile, preferLastFile } from '../../server/playback-file'

beforeEach(() => {
  vi.spyOn(console, 'warn').mockReturnValue(undefined)
  vi.spyOn(console, 'log').mockReturnValue(undefined)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  closeFileTracks()
  forgetKeyFailures()
})

const named = (height: number, language = 'German') => ({
  name: `Film.2015.${height}p.H264.AAC.${language}.mp4`,
})
/** Over the film's 98 minutes, with 25% to spare: `a` asks for 201 Mb/s, `b`
 * for 110, `c` for 27, `d` for 15 and `e` for 7. */
const files = (high: number, low: number): Files => ({
  a: { ...named(high), size: 110, seeds: 90 },
  b: { ...named(high), size: 60, seeds: 80 },
  c: { ...named(high), size: 15, seeds: 70 },
  d: { ...named(low), size: 8, seeds: 60 },
  e: { ...named(low, 'English'), size: 4, seeds: 50 },
})
const FILES = files(2160, 1080)
// The default receiver is Cast. Compare direct copies within its limits.
const CAST_FILES = files(1080, 720)
const USUAL = 'abcde'
const at = (megabits: number) => ({ networkSpeed: megabits * 125_000 })
/** The app: it opens every file by itself. */
const APP = {
  browser: undefined,
  capabilities: { video: ['H.264'] },
  context: { device: 'tv', network: 'wifi' },
}
const BROWSER = { capabilities: TV }

test('Cast prefers direct 1080p over 4K even on a fast network, preserving a manual choice', async () => {
  const post = await casa(useFixture())
  const opened = services(FILES)
  expect(await order(post, undefined, at(300))).toBe('dabce')
  const pick = {
    ...at(300),
    refresh: false,
    preferredFile: idOf('a'),
    pickedFile: true,
  }
  expect((await ask(post, undefined, pick)).status).toBe(200)
  expect(opened).toEqual(['a'])
})

test('what the network carries goes first, and of the rest the lighter', async () => {
  const post = await casa(useFixture())
  for (const [client, listing] of [
    [BROWSER, FILES],
    [APP, FILES],
    [{}, CAST_FILES],
  ] as const) {
    services(listing)
    expect(await order(post, undefined, { ...client, ...at(300) })).toBe(USUAL)
    expect(await order(post, undefined, { ...client, ...at(40) })).toBe('cdbae')
    // Not even the smallest file in her language: it still goes before another one.
    expect(await order(post, undefined, { ...client, ...at(10) })).toBe('dcbae')
  }
})

test('with no speed, size or length the order is the usual one', async () => {
  const post = await casa(useFixture())
  services(CAST_FILES)
  for (const networkSpeed of [undefined, 0, -1, '40', null])
    expect(await order(post, undefined, { networkSpeed })).toBe(USUAL)
  const sizes = Object.entries(CAST_FILES).map(([letter, file]) => [
    letter,
    { ...file, size: undefined },
  ])
  services(Object.fromEntries(sizes) as Files)
  expect(await order(post, undefined, at(1))).toBe(USUAL)
})

test('a title whose length the catalog lacks keeps the usual order, whatever the client says', async () => {
  const fixture = useFixture()
  const db = new DatabaseSync(fixture.database)
  db.exec("UPDATE filmes SET duracao_min = NULL WHERE id = 'tt9000102'")
  db.close()
  const post = await casa(fixture)
  services(CAST_FILES)
  const said = { ...at(10), titleLength: 5_880_000 }
  expect(await order(post, undefined, said)).toBe(USUAL)
})

test('an episode goes by its own length', async () => {
  const post = await casa(useFixture())
  services(CAST_FILES)
  const episode = (number: number) => ({
    ...at(40),
    film: 'tt9050701',
    season: 1,
    episode: number,
  })
  // In its 44 minutes the 15 GB ask for 61 Mb/s, and the 8 GB for 33.
  expect(await order(post, undefined, episode(1))).toBe('dcbae')
})

test('a quality or a file she picked goes on as with no speed', async () => {
  const post = await casa(useFixture())
  const opened = services(CAST_FILES)
  const picks = [
    { pickedQuality: true },
    { exactQuality: 1080 },
    { exactQuality: 1080, anyAudio: true, marksAudio: true },
  ]
  for (const pick of picks)
    expect(await order(post, undefined, { ...pick, ...at(10) })).toBe(
      await order(post, undefined, pick),
    )
  const last = { refresh: false, preferredFile: idOf('a'), ...at(40) }
  const opens = async (more: object) => {
    opened.length = 0
    expect((await ask(post, undefined, { ...last, ...more })).status).toBe(200)
    return opened.join('')
  }
  expect(await opens({ pickedFile: true })).toBe('a')
  // Nobody picked this one.
  expect(await opens({})).toBe('c')
})

test('a last file that the browser opens by itself gives way only to another like it that fits', () => {
  const file = (index: number, more: object) => ({
    hash: 'a'.repeat(40),
    index,
    audio: ['de'],
    ...more,
  })
  const own = { selfSufficient: true as const }
  const heavy = { tooHeavy: true as const }
  const first = (others: object, last: object) => {
    const files = [file(0, others), file(1, last)]
    preferLastFile(files, {
      preferredFile: playbackFile(files[1]!),
      language: 'de',
    })
    return files[0]!.index
  }
  expect(first(own, { ...own, ...heavy })).toBe(0)
  expect(first({ ...own, ...heavy }, { ...own, ...heavy })).toBe(1)
  expect(first({}, { ...own, ...heavy })).toBe(1)
  expect(first(own, own)).toBe(1)
  expect(first({}, heavy)).toBe(0)
})

test('each file says whether the network carries it', async () => {
  const post = await casa(useFixture())
  services({ ...FILES, d: { ...FILES.d, size: undefined } })
  const fits = async (more: object) => {
    const answer = await ask(post, undefined, more)
    const { sourceDetails } = (await answer.json()) as {
      sourceDetails: { fileId: string; fits?: boolean }[]
    }
    const said = new Map(sourceDetails.map((file) => [file.fileId, file.fits]))
    return Array.from('acd', (letter) => said.get(idOf(letter)))
  }
  expect(await fits(at(40))).toEqual([false, true, undefined])
  expect(await fits({ ...at(40), exactQuality: 2160 })).toEqual([
    false,
    true,
    undefined,
  ])
  expect(await fits({})).toEqual([undefined, undefined, undefined])
})

test('a torrent the network does not carry comes after the files that fit (#5593)', async () => {
  const engine = { ...APP, torrents: true, check: true }
  // A Casa without a debrid: every file comes from its peers.
  const { post } = personalPlayback(useFixture())
  services(FILES)
  expect(await order(post, undefined, engine)).toBe(USUAL)
  expect(await order(post, undefined, { ...engine, ...at(300) })).toBe(USUAL)
  expect(await order(post, undefined, { ...engine, ...at(40) })).toBe('cdbae')
  const picked = { ...engine, exactQuality: 2160 }
  expect(await order(post, undefined, { ...picked, ...at(40) })).toBe(
    await order(post, undefined, picked),
  )
  // The device saw 'a' arrive at 240 Mb/s: the measure of the network was low.
  const swarm = { [idOf('a')]: { throughput: 30_000_000, peers: 9 } }
  expect(await order(post, swarm, { ...engine, ...at(40) })).toBe('acdbe')
  services(
    Object.fromEntries(
      Object.entries(FILES).map(([one, f]) => [one, { ...f, size: undefined }]),
    ) as Files,
  )
  expect(await order(post, undefined, { ...engine, ...at(1) })).toBe(USUAL)
})

test('beside a debrid, a heavy torrent says so and gives way to a link that fits (#5593)', async () => {
  const post = await casa(useFixture())
  services({ a: { ...FILES.a, unready: true }, c: FILES.c })
  const engine = { ...APP, torrents: true, check: true }
  const files = async (more: object) => {
    const answer = await ask(post, undefined, { ...engine, ...more })
    const { sourceDetails } = (await answer.json()) as {
      sourceDetails: { fileId: string; fits?: boolean; torrent?: object }[]
    }
    return sourceDetails.map((f) => [f.fileId, Boolean(f.torrent), f.fits])
  }
  expect(await files(at(40))).toEqual([
    [idOf('c'), false, true],
    [idOf('a'), true, false],
  ])
})

// The catalog gives this film 5,880 seconds. 38.77 GiB needs 7.08 MB/s.
test('a slow delivery affects only the measured file on a fast network (#5602)', async () => {
  const post = await casa(useFixture())
  services({
    a: { ...named(1080), size: 38.77, seeds: 90 },
    b: { ...named(1080), size: 38.77, seeds: 80 },
    c: { ...named(720), size: 8 },
  })
  const slow = { [idOf('a')]: { throughput: 1_910_000 } }
  const fast = { ...APP, networkSpeed: 10_000_000 }
  expect(await order(post, slow, fast)).toBe('bca')
  expect(await order(post, slow, APP)).toBe('bca')
})

test('measured delivery uses the file bitrate with 25% headroom before height (#5602)', async () => {
  const post = await casa(useFixture())
  services({
    a: { ...named(1080), size: 2 },
    b: { ...named(720), size: 1 },
  })
  // 2 GiB in 98 minutes needs 365 KB/s, or 457 KB/s with headroom.
  const atFile = (throughput: number) => ({ [idOf('a')]: { throughput } })
  expect(await order(post, atFile(500_000), APP)).toBe('ab')
  expect(await order(post, atFile(400_000), APP)).toBe('ba')
})

test('initial Play opens the sustainable height unless quality is fixed (#5602)', async () => {
  const post = await casa(useFixture())
  const opened = services({
    a: { ...named(1080), size: 38.77 },
    b: { ...named(720), size: 8 },
  })
  const slow = { [idOf('a')]: { throughput: 1_910_000 } }
  const play = async (more: object, observed?: object) => {
    opened.length = 0
    const answer = await ask(post, observed, {
      ...APP,
      refresh: false,
      ...more,
    })
    expect(answer.status).toBe(200)
    return opened.join('')
  }
  expect(await play({ networkSpeed: 1_910_000 })).toBe('b')
  expect(await play({}, slow)).toBe('b')
  expect(await play({ exactQuality: 1080 }, slow)).toBe('a')
  expect(await play({ pickedQuality: true }, slow)).toBe('a')
  expect(await play({})).toBe('a')
})

test('an unknown size stays eligible and a peer sample stays separate (#5602)', async () => {
  const post = await casa(useFixture())
  const slow = { throughput: 1_910_000 }
  services({ a: named(1080), b: { ...named(720), size: 8 } })
  expect(await order(post, { [idOf('a')]: slow }, APP)).toBe('ab')
  services({ a: { ...named(1080), size: 38.77 }, b: named(720) })
  const swarm = { [idOf('a')]: { ...slow, peers: 3 } }
  expect(await order(post, swarm, APP)).toBe('ab')
})

test('initial choice under host pressure and recovery, over the same 600 seconds (#5615)', async () => {
  const post = await casa(useFixture())
  // Two copies of the same original, 8 GiB over 98 minutes. The third is
  // a separate 720p encode at a quarter of the payload.
  const a = { ...named(1080), size: 8, seeds: 90 }
  const b = { ...a, seeds: 80 }
  const c = { ...named(720), size: 2 }
  const play = async (
    speed: number,
    measured: boolean,
    copies: Files,
    fixed = false,
  ) => {
    const opened = services({ a, ...copies })
    const seen = measured ? { [idOf('a')]: { throughput: speed } } : undefined
    const reply = await ask(post, seen, {
      ...APP,
      refresh: false,
      ...(fixed && { exactQuality: 1080 }),
    })
    expect(reply.status).toBe(200)
    expect(opened).toHaveLength(1)
    const [file] = opened
    const height = file === 'c' ? 720 : 1080
    const bytes = Array<number>(600).fill(file === 'c' ? 365218 : 1460873)
    const runs = compareRoutes({ height, original: true, bytes }, null, {
      bytesPerSecond: file === 'b' ? 2000000 : speed,
      proxyBytesPerSecond: 2000000,
      latencyMs: 50,
    })
    return [
      file,
      ...runs.map(({ direct }) => [
        Math.round(direct.movingWithAudioMs ?? NaN),
        Math.round(direct.waitMs),
      ]),
    ]
  }
  const clear = ['a', [880, 0], [780, 0]]
  const starved = ['a', [1611, 276063], [1511, 276063]]
  expect.soft(await play(2000000, true, { b })).toEqual(clear)
  expect.soft(await play(1000000, false, { b })).toEqual(starved)
  expect
    .soft(await play(1000000, true, { b }))
    .toEqual(['b', [880, 0], [780, 0]])
  expect.soft(await play(2000000, true, { b })).toEqual(clear)
  expect
    .soft(await play(1000000, true, { c }))
    .toEqual(['c', [515, 0], [415, 0]])
  expect.soft(await play(1000000, true, { c }, true)).toEqual(starved)
})

test.each([
  { client: APP, path: 'direct', other: BROWSER },
  {
    client: {
      ...APP,
      pickedQuality: false,
      context: { device: 'phone', network: 'wifi' },
      deliveryPath: 'proxy',
    },
    path: 'proxy',
    other: {
      ...APP,
      pickedQuality: false,
      context: { device: 'phone', network: 'wifi' },
    },
  },
  {
    client: { capabilities: { ...TV, video: ['H.264'] } },
    path: 'conversion',
    other: BROWSER,
  },
] as const)(
  'a sustained $path read ranks only comparable bytes on the same route',
  async ({ client, path, other }) => {
    const post = await casa(useFixture())
    const a = {
      name:
        path === 'conversion'
          ? 'Film.2015.1080p.HEVC.AAC.German.mp4'
          : named(1080).name,
      size: 8,
      seeds: 90,
    }
    const opened = services({ a, b: { ...a, seeds: 80 } })
    const play = async (client: object) => {
      const response = await ask(post, undefined, { ...client, refresh: false })
      expect(response.status).toBe(200)
      return (await response.json()) as {
        fileId: string
        deliveryAttempt: string
      }
    }
    const first = await play(client)
    expect(first.fileId).toBe(idOf('a'))
    const video = new EventTarget() as HTMLVideoElement
    Object.assign(video, { readyState: 4, paused: false })
    const close = readBy(video, { rests: () => false, hold: () => {} })
    const run = {}
    const reader = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < 5; i++) controller.enqueue(new Uint8Array(710000))
        controller.close()
      },
    }).getReader()
    let now = 0
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now)
    for (let i = 0; i < 5; i++) {
      const read = readFilm(video, run, reader)
      now += 1000
      await read
    }
    const sample = deliveryOf(video)
    clock.mockRestore()
    close()
    expect(sample.bytesPerSecond).toBe(710000)
    const report = deliveryMeasurement(first.deliveryAttempt, sample, path)
    expect(report).toBeDefined()
    expect((await post('desfecho', report!)).status).toBe(204)
    // The output of a converter can sustain 500 kB/s at this rate even
    // though the 8 GiB original would starve. Its output size is unknown.
    const next = path === 'conversion' ? 'a' : 'b'
    expect((await play(client)).fileId).toBe(idOf(next))
    expect(opened).toEqual(['a', next])
    expect((await play(other)).fileId).toBe(idOf('a'))
    expect(
      (await play({ ...client, pickedFile: true, preferredFile: first.fileId }))
        .fileId,
    ).toBe(first.fileId)
  },
)
