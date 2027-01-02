// The resolver answers with the first good file (#3239). Each addon answers
// when the test says so.
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  AddonFailure,
  stremioAddon,
  type Addon,
  type Stream,
} from './addons/stremio'
import { DebridFailure, type DebridClient } from './debrid-client'
import { closeFileTracks, recordTracks, type FileTracks } from './file-tracks'
import { forgetDirectLinks } from './direct-probe'
import { playbackFile } from './playback-file'
import {
  closeServerStages,
  serverStages,
  timeResolver,
} from './playback-stages'
import {
  refreshAddon,
  resolveAddon,
  torrentSources,
  type SourceOptions,
} from './real-debrid'
import { resetLiveSeeds } from './live-seeds'
import { forgetNumbers } from './source-numbers'
import { forgetKeptLists } from './kept-list'
import { discoverUntil, forgetAddonAnswers, PATIENCE_MS } from './sources'
import { checkTracks } from './track-check'
import { raceClock } from '../test/play-races'

const film = { film: 'tt0063350', from: 0 }
const allow = async () => null
/** A client that goes on file by file, on its play of the film. */
const pt: SourceOptions = {
  language: 'pt-BR',
  step: true,
  failedFiles: new Set(),
  play: 'play',
}

const stream = (letter: string, more: Partial<Stream> = {}): Stream => ({
  hash: letter.repeat(40),
  audio: ['pt-BR'],
  resolution: 1080,
  seeds: 10,
  addons: ['fake'],
  ...more,
})

/** The file id a client knows the torrent by. */
function fileOf(letter: string) {
  return playbackFile({ hash: letter.repeat(40) })
}

/** An addon that answers once told to. */
function held(name: string) {
  const { promise, resolve, reject } = Promise.withResolvers<Stream[]>()
  const addon: Addon = { name, streams: () => promise }
  return {
    addon,
    answer: (...streams: Stream[]) => resolve(streams),
    fail: () => reject(new AddonFailure('addon_unavailable')),
  }
}

/** The letters of the torrents Real-Debrid holds. */
let downloaded: string[]
/** The letters of the torrents a play added. */
let added: string[]
/** Real-Debrid opens any file but the `dead` ones. */
function realDebrid(...dead: string[]) {
  return downloadedFile('film.mp4', dead)
}

async function japaneseVideo() {
  const { audioTrack, matroska, videoTrack } = await import('../test/matroska')
  return new Response(
    matroska([
      videoTrack('V_MPEG4/ISO/AVC', 1920, 1080),
      audioTrack({ codec: 'A_AAC', language: 'jpn' }),
    ]),
  )
}

function downloadedFile(filename: string, dead: string[] = []) {
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    const path = new URL(input).pathname
    if (path === '/final.mkv') return japaneseVideo()
    if (path.endsWith('/torrents'))
      return Response.json(
        downloaded.map((id) => ({
          id,
          hash: id.repeat(40),
          status: 'downloaded',
        })),
      )
    if (path.endsWith('/addMagnet')) {
      const magnet = (init.body as URLSearchParams).get('magnet')!
      added.push(magnet.at(-1)!)
      return Response.json({ id: magnet.at(-1) })
    }
    if (path.includes('/info/'))
      return Response.json({
        status: dead.includes(path.at(-1)!) ? 'dead' : 'downloaded',
        files: [{ id: 1, path: '/' + filename, selected: 1 }],
        links: ['https://real-debrid.com/d/' + path.at(-1)],
      })
    const file = filename === 'film.mp4' ? filename : 'final.mkv'
    return Response.json({ download: 'https://cdn.example/' + file })
  })
}

beforeEach(() => {
  forgetKeptLists()
  forgetDirectLinks()
  forgetAddonAnswers()
  forgetNumbers()
  downloaded = []
  added = []
  realDebrid()
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
})

const play = async (
  from: Addon[],
  options: SourceOptions = pt,
  media: Parameters<typeof resolveAddon>[0] = film,
) => {
  // This Real-Debrid holds what `downloaded` says, whatever played before.
  forgetKeptLists()
  const found = await resolveAddon(media, 'key', options, allow, from)
  if (found instanceof Response) throw new Error('refused')
  return found
}
type Listed = { choices?: (Stream & { next: number })[] }
/** Each listed file's letter with its number. */
const numbers = ({ choices }: Listed) =>
  Object.fromEntries((choices ?? []).map((c) => [c.hash[0], c.next]))

/** Whether `work` is still waiting once everything that could run ran. */
async function waits(work: Promise<unknown>) {
  let over = false
  void work.finally(() => (over = true))
  for (let i = 0; i < 20; i++) await new Promise(setImmediate)
  return !over
}

test('a file that the network does not carry waits for the other addons, for a while (#5448)', async () => {
  const [quick, slow] = [held('quick'), held('slow')]
  quick.answer(stream('a', { size: 110e9 }))
  const asked = play([quick.addon, slow.addon], { ...pt, carried: 20e9 })
  expect(await waits(asked)).toBe(true)
  slow.answer(stream('b', { size: 10e9, seeds: 1 }))
  await asked
  expect(added).toEqual(['b'])
})

test('a torrent that the network does not carry comes after one that fits (#5593)', async () => {
  const addon = held('one')
  addon.answer(
    stream('a', { size: 110e9 }),
    stream('b', { size: 10e9, seeds: 1 }),
  )
  const order = async (more: Partial<SourceOptions>) =>
    numbers(
      await torrentSources(
        film,
        { ...pt, torrents: true, ...more },
        [addon.addon],
        true,
      ),
    )
  expect(await order({})).toEqual({ a: 1, b: 2 })
  expect(await order({ carried: 20e9 })).toEqual({ b: 1, a: 2 })
})

test('one good file is enough: the resolver answers while another addon is still searching', async () => {
  const [quick, slow] = [held('quick'), held('slow')]
  quick.answer(stream('a'))
  const found = await play([quick.addon, slow.addon])
  expect(found).toMatchObject({ url: 'https://cdn.example/film.mp4', next: 1 })
  expect(found).toMatchObject({ more: true })
})

test.each<[string, Partial<Stream>, SourceOptions]>([
  ['in another language', { audio: ['en'] }, pt],
  ['below 1080p', { resolution: 720 }, pt],
  ['of an unknown quality', { resolution: undefined }, pt],
  [
    'the device does not decode',
    { codec: 'AV1' },
    { ...pt, capabilities: { video: ['H.264'] } },
  ],
  ['that already failed', {}, { ...pt, failedFiles: new Set([fileOf('a')]) }],
  ['she may not play', {}, { ...pt, blocked: new Set([fileOf('a')]) }],
  ['in the language she left', {}, { ...pt, avoidAudio: 'pt-BR' }],
  [
    'below the quality she picked',
    {},
    { ...pt, cap: 2160, pickedQuality: true },
  ],
  [
    'above the exact quality she picked',
    {},
    { ...pt, exactQuality: 720, anyAudio: true },
  ],
  ['other than her last', {}, { ...pt, preferredFile: fileOf('b') }],
])(
  'a file %s is not enough: the other addon is waited for',
  async (_, about, options) => {
    const [quick, slow] = [held('quick'), held('slow')]
    quick.answer(stream('a', about))
    const found = play([quick.addon, slow.addon], options)
    expect(await waits(found)).toBe(true)
    slow.answer(stream('b', { audio: ['pt-BR', 'en'], codec: 'H.264' }))
    expect(numbers(await found)).toHaveProperty('b')
    expect(await found).not.toHaveProperty('more', true)
  },
)

/** Runs the addons' time (#4616): what waits for it goes on. */
function patience() {
  const real = setTimeout
  const waiting: (() => void)[] = []
  vi.stubGlobal('setTimeout', (then: () => void, ms?: number) => {
    if (ms !== PATIENCE_MS) return real(then, ms)
    waiting.push(then)
    return undefined
  })
  return () => {
    for (const then of waiting.splice(0)) then()
  }
}

const exact = { ...pt, exactQuality: 720, anyAudio: true }
test.each<[string, Partial<Stream>, SourceOptions, boolean]>([
  ['720p in her language', { resolution: 720 }, pt, false],
  ['480p in her language', { resolution: 480 }, pt, false],
  ['another language', { audio: ['en'] }, pt, false],
  [
    'the quality she picked, in another language',
    { resolution: 720, audio: ['en'] },
    exact,
    true,
  ],
  ['not the quality she picked', { resolution: 1080 }, exact, false],
  [
    'less than the limit she picked',
    {},
    { ...pt, cap: 2160, pickedQuality: true },
    false,
  ],
  ['not her last file', {}, { ...pt, preferredFile: fileOf('b') }, false],
])(
  'once the addons had their time, %s: enough or not',
  async (_, about, options, enough) => {
    const over = patience()
    const [quick, slow] = [held('quick'), held('slow')]
    quick.answer(stream('a', about))
    const found = play([quick.addon, slow.addon], options)
    expect(await waits(found)).toBe(true)
    over()
    expect(await waits(found)).toBe(!enough)
    slow.answer(stream('b', { resolution: 720 }))
    expect((await found).more).toBe(enough || undefined)
  },
)

test('what comes after the time of the addons is looked at the same way', async () => {
  const over = patience()
  const [first, second, slow] = [held('first'), held('second'), held('slow')]
  first.answer(stream('a', { audio: ['en'] }))
  const found = play([first.addon, second.addon, slow.addon])
  await waits(found)
  over()
  expect(await waits(found)).toBe(true)
  second.answer(stream('b', { resolution: 720 }))
  expect(await waits(found)).toBe(true)
  slow.answer(stream('c'))
  expect(await found).toMatchObject({ resolution: 1080 })
})

test('an addon that fails is the end of the wait, not of the play', async () => {
  const [quick, slow] = [held('quick'), held('slow')]
  quick.answer(stream('a', { audio: ['en'] }))
  const found = play([quick.addon, slow.addon])
  expect(await waits(found)).toBe(true)
  slow.fail()
  expect(await found).toMatchObject({ next: 1, remaining: 0 })
})

test('at a limit below 1080p, a file at the limit is enough', async () => {
  const [quick, slow] = [held('quick'), held('slow')]
  quick.answer(stream('a', { resolution: 720 }))
  expect(
    await play([quick.addon, slow.addon], { ...pt, cap: 720 }),
  ).toMatchObject({ next: 1, more: true })
})

test('a play goes on to the late files, and the ones already sent keep number and id', async () => {
  const [quick, slow] = [held('quick'), held('slow')]
  // The late one comes first among the addons, ranks first and names
  // another file of a torrent already sent.
  const from = [slow.addon, quick.addon]
  quick.answer(stream('a'), stream('b', { seeds: 1 }))
  realDebrid('a')
  const first = await play(from)
  expect(numbers(first)).toEqual({ a: 1, b: 2 })
  // The files still to come count: the client does not give up.
  expect(first.advance?.remaining).toBeGreaterThan(1)
  slow.answer(
    stream('c', { resolution: 2160 }),
    stream('b', { index: 4, seeds: 500 }),
  )
  const whole = await refreshAddon(film, 'key', pt, from)
  expect(numbers(whole)).toEqual({ a: 1, b: 2, c: 3 })
  expect(whole.choices!.map(playbackFile).toSorted()).toEqual(
    ['a', 'b', 'c'].map(fileOf).toSorted(),
  )
  // One she picks by its number, as every player does.
  const manual = { ...pt, step: false, manual: true, failedFiles: undefined }
  const picked = await play(from, manual, { ...film, from: 1 })
  expect(picked).toMatchObject({ next: 2, fileId: undefined })
  expect(picked.file?.infoHash).toBe(stream('b').hash)
  // The next one it tries by itself is the best left.
  const next = await play(from, { ...pt, failedFiles: new Set([fileOf('a')]) })
  expect(next).toMatchObject({ next: 3, remaining: 1 })
})

test('a file sent opens while an addon still searches, by its id or its number', async () => {
  const [quick, slow] = [held('quick'), held('slow')]
  const from = [quick.addon, slow.addon]
  quick.answer(stream('a'), stream('b', { audio: ['en'], resolution: 480 }))
  await play(from)
  const manual = { ...pt, step: false, manual: true }
  const second = { ...film, from: 1 }
  expect(await play(from, manual, second)).toMatchObject({ next: 2 })
  const named = { ...manual, expectedFile: fileOf('b') }
  const found = await play(from, named, second)
  expect(found).toMatchObject({ next: 2, more: true })
  expect(found.remaining).toBeGreaterThan(1)
})

test('an addon that took long to fail is not waited for again while another answered (#4616)', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const later = (ms: number) => vi.setSystemTime(Date.now() + ms)
  const quick = held('quick')
  quick.answer(stream('a', { audio: ['en'] }))
  let takes = 9000
  const slow = vi.fn<Addon['streams']>(async () => {
    await new Promise(setImmediate)
    later(takes)
    throw new AddonFailure('addon_unavailable')
  })
  const from = [quick.addon, { name: 'slow', streams: slow }]
  await play(from)
  await play(from)
  expect(slow).toHaveBeenCalledTimes(1)
  // A list asked again asks everyone.
  await play(from, { ...pt, refresh: true })
  expect(slow).toHaveBeenCalledTimes(2)
  later(2 * 60_000)
  takes = 100
  await play(from)
  // One that says so at once costs nothing to ask.
  await play(from)
  expect(slow).toHaveBeenCalledTimes(4)
})

test('with nothing from the others, the addon that failed is asked again', async () => {
  const slow = vi.fn<Addon['streams']>(async () => {
    vi.setSystemTime(Date.now() + 9000)
    throw new AddonFailure('addon_unavailable')
  })
  vi.useFakeTimers({ toFake: ['Date'] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const from = [{ name: 'slow', streams: slow }]
  await play(from)
  await play(from)
  expect(slow).toHaveBeenCalledTimes(2)
})

test('requests side by side give the late files the same numbers', async () => {
  const [quick, slow] = [held('quick'), held('slow')]
  const from = [quick.addon, slow.addon]
  quick.answer(stream('a'))
  await play(from)
  // Each ranks the late files its own way.
  const failedFiles = new Set([fileOf('a')])
  const german = { ...pt, failedFiles, requestedAudio: 'de' }
  const both = [play(from, { ...pt, failedFiles }), play(from, german)]
  expect(await waits(Promise.race(both))).toBe(true)
  slow.answer(stream('b'), stream('c', { audio: ['de'] }))
  const [one, other] = await Promise.all(both)
  expect(numbers(one!)).toEqual({ a: 1, b: 2, c: 3 })
  expect(numbers(other!)).toEqual(numbers(one!))
})

test("a file she may not play keeps its number too, and no late one takes another's", async () => {
  const [quick, slow] = [held('quick'), held('slow')]
  const from = [quick.addon, slow.addon]
  quick.answer(
    stream('a'),
    stream('b', { seeds: 5 }),
    stream('c', { seeds: 1 }),
  )
  const options = { ...pt, blocked: new Set([fileOf('a')]) }
  expect(numbers(await play(from, options))).toEqual({ b: 2, c: 3 })
  slow.answer(stream('d', { seeds: 99 }))
  const whole = await refreshAddon(film, 'key', options, from)
  expect(numbers(whole)).toEqual({ b: 2, c: 3, d: 4 })
})

test('a new play ranks everything that came', async () => {
  const [quick, slow] = [held('quick'), held('slow')]
  const from = [quick.addon, slow.addon]
  quick.answer(stream('a'))
  await play(from)
  slow.answer(stream('c', { resolution: 2160 }))
  await refreshAddon(film, 'key', pt, from)
  expect(numbers(await play(from))).toEqual({ c: 1, a: 2 })
})

test('numbers are forgotten 12 hours after their play last asked for anything (#3359)', async () => {
  const [quick, slow] = [held('quick'), held('slow')]
  const from = [quick.addon, slow.addon]
  const listed = async () => numbers(await refreshAddon(film, 'key', pt, from))
  quick.answer(stream('a'))
  await play(from)
  slow.answer(stream('c', { resolution: 2160 }))
  expect(await listed()).toEqual({ a: 1, c: 2 })
  vi.useFakeTimers({ toFake: ['Date'] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const hours = (count: number) =>
    vi.setSystemTime(Date.now() + count * 60 * 60_000)
  hours(11)
  expect(await listed()).toEqual({ a: 1, c: 2 })
  hours(11)
  expect(await listed()).toEqual({ a: 1, c: 2 })
  hours(12)
  expect(await listed()).toEqual({ c: 1, a: 2 })
})

test('only the last 500 plays keep their numbers', async () => {
  const [quick, slow] = [held('quick'), held('slow')]
  const from = [quick.addon, slow.addon]
  const nth = (n: number) => ({ ...pt, play: 'play ' + n })
  quick.answer(stream('a'))
  for (let n = 0; n < 501; n++) await play(from, nth(n))
  slow.answer(stream('c', { resolution: 2160 }))
  const listed = async (n: number) => {
    forgetKeptLists()
    return numbers(await refreshAddon(film, 'key', nth(n), from))
  }
  expect(await listed(0)).toEqual({ c: 1, a: 2 })
  expect(await listed(1)).toEqual({ a: 1, c: 2 })
})

test('an older client waits for every addon, and numbers go by rank', async () => {
  const [quick, slow] = [held('quick'), held('slow')]
  quick.answer(stream('a'))
  const found = play([quick.addon, slow.addon], { language: 'pt-BR' })
  expect(await waits(found)).toBe(true)
  slow.answer(stream('b', { resolution: 2160 }))
  expect(numbers(await found)).toEqual({ b: 1, a: 2 })
})

test('the list alone, and a list asked again, wait for every addon', async () => {
  const [quick, slow] = [held('quick'), held('slow')]
  const from = [quick.addon, slow.addon]
  quick.answer(stream('a'))
  const list = refreshAddon(film, 'key', pt, from)
  const again = play(from, { ...pt, refresh: true })
  expect(await waits(Promise.race([list, again]))).toBe(true)
  slow.answer(stream('b'))
  expect(numbers(await list)).toEqual({ a: 1, b: 2 })
  expect(numbers(await again)).toEqual({ a: 1, b: 2 })
})

test.each<[string, boolean]>([
  ['with Real-Debrid', true],
  ['without it', false],
])(
  'a play she taps while the list is on its way does not wait for it, %s',
  async (_, debrid) => {
    const [quick, slow] = [held('quick'), held('slow')]
    const from = [quick.addon, slow.addon]
    const searches = from.map((addon) => vi.spyOn(addon, 'streams'))
    const device = { ...pt, torrents: true, independent: () => true }
    const list = debrid
      ? refreshAddon(film, 'key', pt, from)
      : torrentSources(film, device, from, true)
    expect(await waits(list)).toBe(true)
    const tapped = debrid ? play(from) : torrentSources(film, device, from)
    expect(await waits(tapped)).toBe(true)
    quick.answer(stream('a'))
    // The first good file ends the play's wait, and only the play's.
    const found = await tapped
    expect(found).toMatchObject({ more: true })
    expect(numbers(found)).toEqual({ a: 1 })
    expect(await waits(list)).toBe(true)
    slow.answer(stream('b'))
    expect(numbers(await list)).toEqual({ a: 1, b: 2 })
    // The play joined the searches the list began.
    for (const search of searches) expect(search).toHaveBeenCalledTimes(1)
  },
)

test('without Real-Debrid, a torrent the device plays is enough, and one it cannot reach is not', async () => {
  const [quick, slow] = [held('quick'), held('slow')]
  const from = [quick.addon, slow.addon]
  quick.answer(stream('a'))
  const app = await torrentSources(film, { ...pt, torrents: true }, from)
  expect(app).toMatchObject({ more: true })
  expect(numbers(app)).toEqual({ a: 1 })
  const browser = { ...pt, play: 'browser', browser: true }
  expect(
    await torrentSources(film, { ...browser, independent: () => true }, from),
  ).toMatchObject({ more: true })
  const unreached = torrentSources(film, browser, from)
  expect(await waits(unreached)).toBe(true)
  slow.answer(stream('b'))
  expect(numbers(await unreached)).toEqual({ a: 1, b: 2 })
})

/** The times counted so far: addon, how it ended, its median and how often. */
const addonTimes = () =>
  serverStages()
    .report()
    .stages.filter((s) => s.stage.startsWith('addon-'))
    .map(({ stage, route, ended, medianMs, count }) => ({
      stage,
      route,
      ended,
      medianMs,
      count,
    }))

test('an addon that answers after the resolver is timed whole, once, under the play that asked it', async () => {
  closeServerStages()
  onTestFinished(closeServerStages)
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  let now = 0
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  onTestFinished(() => {
    vi.restoreAllMocks()
  })
  const [quick, slow, broken] = [held('quick'), held('slow'), held('broken')]
  const from = [quick.addon, slow.addon, broken.addon]
  const ask = (route: 'debrid' | 'list', work: () => Promise<unknown>) =>
    timeResolver({ from: 0, browser: true }, route, undefined, async () =>
      Response.json(await work()),
    )
  quick.answer(stream('a'))
  await ask('debrid', () => play(from))
  const once = { route: 'debrid', count: 1 }
  const first = { ...once, stage: 'addon-quick', ended: 'ok', medianMs: 0 }
  expect(addonTimes()).toEqual([first])
  now = 1000
  // Whoever joins the search does not time it again.
  const list = ask('list', () => refreshAddon(film, 'key', pt, from))
  expect(await waits(list)).toBe(true)
  now = 3000
  broken.fail()
  expect(await waits(list)).toBe(true)
  now = 4000
  slow.answer(stream('b'))
  await list
  expect(addonTimes()).toEqual([
    { ...once, stage: 'addon-broken', ended: 'failed', medianMs: 3000 },
    first,
    { ...once, stage: 'addon-slow', ended: 'ok', medianMs: 4000 },
  ])
  expect(log.mock.calls.flat()).toContain(
    'resolver: site unknown debrid: addon-slow 4000ms late',
  )
})

test('at a quality she picked in the player, a file of that quality is enough', async () => {
  const [quick, slow] = [held('quick'), held('slow')]
  quick.answer(stream('a'), stream('b', { resolution: 2160 }))
  const picked = { ...pt, cap: 2160, pickedQuality: true }
  const found = await play([quick.addon, slow.addon], picked)
  expect(numbers(found)).toEqual({ b: 1, a: 2 })
  expect(found).toMatchObject({ next: 1, more: true })
})

test('on a phone, 4K leads what arrived, and a late 1080p goes after the files she has (#3735)', async () => {
  const [quick, slow] = [held('quick'), held('slow')]
  const phone: SourceOptions = { ...pt, device: 'phone' }
  quick.answer(stream('a', { resolution: 2160 }), stream('b'))
  const addons = [quick.addon, slow.addon]
  expect(numbers(await play(addons, phone))).toEqual({ a: 1, b: 2 })
  slow.answer(stream('c', { seeds: 500 }))
  const whole = await torrentSources(film, phone, addons, true)
  expect(numbers(whole)).toEqual({ a: 1, b: 2, c: 3 })
})

test('a held 1080p leads the better torrent that arrived with it', async () => {
  const [quick, slow] = [held('quick'), held('slow')]
  quick.answer(stream('a', { resolution: 2160 }), stream('b'))
  downloaded = ['b']
  const found = await play([quick.addon, slow.addon])
  expect(numbers(found)).toEqual({ b: 1, a: 2 })
  expect(found).toMatchObject({ next: 1, more: true })
})

const only = (letter: string) => {
  const { addon, answer } = held('only')
  answer(stream(letter))
  return [addon]
}

test('a file the account has ready opens with no torrent added (#3390)', async () => {
  downloaded = ['1']
  const found = await play(only('1'))
  expect(found).toMatchObject({ url: 'https://cdn.example/film.mp4' })
  expect(added).toEqual([])
})

test('a file the account does not have is added', async () => {
  downloaded = ['b']
  expect(await play(only('2'))).toHaveProperty('url')
  expect(added).toEqual(['2'])
})

test.each<[string, string, () => Response]>([
  ['gone', '3', () => Response.json({ error_code: 7 }, { status: 404 })],
  [
    'without the file',
    '4',
    () =>
      Response.json({
        status: 'downloaded',
        files: [
          { id: 1, path: '/film.mp4', selected: 0 },
          { id: 2, path: '/extra.mp4', selected: 1 },
        ],
        links: ['https://real-debrid.com/d/extra'],
      }),
  ],
])(
  'an entry %s is added again, and plays (#3390)',
  async (_, letter, entry) => {
    downloaded = [letter]
    const answers = globalThis.fetch as (
      input: string,
      init: RequestInit,
    ) => Promise<Response>
    vi.stubGlobal('fetch', async (input: string, init: RequestInit) =>
      input.includes('/info/') && !added.length
        ? entry()
        : answers(input, init),
    )
    expect(await play(only(letter))).toHaveProperty('url')
    expect(added).toEqual([letter])
  },
)

/** The website, without the Motor, the Extension or the converter. */
const website: SourceOptions = {
  ...pt,
  browser: true,
  capabilities: {
    nativeContainers: ['mkv', 'mp4', 'webm'],
    extension: false,
    video: ['H.264'],
    audio: [],
  },
}
/** An MKV the store knows to play by itself on the website (#3315). */
function alone(letter: string, resolution = 1080) {
  onTestFinished(closeFileTracks)
  const file = stream(letter, { index: 0, resolution, filename: 'film.mkv' })
  recordTracks(playbackFile(file), {
    source: 'header',
    video: { codec: 'h264', width: 1280, height: 536 },
    audio: [
      {
        language: 'pt-BR',
        codec: 'aac',
        channels: 2,
        role: 'main',
        default: null,
      },
    ],
  })
  return file
}

test('on the website, a file known to play by itself is enough, though the page opens no other MKV', async () => {
  const [quick, slow] = [held('quick'), held('slow')]
  quick.answer(alone('a'))
  const found = await play([quick.addon, slow.addon], website)
  expect(found).toMatchObject({ selfSufficient: true, more: true })
})

test('among the files that arrived, the one that plays by itself opens before a better good one', async () => {
  const [quick, slow] = [held('quick'), held('slow')]
  quick.answer(stream('b', { resolution: 2160 }), alone('a', 1080))
  const found = await play([quick.addon, slow.addon], website)
  expect(numbers(found)).toEqual({ a: 1, b: 2 })
  expect(found).toMatchObject({ next: 1, selfSufficient: true, more: true })
})

test('one that plays by itself and comes late joins the list as such, keeps its number and is the next to open', async () => {
  const [quick, slow] = [held('quick'), held('slow')]
  const from = [quick.addon, slow.addon]
  quick.answer(stream('a'), stream('b'))
  const first = await play(from, website)
  expect(first).toMatchObject({ next: 1, selfSufficient: undefined })
  const late = alone('c', 720)
  slow.answer(late)
  const whole = await refreshAddon(film, 'key', website, from)
  expect(numbers(whole)).toEqual({ a: 1, b: 2, c: 3 })
  expect(whole.choices![0]).toMatchObject({ next: 3, selfSufficient: true })
  const failedFiles = new Set([fileOf('a')])
  expect(await play(from, { ...website, failedFiles })).toMatchObject({
    next: 3,
    fileId: playbackFile(late),
    selfSufficient: true,
  })
})

test('the check of the files sees every addon, whatever play asks it, and moves no number', async () => {
  const [quick, slow] = [held('quick'), held('slow')]
  const from = [quick.addon, slow.addon]
  quick.answer(stream('a', { index: 0 }))
  await play(from, website)
  const check = checkTracks(film, 'key', website, allow, from)
  expect(await waits(check)).toBe(true)
  const late = alone('c')
  slow.answer(late)
  expect(await check).toEqual({ fileId: playbackFile(late) })
  const whole = await refreshAddon(film, 'key', website, from)
  expect(numbers(whole)).toEqual({ a: 1, c: 2 })
})

/** The website beside a Motor that converts, in a browser that opens an MKV
 * by itself (#6014). */
const besideMotor: SourceOptions = {
  ...website,
  language: 'ja',
  browser: undefined,
  motor: true,
  remux: true,
  capabilities: {
    skipUnplayable: true,
    nativeContainers: ['mp4', 'webm'],
    opensMkv: true,
    extension: false,
    video: ['H.264', 'HEVC'],
    audio: [],
  },
}
const discoveryOf = (reply: Response): unknown =>
  JSON.parse(reply.headers.get('Finder-Discovery') ?? 'null')
const track = (
  language: string | null,
  codec = 'aac',
): FileTracks['audio'][number] => ({
  language,
  codec,
  channels: 2,
  role: 'main',
  default: null,
})
/** An MKV with these tracks, which nobody read when there are none. */
function withTracks(
  letter: string,
  audio: FileTracks['audio'],
  video: Partial<NonNullable<FileTracks['video']>> = {},
) {
  onTestFinished(closeFileTracks)
  const file = stream(letter, {
    index: 0,
    resolution: 1080,
    filename: 'film.mkv',
    audio: ['ja'],
  })
  if (audio.length)
    recordTracks(playbackFile(file), {
      source: 'header',
      video: { codec: 'h264', width: 1920, height: 1080, ...video },
      audio,
    })
  return file
}
const ja = track('ja')
const en = track('en')

test.each<
  [
    string,
    boolean,
    FileTracks['audio'],
    Partial<NonNullable<FileTracks['video']>>?,
    Partial<SourceOptions>?,
  ]
>([
  ['H.264 with one Japanese AAC track', true, [ja]],
  ['HEVC the browser decodes', true, [ja], { codec: 'hevc' }],
  [
    'Japanese first and a non-default dub second',
    true,
    [ja, { ...en, default: false }],
  ],
  [
    'a possible Japanese commentary default',
    false,
    [ja, { ...ja, role: 'commentary' }],
  ],
  ['an unknown second language and default', false, [ja, track(null)]],
  ['a matching second dialogue with unknown default', true, [ja, ja]],
  ['one track that states no language', true, [track(null)]],
  ['H.264 in 10 bits', false, [ja], { deep: true }],
  ['a picture the browser lacks', false, [ja], { codec: 'vp9' }],
  ['AC-3 the browser lacks', false, [track('ja', 'ac3')]],
  ['FLAC the browser did not name', false, [track('ja', 'flac')]],
  ['a dub first and Japanese second', false, [en, ja]],
  ['a first track with no language', false, [track(null), ja]],
  [
    'a second default in Japanese the browser cannot decode',
    false,
    [ja, { ...track('ja', 'ac3'), default: true }],
  ],
  ['tracks nobody read', false, []],
  [
    'the second original first and the first one after it',
    false,
    [en, ja],
    {},
    { language: ['ja', 'en'] },
  ],
  [
    'the second original alone in the file',
    true,
    [en, { ...track('fr'), default: false }],
    {},
    { language: ['ja', 'en'] },
  ],
  [
    'a voice she asks for that is second',
    false,
    [ja, en],
    {},
    { requestedAudio: 'en' },
  ],
  [
    'a page that does not say it opens an MKV',
    false,
    [ja],
    {},
    { capabilities: { ...besideMotor.capabilities, opensMkv: undefined } },
  ],
])(
  'beside the Motor, %s: plays as it is, %s (#6014)',
  async (_, native, audio, video, more) => {
    const only = held('only')
    only.answer(withTracks('a', audio, video))
    const found = await play([only.addon], { ...besideMotor, ...more })
    expect(found).toMatchObject({ next: 1, native })
    expect(found).toHaveProperty('selfSufficient', native || undefined)
  },
)

test.each<[boolean | null, string | null, boolean | null, boolean]>([
  [true, 'cs', true, false],
  [null, 'cs', true, false],
  [true, null, true, false],
  [true, 'cs', false, true],
  [true, 'en', true, true],
])(
  'beside the Motor, English default %s and %s default %s: native %s (#6014)',
  async (first, language, second, native) => {
    const only = held('only')
    const audio = [
      { ...en, default: first },
      { ...track(language), default: second },
    ]
    only.answer(withTracks('a', audio, { codec: 'av1' }))
    const found = await play([only.addon], {
      ...besideMotor,
      language: 'en',
      capabilities: { ...besideMotor.capabilities, video: ['AV1'] },
    })
    expect(found).toMatchObject({ next: 1, native })
    expect(found).toHaveProperty('selfSufficient', native || undefined)
  },
)

test('beside the Motor, a file that plays as it is moves ahead of no other (#6014)', async () => {
  const listed = [
    withTracks('a', [en, ja]),
    withTracks('b', [ja]),
    stream('c', { audio: ['ja'], resolution: 720, filename: 'film.mp4' }),
  ]
  const order = async (opensMkv?: true) => {
    forgetNumbers()
    forgetAddonAnswers()
    const only = held('only')
    only.answer(...listed)
    return numbers(
      await play([only.addon], {
        ...besideMotor,
        capabilities: { ...besideMotor.capabilities, opensMkv },
      }),
    )
  }
  expect(await order(true)).toEqual(await order())
})

/** The list the title's page asks for before the tap (#3241). */
const early = (from: Addon[], options: Partial<SourceOptions> = {}) =>
  refreshAddon(film, 'key', { language: 'en', ...options }, from)

/** An addon that keeps each search on its own, for the test to end. */
function searches(name: string) {
  const asked: PromiseWithResolvers<Stream[]>[] = []
  const addon: Addon = {
    name,
    streams: () => {
      const search = Promise.withResolvers<Stream[]>()
      asked.push(search)
      return search.promise
    },
  }
  return { addon, asked }
}

test('a play tapped once an addon answered the early list does not wait for the others (#3241)', async () => {
  const [quick, slow] = [searches('quick'), searches('slow')]
  const from = [quick.addon, slow.addon]
  const list = early(from)
  quick.asked[0]!.resolve([stream('a', { audio: ['en'] }), stream('b')])
  expect(await waits(list)).toBe(true)
  // The page asked in English: the play ranks for itself.
  expect(await play(from)).toMatchObject({ next: 1, audio: ['pt-BR'] })
  expect([quick.asked.length, slow.asked.length]).toEqual([1, 1])
})

test('leaving the page ends its list, and a play that joined the search goes on (#3241)', async () => {
  const quick = searches('quick')
  const page = new AbortController()
  const list = early([quick.addon], { signal: page.signal })
  const found = play([quick.addon])
  page.abort()
  quick.asked[0]!.resolve([stream('a')])
  expect(await found).toMatchObject({ next: 1 })
  await list
  expect(quick.asked).toHaveLength(1)
})

test.each<[string, boolean]>([
  ['with Real-Debrid', true],
  ['without it', false],
])(
  'an early search that fails after the tap is asked again, for as long as it had gone on by then, %s (#3241)',
  async (_, debrid) => {
    vi.useFakeTimers({ toFake: ['Date'], now: 0 })
    const limits = vi.spyOn(AbortSignal, 'timeout')
    onTestFinished(() => {
      vi.useRealTimers()
      vi.restoreAllMocks()
    })
    const only = searches('only')
    const from = [only.addon]
    const app = { ...pt, torrents: true, independent: () => true }
    const list = debrid ? early(from) : torrentSources(film, app, from, true)
    vi.setSystemTime(7000)
    const found = debrid ? play(from) : torrentSources(film, app, from)
    expect(await waits(found)).toBe(true)
    limits.mockClear()
    only.asked[0]!.reject(new AddonFailure('addon_unavailable'))
    expect(await list).toMatchObject({ error: 'addon_unavailable' })
    expect(await waits(found)).toBe(true)
    // Asked at the tap, the search would have ended by then too.
    expect(limits.mock.calls).toEqual([[7000]])
    only.asked[1]!.resolve([stream('a')])
    expect(numbers(await found)).toEqual({ a: 1 })
  },
)

test('an early search the addon refused as too many is not asked again (#3241)', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: 0 })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const only = searches('only')
  const list = early([only.addon])
  vi.setSystemTime(7000)
  const found = play([only.addon])
  expect(await waits(found)).toBe(true)
  only.asked[0]!.reject(new AddonFailure('addon_throttled'))
  await list
  expect(await found).toMatchObject({ error: 'addon_unavailable' })
  expect(only.asked).toHaveLength(1)
})

test('an early list half an hour old is not used (#3241)', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: 0 })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const only = searches('only')
  const list = early([only.addon])
  only.asked[0]!.resolve([stream('a')])
  await list
  vi.setSystemTime(31 * 60_000)
  const found = play([only.addon])
  expect(await waits(found)).toBe(true)
  only.asked[1]!.resolve([stream('b')])
  expect(numbers(await found)).toEqual({ b: 1 })
})

test('a "Dual" debrid file does not stop the wait for slower addons when a language is asked (#3660)', async () => {
  const fast = held('fast')
  const slow = held('slow')
  downloaded = ['a']
  const found = play([fast.addon, slow.addon])
  fast.answer(stream('a', { ambiguousAudio: true }))
  expect(await waits(found)).toBe(true)
  slow.answer(stream('b'))
  expect(numbers(await found)).toEqual({ a: 1, b: 2 })
})

test('recursive all-addon discovery reuses the parent deadline instead of doubling the search budget (#4049)', async () => {
  const [quick, slow] = [held('quick'), held('slow')]
  const heldSignals: AbortSignal[] = []
  const client: DebridClient = {
    service: 'torbox',
    account: 'bounded-deadline',
    kinds: ['torrent'],
    checksCache: true,
    async held(signal, files) {
      heldSignals.push(signal)
      const listed = await files()
      const cached = listed.find((file) => file.hash === stream('b').hash)
      return cached ? new Map([[cached.hash, 'entry-b']]) : new Map()
    },
    contents: async () => undefined,
    add: async () => ({ id: 'entry-b' }),
    fetch: async () => 'entry-b',
    state: async () => ({
      isNew: false,
      file: () => ({ position: 0, link: 'https://cdn.example/b.mp4' }),
    }),
    ready: async () => ({ position: 0, link: 'https://cdn.example/b.mp4' }),
    open: async () => ({ url: 'https://cdn.example/b.mp4', position: 0 }),
    remove: async () => {},
  }
  quick.answer(stream('a'))
  const found = resolveAddon(film, client, pt, allow, [quick.addon, slow.addon])
  expect(await waits(found)).toBe(true)
  slow.answer(stream('b'))
  const opened = await found
  if (opened instanceof Response) throw new Error('refused')
  expect(opened).toMatchObject({ url: 'https://cdn.example/b.mp4' })
  // Recursive expansion ran a second held() check, reusing the exact same deadline.
  expect(heldSignals).toHaveLength(2)
  expect(heldSignals[1]).toBe(heldSignals[0])

  // Aborting the caller's deadline also aborts the recursive all-addon discovery.
  forgetAddonAnswers()
  const [fast2, slow2] = [held('quick'), held('slow')]
  const parent = new AbortController()
  heldSignals.length = 0
  fast2.answer(stream('a'))
  const aborted = resolveAddon(
    film,
    client,
    { ...pt, signal: parent.signal },
    allow,
    [fast2.addon, slow2.addon],
  )
  expect(await waits(aborted)).toBe(true)
  expect(heldSignals).toHaveLength(2)
  expect(heldSignals[1]!.aborted).toBe(false)
  parent.abort()
  expect(heldSignals[1]!.aborted).toBe(true)
  slow2.answer(stream('b'))
  await aborted.catch(() => undefined)
})

/** A debrid that tells its cache, fetches the rest and holds the torrents of
 * `letters`: it opens each at an address that names the key. */
function key(account: string, ...letters: string[]): DebridClient {
  const file = { position: 0, link: `https://cdn.example/${account}.mp4` }
  return {
    service: 'torbox',
    account,
    kinds: ['torrent'],
    checksCache: true,
    held: async () => new Map(letters.map((l) => [l.repeat(40), l])),
    contents: async () => undefined,
    add: async () => ({ id: 'added' }),
    fetch: async () => 'added',
    state: async () => ({ isNew: false, file: () => file }),
    ready: async () => file,
    open: async () => ({ url: file.link, position: 0 }),
    remove: async () => {},
  }
}

test('opening a ready file cancels the other account lookup without a second open', async () => {
  const { addon, answer } = held('only')
  answer(stream('a', { audio: ['ja'] }))
  const waiting = key('waiting')
  let cancelled = false
  waiting.held = (signal) =>
    new Promise((_, reject) => {
      signal.addEventListener(
        'abort',
        () => {
          cancelled = true
          reject(signal.reason)
        },
        { once: true },
      )
    })
  const opened = vi.spyOn(waiting, 'open')
  const result = await resolveAddon(
    { ...film, season: 1, episode: 1 },
    [key('ready', 'a'), waiting],
    { ...pt, language: 'ja' },
    allow,
    [addon],
  )
  expect(result).toMatchObject({ url: 'https://cdn.example/ready.mp4' })
  expect(cancelled).toBe(true)
  expect(opened).not.toHaveBeenCalled()
})

test('at the exact quality she picked, a file any key of the Casa holds opens through it, ahead of a link and a torrent with more seeds (#4807)', async () => {
  const { addon, answer } = held('only')
  const at720 = { resolution: 720 }
  const direct = {
    url: 'https://links.example/c.mp4',
    showsAddon: () => false,
  }
  answer(
    stream('a', { ...at720, seeds: 900 }),
    stream('c', { ...at720, direct }),
    stream('b', { ...at720, seeds: 1 }),
  )
  const found = await resolveAddon(
    film,
    [key('first'), key('second', 'b')],
    {
      ...exact,
      independent: () => true,
      // Torrents played better on such devices.
      history: (route) => () => (route === 'torrent' ? [-1, 0] : [0, 0]),
    },
    allow,
    [addon],
  )
  if (found instanceof Response) throw new Error('refused')
  expect(found).toMatchObject({ url: 'https://cdn.example/second.mp4' })
  expect(numbers(found)).toEqual({ b: 1, c: 2, a: 3 })
})

test('at the exact quality she picked, a held file whose read tracks lack her language does not lead (#4807)', async () => {
  onTestFinished(closeFileTracks)
  const at720 = { resolution: 720, index: 0 }
  const dual = stream('b', { ...at720, seeds: 1, ambiguousAudio: true })
  const { addon, answer } = held('only')
  answer(stream('a', { ...at720, seeds: 900 }), dual)
  downloaded = ['b']
  const options: SourceOptions = {
    ...exact,
    independent: () => true,
    // Torrents played better on such devices.
    history: (route) => () => (route === 'torrent' ? [-1, 0] : [0, 0]),
  }
  const order = async (id: string) => {
    const { choices } = await play([addon], { ...options, play: id })
    return choices?.map(({ hash }) => hash[0])
  }
  expect(await order('unread')).toEqual(['b', 'a'])
  recordTracks(playbackFile(dual), {
    source: 'header',
    video: { codec: 'h264', width: 1280, height: 536 },
    audio: [
      {
        language: 'en',
        codec: 'aac',
        channels: 2,
        role: 'main',
        default: null,
      },
    ],
  })
  expect(await order('read')).toEqual(['a', 'b'])
})

/** What a play of 720p that asks for `more` gets, by letter: a is in her
 * language and nobody holds it, b, c and d are held in it at 720p, 480p and
 * 1080p, and e is held in English at 720p. */
async function askedAt720(more: Partial<SourceOptions>) {
  const { addon, answer } = held('only')
  const at720 = { resolution: 720 }
  answer(
    stream('a', { ...at720, seeds: 900 }),
    stream('e', { ...at720, seeds: 800, audio: ['en'] }),
    stream('d', { resolution: 1080 }),
    stream('c', { resolution: 480 }),
    stream('b', { ...at720, seeds: 1 }),
  )
  const keys = [key('first'), key('second', 'b', 'c', 'd', 'e')]
  const options = { ...pt, exactQuality: 720, marksAudio: true, ...more }
  const found = await resolveAddon(film, keys, options, allow, [addon])
  if (found instanceof Response) throw new Error('refused')
  const byNumber = Object.entries(numbers(found)).sort(([, a], [, b]) => a - b)
  return {
    found,
    order: byNumber.map(([letter]) => letter).join(''),
    toFetch: found.choices
      ?.filter((file) => file.toFetch)
      .map(({ hash }) => hash[0]),
  }
}
const torrents: Partial<SourceOptions> = {
  independent: () => true,
  // Torrents played better on such devices.
  history: (route: string) => () => (route === 'torrent' ? [-1, 0] : [0, 0]),
}

const bothPicks = [
  { how: 'picked for this play', anyAudio: true as const },
  { how: 'kept from another', anyAudio: undefined },
]

// "Sempre priorize o áudio" (#4669): what is held leads its own height and
// language, and no more (#4807).
test.each(
  bothPicks.flatMap(({ how, anyAudio }) => [
    { how, asked: { ...torrents, anyAudio }, order: 'bacde', toFetch: [] },
    // Where nothing plays by peers, what has to be downloaded comes after all
    // that is ready in her language, and before another one.
    { how, asked: { anyAudio }, order: 'bcdae', toFetch: ['a'] },
  ]),
)(
  '720p $how: the held file of it leads, then every height in her language, and English last ($order)',
  async ({ asked, order, toFetch }) => {
    const answer = await askedAt720(asked)
    expect(answer).toMatchObject({ order, toFetch })
    expect(answer.found).toMatchObject({ resolution: 720, audio: ['pt-BR'] })
  },
)

test.each(
  bothPicks.flatMap(({ how, anyAudio }) => [
    { how, asked: { ...torrents, anyAudio } },
    { how, asked: { anyAudio } },
  ]),
)(
  'with English picked by hand, 720p $how opens in it, and no held file in another language ever does ($asked)',
  async ({ asked }) => {
    const english = { ...asked, requestedAudio: 'en' }
    const { order, found } = await askedAt720(english)
    expect(order[0]).toBe('e')
    expect(found).toMatchObject({ audio: ['en'] })
    const failedFiles = new Set([fileOf('e')])
    const next = await askedAt720({ ...english, failedFiles })
    expect(next.found).toHaveProperty('error', 'no_source')
  },
)

const declaration = { film: 'tt7441658', season: 5, episode: 13, from: 0 }
const original: SourceOptions = {
  ...pt,
  language: 'ja',
  original: ['ja'],
  requestedAudio: 'ja',
  verifyOriginal: true,
}

function episodes(primary: Stream[]) {
  const calls: unknown[] = []
  const addon: Addon = {
    name: 'episodes',
    async streams({ season }) {
      calls.push(season)
      return season === 5
        ? primary
        : [
            stream('b', {
              filename: 'Black Clover 183.mkv',
              index: 0,
              audio: ['ja'],
            }),
          ]
    },
  }
  return { calls, addon }
}

test('a dub alone cannot hide the original in the alternate episode list', async () => {
  const { calls, addon } = episodes([stream('a')])
  const list = await torrentSources(
    declaration,
    { ...original, requestedAudio: undefined },
    [addon],
  )
  expect(calls).toEqual([5, 2])
  expect(list.choices?.map((file) => file.filename)).toEqual([
    'Black Clover 183.mkv',
  ])
})

test('Play respects a fixed height across numberings and never returns a dub', async () => {
  onTestFinished(closeFileTracks)
  const { calls, addon } = episodes([
    stream('a', { audio: ['ja'], resolution: 720 }),
    stream('c', { audio: ['en'] }),
  ])
  const client = key('quality', 'a', 'b', 'c')
  recordTracks(playbackFile({ hash: 'b'.repeat(40), index: 0 }), {
    source: 'header',
    video: null,
    audio: [{ ...track('ja'), default: true }],
  })
  const found = await resolveAddon(
    declaration,
    [client],
    {
      ...original,
      requestedAudio: undefined,
      exactQuality: 1080,
      play: 'quality',
    },
    allow,
    [addon],
  )
  expect(calls).toEqual([5, 2])
  expect(found).toMatchObject({ resolution: 1080, audio: ['ja'] })
})

const mappedFile = 'Black.Clover.S02E13.Final.Declaration.183.mkv'
test.each([
  [mappedFile, true],
  ['Black.Clover.183.mkv', true],
  ['Black.Clover.S02E12.Final.Declaration.183.mkv', false],
  ['Black.Clover.S02E13.183.mkv', false],
  ['S02E12/' + mappedFile, false],
  ['Black.Clover.S02E13.S02E12.183.mkv', false],
])(
  'a targeted catalog S05E13 opens only the verified alternate %s',
  async (actual, accepted) => {
    onTestFinished(closeFileTracks)
    downloadedFile(actual)
    const source = stream('b', {
      index: 0,
      audio: ['ja'],
      filename: accepted ? actual : mappedFile,
    })
    const addon: Addon = {
      name: 'fake',
      streams: async ({ season }) => (season === 2 ? [source] : []),
    }
    const result = await play(
      [addon],
      { ...originalOnly, play: 'targeted', expectedFile: playbackFile(source) },
      { film: 'tt7441658', season: 5, episode: 13, from: 0 },
    )
    expect(result.url).toBe(
      accepted ? 'https://cdn.example/final.mkv' : undefined,
    )
    expect(result.file?.fileIdx).toBe(accepted ? 0 : undefined)
    expect(result.error ?? result.advance?.reason).toBe(
      accepted ? undefined : 'no_source',
    )
  },
)

test('Play counts each provider up to selection without waiting for the last answer', async () => {
  const slow = held('late')
  const streams = vi.fn<Addon['streams']>(async () => [
    stream('f', { addons: ['private'], filename: 'secret.mkv' }),
    stream('d', { addons: ['private'], resolution: 720 }),
  ])
  const from = [
    { name: 'private', streams },
    { name: 'empty', streams: async () => [] },
    slow.addon,
  ]
  const ask = async () => {
    const answer = await timeResolver({}, 'debrid', undefined, async () =>
      Response.json(
        await play(from, { ...pt, resolution: 1080, exactQuality: 1080 }),
      ),
    )
    const evidence = answer.headers.get('Finder-Discovery')
    return JSON.parse(evidence ?? 'null') as unknown
  }
  const cold = await ask()
  const warm = await ask()
  slow.answer()
  expect(streams).toHaveBeenCalledTimes(1)
  for (const [reply, cached] of [
    [cold, false],
    [warm, true],
  ] as const) {
    expect(reply).toMatchObject({
      listed: 2,
      providers: [
        {
          slot: 1,
          state: 'answered',
          listed: 2,
          matched: 2,
          admitted: 2,
          eligible: 1,
          selected: 1,
          evaluation: { resolution: 1, asked: 1, attempted: 1 },
          cached,
          limit: 'unknown',
        },
        { slot: 2, state: 'empty', listed: 0, cached },
        { slot: 3, state: 'pending' },
      ],
    })
    expect(JSON.stringify(reply)).not.toMatch(/private|secret|ffff|https/)
  }
})

test.each(['empty', 'failure', 'conflict', 'cancellation'])(
  'listing totals stay with the provider rows after a late %s',
  async (outcome) => {
    const quick = held('quick')
    const slow = held('slow')
    const media = { ...film, season: 1, episode: 1 }
    const viewer = new AbortController()
    const signal = new AbortController().signal
    const cancelled = outcome === 'cancellation'
    const reply = await timeResolver({}, 'list', undefined, async () => {
      const work = discoverUntil(
        media,
        signal,
        [quick.addon, slow.addon],
        false,
        (streams) => streams.length > 0,
        viewer.signal,
      )
      if (cancelled) viewer.abort()
      else quick.answer(stream('a', { filename: 'Show.S01E01.mkv' }))
      const [result] = await Promise.allSettled([work])
      expect(result).toMatchObject(
        cancelled
          ? { status: 'rejected', reason: viewer.signal.reason }
          : { status: 'fulfilled', value: { waiting: 1 } },
      )
      if (cancelled) quick.answer()
      if (outcome === 'failure') slow.fail()
      else if (outcome === 'conflict')
        slow.answer(stream('b', { filename: 'Show.S01E02.mkv' }))
      else slow.answer()
      // Drain the provider continuations before the resolver sends its header.
      await new Promise(setImmediate)
      return new Response(null, { status: cancelled ? 499 : 200 })
    })
    const evidence = discoveryOf(reply)
    expect(evidence).toMatchObject(
      cancelled
        ? { providers: [{ state: 'cancelled' }, { state: 'cancelled' }] }
        : {
            listed: 1,
            providers: [{ state: 'answered' }, { state: 'pending' }],
          },
    )
    expect(evidence).not.toHaveProperty('empty')
    expect(evidence).not.toHaveProperty('failed')
    expect(evidence).not.toHaveProperty('conflicts')
  },
)

test('a cancelled play leaves the late listing to another viewer without ranking it (#5603)', async () => {
  const slow = held('slow')
  const last = held('last')
  const from = [slow.addon, last.addon]
  const viewer = new AbortController()
  const deadline = new AbortController().signal
  const enough = vi.fn<() => boolean>(() => true)
  const left = discoverUntil(film, deadline, from, false, enough, viewer.signal)
  const other = discoverUntil(film, deadline, from)
  viewer.abort()
  await expect(left).rejects.toMatchObject({ name: 'AbortError' })
  slow.answer(stream('b'))
  last.answer()
  expect((await other).streams).toMatchObject([{ hash: stream('b').hash }])
  expect(enough).not.toHaveBeenCalled()
})

test('A late throttle survives early selection without provider details', async () => {
  const warn = vi.spyOn(console, 'warn').mockReturnValue(undefined)
  onTestFinished(() => {
    warn.mockRestore()
  })
  const quick = held('quick')
  const late = Promise.withResolvers<Response>()
  vi.stubGlobal('fetch', () => late.promise)
  const slow = stremioAddon('private-provider', 'https://private.test/')
  const from = [quick.addon, slow]
  quick.answer(stream('a'))
  const signal = new AbortController().signal
  const first = await discoverUntil(film, signal, from, false, () => true)
  expect(first.waiting).toBe(1)
  late.resolve(new Response(null, { status: 429 }))
  await vi.waitFor(() =>
    expect(warn).toHaveBeenCalledWith('Discovery failed', 'addon_throttled'),
  )
  expect(warn.mock.calls).toEqual([['Discovery failed', 'addon_throttled']])
})

test('a late provider past its deadline cannot hold the reserve or populate the next play (#5603)', async () => {
  const quick = held('quick')
  const slow = held('slow')
  const deadline = new AbortController()
  const from = [quick.addon, slow.addon]
  quick.answer(stream('a'))
  const first = await discoverUntil(
    film,
    deadline.signal,
    from,
    false,
    () => true,
  )
  expect(first.waiting).toBe(1)
  const reserve = discoverUntil(film, new AbortController().signal, from)
  deadline.abort()
  expect((await reserve).streams.map((s) => s.hash)).toEqual([stream('a').hash])
  slow.answer(stream('b'))
  const next = held('slow')
  next.answer(stream('c'))
  const fresh = await discoverUntil(film, new AbortController().signal, [
    next.addon,
  ])
  expect(fresh.streams.map((s) => s.hash)).toEqual([stream('c').hash])
})

test('the same play takes a late original at the picked height before the last provider (#5603)', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const fast = held('fast')
  const late = held('late')
  const broken = held('broken')
  const calls = [fast, late, broken].map(({ addon }) => ({
    ...addon,
    streams: vi.fn<Addon['streams']>(addon.streams),
  }))
  const original = (letter: string) => stream(letter, { audio: ['ja'] })
  const options = {
    ...pt,
    language: 'ja',
    requestedAudio: 'ja',
    exactQuality: 1080,
  }
  realDebrid('a')
  setTimeout(() => fast.answer(original('a')), 10)
  setTimeout(() => late.answer(original('b')), 300)
  setTimeout(() => broken.fail(), 800)
  const first = play(calls, options)
  await vi.advanceTimersByTimeAsync(10)
  expect(await waits(first)).toBe(false)
  expect((await first).advance).toMatchObject({ fileId: fileOf('a') })
  expect((await first).advance?.remaining).toBeGreaterThan(0)
  const recovery = play(calls, {
    ...options,
    failedFiles: new Set([fileOf('a')]),
  })
  await vi.advanceTimersByTimeAsync(289)
  expect(await waits(recovery)).toBe(true)
  await vi.advanceTimersByTimeAsync(1)
  expect(await waits(recovery)).toBe(false)
  expect(await recovery).toMatchObject({
    next: 2,
    audio: ['ja'],
    resolution: 1080,
    more: true,
  })
  await vi.advanceTimersByTimeAsync(500)
  expect(added).toEqual(['a', 'b'])
  for (const addon of calls) expect(addon.streams).toHaveBeenCalledOnce()
})

test.each([
  { index: undefined, verified: true },
  { index: 0, verified: true },
  { index: undefined, verified: false },
  { index: 0, verified: false },
])(
  'equal durations cannot identify a pack replacement, index $index, verified $verified (#5612)',
  async ({ index, verified }) => {
    const filename = 'Show.S01E03.mkv'
    const neighbor = 'Show.S01E04.mkv'
    const addon = held('pack')
    addon.answer(
      stream('e', { filename: neighbor, index: 0, audio: ['en'] }),
      stream('e', { filename, index, audio: ['en'] }),
    )
    const opened: (string | null)[] = []
    vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
      const path = new URL(input).pathname
      if (path.endsWith('/torrents')) return Response.json([])
      if (path.endsWith('/addMagnet')) return Response.json({ id: 'pack' })
      if (path.includes('/info/'))
        return Response.json({
          status: 'downloaded',
          files: [
            neighbor,
            verified ? filename : 'Unknown.mkv',
            'Extras/' + filename,
          ].map((name, i) => ({
            id: i + 1,
            path: '/' + name,
            selected: 1,
            duration: 1440,
          })),
          links: ['wrong', 'candidate', 'extra'].map(
            (name) => 'https://real-debrid.com/d/' + name,
          ),
        })
      const link = (init.body as URLSearchParams).get('link')
      opened.push(link)
      return Response.json({
        download: 'https://cdn.example/' + link?.split('/').at(-1),
      })
    })
    const answer = await play(
      [addon.addon],
      { ...pt, language: 'en' },
      { ...film, season: 1, episode: 3 },
    )
    expect(opened).toEqual(
      verified ? ['https://real-debrid.com/d/candidate'] : [],
    )
    expect(answer).toMatchObject(
      verified
        ? {
            url: 'https://cdn.example/candidate',
            file: { infoHash: 'e'.repeat(40), fileIdx: 1 },
          }
        : { advance: { reason: 'no_source', remaining: 0 } },
    )
  },
)

const originalOnly = {
  ...pt,
  language: 'ja',
  requestedAudio: 'ja',
  onlyAudio: true,
  exactQuality: 1080,
}

function delayedListing() {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const quick = held('primary')
  const late = held('reserve')
  setTimeout(() => quick.answer(stream('c')), 10)
  setTimeout(() => late.answer(stream('d', { audio: ['ja'] })), 300)
  return [quick, late].map(({ addon }) => ({
    ...addon,
    streams: vi.fn<Addon['streams']>(addon.streams),
  }))
}

test('a dub-only primary waits for the fixed-quality original once, then Play reuses both listings (#5612)', async () => {
  const from = delayedListing()
  for (const delay of [300, 0]) {
    const start = Date.now()
    const answer = play(from, { ...originalOnly, play: 'play-' + delay }).then(
      (result) => ({ result, elapsed: Date.now() - start }),
    )
    await vi.advanceTimersByTimeAsync(delay)
    expect(await waits(answer)).toBe(false)
    expect(await answer).toMatchObject({
      elapsed: delay,
      result: {
        audio: ['ja'],
        resolution: 1080,
        file: { infoHash: 'd'.repeat(40) },
      },
    })
    for (const provider of from) expect(provider.streams).toHaveBeenCalledOnce()
  }
  expect(added).toEqual(['d'])
})

test.each([true, false])(
  'cancellation wins before a late original can open, reply queued first = %s (#5612)',
  async (replyFirst) => {
    const quick = held('dub')
    const late = held('original')
    quick.answer(stream('c'))
    const viewer = new AbortController()
    const from = [quick.addon, late.addon]
    const pending = play(replyFirst ? from : from.toReversed(), {
      ...originalOnly,
      signal: viewer.signal,
    })
    expect(await waits(pending)).toBe(true)
    const reply = () => late.answer(stream('d', { audio: ['ja'] }))
    if (replyFirst) reply()
    viewer.abort()
    if (!replyFirst) reply()
    expect(await pending).not.toHaveProperty('url')
    expect(added).toEqual([])
  },
)

test('a capped pack yields only Final Declaration at the requested quality on cold and warm Play (#5612)', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  onTestFinished(closeFileTracks)
  const { mediafusionAt } = await import('./addons/mediafusion')
  const provider = mediafusionAt('https://provider.test/', undefined)
  if (!provider) throw new Error('missing fixture provider')
  const media = { film: 'tt7441658', season: 5, episode: 13, from: 0 }
  const names = [
    'Black.Clover.S02E12.182.mkv',
    'Extras/Black.Clover.S02E13.Final.Declaration.183.mkv',
    'Black.Clover.S02E13.Final.Declaration.183.mkv',
  ]
  const pack = names.map((filename, fileIdx) => ({
    name: '1080p \u{1f1ef}\u{1f1f5}',
    fileIdx,
    infoHash: 'f'.repeat(40),
    behaviorHints: { filename },
  }))
  const pinned = { ...originalOnly, resolution: 1080 }
  const calls: string[] = []
  const opened: (string | null)[] = []
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    const { host, pathname } = new URL(input)
    if (host === 'cdn.example' && pathname === '/final.mkv')
      return japaneseVideo()
    if (host === 'provider.test') {
      calls.push(pathname)
      vi.setSystemTime(Date.now() + 40)
      const header = new Headers(init.headers).get('encoded_user_data')
      const { mxs, mspr = 60 } = JSON.parse(
        Buffer.from(header ?? '', 'base64url').toString(),
      ) as { mxs: number; mspr?: number }
      const dubs = Array.from({ length: Math.min(60, mspr) }, (_, i) => ({
        name: '2160p \u{1f1e7}\u{1f1f7}',
        infoHash: i.toString(16).padStart(40, '0'),
        behaviorHints: { filename: names[2] },
      }))
      return Response.json({
        streams: pathname.endsWith(':2:13.json')
          ? [...dubs, ...pack].slice(0, mxs)
          : [],
      })
    }
    if (pathname.endsWith('/torrents')) return Response.json([])
    if (pathname.endsWith('/addMagnet')) return Response.json({ id: 'mapped' })
    if (pathname.includes('/info/'))
      return Response.json({
        status: 'downloaded',
        files: names.map((path, id) => ({
          path: '/' + path,
          id: id + 1,
          selected: 1,
        })),
        links: names.map((_, i) => 'https://real-debrid.com/d/' + i),
      })
    opened.push((init.body as URLSearchParams).get('link'))
    return Response.json({ download: 'https://cdn.example/final.mkv' })
  })
  for (const delay of [80, 0]) {
    const start = Date.now()
    const answer = play(
      [provider],
      { ...pinned, play: 'mapped-' + delay },
      media,
    ).then((result) => ({ result, elapsed: Date.now() - start }))
    expect(await waits(answer)).toBe(false)
    expect(await answer).toMatchObject({
      elapsed: delay,
      result: {
        audio: ['ja'],
        resolution: 1080,
        file: { infoHash: 'f'.repeat(40), fileIdx: 2 },
      },
    })
    expect(calls).toEqual([
      '/stream/series/tt7441658:5:13.json',
      '/stream/series/tt7441658:2:13.json',
    ])
  }
  expect(opened).toEqual([
    'https://real-debrid.com/d/2',
    'https://real-debrid.com/d/2',
  ])
  // A warm alternate must not rescue the adjacent, unmapped episode.
  for (const delay of [40, 0]) {
    const start = Date.now()
    const adjacent = await play(
      [provider],
      { ...pinned, play: 'adjacent-' + delay },
      { ...media, episode: 12 },
    )
    expect(adjacent.error).toBe('no_source')
    expect(Date.now() - start).toBe(delay)
    expect(calls.slice(2)).toEqual(['/stream/series/tt7441658:5:12.json'])
    expect(opened).toHaveLength(2)
  }
  const { streams } = await discoverUntil(media, new AbortController().signal, [
    provider,
  ])
  const selected = streams.find((s) => s.hash === pack[2]!.infoHash)!
  const targeted = await play(
    [provider],
    { ...pinned, play: 'targeted', expectedFile: playbackFile(selected) },
    media,
  )
  expect(targeted).toMatchObject({ audio: ['ja'], file: { fileIdx: 2 } })
  expect(opened.slice(2)).toEqual(['https://real-debrid.com/d/2'])
})

const finalDeclaration = { film: 'tt7441658', season: 5, episode: 13, from: 0 }
const japanese = {
  ...pt,
  language: 'ja',
  original: ['ja'],
  requestedAudio: 'ja',
}
test('a direct original starts beside debrid while UHD is pending and keeps its number (#6242)', async () => {
  const [quick, slow] = [held('quick'), held('slow')]
  const later = vi.fn<Addon['streams']>(slow.addon.streams)
  const from = [quick.addon, { ...slow.addon, streams: later }]
  const url = 'https://93.184.215.14/original.mkv'
  const options = { ...japanese, verifyOriginal: true }
  const clients = [key('ready', 'b')]
  const video = await (await japaneseVideo()).arrayBuffer()
  const probe = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(
    async (_url, init) =>
      new Response(init.method === 'HEAD' ? null : video, {
        headers: { 'content-type': 'video/x-matroska' },
      }),
  )
  vi.stubGlobal('fetch', probe)
  quick.answer(
    stream('a', { audio: ['ja'], direct: { url, showsAddon: () => false } }),
  )
  const playing = resolveAddon(film, clients, options, allow, from)
  await waits(playing)
  expect(probe.mock.calls.map(([url]) => String(url))).toContain(url)
  expect(await waits(playing)).toBe(false)
  expect(await playing).toMatchObject({ link: { url }, next: 1, more: true })
  slow.answer(stream('b', { audio: ['ja'], resolution: 2160 }))
  expect(numbers(await refreshAddon(film, clients, options, from))).toEqual({
    a: 1,
    b: 2,
  })
  expect(later).toHaveBeenCalledTimes(1)
})

test.each(['ready', 'cancelled', 'dub'])(
  'after a refused direct offer, discovery ends with %s (#6242)',
  async (outcome) => {
    const viewer = new AbortController()
    const [quick, next, slow] = [held('quick'), held('next'), held('slow')]
    const clients = [key('ready', 'b')]
    const probe = vi.fn<() => Promise<Response>>(
      async () => new Response(null, { status: 404 }),
    )
    vi.stubGlobal('fetch', probe)
    quick.answer(
      stream('d', {
        audio: ['ja'],
        direct: {
          url: 'https://93.184.215.14/dead.mp4',
          showsAddon: () => false,
        },
      }),
    )
    const playing = resolveAddon(
      film,
      clients,
      { ...japanese, signal: viewer.signal },
      allow,
      [quick.addon, next.addon, slow.addon],
    )
    expect(await waits(playing)).toBe(true)
    expect(probe).toHaveBeenCalled()
    if (outcome === 'cancelled') viewer.abort()
    expect(await waits(playing)).toBe(outcome !== 'cancelled')
    next.answer(stream('b', { audio: [outcome === 'dub' ? 'en' : 'ja'] }))
    expect(await waits(playing)).toBe(outcome === 'dub')
    slow.answer()
    const result = await playing
    expect('url' in result).toBe(outcome === 'ready')
    const cancelled = expect.any(String) as string
    const expected =
      outcome === 'ready'
        ? { url: 'https://cdn.example/ready.mp4', more: true }
        : {
            error: outcome === 'dub' ? 'no_source' : cancelled,
          }
    expect(result).toMatchObject(expected)
  },
)

test('without debrid, a failed link can yield to another addon before the last reply (#6242)', async () => {
  const [quick, next, slow] = [held('quick'), held('next'), held('slow')]
  quick.answer(
    stream('d', {
      audio: ['ja'],
      direct: {
        url: 'https://93.184.215.14/dead.mp4',
        showsAddon: () => false,
      },
    }),
  )
  const first = await torrentSources(film, { ...japanese, torrents: true }, [
    quick.addon,
    next.addon,
    slow.addon,
  ])
  expect(first.more).toBe(true)
  const recovery = first.recover?.()
  expect(recovery).toBeDefined()
  next.answer(stream('b', { audio: ['ja'] }))
  expect(await recovery).toMatchObject({ more: true })
  slow.answer()
})

test('an uncached UHD offer does not hold a ready HD answer for the last addon (#6242)', async () => {
  const [quick, next, slow] = [held('quick'), held('next'), held('slow')]
  const client = key('ready', 'b')
  const fetch = vi.spyOn(client, 'fetch')
  quick.answer(stream('a', { audio: ['ja'], resolution: 2160 }))
  const playing = resolveAddon(film, [client], japanese, allow, [
    quick.addon,
    next.addon,
    slow.addon,
  ])
  expect(await waits(playing)).toBe(true)
  next.answer(stream('b', { audio: ['ja'] }))
  expect(await waits(playing)).toBe(false)
  expect(await playing).toMatchObject({ resolution: 1080, more: true })
  expect(fetch).not.toHaveBeenCalled()
  slow.answer()
})

test('confirmed Japanese dialogue leads unread UHD and Japanese commentary over a dub', async () => {
  onTestFinished(closeFileTracks)
  const { addon, answer } = held('fake')
  const hd = stream('a', { index: 0, audio: ['ja'] })
  const uhd = { index: 0, resolution: 2160, audio: ['ja'] }
  const dub = stream('b', { ...uhd, filename: 'Native.4K.mkv' })
  answer(dub, stream('c', uhd), hd)
  const track = { codec: 'aac', channels: 2, default: null }
  recordTracks(playbackFile(hd), {
    source: 'header',
    video: null,
    audio: [{ ...track, language: 'ja', role: 'main' }],
  })
  recordTracks(playbackFile(dub), {
    source: 'header',
    video: null,
    audio: [
      { ...track, language: 'en', role: 'main' },
      { ...track, language: 'ja', role: 'commentary' },
    ],
  })
  const result = await refreshAddon(
    film,
    [key('language', 'a', 'b', 'c')],
    { ...japanese, verifyOriginal: true },
    [addon],
  )
  expect(result.choices?.map((file) => file.hash[0])).toEqual(['a', 'c', 'b'])
})

test('a ready HD link precedes a cached upscale but still allows a manual UHD pick', async () => {
  const { addon, answer } = held('fake')
  const upscale = stream('a', {
    audio: ['ja'],
    resolution: 2160,
    release: 'Film.Native.4K.AI-Upscale',
  })
  const link = stream('b', {
    audio: ['ja'],
    direct: { url: 'https://cdn.example/hd.mp4', showsAddon: () => false },
  })
  answer(upscale, link)
  const order = async (exactQuality?: number) => {
    const result = await refreshAddon(
      film,
      [key('quality', 'a')],
      { ...japanese, verifyOriginal: true, exactQuality },
      [addon],
    )
    return result.choices?.map((file) => file.hash[0])
  }
  expect(await order()).toEqual(['b', 'a'])
  expect(await order(2160)).toEqual(['a', 'b'])
})

const alternateFile = stream('b', {
  index: 0,
  audio: ['ja'],
  filename: 'Black Clover 2026 S02E13 Final Declaration.mkv',
})

test.each([
  [
    'remembered',
    {},
    {
      audio: ['ja'],
      resolution: 1080,
      file: { infoHash: 'b'.repeat(40), fileIdx: 0 },
    },
  ],
  [
    'picked on the Chromecast',
    { anyAudio: true, marksAudio: true, nearestQuality: true },
    {
      audio: ['ja'],
      resolution: 1080,
      file: { infoHash: 'b'.repeat(40), fileIdx: 0 },
    },
  ],
  ['pinned', { resolution: 2160 }, { error: 'no_source' }],
  [
    'picked in an old app',
    { anyAudio: true, marksAudio: true },
    { error: 'no_source' },
  ],
] as const)(
  'Final Declaration without the %s 4K never plays a dub or a neighbor',
  async (_, asked, expected) => {
    onTestFinished(closeFileTracks)
    downloaded = ['a', 'b', 'c']
    const { filename } = alternateFile
    downloadedFile(filename!)
    const { addon, answer } = held('fake')
    answer(
      // Her 4K, in a dub and of the episode before.
      {
        ...alternateFile,
        hash: 'a'.repeat(40),
        resolution: 2160,
        audio: ['en'],
      },
      {
        ...alternateFile,
        hash: 'c'.repeat(40),
        resolution: 2160,
        filename: 'Black Clover S02E12 182.mkv',
      },
      alternateFile,
    )
    const result = await play(
      [addon],
      { ...japanese, exactQuality: 2160, ...asked },
      finalDeclaration,
    )
    expect(result).toMatchObject(expected)
    expect('url' in result).toBe(!('error' in expected))
  },
)

test.each([
  ['she chose by hand', true, { resolution: 1080, audio: ['ja'] }],
  ['the app gets ready by itself', undefined, { error: 'no_source' }],
] as const)(
  'after a pick of 4K, a 1080p file of Final Declaration that %s',
  async (_, pressed, expected) => {
    onTestFinished(closeFileTracks)
    downloaded = ['b']
    downloadedFile(alternateFile.filename!)
    const { addon, answer } = held('fake')
    answer(alternateFile)
    const result = await play(
      [addon],
      {
        ...japanese,
        exactQuality: 2160,
        anyAudio: true,
        manual: true,
        step: false,
        expectedFile: playbackFile(alternateFile),
        pressed,
      },
      finalDeclaration,
    )
    expect(result).toMatchObject(expected)
  },
)

function delayedEpisodes(name = 'fake') {
  const primary = held('primary')
  const alternate = held('alternate')
  const calls: string[] = []
  const deadlines: AbortSignal[] = []
  const addon: Addon = {
    name,
    streams(media, signal) {
      calls.push([media.season, media.episode].join(':'))
      deadlines.push(signal)
      const reply = media.season === 5 ? primary : alternate
      return reply.addon.streams(media, signal)
    },
  }
  return { primary, alternate, addon, calls, deadlines }
}

test('only automatic recovery uses the same discovery deadline', async () => {
  const { primary, alternate, addon, calls, deadlines } = delayedEpisodes()
  primary.answer(stream('a', { index: 0, audio: ['ja'] }))
  alternate.answer(alternateFile)
  const list = (manual: boolean) =>
    torrentSources(finalDeclaration, { ...japanese, manual }, [addon])
  expect(await list(true)).not.toHaveProperty('recover')
  forgetAddonAnswers()
  calls.length = 0
  deadlines.length = 0
  const first = await list(false)
  expect(calls).toEqual(['5:13'])
  if (!('recover' in first) || !first.recover) throw new Error('No recovery')
  const other = await first.recover()
  expect(other.choices?.[0]?.hash).toBe('b'.repeat(40))
  expect(other).not.toHaveProperty('recover')
  expect(calls).toEqual(['5:13', '2:13'])
  expect(deadlines[1]).toBe(deadlines[0])
})

test('a warm mapped episode opens without waiting for a cold primary', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const { primary, alternate, addon, calls } = delayedEpisodes()
  alternate.answer(alternateFile)
  await discoverUntil(
    { ...finalDeclaration, season: 2 },
    new AbortController().signal,
    [addon],
  )
  const list = torrentSources(finalDeclaration, japanese, [addon])
  const pending = await waits(list)
  primary.answer()
  expect(pending).toBe(false)
  expect((await list).choices?.[0]?.hash).toBe('b'.repeat(40))
  expect(calls).toEqual(['2:13', '5:13'])
})

test.each([true, false])(
  'a pending primary shares its deadline with one alternate (primary wins %s)',
  async (first) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const { primary, alternate, addon, calls, deadlines } = delayedEpisodes()
    const list = torrentSources(finalDeclaration, japanese, [addon])
    await vi.advanceTimersByTimeAsync(PATIENCE_MS - 1)
    expect(calls).toEqual(['5:13'])
    await vi.advanceTimersByTimeAsync(1)
    expect(calls).toEqual(['5:13', '2:13'])
    expect(deadlines[1]).toBe(deadlines[0])
    if (first) primary.answer(stream('a', { index: 0, audio: ['ja'] }))
    else alternate.answer(alternateFile)
    expect((await list).choices?.[0]?.hash).toBe((first ? 'a' : 'b').repeat(40))
    primary.answer()
    alternate.answer()
  },
)

test.each([0, PATIENCE_MS])(
  'cancellation stops discovery after %i ms',
  async (delay) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const { primary, alternate, addon, calls } = delayedEpisodes()
    const cancel = new AbortController()
    const reply = await timeResolver({}, 'list', undefined, async () => {
      const list = discoverUntil(
        finalDeclaration,
        new AbortController().signal,
        [addon],
        false,
        undefined,
        cancel.signal,
      )
      await vi.advanceTimersByTimeAsync(delay)
      cancel.abort()
      await expect(list).rejects.toMatchObject({ name: 'AbortError' })
      return new Response(null, { status: 499 })
    })
    const evidence = discoveryOf(reply)
    expect(evidence).toMatchObject({
      providers: calls.map(() => ({ state: 'cancelled' })),
    })
    expect(evidence).not.toHaveProperty('listed')
    expect(evidence).not.toHaveProperty('opened')
    await vi.advanceTimersByTimeAsync(PATIENCE_MS)
    expect(calls).toEqual(delay ? ['5:13', '2:13'] : ['5:13'])
    alternate.answer(alternateFile)
    primary.answer()
  },
)

test.each(['valid', 'dub', 'pinned'])(
  'a fast %s primary only needs the alternate for a dub',
  async (kind) => {
    const { primary, alternate, addon, calls } = delayedEpisodes()
    primary.answer(
      stream('a', { index: 0, audio: [kind === 'valid' ? 'ja' : 'en'] }),
    )
    alternate.answer(alternateFile)
    const expectedFile =
      kind === 'pinned'
        ? playbackFile({ hash: 'a'.repeat(40), index: 0 })
        : undefined
    const list = await torrentSources(
      finalDeclaration,
      { ...japanese, expectedFile },
      [addon],
    )
    expect(calls).toEqual(kind === 'dub' ? ['5:13', '2:13'] : ['5:13'])
    expect(list.choices?.[0]?.hash).toBe(
      (kind === 'dub' ? 'b' : 'a').repeat(40),
    )
  },
)

function readyEpisodes(files: Stream[]) {
  const { primary, alternate, addon, calls } = delayedEpisodes()
  primary.answer(...files)
  alternate.answer(alternateFile)
  return { addon, calls }
}

/** What the server says of an uncertain primary found to speak `language`. */
function inspection(language: string | undefined) {
  const first = language === 'ja'
  return {
    listed: first ? 1 : 2,
    opened: 1,
    providers: [
      {
        variant: 'canonical',
        eligible: 1,
        selected: first ? 1 : 0,
        evaluation: {
          round: 1,
          asked: 1,
          attempted: 1,
          unknownUhd: 1,
          wrongLanguage: language === 'en' ? 1 : 0,
          missedInspection: language === undefined ? 1 : 0,
        },
      },
      ...(first
        ? []
        : [
            {
              variant: 'mapped',
              eligible: 1,
              selected: 1,
              evaluation: { round: 2, attempted: 1, wrongLanguage: 0 },
            },
          ]),
    ],
  }
}

test.each([
  ['ja', []],
  ['ja', ['en']],
  ['en', []],
  [undefined, []],
] as const)(
  'Play waits for silent inspection of an uncertain primary (%s, listed %j)',
  async (language, audio) => {
    onTestFinished(closeFileTracks)
    const primary = stream('a', {
      resolution: 2160,
      audio: [...audio],
      ambiguousAudio: true,
      index: 0,
    })
    const { calls, addon } = readyEpisodes([
      primary,
      ...(audio.length ? [{ ...primary, audio: [], addons: ['second'] }] : []),
    ])
    const client = key('episode', 'a', 'b')
    const inspected: string[] = []
    client.open = async (file) => ({
      url: 'https://cdn.example/episode.mkv',
      position: 0,
      download: file.link?.at(-1),
    })
    client.state = async (id) => ({
      isNew: false,
      file: () => ({ position: 0, link: `https://cdn.example/${id}` }),
    })
    client.tracks = async (id) => {
      inspected.push(id)
      const spoken = id === 'a' ? language : 'ja'
      if (!spoken) return undefined
      return {
        source: 'provider',
        video: null,
        audio: [{ ...track(spoken), default: true }],
      }
    }
    const options = {
      ...japanese,
      verifyOriginal: true,
      play: 'inspect-' + String(language) + audio.join(),
    }
    const reply = await timeResolver({}, 'debrid', undefined, async () =>
      Response.json(
        await resolveAddon(finalDeclaration, [client], options, allow, [addon]),
      ),
    )
    const found = await reply.json()
    const first = language === 'ja'
    const evidence = discoveryOf(reply)
    expect(evidence).toMatchObject(inspection(language))
    expect(inspected).toEqual(first ? ['a'] : ['a', 'b'])
    expect(calls).toEqual(first ? ['5:13'] : ['5:13', '2:13'])
    expect(found).toMatchObject({
      file: { infoHash: (first ? 'a' : 'b').repeat(40) },
      audio: ['ja'],
    })
  },
)

test('cancelling Play during inspection prevents an alternate request', async () => {
  onTestFinished(closeFileTracks)
  const cancel = new AbortController()
  const { calls, addon } = readyEpisodes([stream('a', { audio: [], index: 0 })])
  const client = key('cancelled', 'a')
  client.open = async () => {
    cancel.abort()
    return { position: 0, url: 'https://cdn.example/episode.mkv' }
  }
  const found = await resolveAddon(
    finalDeclaration,
    [client],
    {
      ...japanese,
      verifyOriginal: true,
      signal: cancel.signal,
      play: 'cancelled',
    },
    allow,
    [addon],
  )
  expect(calls).toEqual(['5:13'])
  expect(found).not.toHaveProperty('url')
})

test('the alternate cannot restart an exhausted inspection budget', async () => {
  onTestFinished(closeFileTracks)
  const files = ['a', 'c', 'd', 'e', 'f', 'g', 'h']
  const { calls, addon } = readyEpisodes(
    files.map((letter) => stream(letter, { audio: [], index: 0 })),
  )
  const client = key('budget', ...files, 'b')
  const opened = vi.spyOn(client, 'open')
  const found = await resolveAddon(
    finalDeclaration,
    [client],
    { ...japanese, verifyOriginal: true, play: 'budget', step: false },
    allow,
    [addon],
  )
  expect(calls).toEqual(['5:13', '2:13'])
  expect(opened).toHaveBeenCalledTimes(6)
  expect(found).toMatchObject({ error: 'no_source' })
})

test.each(['empty', 'dub', 'failure'])(
  'a late original survives an alternate %s',
  async (answer) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const { primary, alternate, addon, calls } = delayedEpisodes()
    const list = torrentSources(finalDeclaration, japanese, [addon])
    await vi.advanceTimersByTimeAsync(PATIENCE_MS)
    if (answer === 'failure') alternate.fail()
    else if (answer === 'dub')
      alternate.answer({ ...alternateFile, audio: ['en'] })
    else alternate.answer()
    expect(await waits(list)).toBe(true)
    primary.answer(stream('a', { index: 0, audio: ['ja'] }))
    expect((await list).choices?.[0]?.hash).toBe('a'.repeat(40))
    expect(calls).toEqual(['5:13', '2:13'])
  },
)

test.each([true, false])(
  'selection stays with the winning listing while opening (canonical wins %s)',
  async (canonical) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const { primary, alternate, addon } = delayedEpisodes()
    const client = key('winner', 'a', 'b')
    onTestFinished(closeFileTracks)
    // Only a file confirmed in Japanese opens for this episode (#5568).
    for (const letter of ['a', 'b'])
      recordTracks(playbackFile({ hash: letter.repeat(40), index: 0 }), {
        source: 'header',
        video: null,
        audio: [{ ...track('ja'), default: true }],
      })
    client.open = async () => {
      if (canonical) alternate.answer()
      else primary.answer()
      // Let discovery batch the second reply before the file opens.
      await new Promise(setImmediate)
      await new Promise(setImmediate)
      return { position: 0, url: 'https://cdn.example/episode.mkv' }
    }
    const reply = timeResolver({}, 'debrid', undefined, async () =>
      Response.json(
        await resolveAddon(finalDeclaration, [client], japanese, allow, [
          addon,
        ]),
      ),
    )
    await vi.advanceTimersByTimeAsync(PATIENCE_MS)
    const file = canonical
      ? stream('a', { index: 0, audio: ['ja'] })
      : alternateFile
    const winner = canonical ? primary : alternate
    winner.answer(file)
    const response = await reply
    expect(await response.json()).toMatchObject({
      file: { infoHash: file.hash },
    })
    const evidence = discoveryOf(response)
    expect(evidence).toMatchObject({
      listed: 1,
      empty: 1,
      opened: 1,
      providers: [
        {
          variant: canonical ? 'canonical' : 'mapped',
          state: 'answered',
          eligible: 1,
          selected: 1,
        },
        { variant: canonical ? 'mapped' : 'canonical', state: 'empty' },
      ],
    })
    expect(evidence).not.toMatchObject({
      providers: [expect.anything(), { selected: 1 }],
    })
  },
)

/** Four files that every one of these addons has, under its own name. */
function privateAddon(index: number): Addon {
  const name = 'private-' + index
  const addons = [name]
  return {
    name,
    streams: async () => [
      stream('a', {
        addons,
        direct: {
          url: 'https://private.example/a.mp4',
          showsAddon: () => false,
        },
      }),
      stream('b', { addons, audio: ['en'], resolution: 720 }),
      stream('c', { addons, camera: true, audio: ['en'] }),
      stream('d', { addons, resolution: 2160 }),
    ],
  }
}

test('a debrid step counts the first loss per merged file and a declined lead without opening it', async () => {
  const from = Array.from({ length: 32 }, (_, index) => privateAddon(index))
  const authorize = vi.fn<typeof allow>(allow)
  const response = await timeResolver({}, 'debrid', undefined, async () =>
    Response.json(
      await resolveAddon(
        film,
        [key('key')],
        {
          ...pt,
          readyDebrid: true,
          everyAddon: true,
          cap: 1080,
          resolution: 1080,
          requestedAudio: 'pt-BR',
        },
        authorize,
        from,
      ),
    ),
  )
  expect(await response.json()).toMatchObject({ error: 'no_source' })
  expect(authorize).not.toHaveBeenCalled()
  const raw = response.headers.get('Finder-Discovery')!
  expect(raw.length).toBeLessThanOrEqual(7168)
  expect(raw).not.toMatch(/private|https|aaaa/)
  const evidence = JSON.parse(raw) as {
    providers: unknown[]
    omittedProviders: number
  }
  expect(evidence).toMatchObject({ listed: 4 })
  expect(evidence.providers.length).toBeGreaterThan(1)
  expect(evidence.providers.length + evidence.omittedProviders).toBe(32)
  for (const row of evidence.providers)
    expect(row).toMatchObject({
      admitted: 4,
      eligible: 1,
      selected: 0,
      evaluation: {
        round: 1,
        asked: 0,
        ineligible: 3,
        attempted: 0,
        audio: 1,
        recording: 1,
        cap: 1,
      },
    })
})

test.each([
  ['', true],
  ['Black Clover tt54016008/', true],
  ['Black Clover 2026-12-28/', false],
  ['Black Clover tt54016009/', false],
  ['2018/', false],
  ['Season 3/', false],
  ['Season03/', false],
  ['Season02/', true],
  ['S02E13-14/', false],
] as const)(
  'targeted original audio checks the catalog date and physical folder "%s"',
  async (folder, accepted) => {
    onTestFinished(closeFileTracks)
    const filename = 'Black.Clover.S02E13.1080p.mkv'
    downloadedFile(folder + filename)
    const source = stream('b', {
      index: 0,
      audio: ['ja'],
      filename,
      release: 'Black Clover S02E13 2026-12-26',
    })
    const addon: Addon = {
      name: 'fake',
      streams: async ({ season }) => (season === 2 ? [source] : []),
    }
    const result = await play(
      [addon],
      { ...originalOnly, play: 'targeted', expectedFile: playbackFile(source) },
      {
        ...finalDeclaration,
        catalogEpisode: { episode: 'tt54016008', airDate: '2026-12-26' },
      },
    )
    expect(result.url).toBe(
      accepted ? 'https://cdn.example/final.mkv' : undefined,
    )
    expect(result.audio).toEqual(accepted ? ['ja'] : undefined)
    expect(result.file?.fileIdx).toBe(accepted ? 0 : undefined)
  },
)

/** What an addon answers under one numbering, and when. */
type Reply = { ms: number; fails?: boolean; files?: Stream[] }

/** Two addons asked for Final Declaration (#6003): one takes 300 ms, and the
 * other does as `other` says. The catalog's numbering has nothing unless
 * `catalog` says what each answers there. `asked` has each request made, and
 * `came` each file that arrived. */
function twoAddons(
  other: Reply,
  files: Stream[],
  catalog: { quick?: Stream[]; other?: Reply } = {},
) {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const asked: string[] = []
  const came: Stream[] = []
  const addon = (name: string, first: Reply, second: Reply): Addon => ({
    name,
    streams({ season }) {
      asked.push(name + ' ' + String(season))
      const { ms, fails, files = [] } = season === 2 ? second : first
      const { promise, resolve, reject } = Promise.withResolvers<Stream[]>()
      setTimeout(() => {
        if (fails) return reject(new AddonFailure('addon_unavailable'))
        came.push(...files)
        resolve(files)
      }, ms)
      return promise
    },
  })
  const from = [
    addon('quick', { ms: 300, files: catalog.quick }, { ms: 300, files }),
    addon('other', catalog.other ?? { ...other, files: [] }, other),
  ]
  return { asked, came, from }
}
const mapped = (letter: string, more: Partial<Stream> = {}) =>
  stream(letter, { ...alternateFile, hash: letter.repeat(40), ...more })

/** What a play answers and how long it took, by the clock of the test. */
async function clocked<A>(work: Promise<A>) {
  // Read on first use, which the clock of the test would not wait for.
  await import('../test/matroska')
  const began = Date.now()
  let took: number | undefined
  const over = work.then((answer) => {
    took = Date.now() - began
    return answer
  })
  while (took === undefined && Date.now() - began < 20_000) {
    await waits(over)
    if (took === undefined) await vi.advanceTimersByTimeAsync(100)
  }
  return { answer: await over, took }
}

test.each([
  ['is silent', { ms: 8000, fails: true }, 1080, 3300],
  ['is silent, with 720p here', { ms: 8000, fails: true }, 720, 11000],
  ['fails after 5 s, with 720p here', { ms: 5000, fails: true }, 720, 8000],
  ['fails at once', { ms: 300, fails: true }, 720, 600],
  ['answers', { ms: 300 }, 720, 600],
] as const)(
  'an addon that %s holds Final Declaration back once, not at each numbering nor at each file (#6003)',
  async (how, other, resolution, expected) => {
    onTestFinished(closeFileTracks)
    downloadedFile(alternateFile.filename!)
    downloaded = ['a', 'c']
    const files = [mapped('a', { resolution }), mapped('c', { resolution })]
    const { asked, from } = twoAddons(other, files)
    const options = { ...japanese, play: how }
    const first = await clocked(play(from, options, finalDeclaration))
    expect(first.answer).toMatchObject({ audio: ['ja'], resolution })
    expect(first.took).toBe(expected)
    expect(asked).toEqual(['quick 5', 'other 5', 'quick 2', 'other 2'])
    const next = await clocked(
      play(
        from,
        { ...options, failedFiles: new Set([playbackFile(files[0]!)]) },
        finalDeclaration,
      ),
    )
    expect(next.answer).toMatchObject({
      file: { infoHash: 'c'.repeat(40) },
      audio: ['ja'],
    })
    // One that fails at once is asked again, as before.
    expect(next.took).toBeLessThanOrEqual(600)
  },
)

test('an addon that fails in the other numbering does not lengthen the wait for a silent one (#6003)', async () => {
  onTestFinished(closeFileTracks)
  downloadedFile(alternateFile.filename!)
  downloaded = ['a']
  const { from } = twoAddons({ ms: 8000, fails: true }, [
    mapped('a', { resolution: 720 }),
  ])
  const broken: Addon = {
    name: 'broken',
    streams: async ({ season }) => {
      if (season === 5) return []
      await new Promise((over) => setTimeout(over, 500))
      throw new AddonFailure('addon_unavailable')
    },
  }
  const { answer, took } = await clocked(
    play([...from, broken], { ...japanese, play: 'broken' }, finalDeclaration),
  )
  expect(answer).toMatchObject({ resolution: 720, audio: ['ja'] })
  expect(took).toBe(11000)
})

test('a capped play asks no other numbering while the first one has a file at the cap (#6003)', async () => {
  onTestFinished(closeFileTracks)
  downloadedFile('Black Clover S05E13 Final Declaration.mkv')
  downloaded = ['a', 'c']
  const { from } = twoAddons({ ms: 8000, fails: true }, [])
  const own = ['a', 'c'].map((letter) =>
    stream(letter, {
      index: 0,
      audio: ['ja'],
      resolution: 720,
      filename: 'Black Clover S05E13 Final Declaration.mkv',
    }),
  )
  const seasons: unknown[] = []
  const catalog: Addon = {
    name: 'catalog',
    streams: async ({ season }) => {
      seasons.push(season)
      return own
    },
  }
  const addons = [catalog, from[1]!]
  const options = { ...japanese, play: 'catalog', cap: 720 }
  const first = await clocked(play(addons, options, finalDeclaration))
  expect(first).toMatchObject({ took: 0, answer: { audio: ['ja'] } })
  const again = await clocked(
    play(
      addons,
      { ...options, failedFiles: new Set([playbackFile(own[0]!)]) },
      finalDeclaration,
    ),
  )
  expect(again.answer).toMatchObject({ file: { infoHash: own[1]!.hash } })
  expect(again.took).toBeLessThanOrEqual(100)
  expect(seasons).toEqual([5])
})

test('an addon that answered the first numbering keeps its time for a better file in the other (#6003)', async () => {
  onTestFinished(closeFileTracks)
  downloadedFile(alternateFile.filename!)
  downloaded = ['a', 'b']
  const { from } = twoAddons({ ms: 2000, files: [mapped('b')] }, [
    mapped('a', { resolution: 720 }),
  ])
  const { answer, took } = await clocked(
    play(from, { ...japanese, play: 'better' }, finalDeclaration),
  )
  expect(answer).toMatchObject({ resolution: 1080, audio: ['ja'] })
  expect(took).toBe(4000)
})

test('a slow original in 1080p still beats 720p after the head start (#6242)', async () => {
  onTestFinished(closeFileTracks)
  downloadedFile(alternateFile.filename!)
  downloaded = ['a', 'b']
  const { asked, from } = twoAddons({ ms: 4000, files: [mapped('b')] }, [
    mapped('a', { resolution: 720 }),
  ])
  const options = { ...japanese, play: 'late' }
  const first = await clocked(play(from, options, finalDeclaration))
  expect(first).toMatchObject({
    took: 7000,
    answer: { next: 1, resolution: 1080, file: { infoHash: 'b'.repeat(40) } },
  })
  const list = await torrentSources(finalDeclaration, options, from, true)
  expect(numbers(list)).toEqual({ b: 1, a: 2 })
  expect(asked).toHaveLength(4)
})

test('neither a dub nor the episode before ends the wait for a silent addon (#6003)', async () => {
  onTestFinished(closeFileTracks)
  downloadedFile(alternateFile.filename!)
  downloaded = ['a', 'b', 'c']
  const { from } = twoAddons({ ms: 4000, files: [mapped('b')] }, [
    mapped('a', { audio: ['en'] }),
    mapped('c', { filename: 'Black Clover S02E12 182.mkv' }),
  ])
  const { answer, took } = await clocked(
    play(from, { ...japanese, play: 'dub' }, finalDeclaration),
  )
  expect(answer).toMatchObject({
    audio: ['ja'],
    file: { infoHash: 'b'.repeat(40) },
  })
  expect(took).toBe(7000)
})

test('the log says how long a play waited for the lists (#6003)', async () => {
  onTestFinished(closeFileTracks)
  closeServerStages()
  onTestFinished(closeServerStages)
  downloadedFile(alternateFile.filename!)
  downloaded = ['a']
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  onTestFinished(() => {
    log.mockRestore()
  })
  const { from } = twoAddons({ ms: 8000, fails: true }, [mapped('a')])
  const { answer } = await clocked(
    timeResolver({ from: 0, browser: true }, 'debrid', undefined, async () =>
      Response.json(
        await play(from, { ...japanese, play: 'log' }, finalDeclaration),
      ),
    ),
  )
  const line = String(log.mock.calls.flat()[0])
  expect(line).toMatch(
    /^resolver: site unknown debrid: (?:[a-z-]+ \d+ms(?: failed)?(?:, |$))+$/,
  )
  expect(line).toMatch(/\blists \d+ms/)
  expect(
    JSON.parse(answer.headers.get('Finder-Discovery') ?? 'null'),
  ).toMatchObject({ listWaitMs: expect.any(Number) as number })
})

const own = (letter: string, resolution = 1080) =>
  mapped(letter, {
    resolution,
    filename: 'Black Clover S05E13 Final Declaration.mkv',
  })

test('the list asked right after the first answer waits for the late file and asks nobody again (#6003)', async () => {
  onTestFinished(closeFileTracks)
  downloadedFile('Black Clover S05E13 Final Declaration.mkv')
  downloaded = ['a', 'b', 'c']
  const { asked, from } = twoAddons({ ms: 300 }, [mapped('c')], {
    quick: [own('a')],
    other: { ms: 2500, files: [own('b')] },
  })
  const options = { ...japanese, play: 'whole' }
  const first = await clocked(play(from, options, finalDeclaration))
  expect(first).toMatchObject({
    took: 300,
    answer: { more: true, file: { infoHash: 'a'.repeat(40) } },
  })
  const { answer } = await clocked(
    refreshAddon(finalDeclaration, 'key', options, from),
  )
  if (answer instanceof Response) throw new Error('refused')
  expect(numbers(answer)).toEqual({ a: 1, b: 2 })
  expect(asked).toEqual(['quick 5', 'other 5'])
})

test('an addon silent in the first numbering still has a moment for a better file in the other (#6003)', async () => {
  onTestFinished(closeFileTracks)
  downloadedFile(alternateFile.filename!)
  downloaded = ['a', 'b']
  const { from } = twoAddons(
    { ms: 500, files: [mapped('b')] },
    [mapped('a', { resolution: 720 })],
    { other: { ms: 5000 } },
  )
  const { answer, took } = await clocked(
    play(from, { ...japanese, play: 'moment' }, finalDeclaration),
  )
  expect(answer).toMatchObject({ resolution: 1080, audio: ['ja'] })
  expect(took).toBe(3500)
})

test('an addon that fails at once does not give a silent one its time again (#6003)', async () => {
  onTestFinished(closeFileTracks)
  downloadedFile(alternateFile.filename!)
  downloaded = ['a', 'c']
  const files = ['a', 'c'].map((letter) => mapped(letter, { resolution: 720 }))
  const { from } = twoAddons({ ms: 8000, fails: true }, files)
  const broken: Addon = {
    name: 'broken',
    streams: async () => {
      await new Promise((over) => setTimeout(over, 100))
      throw new AddonFailure('addon_unavailable')
    },
  }
  const addons = [...from, broken]
  const options = { ...japanese, play: 'again' }
  await clocked(play(addons, options, finalDeclaration))
  const next = await clocked(
    play(
      addons,
      { ...options, failedFiles: new Set([playbackFile(files[0]!)]) },
      finalDeclaration,
    ),
  )
  expect(next.answer).toMatchObject({ file: { infoHash: 'c'.repeat(40) } })
  // Its own two failures, one at each numbering.
  expect(next.took).toBeLessThanOrEqual(200)
})

const replies: Reply[] = [
  { ms: 300 },
  { ms: 700 },
  { ms: 2000 },
  { ms: 5000 },
  { ms: 8000, fails: true },
]
/** Each pair of times of the other addon, with the catalog's numbering empty
 * or not, and with the better file at either addon. */
const arrivals = replies.flatMap((first) =>
  replies.flatMap((second) =>
    [false, true].flatMap((listed) =>
      [false, true].map((better) => ({ first, second, listed, better })),
    ),
  ),
)
test.each(arrivals)(
  'in any order of arrival, the best Japanese file of Final Declaration here plays: $first.ms, $second.ms, $listed, $better (#6003)',
  async ({ first, second, listed, better }) => {
    onTestFinished(closeFileTracks)
    const names = {
      2: alternateFile.filename!,
      5: 'Black Clover S05E13 Final Declaration.mkv',
    }
    downloaded = ['a', 'b', 'd', 'e']
    downloadedFile(names[listed ? 5 : 2])
    const [here, there] = better ? [1080, 720] : [720, 1080]
    /** A file of hers, and what must never play in its place. */
    const wrong = [
      mapped('d', { resolution: 2160, audio: ['en'] }),
      mapped('e', {
        resolution: 2160,
        filename: 'Black Clover S02E12 182.mkv',
      }),
    ]
    const hers = (letter: string, resolution: number) =>
      listed ? own(letter, resolution) : mapped(letter, { resolution })
    const at = (files: Stream[]) => ({
      catalog: listed ? [...wrong, ...files] : wrong,
      mapped: listed ? wrong : [...wrong, ...files],
    })
    const quick = at([hers('a', here)])
    const other = at([hers('b', there)])
    const { came, from } = twoAddons(
      { ...second, files: other.mapped },
      quick.mapped,
      { quick: quick.catalog, other: { ...first, files: other.catalog } },
    )
    const { answer } = await clocked(
      play(
        from,
        { ...japanese, play: JSON.stringify([first, second, listed, better]) },
        finalDeclaration,
      ).then((found) => ({
        found,
        best: Math.max(
          ...came
            .filter(({ hash }) => 'ab'.includes(hash[0]!))
            .map(({ resolution = 0 }) => resolution),
        ),
      })),
    )
    expect(answer.found).toMatchObject({
      audio: ['ja'],
      resolution: answer.best,
      file: { infoHash: expect.stringMatching(/^[ab]/) as string },
    })
    // The other addon's 1080p is worth its wait: 3 s for a first question, and
    // 1 s for the second one while the first has no answer.
    const inTime = listed
      ? first.ms < PATIENCE_MS
      : second.ms < (first.ms < PATIENCE_MS ? PATIENCE_MS : 1000)
    expect(answer.best).toBeGreaterThanOrEqual(better || inTime ? 1080 : 720)
  },
)

test.each([true, false])(
  'a refused HD link keeps 720p in reserve until the last reply (HD: %s) (#6242)',
  async (hd) => {
    const [quick, slow] = [held('quick'), held('slow')]
    const probe = vi.fn<() => Promise<Response>>(
      async () => new Response(null, { status: 404 }),
    )
    vi.stubGlobal('fetch', probe)
    quick.answer(
      stream('d', {
        audio: ['ja'],
        direct: {
          url: 'https://93.184.215.14/dead.mp4',
          showsAddon: () => false,
        },
      }),
      stream('a', { audio: ['ja'], resolution: 720 }),
    )
    const playing = resolveAddon(
      film,
      [key('ready', 'a', 'b')],
      japanese,
      allow,
      [quick.addon, slow.addon],
    )
    const pending = await waits(playing)
    expect(probe).toHaveBeenCalled()
    slow.answer(...(hd ? [stream('b', { audio: ['ja'] })] : []))
    expect(await playing).toMatchObject({ resolution: hd ? 1080 : 720 })
    expect(pending).toBe(true)
  },
)

test.each([true, false])(
  'a complete 720p episode waits for the other numbering (HD: %s) (#6242)',
  async (hd) => {
    onTestFinished(closeFileTracks)
    downloadedFile(
      hd
        ? alternateFile.filename!
        : 'Black Clover S05E13 Final Declaration.mkv',
    )
    downloaded = ['a', 'b']
    const { asked, from } = twoAddons(
      { ms: 2000, files: hd ? [mapped('b')] : [] },
      [],
      {
        quick: [own('a', 720)],
        other: { ms: 4000 },
      },
    )
    const result = await clocked(
      play(
        from,
        { ...japanese, play: hd ? 'mapped-hd' : 'catalog-low' },
        finalDeclaration,
      ),
    )
    expect(result).toMatchObject({
      took: 5000,
      answer: { resolution: hd ? 1080 : 720, audio: ['ja'] },
    })
    expect(asked).toEqual(['quick 5', 'other 5', 'quick 2', 'other 2'])
  },
)

test('mapped 720p waits for catalog HD even when the mapped list finishes first (#6242)', async () => {
  onTestFinished(closeFileTracks)
  downloadedFile('Black Clover S05E13 Final Declaration.mkv')
  downloaded = ['c', 'f']
  const { asked, from } = twoAddons(
    { ms: 300 },
    [mapped('c', { resolution: 720 })],
    {
      other: { ms: 5000, files: [own('f')] },
    },
  )
  expect(
    await clocked(
      play(from, { ...japanese, play: 'catalog-hd' }, finalDeclaration),
    ),
  ).toMatchObject({
    took: 5000,
    answer: {
      resolution: 1080,
      audio: ['ja'],
      file: { infoHash: 'f'.repeat(40) },
    },
  })
  expect(asked).toHaveLength(4)
})

test.each([true, false])(
  'after an episode 404 the other numbering opens before the last reply (catalog first: %s) (#6242)',
  async (catalog) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    onTestFinished(() => {
      vi.useRealTimers()
      closeFileTracks()
    })
    const quick = delayedEpisodes('quick')
    const slow = delayedEpisodes('slow')
    const dead = catalog ? own('d') : mapped('d')
    const ready = catalog ? mapped('b') : own('b')
    await import('../test/matroska')
    downloadedFile(ready.filename!)
    downloaded = ['b']
    const serve = fetch
    const probe = vi.fn<() => Promise<Response>>(
      async () => new Response(null, { status: 404 }),
    )
    vi.stubGlobal('fetch', (url: string, init: RequestInit) =>
      String(url).endsWith('/dead.mp4') ? probe() : serve(url, init),
    )
    const playing = play(
      [quick.addon, slow.addon],
      { ...japanese, play: 'race-' + String(catalog) },
      finalDeclaration,
    )
    if (!catalog) await vi.advanceTimersByTimeAsync(PATIENCE_MS)
    const first = catalog ? quick.primary : quick.alternate
    first.answer({
      ...dead,
      direct: {
        url: 'https://93.184.215.14/dead.mp4',
        showsAddon: () => false,
      },
    })
    expect(await waits(playing)).toBe(true)
    expect(probe).toHaveBeenCalled()
    const other = catalog ? quick.alternate : quick.primary
    other.answer(ready)
    const pending = await waits(playing)
    slow.primary.answer()
    slow.alternate.answer()
    expect(await playing).toMatchObject({
      resolution: 1080,
      file: { infoHash: ready.hash },
    })
    expect(pending).toBe(false)
    for (const provider of [quick, slow])
      expect(provider.calls).toEqual(['5:13', '2:13'])
  },
)

async function recoveringEpisode() {
  const quick = delayedEpisodes('quick')
  const slow = delayedEpisodes('slow')
  const viewer = new AbortController()
  quick.primary.answer(own('a'))
  const first = await torrentSources(
    finalDeclaration,
    { ...japanese, torrents: true, signal: viewer.signal },
    [quick.addon, slow.addon],
  )
  expect(first.choices?.[0]?.hash).toBe(own('a').hash)
  const recovery = first.recover!()
  expect(await waits(recovery)).toBe(true)
  onTestFinished(() => {
    slow.primary.answer()
    quick.alternate.answer()
    slow.alternate.answer()
  })
  return { quick, slow, viewer, recovery }
}

test.each([true, false])(
  'without debrid the losing episode request stays available for retry (catalog wins: %s) (#6242)',
  async (catalog) => {
    const { quick, slow, recovery } = await recoveringEpisode()
    const primary = () => slow.primary.answer(own('c'))
    const alternate = () => quick.alternate.answer(mapped('b'))
    if (catalog) primary()
    else alternate()
    expect(await waits(recovery)).toBe(false)
    const second = await recovery
    expect(second.choices?.map((file) => file.hash)).toContain(
      catalog ? own('c').hash : mapped('b').hash,
    )
    const retry = second.recover!()
    if (catalog) alternate()
    else primary()
    expect(await waits(retry)).toBe(false)
    expect((await retry).choices?.map((file) => file.hash)).toContain(
      catalog ? mapped('b').hash : own('c').hash,
    )
    for (const provider of [quick, slow])
      expect(provider.calls).toEqual(['5:13', '2:13'])
  },
)

test('cancellation ends the race between episode continuations (#6242)', async () => {
  const { viewer, recovery } = await recoveringEpisode()
  viewer.abort()
  expect(await waits(recovery)).toBe(false)
  expect(await recovery).toHaveProperty('error')
})

test('a complete mapped 720p reply waits for the catalog continuation after a refusal (#6242)', async () => {
  const { quick, slow, recovery } = await recoveringEpisode()
  quick.alternate.answer(mapped('b', { resolution: 720 }))
  slow.alternate.answer()
  expect(await waits(recovery)).toBe(true)
  slow.primary.answer(own('c'))
  expect((await recovery).choices?.map((file) => file.hash)).toContain(
    own('c').hash,
  )
})

test.each([false, true])(
  'a second service reports the same inventory file during the first refusal, cancelled = %s',
  async (cancelled) => {
    const { addon, answer } = held('only')
    answer(withTracks('d', [ja]))
    const first = key(cancelled ? 'cancel-inventory' : 'first-inventory', 'd')
    const second = { ...key('late-inventory'), service: 'real-debrid' as const }
    const late = Promise.withResolvers<Map<string, string>>()
    second.held = () => late.promise
    const stop = new AbortController()
    const inspect = vi.spyOn(first, 'state').mockImplementation(async () => {
      late.resolve(new Map([['d'.repeat(40), 'late-entry']]))
      await late.promise
      if (cancelled) stop.abort()
      throw new DebridFailure('file_refused')
    })
    const read = vi.spyOn(second, 'state')
    const opened = vi.spyOn(second, 'open')
    const adds = [vi.spyOn(first, 'add'), vi.spyOn(second, 'add')]
    const result = await resolveAddon(
      film,
      [first, second],
      {
        language: 'ja',
        original: ['ja'],
        pressed: true,
        preparationWidth: 2,
        signal: stop.signal,
      },
      allow,
      [addon],
    )
    expect(inspect).toHaveBeenCalledOnce()
    for (const add of adds) expect(add).not.toHaveBeenCalled()
    expect(read.mock.calls.map(([id]) => id)).toEqual(
      cancelled ? [] : ['late-entry'],
    )
    expect(opened).toHaveBeenCalledTimes(cancelled ? 0 : 1)
    expect(result).toMatchObject(
      cancelled
        ? { error: 'provider_unavailable' }
        : { url: 'https://cdn.example/late-inventory.mp4' },
    )
  },
)

test('a late inventory route shares the two reads of its service across keys', async () => {
  const { addon, answer } = held('inventory')
  answer(...['a', 'b', 'c'].map((letter) => withTracks(letter, [ja])))
  const first = { ...key('lead', 'a'), service: 'real-debrid' as const }
  const busy = key('busy', 'b', 'c')
  const second = key('additional')
  const late = Promise.withResolvers<Map<string, string>>()
  second.held = () => late.promise
  const release = Promise.withResolvers<void>()
  const started = Promise.withResolvers<void>()
  let reads = 0
  busy.state = async () => {
    if (++reads === 2) started.resolve()
    await release.promise
    return { isNew: false, file: () => undefined }
  }
  first.state = async () => {
    await started.promise
    late.resolve(new Map([['a'.repeat(40), 'late-entry']]))
    throw new DebridFailure('file_refused')
  }
  const read = vi.spyOn(second, 'state')
  const play = resolveAddon(
    film,
    [first, busy, second],
    { language: 'ja', original: ['ja'], pressed: true, preparationWidth: 3 },
    allow,
    [addon],
  )
  expect(await waits(play)).toBe(true)
  expect(reads).toBe(2)
  expect(read).not.toHaveBeenCalled()
  release.resolve()
  expect(await play).toMatchObject({
    url: 'https://cdn.example/additional.mp4',
  })
  expect(read).toHaveBeenCalledOnce()
})

const originalLink = (letter: string, resolution = 1080) =>
  stream(letter, {
    resolution,
    audio: ['ja'],
    direct: {
      url: 'https://93.184.215.14/' + letter + '.mkv',
      showsAddon: () => false,
    },
  })

test.each([1, 2])(
  'direct HD does not wait for %i pending inventories (#6242)',
  async (count) => {
    const quick = held('quick')
    quick.answer(originalLink('a'))
    const inventory = Promise.withResolvers<Map<string, string>>()
    const clients = Array.from({ length: count }, (_, i) => ({
      ...key(String(i)),
      held: () => inventory.promise,
    }))
    const video = await (await japaneseVideo()).arrayBuffer()
    vi.stubGlobal(
      'fetch',
      async (_url: string, init: RequestInit) =>
        new Response(init.method === 'HEAD' ? null : video, {
          headers: { 'content-type': 'video/x-matroska' },
        }),
    )
    const playing = resolveAddon(
      film,
      clients,
      { ...japanese, preparationWidth: 2 },
      allow,
      [quick.addon],
    )
    const pending = await waits(playing)
    inventory.resolve(new Map())
    expect(await playing).toMatchObject({
      link: { url: originalLink('a').direct!.url },
    })
    expect(pending).toBe(false)
  },
)

test.each(['link', 'inventory', 'mixed'])(
  'late HD from %s takes a free preparation slot while UHD is silent (#6242)',
  async (source) => {
    const [quick, slow] = [held('quick'), held('slow')]
    const video = await (await japaneseVideo()).arrayBuffer()
    const head = Promise.withResolvers<Response>()
    let silent: AbortSignal | undefined
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (String(url).endsWith('/a.mkv')) {
        silent = init.signal!
        return head.promise
      }
      return new Response(init.method === 'HEAD' ? null : video, {
        headers: { 'content-type': 'video/x-matroska' },
      })
    })
    const client = key('ready', 'b')
    const inventory = Promise.withResolvers<Map<string, string>>()
    if (source === 'mixed') client.held = () => inventory.promise
    quick.answer(
      originalLink('a', 2160),
      ...(source === 'mixed'
        ? [stream('c', { audio: ['ja'], resolution: 720 })]
        : []),
    )
    const samples: unknown[] = []
    const playing = resolveAddon(
      film,
      [client],
      {
        ...japanese,
        preparationWidth: 2,
        onPreparation: (sample) => samples.push(sample),
      },
      allow,
      [quick.addon, slow.addon],
    )
    expect(await waits(playing)).toBe(true)
    expect(silent).toBeDefined()
    slow.answer(
      source !== 'inventory' ? originalLink('b') : withTracks('b', [ja]),
    )
    const pending = await waits(playing)
    const cancelled = silent?.aborted
    inventory.resolve(new Map())
    head.resolve(new Response(null, { status: 404 }))
    expect(await playing).toMatchObject({
      resolution: 1080,
      ...(source !== 'inventory'
        ? { link: { url: originalLink('b').direct!.url } }
        : { url: 'https://cdn.example/ready.mp4' }),
    })
    expect({ pending, cancelled }).toEqual({ pending: false, cancelled: true })
    expect(samples).toMatchObject([{ peak: 2, started: 2, outcome: 'ready' }])
  },
)

test('a late direct HD cancels an unresolved UHD inventory open (#6242)', async () => {
  const [quick, slow] = [held('quick'), held('slow')]
  const video = await (await japaneseVideo()).arrayBuffer()
  vi.stubGlobal(
    'fetch',
    async (_url: string, init: RequestInit) =>
      new Response(init.method === 'HEAD' ? null : video, {
        headers: { 'content-type': 'video/x-matroska' },
      }),
  )
  const client = key('unresolved', 'c')
  const hold = Promise.withResolvers<void>()
  const opening = vi.spyOn(client, 'open').mockImplementation(async () => {
    await hold.promise
    return { url: 'https://cdn.example/unresolved.mp4', position: 0 }
  })
  quick.answer({ ...withTracks('c', [ja]), resolution: 2160 })
  const playing = resolveAddon(
    film,
    [client],
    { ...japanese, preparationWidth: 2 },
    allow,
    [quick.addon, slow.addon],
  )
  expect(await waits(playing)).toBe(true)
  expect(opening).toHaveBeenCalledOnce()
  slow.answer(originalLink('b'))
  const pending = await waits(playing)
  const cancelled = opening.mock.calls[0]![1].aborted
  hold.resolve()
  expect(cancelled).toBe(true)
  expect(await playing).toMatchObject({
    link: { url: originalLink('b').direct!.url },
  })
  expect(pending).toBe(false)
})

test.each([
  [true, true],
  [false, true],
  [true, false],
  [false, false],
] as const)(
  'a complete UHD list leaves the other numbering racing (catalog first: %s, peer: %s) (#6242)',
  async (catalog, peer) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    onTestFinished(() => {
      vi.useRealTimers()
      closeFileTracks()
    })
    const { primary, alternate, addon, calls } = delayedEpisodes()
    const video = await (await japaneseVideo()).arrayBuffer()
    const head = Promise.withResolvers<Response>()
    let silent: AbortSignal | undefined
    vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
      if (String(input).endsWith('/a.mkv')) {
        silent = init.signal!
        return head.promise
      }
      return new Response(init.method === 'HEAD' ? null : video, {
        headers: { 'content-type': 'video/x-matroska' },
      })
    })
    const samples: unknown[] = []
    const inventory = Promise.withResolvers<Map<string, string>>()
    const client = key('ready')
    client.held = () => inventory.promise
    const adding = vi.spyOn(client, 'add')
    const authorize = vi.fn<typeof allow>(allow)
    const playing = resolveAddon(
      finalDeclaration,
      [client],
      {
        ...japanese,
        play: 'racing-' + String(catalog),
        preparationWidth: 2,
        torrents: true,
        independent: () => peer,
        onPreparation: (sample) => samples.push(sample),
      },
      authorize,
      [addon],
    )
    await vi.advanceTimersByTimeAsync(PATIENCE_MS)
    const first = catalog ? primary : alternate
    const other = catalog ? alternate : primary
    first.answer({
      ...(catalog ? own('a') : mapped('a')),
      ...originalLink('a', 2160),
    })
    expect(await waits(playing)).toBe(true)
    expect(silent).toBeDefined()
    other.answer({
      ...(catalog ? mapped('b') : own('b')),
      ...(peer ? {} : originalLink('b')),
    })
    const pending = await waits(playing)
    const cancelled = silent?.aborted
    inventory.resolve(new Map())
    head.resolve(new Response(null, { status: 404 }))
    const result = await playing
    expect(result).toMatchObject({
      next: 2,
      // The latest list comes first: each file keeps its number.
      choices: [
        { hash: own('b').hash, next: 2 },
        { hash: own('a').hash, next: 1 },
      ],
      ...(peer
        ? { independent: { route: 'torrent', audio: ['ja'], resolution: 1080 } }
        : { resolution: 1080, audio: ['ja'] }),
    })
    expect(adding).not.toHaveBeenCalled()
    expect(authorize).toHaveBeenCalledOnce()
    expect({ pending, cancelled }).toEqual({ pending: false, cancelled: true })
    expect(calls).toEqual(['5:13', '2:13'])
    expect(samples).toMatchObject([{ peak: 2, started: 2, outcome: 'ready' }])
  },
)

test.each(['mixed', 'cumulative', 'denied'])(
  'direct HD in a %s listing does not depend on inventory (#6242)',
  async (mode) => {
    const [quick, slow] = [held('quick'), held('slow')]
    const inventory = Promise.withResolvers<Map<string, string>>()
    const client = key('waiting')
    client.held = () => inventory.promise
    const video = await (await japaneseVideo()).arrayBuffer()
    const probe = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(
      async (_url, init) =>
        new Response(init.method === 'HEAD' ? null : video, {
          headers: { 'content-type': 'video/x-matroska' },
        }),
    )
    vi.stubGlobal('fetch', probe)
    const grant = Promise.withResolvers<Response | null>()
    const authorize = vi.fn<() => Promise<Response | null>>(() => grant.promise)
    quick.answer(
      stream('c', { resolution: 720, audio: ['ja'] }),
      ...(mode === 'cumulative' ? [] : [originalLink('a')]),
    )
    const playing = resolveAddon(
      film,
      [client],
      { ...japanese, preparationWidth: 2 },
      authorize,
      [quick.addon, slow.addon],
    )
    await waits(playing)
    slow.answer(...(mode === 'cumulative' ? [originalLink('a')] : []))
    await waits(playing)
    expect(probe).not.toHaveBeenCalled()
    const denied = new Response(null, { status: 403 })
    grant.resolve(mode === 'denied' ? denied : null)
    const pending = await waits(playing)
    inventory.resolve(new Map())
    expect(await playing).toMatchObject(
      mode === 'denied' ? { status: 403 } : { resolution: 1080 },
    )
    expect(authorize).toHaveBeenCalledOnce()
    expect(probe.mock.calls.length > 0).toBe(mode !== 'denied')
    expect(pending).toBe(false)
  },
)

test('an inventory that answers during a mixed direct probe can still win (#6242)', async () => {
  const quick = held('quick')
  const inventory = Promise.withResolvers<Map<string, string>>()
  const client = key('late')
  client.held = () => inventory.promise
  const video = withTracks('b', [ja])
  quick.answer(originalLink('a', 2160), video)
  const head = Promise.withResolvers<Response>()
  let silent: AbortSignal | undefined
  vi.stubGlobal('fetch', (_url: string, init: RequestInit) => {
    silent = init.signal!
    return head.promise
  })
  const playing = resolveAddon(
    film,
    [client],
    { ...japanese, preparationWidth: 2 },
    allow,
    [quick.addon],
  )
  await waits(playing)
  expect(silent).toBeDefined()
  inventory.resolve(new Map([[video.hash, 'b']]))
  const pending = await waits(playing)
  const cancelled = silent?.aborted
  head.resolve(new Response(null, { status: 404 }))
  expect(await playing).toMatchObject({ url: 'https://cdn.example/late.mp4' })
  expect({ pending, cancelled }).toEqual({ pending: false, cancelled: true })
})

test('refilling a partial catalog list leaves an unrequested episode numbering cold (#6242)', async () => {
  const quick = delayedEpisodes('quick')
  const slow = delayedEpisodes('slow')
  quick.primary.answer(own('a'))
  const first = await torrentSources(
    finalDeclaration,
    { ...japanese, torrents: true },
    [quick.addon, slow.addon],
  )
  const refill = first.recover!('refill')
  expect(await waits(refill)).toBe(true)
  expect(quick.calls).toEqual(['5:13'])
  expect(slow.calls).toEqual(['5:13'])
  slow.primary.answer(own('b'))
  expect((await refill).choices?.map((file) => file.hash)).toContain(
    own('b').hash,
  )
  expect(quick.calls).toEqual(['5:13'])
})

test.each(['direct', 'inventory'])(
  'a late direct HD races inventory for the first UHD-only reply (%s wins) (#6242)',
  async (winner) => {
    const [quick, slow] = [held('quick'), held('slow')]
    const video = await (await japaneseVideo()).arrayBuffer()
    const probe = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(
      async (_url, init) =>
        new Response(init.method === 'HEAD' ? null : video, {
          headers: { 'content-type': 'video/x-matroska' },
        }),
    )
    vi.stubGlobal('fetch', probe)
    const client = key('pending', 'c')
    const inventory = Promise.withResolvers<Map<string, string>>()
    const first = Promise.withResolvers<string[]>()
    let lookup: AbortSignal | undefined
    client.held = async (signal, files) => {
      lookup ??= signal
      first.resolve((await files()).map((file) => file.hash))
      return inventory.promise
    }
    const uhd = { ...withTracks('c', [ja]), resolution: 2160 }
    quick.answer(uhd)
    const authorize = vi.fn<typeof allow>(allow)
    const samples: unknown[] = []
    const playing = resolveAddon(
      film,
      [client],
      {
        ...japanese,
        preparationWidth: 2,
        onPreparation: (sample) => samples.push(sample),
      },
      authorize,
      [quick.addon, slow.addon],
    )
    expect(await first.promise).toEqual([uhd.hash])
    expect(await waits(playing)).toBe(true)
    expect(probe).not.toHaveBeenCalled()
    const ready = new Map([[uhd.hash, 'c']])
    if (winner === 'direct') slow.answer(originalLink('b'))
    else inventory.resolve(ready)
    const pending = await waits(playing)
    const cancelled = lookup?.aborted
    if (winner === 'direct') inventory.resolve(ready)
    else slow.answer(originalLink('b'))
    const result = await playing
    expect({ pending, cancelled }).toEqual({ pending: false, cancelled: true })
    expect(result).toMatchObject(
      winner === 'direct'
        ? {
            link: { url: originalLink('b').direct!.url },
            resolution: 1080,
            audio: ['ja'],
          }
        : { url: 'https://cdn.example/pending.mp4', resolution: 2160 },
    )
    expect(probe.mock.calls.length > 0).toBe(winner === 'direct')
    expect(authorize).toHaveBeenCalledOnce()
    expect(samples).toMatchObject([
      { width: 2, peak: 1, started: 1, outcome: 'ready' },
    ])
  },
)

test.each(['pending', 'failed', 'ready', 'exhausted'])(
  'after a mixed 404, discovery follows the torrent fallback (%s) (#6242)',
  async (mode) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const [quick, slow] = [held('quick'), held('slow')]
    const video = await (await japaneseVideo()).arrayBuffer()
    const heads: string[] = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (init.method === 'HEAD') heads.push(String(url))
      if (String(url).endsWith('/a.mkv'))
        return new Response(null, { status: 404 })
      return new Response(init.method === 'HEAD' ? null : video, {
        headers: { 'content-type': 'video/x-matroska' },
      })
    })
    const failed = mode === 'failed' || mode === 'exhausted'
    const client = key('mixed-' + mode)
    const inventory = Promise.withResolvers<Map<string, string>>()
    const add = Promise.withResolvers<{ id: string }>()
    delete client.fetch
    client.held = () => inventory.promise
    const adding = vi.spyOn(client, 'add').mockImplementation(async () => {
      if (failed) {
        inventory.resolve(new Map())
        throw new DebridFailure('file_refused')
      }
      return add.promise
    })
    quick.answer(originalLink('a'), {
      ...withTracks(
        mode === 'failed' ? 'd' : mode === 'exhausted' ? 'e' : 'c',
        [ja],
      ),
      resolution: 2160,
    })
    const authorize = vi.fn<typeof allow>(allow)
    const samples: unknown[] = []
    const playing = resolveAddon(
      film,
      [client],
      {
        ...japanese,
        preparationWidth: 2,
        onPreparation: (sample) => samples.push(sample),
      },
      authorize,
      [quick.addon, slow.addon],
    )
    expect(await waits(playing)).toBe(true)
    // The account may hold it: it has a moment to say so.
    await vi.advanceTimersByTimeAsync(5000)
    expect(heads).toEqual([originalLink('a').direct!.url])
    const torrent = mode === 'ready'
    if (torrent) add.resolve({ id: 'added' })
    else if (mode === 'exhausted') slow.answer()
    else slow.answer(originalLink('b'))
    const pending = await waits(playing)
    const cancelled = adding.mock.calls[0]?.[1].aborted
    if (torrent) slow.answer(originalLink('b'))
    else add.resolve({ id: 'added' })
    inventory.resolve(new Map())
    const result = await playing
    expect(pending).toBe(false)
    expect(mode !== 'pending' || cancelled).toBe(true)
    const exhausted = mode === 'exhausted'
    expect(result).toMatchObject(
      exhausted
        ? { advance: { reason: 'file_restricted' } }
        : torrent
          ? { resolution: 2160, url: 'https://cdn.example/mixed-ready.mp4' }
          : {
              resolution: 1080,
              audio: ['ja'],
              link: { url: originalLink('b').direct!.url },
            },
    )
    expect(heads).toEqual(
      (torrent || exhausted ? ['a'] : ['a', 'b']).map(
        (letter) => originalLink(letter).direct!.url,
      ),
    )
    expect(samples).toMatchObject([
      {
        width: 2,
        peak: mode === 'pending' ? 2 : 1,
        started: torrent || exhausted ? 2 : 3,
        outcome: exhausted ? 'exhausted' : 'ready',
      },
    ])
    expect(authorize).toHaveBeenCalledOnce()
    expect(adding).toHaveBeenCalledOnce()
  },
)

test.each(['ready', 'exhausted', 'cancelled'])(
  'a late torrent refusal waits for the final HD probe (%s) (#6242)',
  async (outcome) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const [quick, slow] = [held('quick'), held('slow')]
    const stop = new AbortController()
    const video = await (await japaneseVideo()).arrayBuffer()
    const head = Promise.withResolvers<Response>()
    const heads: string[] = []
    let probing: AbortSignal | undefined
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (init.method === 'HEAD') {
        heads.push(String(url))
        if (String(url).endsWith('/a.mkv'))
          return new Response(null, { status: 404 })
        probing = init.signal!
        return head.promise
      }
      return new Response(video, {
        headers: { 'content-type': 'video/x-matroska' },
      })
    })
    const client = key('late-refusal-' + outcome)
    delete client.fetch
    const inventory = Promise.withResolvers<Map<string, string>>()
    client.held = () => inventory.promise
    const add = Promise.withResolvers<{ id: string }>()
    const adding = vi.spyOn(client, 'add').mockImplementation(() => add.promise)
    quick.answer(originalLink('a'), {
      ...withTracks(
        outcome === 'ready' ? 'f' : outcome === 'exhausted' ? '8' : '9',
        [ja],
      ),
      resolution: 2160,
    })
    const authorize = vi.fn<typeof allow>(allow)
    const samples: unknown[] = []
    const playing = resolveAddon(
      film,
      [client],
      {
        ...japanese,
        step: true,
        preparationWidth: 2,
        signal: stop.signal,
        onPreparation: (sample) => samples.push(sample),
      },
      authorize,
      [quick.addon, slow.addon],
    )
    expect(await waits(playing)).toBe(true)
    // The account may hold it: it has a moment to say so.
    await vi.advanceTimersByTimeAsync(5000)
    expect(adding).toHaveBeenCalledOnce()
    slow.answer(originalLink('b'))
    expect(await waits(playing)).toBe(true)
    expect(probing?.aborted).toBe(false)
    inventory.resolve(new Map())
    add.reject(new DebridFailure('file_refused'))
    const waiting = await waits(playing)
    const aborted = probing?.aborted
    if (outcome === 'cancelled') stop.abort()
    const cancelled = probing?.aborted
    head.resolve(
      new Response(null, {
        status: outcome === 'ready' ? 200 : 404,
        headers: { 'content-type': 'video/x-matroska' },
      }),
    )
    const result = await playing
    expect({ waiting, aborted }).toEqual({ waiting: true, aborted: false })
    expect(cancelled).toBe(outcome === 'cancelled')
    expect(result).toMatchObject(
      outcome === 'ready'
        ? {
            resolution: 1080,
            audio: ['ja'],
            link: { url: originalLink('b').direct!.url },
          }
        : outcome === 'exhausted'
          ? { advance: { reason: 'file_restricted' } }
          : { error: 'provider_unavailable' },
    )
    expect(samples).toMatchObject([{ width: 2, peak: 2, started: 3, outcome }])
    expect(heads).toEqual(
      ['a', 'b'].map((letter) => originalLink(letter).direct!.url),
    )
    expect(adding).toHaveBeenCalledOnce()
    expect(authorize).toHaveBeenCalledOnce()
  },
)

test.each([true, false])(
  'a mixed refusal checks the cold episode numbering before advancing (HD available: %s) (#6242)',
  async (available) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    onTestFinished(() => {
      vi.useRealTimers()
      closeFileTracks()
    })
    const quick = delayedEpisodes('quick')
    const slow = delayedEpisodes('slow')
    const video = await (await japaneseVideo()).arrayBuffer()
    const heads: string[] = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (init.method === 'HEAD') heads.push(String(url))
      if (String(url).endsWith('/a.mkv'))
        return new Response(null, { status: 404 })
      return new Response(init.method === 'HEAD' ? null : video, {
        headers: { 'content-type': 'video/x-matroska' },
      })
    })
    const client = key('cold-' + String(available))
    delete client.fetch
    const inventory = Promise.withResolvers<Map<string, string>>()
    client.held = () => inventory.promise
    const adding = vi.spyOn(client, 'add').mockImplementation(async () => {
      inventory.resolve(new Map())
      throw new DebridFailure('file_refused')
    })
    const authorize = vi.fn<typeof allow>(allow)
    const playing = resolveAddon(
      finalDeclaration,
      [client],
      {
        ...japanese,
        play: 'cold-' + String(available),
        step: true,
        preparationWidth: 2,
      },
      authorize,
      [quick.addon, slow.addon],
    )
    quick.primary.answer(
      { ...own('a'), ...originalLink('a') },
      own(available ? '6' : '7', 2160),
    )
    expect(await waits(playing)).toBe(true)
    // The account may hold it: it has a moment to say so.
    await vi.advanceTimersByTimeAsync(5000)
    expect(adding).toHaveBeenCalledOnce()
    expect(quick.calls).toEqual(['5:13'])
    quick.alternate.answer(
      ...(available ? [{ ...mapped('b'), ...originalLink('b') }] : []),
    )
    slow.alternate.answer()
    slow.primary.answer()
    expect(await waits(playing)).toBe(false)
    const result = await playing
    expect(result).toMatchObject(
      available
        ? {
            resolution: 1080,
            audio: ['ja'],
            link: { url: originalLink('b').direct!.url },
          }
        : { advance: { reason: 'file_restricted', remaining: 0 } },
    )
    for (const provider of [quick, slow])
      expect(provider.calls).toEqual(['5:13', '2:13'])
    expect(heads).toEqual(
      (available ? ['a', 'b'] : ['a']).map(
        (letter) => originalLink(letter).direct!.url,
      ),
    )
    expect(authorize).toHaveBeenCalledOnce()
    expect(adding).toHaveBeenCalledOnce()
  },
)

test.each(['ready', 'cancelled', 'second'])(
  'a late uncached HD gets its turn before cold episode recovery (%s) (#6242)',
  async (mode) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    onTestFinished(() => {
      vi.useRealTimers()
      closeFileTracks()
    })
    const quick = delayedEpisodes('quick')
    const slow = delayedEpisodes('slow')
    const stop = new AbortController()
    const probe = vi.fn<() => Promise<Response>>(
      async () => new Response(null, { status: 404 }),
    )
    vi.stubGlobal('fetch', (url: string) =>
      String(url).endsWith('/a.mkv') ? probe() : japaneseVideo(),
    )
    const client = key('late-add-' + mode)
    delete client.fetch
    const inventory = Promise.withResolvers<Map<string, string>>()
    client.held = () => inventory.promise
    const late = own(mode === 'second' ? '1' : mode === 'cancelled' ? '0' : 'b')
    const episodeIdentity = { kind: 'identified', code: '5:13' } as const
    client.open = async () => ({
      url: 'https://cdn.example/late-add-ready.mp4',
      position: 0,
      episodeIdentity,
    })
    client.ready = async () => ({
      link: 'https://cdn.example/late-add-ready.mp4',
      position: 0,
      episodeIdentity,
    })
    const refused = own(
      mode === 'ready' ? '4' : mode === 'second' ? '3' : '5',
      2160,
    )
    const earlier = mode === 'second' ? [own('2', 2160)] : []
    const added = Promise.withResolvers<{ id: string }>()
    const adding = vi.spyOn(client, 'add').mockImplementation(async (file) => {
      if (file.hash === late.hash) return added.promise
      inventory.resolve(new Map())
      throw new DebridFailure('file_refused')
    })
    const authorize = vi.fn<typeof allow>(allow)
    const playing = resolveAddon(
      finalDeclaration,
      [client],
      {
        ...japanese,
        play: 'late-add-' + mode,
        step: true,
        preparationWidth: 2,
        signal: stop.signal,
      },
      authorize,
      [quick.addon, slow.addon],
    )
    quick.primary.answer({ ...own('a'), ...originalLink('a') }, refused)
    expect(await waits(playing)).toBe(true)
    // The account may hold it: it has a moment to say so.
    await vi.advanceTimersByTimeAsync(5000)
    expect(adding).toHaveBeenCalledOnce()
    quick.alternate.answer()
    slow.alternate.answer()
    slow.primary.answer(...earlier, late)
    const pending = await waits(playing)
    if (mode === 'cancelled') stop.abort()
    const cancelled = adding.mock.calls.at(-1)?.[1].aborted
    added.resolve({ id: 'late' })
    const result = await playing
    expect(adding.mock.calls.map(([file]) => file.hash)).toEqual(
      [refused, ...earlier, late].map((file) => file.hash),
    )
    expect(pending).toBe(true)
    expect(cancelled).toBe(mode === 'cancelled')
    expect(result).toMatchObject(
      mode === 'cancelled'
        ? { error: 'provider_unavailable' }
        : {
            resolution: 1080,
            audio: ['ja'],
            url: 'https://cdn.example/late-add-ready.mp4',
          },
    )
    for (const provider of [quick, slow])
      expect(provider.calls).toEqual(['5:13'])
    expect(probe).toHaveBeenCalledOnce()
    expect(authorize).toHaveBeenCalledOnce()
  },
)

test.each(['initial', 'late', 'mapped', 'exhausted'])(
  'interleaved refusals preserve each untried episode offer (%s) (#6242)',
  async (mode) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    onTestFinished(() => {
      vi.useRealTimers()
      closeFileTracks()
    })
    const quick = delayedEpisodes('quick')
    const slow = delayedEpisodes('slow')
    const heads: string[] = []
    const video = await (await japaneseVideo()).arrayBuffer()
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (init.method === 'HEAD') heads.push(String(url))
      if (String(url).endsWith('/a.mkv'))
        return new Response(null, { status: 404 })
      return init.method === 'HEAD'
        ? new Response(null, {
            headers: { 'content-type': 'video/x-matroska' },
          })
        : new Response(video)
    })
    const client = key('interleaved-' + mode)
    delete client.fetch
    const inventory = Promise.withResolvers<Map<string, string>>()
    client.held = () => inventory.promise
    const offer = (letter: string, height = 1080) => ({
      ...own(letter, height),
      hash: letter + String(mode.length) + letter.repeat(38),
    })
    const first = offer('c', 2160)
    const initial = offer('d')
    const late = offer('e')
    const release = Promise.withResolvers<void>()
    const adding = vi.spyOn(client, 'add').mockImplementation(async (file) => {
      if (file.hash === first.hash) await release.promise
      if (
        (mode === 'initial' && file.hash === initial.hash) ||
        (mode === 'late' && file.hash === late.hash)
      )
        return { id: 'ok' }
      throw new DebridFailure('file_refused')
    })
    const episodeIdentity = { kind: 'identified', code: '5:13' } as const
    const url = 'https://cdn.example/interleaved.mp4'
    client.open = async () => ({ url, position: 0, episodeIdentity })
    client.ready = async () => ({ link: url, position: 0, episodeIdentity })
    const authorize = vi.fn<typeof allow>(allow)
    const playing = resolveAddon(
      finalDeclaration,
      [client],
      {
        ...japanese,
        play: 'interleaved-' + mode,
        step: true,
        preparationWidth: 2,
      },
      authorize,
      [quick.addon, slow.addon],
    )
    quick.primary.answer({ ...own('a'), ...originalLink('a') }, first, initial)
    expect(await waits(playing)).toBe(true)
    // The account may hold it: it has a moment to say so.
    await vi.advanceTimersByTimeAsync(5000)
    expect(adding).toHaveBeenCalledOnce()
    quick.alternate.answer(
      { ...mapped('a'), ...originalLink('a') },
      { ...mapped('c'), hash: first.hash },
      ...(mode === 'mapped' ? [{ ...mapped('b'), ...originalLink('b') }] : []),
    )
    slow.alternate.answer()
    slow.primary.answer(late)
    expect(await waits(playing)).toBe(true)
    inventory.resolve(new Map())
    release.resolve()
    expect(await waits(playing)).toBe(false)
    const result = await playing
    expect(adding.mock.calls.map(([file]) => file.hash)).toEqual(
      (mode === 'initial' ? [first, initial] : [first, initial, late]).map(
        (file) => file.hash,
      ),
    )
    expect(result).toMatchObject(
      mode === 'exhausted'
        ? { advance: { reason: 'file_restricted', remaining: 0 } }
        : mode === 'mapped'
          ? {
              remaining: 0,
              link: { url: originalLink('b').direct!.url },
              audio: ['ja'],
            }
          : { url, audio: ['ja'], remaining: mode === 'initial' ? 1 : 0 },
    )
    for (const provider of [quick, slow])
      expect(provider.calls).toEqual(
        mode === 'initial' || mode === 'late' ? ['5:13'] : ['5:13', '2:13'],
      )
    expect(heads).toEqual(
      (mode === 'mapped' ? ['a', 'b'] : ['a']).map(
        (letter) => originalLink(letter).direct!.url,
      ),
    )
    expect(authorize).toHaveBeenCalledOnce()
  },
)

test.each(['first', 'after-refusal', 'unstepped'])(
  'a confirmed download stops new adds (%s) (#6242)',
  async (mode) => {
    const client = key('download-' + mode)
    delete client.fetch
    const quick = held('quick')
    const downloading = stream('a', {
      hash: 'a' + mode.length.toString(16) + 'a'.repeat(38),
      audio: ['ja'],
      resolution: 2160,
    })
    const other = stream('b', {
      hash: 'b' + mode.length.toString(16) + 'b'.repeat(38),
      audio: ['ja'],
    })
    const refused = stream('c', {
      hash: 'c' + mode.length.toString(16) + 'c'.repeat(38),
      audio: ['ja'],
      resolution: 2160,
      seeds: 100,
    })
    const before = mode === 'after-refusal' ? [refused] : []
    quick.answer(...before, downloading, other)
    const adding = vi.spyOn(client, 'add').mockImplementation(async (file) => {
      throw new DebridFailure(
        file.hash === downloading.hash ? 'file_not_ready' : 'file_refused',
      )
    })
    const authorize = vi.fn<typeof allow>(allow)
    const result = await resolveAddon(
      film,
      [client],
      {
        ...japanese,
        play: 'download-' + mode,
        preparationWidth: 2,
        step: mode !== 'unstepped',
      },
      authorize,
      [quick.addon],
    )
    expect(adding.mock.calls.map(([file]) => file.hash)).toEqual(
      [...before, downloading].map((file) => file.hash),
    )
    expect(result).toMatchObject(
      mode === 'unstepped'
        ? { error: 'preparing' }
        : {
            advance: {
              fileId: playbackFile(downloading),
              reason: 'preparing',
              remaining: 0,
            },
          },
    )
    expect(authorize).toHaveBeenCalledOnce()
  },
)

test.each(['download-first', 'probe-first', 'failed', 'cancelled', 'uncached'])(
  'a confirmed download leaves the racing episode probe its turn (%s) (#6242)',
  async (mode) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    onTestFinished(() => {
      vi.useRealTimers()
      closeFileTracks()
    })
    const { primary, alternate, addon, calls } = delayedEpisodes()
    const video = await (await japaneseVideo()).arrayBuffer()
    const head = Promise.withResolvers<Response>()
    const stop = new AbortController()
    let probing: AbortSignal | undefined
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (String(url).endsWith('/a.mkv'))
        return new Response(null, { status: 404 })
      if (init.method === 'HEAD') {
        probing = init.signal!
        return head.promise
      }
      return new Response(video, {
        headers: { 'content-type': 'video/x-matroska' },
      })
    })
    const client = key('download-order-' + mode)
    delete client.fetch
    const inventory = Promise.withResolvers<Map<string, string>>()
    const download = Promise.withResolvers<void>()
    client.held = () => inventory.promise
    const first = own('c', 2160)
    const adding = vi.spyOn(client, 'add').mockImplementation(async (file) => {
      if (file.hash !== first.hash) throw new DebridFailure('file_refused')
      await download.promise
      throw new DebridFailure('file_not_ready')
    })
    const authorize = vi.fn<typeof allow>(allow)
    const playing = resolveAddon(
      finalDeclaration,
      [client],
      {
        ...japanese,
        play: 'download-order-' + mode,
        preparationWidth: 2,
        signal: stop.signal,
      },
      authorize,
      [addon],
    )
    await vi.advanceTimersByTimeAsync(PATIENCE_MS)
    primary.answer({ ...own('a'), ...originalLink('a') }, first, own('d'))
    expect(await waits(playing)).toBe(true)
    // The account may hold it: it has a moment to say so.
    await vi.advanceTimersByTimeAsync(5000)
    expect(adding).toHaveBeenCalledOnce()
    const confirm = () => {
      inventory.resolve(new Map())
      download.resolve()
    }
    if (mode === 'download-first' || mode === 'uncached') confirm()
    expect(await waits(playing)).toBe(true)
    alternate.answer(
      mode === 'uncached'
        ? mapped('e')
        : { ...mapped('b'), ...originalLink('b') },
    )
    await waits(playing)
    expect(probing?.aborted).toBe(mode === 'uncached' ? undefined : false)
    confirm()
    const pending = await waits(playing)
    expect(pending).toBe(mode !== 'uncached')
    expect(probing?.aborted).toBe(mode === 'uncached' ? undefined : false)
    if (mode === 'cancelled') stop.abort()
    const cancelled = probing?.aborted
    head.resolve(
      new Response(null, {
        status: mode === 'failed' ? 404 : 200,
        headers: { 'content-type': 'video/x-matroska' },
      }),
    )
    expect(await waits(playing)).toBe(false)
    expect(await playing).toMatchObject(
      mode === 'cancelled'
        ? { error: 'provider_unavailable' }
        : mode === 'failed' || mode === 'uncached'
          ? {
              advance: {
                fileId: playbackFile(first),
                reason: 'preparing',
                remaining: 0,
              },
            }
          : {
              link: { url: originalLink('b').direct!.url },
              audio: ['ja'],
              resolution: 1080,
            },
    )
    expect(Boolean(cancelled)).toBe(mode === 'cancelled')
    expect(adding).toHaveBeenCalledOnce()
    expect(authorize).toHaveBeenCalledOnce()
    expect(calls).toEqual(['5:13', '2:13'])
  },
)

test.each([
  'inventory-first',
  'missing-link',
  'download-first',
  'silent',
  'cancelled',
  'empty',
])(
  'a confirmed inventory can open instead of a download without another add (%s) (#6242)',
  async (mode) => {
    onTestFinished(raceClock())
    const stop = new AbortController()
    let lookup: AbortSignal | undefined
    const quick = held('quick')
    const client = key('held-instead-' + mode)
    delete client.fetch
    const inventory = Promise.withResolvers<Map<string, string>>()
    client.held = (signal) => {
      lookup = signal
      return inventory.promise
    }
    const opening = vi.spyOn(client, 'open')
    const inspect = vi.spyOn(client, 'state')
    if (mode === 'missing-link')
      inspect.mockResolvedValue({ isNew: false, file: () => ({ position: 0 }) })
    const ready = withTracks('b', [ja])
    const first = { ...withTracks('c', [ja]), resolution: 2160 }
    quick.answer(originalLink('a'), first, ready)
    vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }))
    const download = Promise.withResolvers<void>()
    const adding = vi.spyOn(client, 'add').mockImplementation(async () => {
      await download.promise
      throw new DebridFailure('file_not_ready')
    })
    const authorize = vi.fn<typeof allow>(allow)
    const playing = resolveAddon(
      film,
      [client],
      {
        ...japanese,
        play: 'held-instead-' + mode,
        preparationWidth: 2,
        signal: stop.signal,
      },
      authorize,
      [quick.addon],
    )
    expect(await waits(playing)).toBe(true)
    // The account may hold it: it has a moment to say so.
    await vi.advanceTimersByTimeAsync(5000)
    expect(adding).toHaveBeenCalledOnce()
    const heldHD = new Map([[ready.hash, 'ready']])
    const inventoryFirst = mode === 'inventory-first'
    const early = inventoryFirst || mode === 'missing-link'
    if (early) inventory.resolve(heldHD)
    const pending = await waits(playing)
    const opened = opening.mock.calls.length
    const cancelled = lookup?.aborted
    download.resolve()
    expect(inspect.mock.calls.map(([id]) => id)).toEqual(early ? ['ready'] : [])
    expect({ pending, opened, cancelled }).toEqual({
      pending: !inventoryFirst,
      opened: inventoryFirst ? 1 : 0,
      cancelled: inventoryFirst,
    })
    await vi.advanceTimersByTimeAsync(1501)
    expect(await waits(playing)).toBe(!early)
    expect(lookup?.aborted).toBe(early)
    if (mode === 'cancelled') stop.abort()
    else if (mode === 'silent') await vi.advanceTimersByTimeAsync(10000)
    else if (!early) inventory.resolve(mode === 'empty' ? new Map() : heldHD)
    expect(await waits(playing)).toBe(false)
    const result = await playing
    expect(lookup?.aborted).toBe(true)
    inventory.resolve(heldHD)
    expect(result).toMatchObject(
      mode === 'cancelled'
        ? { error: 'provider_unavailable' }
        : mode === 'silent' || mode === 'empty' || mode === 'missing-link'
          ? {
              advance: {
                fileId: playbackFile(first),
                reason: 'preparing',
                remaining: 0,
              },
            }
          : {
              url: 'https://cdn.example/held-instead-' + mode + '.mp4',
              audio: ['ja'],
              rejectedFiles: [playbackFile(originalLink('a'))],
              remaining: 1,
            },
    )
    expect(adding).toHaveBeenCalledOnce()
    expect(adding.mock.calls[0]?.[0].hash).toBe(first.hash)
    expect(opening).toHaveBeenCalledTimes(
      inventoryFirst || mode === 'download-first' ? 1 : 0,
    )
    expect(authorize).toHaveBeenCalledOnce()
  },
)

test.each([
  'held',
  'empty',
  'silent',
  'late',
  'fast',
  'late-empty',
  'late-cancel',
  'cancelled',
])(
  'a failed HD link keeps 720p in reserve for pending HD inventory (%s) (#6242)',
  async (mode) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const timeout = AbortSignal.timeout.bind(AbortSignal)
    const deadlines = vi
      .spyOn(AbortSignal, 'timeout')
      .mockImplementation((ms) => {
        if (ms !== 15000) return timeout(ms)
        const deadline = new AbortController()
        setTimeout(
          () => deadline.abort(new DOMException('Timeout', 'TimeoutError')),
          ms,
        )
        return deadline.signal
      })
    onTestFinished(() => {
      deadlines.mockRestore()
      vi.useRealTimers()
    })
    const stop = new AbortController()
    const quick = held('quick')
    const client = key('reserve-' + mode)
    const inventory = Promise.withResolvers<Map<string, string>>()
    let lookup: AbortSignal | undefined
    client.held = (signal) => {
      lookup = signal
      return inventory.promise
    }
    const adding = vi.spyOn(client, 'add')
    const hd = withTracks('b', [ja])
    quick.answer(originalLink('a'), originalLink('c', 720), hd)
    const video = await (await japaneseVideo()).arrayBuffer()
    const heads: string[] = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (init.method === 'HEAD') heads.push(String(url))
      if (String(url).endsWith('/a.mkv'))
        return new Response(null, { status: 404 })
      if (init.method === 'HEAD' && mode !== 'empty')
        await new Promise<void>((resolve) =>
          setTimeout(resolve, mode === 'late' ? 1000 : 50),
        )
      return new Response(init.method === 'HEAD' ? null : video, {
        headers: { 'content-type': 'video/x-matroska' },
      })
    })
    const authorize = vi.fn<typeof allow>(allow)
    const playing = resolveAddon(
      film,
      [client],
      {
        ...japanese,
        play: 'reserve-' + mode,
        preparationWidth: 2,
        signal: stop.signal,
      },
      authorize,
      [quick.addon],
    )
    const waiting = await waits(playing)
    const early = [...heads]
    const delayed = !['held', 'empty', 'cancelled'].includes(mode)
    if (delayed)
      await vi.advanceTimersByTimeAsync(mode === 'silent' ? 14999 : 5100)
    const stillWaiting = await waits(playing)
    const cancelled = mode === 'cancelled' || mode === 'late-cancel'
    const confirmed = ['held', 'late', 'fast'].includes(mode)
    if (cancelled) stop.abort()
    else if (mode === 'silent') await vi.advanceTimersByTimeAsync(1)
    else
      inventory.resolve(confirmed ? new Map([[hd.hash, 'ready']]) : new Map())
    const pending = await waits(playing)
    if (mode === 'late') await vi.advanceTimersByTimeAsync(900)
    inventory.resolve(new Map())
    const result = await playing
    expect(early).toEqual([originalLink('a').direct!.url])
    expect({ waiting, stillWaiting, pending }).toEqual({
      waiting: true,
      stillWaiting: true,
      pending: false,
    })
    expect(result).toMatchObject(
      cancelled
        ? { error: 'provider_unavailable' }
        : confirmed
          ? {
              url: 'https://cdn.example/reserve-' + mode + '.mp4',
              resolution: 1080,
              audio: ['ja'],
            }
          : {
              link: { url: originalLink('c').direct!.url },
              resolution: 720,
              audio: ['ja'],
            },
    )
    expect(heads).toEqual(
      (mode === 'empty' || delayed ? ['a', 'c'] : ['a']).map(
        (letter) => originalLink(letter).direct!.url,
      ),
    )
    expect(lookup?.aborted).toBe(true)
    expect(adding).not.toHaveBeenCalled()
    expect(authorize).toHaveBeenCalledOnce()
  },
)

test.each(['initial', 'late', 'initial-404', 'late-404'])(
  'with debrid an original HD peer takes a free slot beside UHD (%s) (#6242)',
  async (mode) => {
    const late = mode.startsWith('late')
    const refused = mode.endsWith('404')
    const quick = held('quick')
    const slow = held('slow')
    const peer = stream('b', { audio: ['ja'], index: 0 })
    const client = key('peer-' + mode)
    const add = vi.spyOn(client, 'add')
    const download = vi.spyOn(client, 'fetch')
    const authorize = vi.fn<typeof allow>(allow)
    const head = Promise.withResolvers<Response>()
    const heads: string[] = []
    let probe: AbortSignal | undefined
    const video = await (await japaneseVideo()).arrayBuffer()
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (init.method === 'HEAD') heads.push(String(url))
      if (String(url).endsWith('/a.mkv')) {
        probe = init.signal!
        return head.promise
      }
      return new Response(init.method === 'HEAD' ? null : video, {
        headers: { 'content-type': 'video/x-matroska' },
      })
    })
    quick.answer(
      originalLink('a', 2160),
      ...(late ? [] : [peer]),
      ...(refused ? [originalLink('c', 720)] : []),
    )
    const samples: unknown[] = []
    if (refused) head.resolve(new Response(null, { status: 404 }))
    const playing = resolveAddon(
      film,
      [client],
      {
        ...japanese,
        play: 'peer-' + mode,
        preparationWidth: 2,
        torrents: true,
        independent: () => true,
        onPreparation: (sample) => samples.push(sample),
      },
      authorize,
      late ? [quick.addon, slow.addon] : [quick.addon],
    )
    if (late) {
      await waits(playing)
      slow.answer(peer)
    }
    const pending = await waits(playing)
    const cancelled = probe?.aborted
    head.resolve(new Response(null, { status: 404 }))
    const result = await playing
    expect(result).toMatchObject({
      independent: {
        hash: peer.hash,
        route: 'torrent',
        resolution: 1080,
        audio: ['ja'],
      },
    })
    expect(pending).toBe(false)
    expect(heads).toEqual([originalLink('a').direct!.url])
    expect(refused || cancelled).toBe(true)
    expect(samples.at(-1)).toMatchObject({
      ...(refused ? {} : { peak: 2, started: 2 }),
      outcome: 'ready',
    })
    expect(add).not.toHaveBeenCalled()
    expect(download).not.toHaveBeenCalled()
    expect(authorize).toHaveBeenCalledOnce()
  },
)

test.each(['network', 'dub', 'unknown', 'blocked'])(
  'a peer cannot bypass %s constraints beside a pending UHD link with debrid (#6242)',
  async (mode) => {
    const quick = held('quick')
    const client = key('limit-' + mode)
    const adding = vi.spyOn(client, 'add')
    const download = vi.spyOn(client, 'fetch')
    const peer = stream('b', {
      audio: mode === 'dub' ? ['pt-BR'] : mode === 'unknown' ? [] : ['ja'],
      index: 0,
    })
    quick.answer(originalLink('a', 2160), peer)
    const head = Promise.withResolvers<Response>()
    let probe: AbortSignal | undefined
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      probe = init.signal!
      return head.promise
    })
    const stop = new AbortController()
    const authorize = vi.fn<typeof allow>(allow)
    const playing = resolveAddon(
      film,
      [client],
      {
        ...japanese,
        play: 'limit-' + mode,
        preparationWidth: 2,
        signal: stop.signal,
        torrents: true,
        independent: () => mode !== 'network',
        blocked: new Set(mode === 'blocked' ? [playbackFile(peer)] : []),
      },
      authorize,
      [quick.addon],
    )
    const pending = await waits(playing)
    stop.abort()
    head.resolve(new Response(null, { status: 404 }))
    expect(await playing).toMatchObject({ error: 'provider_unavailable' })
    expect(pending).toBe(true)
    expect(probe?.aborted).toBe(true)
    expect(adding).not.toHaveBeenCalled()
    expect(download).not.toHaveBeenCalled()
    expect(authorize).toHaveBeenCalledOnce()
  },
)

test('one at a time, a ready peer takes the place of a pending UHD link (#6242)', async () => {
  const quick = held('quick')
  const peer = stream('b', { audio: ['ja'], index: 0 })
  quick.answer(originalLink('a', 2160), peer)
  let probe: AbortSignal | undefined
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    probe = init.signal!
    return new Promise<never>(() => {})
  })
  const playing = resolveAddon(
    film,
    [key('one-at-a-time')],
    {
      ...japanese,
      play: 'one-at-a-time',
      preparationWidth: 1,
      torrents: true,
      independent: () => true,
    },
    allow,
    [quick.addon],
  )
  expect(await playing).toMatchObject({
    independent: { hash: peer.hash, route: 'torrent' },
  })
  expect(probe?.aborted).not.toBe(false)
})

test.each([true, false])(
  'a peer-only continuation keeps the first numbering without debrid (catalog first: %s)',
  async (catalog) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const { primary, alternate, addon } = delayedEpisodes()
    const listing = torrentSources(
      finalDeclaration,
      {
        ...japanese,
        torrents: true,
        independent: () => true,
        play: 'numbers-' + String(catalog),
      },
      [addon],
    )
    await vi.advanceTimersByTimeAsync(PATIENCE_MS)
    const first = catalog ? primary : alternate
    const other = catalog ? alternate : primary
    first.answer(catalog ? own('a', 2160) : mapped('a', { resolution: 2160 }))
    const initial = await listing
    expect(initial.choices).toMatchObject([{ hash: own('a').hash, next: 1 }])
    const more = initial.recover!('refill')
    other.answer(catalog ? mapped('b') : own('b'))
    expect((await more).choices).toMatchObject([
      { hash: own('b').hash, next: 2 },
    ])
  },
)

test.each(['initial', 'cumulative', 'network', 'dub'])(
  'a silent inventory releases only eligible peer listings (%s) (#6242)',
  async (mode) => {
    const quick = held('quick')
    const slow = held('slow')
    const client = key('peer-inventory-' + mode)
    const inventory = Promise.withResolvers<Map<string, string>>()
    let lookup: AbortSignal | undefined
    client.held = (signal) => {
      lookup = signal
      return inventory.promise
    }
    const add = vi.spyOn(client, 'add')
    const download = vi.spyOn(client, 'fetch')
    const authorize = vi.fn<typeof allow>(allow)
    const peer = stream('b', {
      audio: [mode === 'dub' ? 'pt-BR' : 'ja'],
      index: 0,
    })
    const stop = new AbortController()
    const eligible = mode === 'initial' || mode === 'cumulative'
    const initial = mode === 'initial'
    quick.answer(
      initial ? peer : stream('a', { resolution: 2160, audio: ['ja'] }),
    )
    const playing = resolveAddon(
      film,
      [client],
      {
        ...japanese,
        play: 'peer-inventory-' + mode,
        torrents: true,
        preparationWidth: 2,
        independent: (file) => mode !== 'network' && file.hash === peer.hash,
        signal: stop.signal,
      },
      authorize,
      initial ? [quick.addon] : [quick.addon, slow.addon],
    )
    if (!initial) {
      await waits(playing)
      slow.answer(peer)
    }
    const pending = await waits(playing)
    const cancelled = lookup?.aborted
    stop.abort()
    inventory.resolve(new Map())
    expect(await playing).toMatchObject(
      eligible
        ? { independent: { hash: peer.hash, route: 'torrent' } }
        : { error: 'provider_unavailable' },
    )
    expect({ pending, cancelled }).toEqual({
      pending: !eligible,
      cancelled: eligible,
    })
    expect(authorize).toHaveBeenCalledOnce()
    expect(add).not.toHaveBeenCalled()
    expect(download).not.toHaveBeenCalled()
  },
)

test.each([
  [true, 'ready'],
  [false, 'ready'],
  [true, '404'],
  [false, '404'],
  [true, 'empty'],
  [false, 'empty'],
] as const)(
  'HD inventory survives a later 720p episode listing (catalog first: %s, %s)',
  async (catalog, mode) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const { primary, alternate, addon } = delayedEpisodes()
    const hd = catalog ? own('a') : mapped('a')
    withTracks('a', [ja])
    const client = key('hd-inventory-' + String(catalog))
    const inventory = Promise.withResolvers<Map<string, string>>()
    client.held = () => inventory.promise
    const episodeIdentity = {
      kind: 'identified',
      code: catalog ? '5:13' : '2:13',
    } as const
    const url = 'https://cdn.example/episode.mp4'
    client.open = async () => ({ url, position: 0, episodeIdentity })
    client.ready = async () => ({ link: url, position: 0, episodeIdentity })
    const add = vi
      .spyOn(client, 'add')
      .mockRejectedValue(new DebridFailure('file_not_ready'))
    const download = vi.spyOn(client, 'fetch')
    const authorize = vi.fn<typeof allow>(allow)
    const video = await (await japaneseVideo()).arrayBuffer()
    const heads: string[] = []
    vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
      if (init.method === 'HEAD') heads.push(String(input))
      if (mode === '404' && String(input).endsWith('/b.mkv'))
        return new Response(null, { status: 404 })
      return new Response(init.method === 'HEAD' ? null : video, {
        headers: { 'content-type': 'video/x-matroska' },
      })
    })
    const playing = resolveAddon(
      finalDeclaration,
      [client],
      {
        ...japanese,
        play: 'hd-inventory-' + String(catalog),
        preparationWidth: 2,
      },
      authorize,
      [addon],
    )
    await vi.advanceTimersByTimeAsync(PATIENCE_MS)
    const first = catalog ? primary : alternate
    const other = catalog ? alternate : primary
    first.answer(hd)
    expect(await waits(playing)).toBe(true)
    other.answer({
      ...(catalog ? mapped('b') : own('b')),
      ...originalLink('b', 720),
    })
    await waits(playing)
    const early = [...heads]
    await vi.advanceTimersByTimeAsync(5100)
    const pending = await waits(playing)
    inventory.resolve(
      mode === 'empty' ? new Map() : new Map([[hd.hash, 'ready']]),
    )
    const result = await playing
    expect(result).toMatchObject(
      mode === 'empty'
        ? { resolution: 720, audio: ['ja'] }
        : { url, resolution: 1080, audio: ['ja'] },
    )
    expect(heads).toContain(originalLink('b').direct!.url)
    expect(early).toEqual([])
    expect(pending).toBe(true)
    expect(authorize).toHaveBeenCalledOnce()
    // Nothing else is left, and the account said nothing for a while.
    expect(add).toHaveBeenCalledTimes(mode === '404' ? 1 : 0)
    expect(download).not.toHaveBeenCalled()
  },
)

test.each([
  [true, false],
  [false, false],
  [true, true],
  [false, true],
] as const)(
  'a failed racing numbering preserves HD inventory (catalog first: %s, cancelled: %s)',
  async (catalog, cancelled) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const { primary, alternate, addon, calls } = delayedEpisodes()
    const hd = catalog ? own('a') : mapped('a')
    withTracks('a', [ja])
    const client = key('failed-numbering-' + String(catalog))
    const stop = new AbortController()
    const inventory = Promise.withResolvers<Map<string, string>>()
    let lookup: AbortSignal | undefined
    client.held = (signal) => {
      lookup = signal
      signal.addEventListener('abort', () => inventory.resolve(new Map()), {
        once: true,
      })
      return inventory.promise
    }
    const episodeIdentity = {
      kind: 'identified',
      code: catalog ? '5:13' : '2:13',
    } as const
    const url = 'https://cdn.example/episode.mp4'
    client.open = async () => ({ url, position: 0, episodeIdentity })
    client.ready = async () => ({ link: url, position: 0, episodeIdentity })
    const add = vi.spyOn(client, 'add')
    const download = vi.spyOn(client, 'fetch')
    const authorize = vi.fn<typeof allow>(allow)
    const playing = resolveAddon(
      finalDeclaration,
      [client],
      {
        ...japanese,
        play: 'failed-numbering-' + String(catalog),
        preparationWidth: 2,
        signal: stop.signal,
      },
      authorize,
      [addon],
    )
    await vi.advanceTimersByTimeAsync(PATIENCE_MS)
    const first = catalog ? primary : alternate
    const other = catalog ? alternate : primary
    first.answer(hd)
    expect(await waits(playing)).toBe(true)
    other.fail()
    const pending = await waits(playing)
    const abortedBeforeDecision = lookup?.aborted
    if (cancelled) stop.abort()
    else inventory.resolve(new Map([[hd.hash, 'ready']]))
    const result = await playing
    expect(result).toMatchObject(
      cancelled
        ? { error: 'provider_unavailable' }
        : { url, resolution: 1080, audio: ['ja'], more: undefined },
    )
    expect({ pending, abortedBeforeDecision }).toEqual({
      pending: true,
      abortedBeforeDecision: false,
    })
    expect(lookup?.aborted).toBe(true)
    expect(calls).toEqual(['5:13', '2:13'])
    expect(authorize).toHaveBeenCalledOnce()
    expect(add).not.toHaveBeenCalled()
    expect(download).not.toHaveBeenCalled()
  },
)

test.each(['initial', 'late', 'opening', 'cancelled'])(
  'only a link that is ready takes the player (%s) (#6242)',
  async (mode) => {
    const [quick, slow] = [held('quick'), held('slow')]
    const client = key('inventory-turn-' + mode, 'b', 'c')
    const uhd = { ...withTracks('c', [ja]), resolution: 2160 }
    const hd = withTracks('b', [ja])
    const stop = new AbortController()
    const release = Promise.withResolvers<void>()
    const reading = vi.spyOn(client, 'state').mockImplementation(async (id) => {
      if (id === 'c' && mode !== 'opening') await release.promise
      return {
        isNew: false,
        file: () => ({
          position: 0,
          link: 'https://cdn.example/' + id + '.mp4',
        }),
      }
    })
    const opening = vi
      .spyOn(client, 'open')
      .mockImplementation(async (file) => {
        const hangs = mode === 'opening' && file.link!.endsWith('/c.mp4')
        if (hangs || mode === 'cancelled') await release.promise
        return { url: file.link!, position: 0 }
      })
    const add = vi.spyOn(client, 'add')
    const download = vi.spyOn(client, 'fetch')
    const authorize = vi.fn<typeof allow>(allow)
    const initial = mode === 'initial'
    quick.answer(uhd, ...(initial ? [hd] : []))
    const playing = resolveAddon(
      film,
      [client],
      {
        ...japanese,
        play: 'inventory-turn-' + mode,
        preparationWidth: 2,
        signal: stop.signal,
      },
      authorize,
      initial ? [quick.addon] : [quick.addon, slow.addon],
    )
    if (!initial) {
      await waits(playing)
      slow.answer(hd)
    }
    const pending = await waits(playing)
    const before = opening.mock.calls.map(([file]) => file.link)
    if (mode === 'cancelled') stop.abort()
    const aborted = reading.mock.calls[0]?.[1].aborted
    release.resolve()
    const result = await playing
    expect(reading.mock.calls.map(([id]) => id)).toEqual(['c', 'b'])
    const hdLink = 'https://cdn.example/b.mp4'
    // A UHD that is opening and does not answer holds nobody.
    expect(before).toEqual(
      mode === 'opening' ? ['https://cdn.example/c.mp4', hdLink] : [hdLink],
    )
    expect(pending).toBe(mode === 'cancelled')
    expect(aborted).toBe(true)
    expect(result).toMatchObject(
      mode === 'cancelled'
        ? { error: 'provider_unavailable' }
        : { url: hdLink, resolution: 1080, audio: ['ja'] },
    )
    expect(opening).toHaveBeenCalledTimes(before.length)
    expect(add).not.toHaveBeenCalled()
    expect(download).not.toHaveBeenCalled()
    expect(authorize).toHaveBeenCalledOnce()
  },
)

test.each(['queued', 'late', 'late-key', 'retry', 'cancelled'])(
  'a refused UHD holds neither the HD that opens nor the other service (%s) (#6242)',
  async (mode) => {
    const [quick, slow] = [held('quick'), held('slow')]
    const first = key('first-' + mode, 'c', 'b')
    const second = {
      ...key('second-' + mode, 'c'),
      service: 'real-debrid' as const,
    }
    const stop = new AbortController()
    const inventory = Promise.withResolvers<Map<string, string>>()
    let lookup: AbortSignal | undefined
    if (mode === 'late-key')
      second.held = (signal) => {
        lookup = signal
        return inventory.promise
      }
    const refusal = Promise.withResolvers<void>()
    const reading = Promise.withResolvers<void>()
    const hdOpen = Promise.withResolvers<void>()
    const calls: string[] = []
    const state = vi.spyOn(second, 'state').mockImplementation(async () => {
      await reading.promise
      return {
        isNew: false,
        file: () => ({ position: 0, link: 'https://cdn.example/second.mp4' }),
      }
    })
    first.state = async (id) => ({
      isNew: false,
      file: () => ({ position: 0, link: 'https://cdn.example/' + id + '.mp4' }),
    })
    first.open = async (file) => {
      calls.push(file.link!)
      if (file.link!.endsWith('/c.mp4')) {
        await refusal.promise
        throw new DebridFailure('file_not_found')
      }
      if (mode === 'retry' || mode === 'cancelled') await hdOpen.promise
      if (mode === 'retry') throw new DebridFailure('file_not_found')
      return { url: file.link!, position: 0 }
    }
    second.open = async (file) => {
      calls.push(file.link!)
      return { url: file.link!, position: 0 }
    }
    const add = vi.fn<DebridClient['add']>(async () => ({ id: 'unexpected' }))
    first.add = add
    second.add = add
    const download = vi.fn<NonNullable<DebridClient['fetch']>>(
      async () => 'unexpected',
    )
    first.fetch = download
    second.fetch = download
    const uhd = { ...withTracks('c', [ja]), resolution: 2160 }
    quick.answer(uhd)
    const authorize = vi.fn<typeof allow>(allow)
    const playing = resolveAddon(
      film,
      [first, second],
      {
        ...japanese,
        preparationWidth: 2,
        play: 'switch-' + mode,
        signal: stop.signal,
      },
      authorize,
      [quick.addon, slow.addon],
    )
    await waits(playing)
    if (mode === 'late') {
      refusal.resolve()
      await waits(playing)
    }
    slow.answer(withTracks('b', [ja]))
    await waits(playing)
    refusal.resolve()
    const pending = await waits(playing)
    const before = [...calls]
    if (mode === 'cancelled') stop.abort()
    const aborted = (lookup ?? state.mock.calls[0]?.[1])?.aborted
    inventory.resolve(new Map([[uhd.hash, 'c']]))
    reading.resolve()
    await waits(playing)
    const during = [...calls]
    hdOpen.resolve()
    const result = await playing
    const hd = 'https://cdn.example/b.mp4'
    const retry = 'https://cdn.example/second.mp4'
    expect(before).toEqual(['https://cdn.example/c.mp4', hd])
    // The UHD of the other service opens beside the HD, and the first one plays.
    expect(during).toEqual(mode === 'retry' ? [...before, retry] : before)
    expect(calls).toEqual(during)
    expect(pending).toBe(mode === 'retry' || mode === 'cancelled')
    // The HD played before the other service was asked for the refused UHD.
    expect(aborted).toBe(mode === 'queued' ? undefined : mode !== 'retry')
    expect(result).toMatchObject(
      mode === 'cancelled'
        ? { error: 'provider_unavailable' }
        : { url: mode === 'retry' ? retry : hd, audio: ['ja'] },
    )
    expect(add).not.toHaveBeenCalled()
    expect(download).not.toHaveBeenCalled()
    expect(authorize).toHaveBeenCalledOnce()
  },
)

test.each([
  'late',
  'late account first',
  'direct',
  'empty',
  'low',
  'exhausted',
  'first',
])(
  'a late inventory refills beside a pending UHD state (%s) (#6242)',
  async (mode) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const quick = held('quick')
    const uhd = { ...withTracks('c', [ja]), resolution: 2160 }
    const hd = {
      ...withTracks('b', [ja]),
      resolution: mode === 'low' ? 720 : 1080,
    }
    const direct = mode === 'direct'
    quick.answer(uhd, hd, ...(direct ? [originalLink('a')] : []))
    vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }))
    const fast = key('fast-' + mode, 'c')
    const slow = { ...key('slow-' + mode), service: 'real-debrid' as const }
    const inventory = Promise.withResolvers<Map<string, string>>()
    const release = Promise.withResolvers<void>()
    const firstRead = vi.spyOn(fast, 'state').mockImplementation(async () => {
      await release.promise
      return {
        isNew: false,
        file: () =>
          mode === 'exhausted'
            ? undefined
            : { position: 0, link: 'https://cdn.example/uhd.mp4' },
      }
    })
    if (mode === 'exhausted')
      slow.state = async () => ({ isNew: false, file: () => undefined })
    const secondRead = vi.spyOn(slow, 'state')
    const lookup = vi
      .spyOn(slow, 'held')
      .mockImplementation(() => inventory.promise)
    const known = vi.spyOn(fast, 'held')
    const firstOpen = vi.spyOn(fast, 'open')
    const secondOpen = vi.spyOn(slow, 'open')
    const add = vi.fn<DebridClient['add']>(async () => ({ id: 'unexpected' }))
    const download = vi.fn<NonNullable<DebridClient['fetch']>>(
      async () => 'unexpected',
    )
    // What the accounts no longer have is asked for again, and is nowhere.
    if (mode === 'exhausted')
      for (const ask of [add, download])
        ask.mockRejectedValue(new DebridFailure('file_not_found'))
    for (const client of [fast, slow]) {
      client.add = add
      client.fetch = download
    }
    const samples: unknown[] = []
    const authorize = vi.fn<typeof allow>(allow)
    const playing = resolveAddon(
      film,
      mode === 'late account first' ? [slow, fast] : [fast, slow],
      {
        ...japanese,
        play: 'late-key-' + mode,
        preparationWidth: 2,
        onPreparation: (sample) => samples.push(sample),
      },
      authorize,
      [quick.addon],
    )
    await waits(playing)
    const started = firstRead.mock.calls.length
    if (mode === 'first') release.resolve()
    await waits(playing)
    const early = lookup.mock.calls[0]?.[0].aborted
    inventory.resolve(mode === 'empty' ? new Map() : new Map([[hd.hash, 'b']]))
    const pending = await waits(playing)
    const cancelled = firstRead.mock.calls[0]?.[1].aborted
    release.resolve()
    const result = await playing
    const firstWins = mode === 'empty' || mode === 'low' || mode === 'first'
    const exhausted = mode === 'exhausted'
    expect(started).toBe(1)
    expect(early).toBe(mode === 'first')
    expect(pending).toBe(mode === 'empty' || mode === 'low' || exhausted)
    expect(cancelled).toBe(!pending)
    expect(result).toMatchObject(
      exhausted
        ? { advance: { reason: 'no_source', remaining: 0 } }
        : { resolution: firstWins ? 2160 : 1080, audio: ['ja'] },
    )
    expect(samples).toMatchObject([
      {
        peak: firstWins ? 1 : 2,
        started: firstWins ? 1 : exhausted ? 4 : direct ? 3 : 2,
        outcome: exhausted ? 'exhausted' : 'ready',
      },
    ])
    expect(known).toHaveBeenCalledOnce()
    expect(lookup).toHaveBeenCalledOnce()
    // Asked for anew, each of them is read once more.
    expect(firstRead).toHaveBeenCalledTimes(exhausted ? 2 : 1)
    expect(secondRead).toHaveBeenCalledTimes(firstWins ? 0 : exhausted ? 2 : 1)
    expect(firstOpen).toHaveBeenCalledTimes(firstWins ? 1 : 0)
    expect(secondOpen).toHaveBeenCalledTimes(firstWins || exhausted ? 0 : 1)
    expect(add).toHaveBeenCalledTimes(exhausted ? 2 : 0)
    expect(download).not.toHaveBeenCalled()
    expect(authorize).toHaveBeenCalledOnce()
  },
)

/** A search deadline that the fake clock reaches too. */
function clockedSearch() {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  const timeout = AbortSignal.timeout.bind(AbortSignal)
  const deadlines = vi
    .spyOn(AbortSignal, 'timeout')
    .mockImplementation((ms) => {
      if (ms !== 15000) return timeout(ms)
      const deadline = new AbortController()
      setTimeout(
        () => deadline.abort(new DOMException('Timeout', 'TimeoutError')),
        ms,
      )
      return deadline.signal
    })
  onTestFinished(() => {
    deadlines.mockRestore()
    vi.useRealTimers()
  })
}

/** An account that holds `letters` from the start, beside one that did not say
 * yet. Real-Debrid does not tell what it has cached; TorBox does. */
function silentBeside(
  name: string,
  services: { silent: DebridClient['service']; ready: DebridClient['service'] },
  ...letters: string[]
) {
  const add = vi.fn<DebridClient['add']>(async () => ({ id: 'unexpected' }))
  const download = vi.fn<NonNullable<DebridClient['fetch']>>(
    async () => 'unexpected',
  )
  const account = (role: 'silent' | 'ready', ...has: string[]) => {
    const service = services[role]
    const client: DebridClient = {
      ...key(name + '-' + role, ...has),
      service,
      checksCache: service === 'torbox',
      add,
      state: async (id) => ({
        isNew: false,
        file: () => ({ position: 0, link: 'https://cdn.example/' + id }),
      }),
      open: async (file) => ({ url: file.link!, position: 0 }),
    }
    if (service === 'torbox') client.fetch = download
    else delete client.fetch
    return client
  }
  const silent = account('silent')
  const ready = account('ready', ...letters)
  const inventory = Promise.withResolvers<Map<string, string>>()
  const lookup = vi
    .spyOn(silent, 'held')
    .mockImplementation(() => inventory.promise)
  return { silent, ready, inventory, lookup, add, download }
}

const accountOrders = (['torbox', 'real-debrid'] as const).flatMap((silent) =>
  (['torbox', 'real-debrid'] as const).flatMap((ready) =>
    [true, false].map((silentFirst) => ({ silent, ready, silentFirst })),
  ),
)
test.each(
  accountOrders.flatMap((order) =>
    ([2, 3] as const).map((width) => ({ ...order, width })),
  ),
)(
  'a confirmed HD starts beside an account that never answers ($silent silent, $ready ready, silent first: $silentFirst, width $width) (#6242)',
  async ({ silent: asked, ready: has, silentFirst, width }) => {
    clockedSearch()
    const quick = held('quick')
    const uhd = { ...withTracks('c', [ja]), resolution: 2160 }
    quick.answer(uhd, withTracks('b', [ja]))
    const { silent, ready, inventory, lookup, add, download } = silentBeside(
      'never',
      { silent: asked, ready: has },
      'b',
    )
    const authorize = vi.fn<typeof allow>(allow)
    const playing = resolveAddon(
      film,
      silentFirst ? [silent, ready] : [ready, silent],
      { ...japanese, play: 'never', preparationWidth: width },
      authorize,
      [quick.addon],
    )
    const pending = await waits(playing)
    await vi.advanceTimersByTimeAsync(15000)
    inventory.resolve(new Map())
    const result = await playing
    expect(pending).toBe(false)
    expect(result).toMatchObject({
      url: 'https://cdn.example/b',
      resolution: 1080,
      audio: ['ja'],
    })
    // The pending UHD stays listed for a later rise in quality.
    expect(Object.keys(numbers(result as Listed)).toSorted()).toEqual([
      'b',
      'c',
    ])
    expect(lookup.mock.calls[0]?.[0].aborted).toBe(true)
    expect(add).not.toHaveBeenCalled()
    expect(download).not.toHaveBeenCalled()
    expect(authorize).toHaveBeenCalledOnce()
  },
)

test.each([
  ['opening', true],
  ['opening', false],
  ['refused', true],
  ['refused', false],
  ['cancelled', true],
  ['cancelled', false],
  ['silent', true],
  ['silent', false],
] as const)(
  'a UHD confirmed after the HD started keeps its turn (HD %s, silent first: %s) (#6242)',
  async (mode, silentFirst) => {
    clockedSearch()
    const quick = held('quick')
    const uhd = { ...withTracks('c', [ja]), resolution: 2160 }
    quick.answer(uhd, withTracks('b', [ja]))
    const { silent, ready, inventory, lookup, add, download } = silentBeside(
      'later-' + mode,
      { silent: 'torbox', ready: 'real-debrid' },
      'b',
    )
    add.mockRejectedValue(new DebridFailure('file_not_ready'))
    download.mockRejectedValue(new DebridFailure('file_not_ready'))
    const reading = vi.spyOn(ready, 'state').mockImplementation(async () => {
      if (mode === 'opening') await new Promise(() => {})
      throw new DebridFailure('file_not_found')
    })
    const stop = new AbortController()
    const playing = resolveAddon(
      film,
      silentFirst ? [silent, ready] : [ready, silent],
      {
        ...japanese,
        play: 'later-' + mode,
        preparationWidth: 2,
        signal: stop.signal,
      },
      allow,
      [quick.addon],
    )
    expect(await waits(playing)).toBe(true)
    expect(reading).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(4000)
    expect(await waits(playing)).toBe(true)
    const before = add.mock.calls.length + download.mock.calls.length
    if (mode === 'cancelled') stop.abort()
    else if (mode === 'silent') await vi.advanceTimersByTimeAsync(10999)
    else inventory.resolve(new Map([[uhd.hash, 'c']]))
    await waits(playing)
    if (mode === 'silent') await vi.advanceTimersByTimeAsync(1)
    const result = await playing
    inventory.resolve(new Map())
    expect(before).toBe(0)
    const adds = add.mock.calls.length + download.mock.calls.length
    expect(adds).toBe(mode === 'silent' ? 1 : 0)
    expect(result).toMatchObject(
      mode === 'cancelled'
        ? { error: 'provider_unavailable' }
        : mode === 'silent'
          ? { advance: { fileId: playbackFile(uhd), reason: 'preparing' } }
          : { url: 'https://cdn.example/c', resolution: 2160 },
    )
    expect(reading).toHaveBeenCalledOnce()
    expect(lookup).toHaveBeenCalledOnce()
    expect(lookup.mock.calls[0]?.[0].aborted).toBe(true)
  },
)

test.each([
  ['silent', true],
  ['silent', false],
  ['HD', true],
  ['HD', false],
  ['empty', true],
  ['empty', false],
] as const)(
  'a confirmed 720p stays in reserve for an account that may hold HD (%s, silent first: %s) (#6242)',
  async (mode, silentFirst) => {
    clockedSearch()
    const quick = held('quick')
    const hd = withTracks('b', [ja])
    quick.answer(hd, { ...withTracks('d', [ja]), resolution: 720 })
    const { silent, ready, inventory, add } = silentBeside(
      'low-' + mode,
      { silent: 'real-debrid', ready: 'real-debrid' },
      'd',
    )
    add.mockRejectedValue(new DebridFailure('file_refused'))
    const playing = resolveAddon(
      film,
      silentFirst ? [silent, ready] : [ready, silent],
      { ...japanese, play: 'low-' + mode, preparationWidth: 2 },
      allow,
      [quick.addon],
    )
    await vi.advanceTimersByTimeAsync(mode === 'silent' ? 14999 : 4000)
    expect(await waits(playing)).toBe(true)
    if (mode === 'silent') await vi.advanceTimersByTimeAsync(1)
    else
      inventory.resolve(mode === 'HD' ? new Map([[hd.hash, 'b']]) : new Map())
    const result = await playing
    inventory.resolve(new Map())
    expect(result).toMatchObject(
      mode === 'HD'
        ? { url: 'https://cdn.example/b', resolution: 1080 }
        : { url: 'https://cdn.example/d', resolution: 720 },
    )
  },
)

test.each(['dub', 'refused'])(
  'a confirmed HD that cannot start leaves the inventory its time (%s) (#6242)',
  async (mode) => {
    clockedSearch()
    const quick = held('quick')
    const uhd = { ...withTracks('c', [ja]), resolution: 2160 }
    const hd = mode === 'dub' ? stream('b') : withTracks('b', [ja])
    quick.answer(uhd, hd)
    const { silent, ready, inventory, add, download } = silentBeside(
      'unfit-' + mode,
      { silent: 'real-debrid', ready: 'torbox' },
      'b',
    )
    const reading = vi.spyOn(ready, 'state')
    const playing = resolveAddon(
      film,
      [silent, ready],
      {
        ...japanese,
        play: 'unfit-' + mode,
        preparationWidth: 2,
        blocked: new Set(mode === 'refused' ? [playbackFile(hd)] : []),
      },
      allow,
      [quick.addon],
    )
    await vi.advanceTimersByTimeAsync(4000)
    expect(await waits(playing)).toBe(true)
    inventory.resolve(new Map([[uhd.hash, 'c']]))
    expect(await playing).toMatchObject({
      url: 'https://cdn.example/c',
      resolution: 2160,
    })
    expect(reading).not.toHaveBeenCalled()
    expect(add).not.toHaveBeenCalled()
    expect(download).not.toHaveBeenCalled()
  },
)

test.each([2, 3] as const)(
  'refused copies waiting for another account leave their slots (width %s) (#6242)',
  async (width) => {
    clockedSearch()
    const quick = held('quick')
    const letters = ['b', 'c', 'd', 'e'].slice(0, width + 1)
    quick.answer(
      ...letters.map((letter, i) => ({
        ...withTracks(letter, [ja]),
        seeds: 100 - i,
      })),
    )
    const { silent, ready, inventory } = silentBeside(
      'slots-' + String(width),
      { silent: 'real-debrid', ready: 'torbox' },
      ...letters,
    )
    const last = letters.at(-1)!
    vi.spyOn(ready, 'state').mockImplementation(async (id) => {
      if (id !== last) throw new DebridFailure('file_not_found')
      return {
        isNew: false,
        file: () => ({ position: 0, link: 'https://cdn.example/' + id }),
      }
    })
    const samples: unknown[] = []
    const playing = resolveAddon(
      film,
      [ready, silent],
      {
        ...japanese,
        play: 'slots-' + String(width),
        preparationWidth: width,
        onPreparation: (sample) => samples.push(sample),
      },
      allow,
      [quick.addon],
    )
    const pending = await waits(playing)
    await vi.advanceTimersByTimeAsync(5000)
    inventory.resolve(new Map())
    expect(await playing).toMatchObject({ url: 'https://cdn.example/' + last })
    expect(pending).toBe(false)
    // One service takes two reads at a time, whatever the width.
    expect(samples).toMatchObject([{ peak: 2, started: width + 1 }])
  },
)

test.each([true, false])(
  'a confirmed HD waits for no addon behind a UHD of no account (one account: %s) (#6242)',
  async (alone) => {
    clockedSearch()
    const [quick, slow] = [held('quick'), held('slow')]
    quick.answer(
      { ...withTracks('c', [ja]), resolution: 2160 },
      withTracks('b', [ja]),
    )
    const { silent, ready, inventory } = silentBeside(
      'addons-' + String(alone),
      { silent: 'real-debrid', ready: 'torbox' },
      'b',
    )
    const playing = resolveAddon(
      film,
      alone ? [ready] : [silent, ready],
      { ...japanese, play: 'addons-' + String(alone), preparationWidth: 2 },
      allow,
      [quick.addon, slow.addon],
    )
    const pending = await waits(playing)
    await vi.advanceTimersByTimeAsync(5000)
    slow.answer()
    inventory.resolve(new Map())
    expect(await playing).toMatchObject({ url: 'https://cdn.example/b' })
    expect(pending).toBe(false)
  },
)

test.each(['account', 'link'])(
  'a ready HD does not wait for the peers of a UHD to be counted (%s) (#6242)',
  async (mode) => {
    clockedSearch()
    resetLiveSeeds({
      resolve: async () => ['93.184.0.1'],
      open: () => ({ send: () => {}, close: () => {} }),
    })
    onTestFinished(() => {
      resetLiveSeeds()
    })
    const quick = held('quick')
    const uhd = {
      ...withTracks('c', [ja]),
      resolution: 2160,
      trackers: ['udp://tracker.example:1337/announce'],
    }
    const account = mode === 'account'
    vi.stubGlobal('fetch', async () => japaneseVideo())
    quick.answer(uhd, account ? withTracks('b', [ja]) : originalLink('b'))
    const ready = key('counts-' + mode, ...(account ? ['b'] : []))
    const playing = resolveAddon(
      film,
      [ready],
      {
        ...japanese,
        play: 'counts-' + mode,
        preparationWidth: 2,
        torrents: true,
        independent: (file) => file.hash === uhd.hash,
      },
      allow,
      [quick.addon],
    )
    const pending = await waits(playing)
    await vi.advanceTimersByTimeAsync(1000)
    expect(await playing).not.toHaveProperty('error')
    expect(pending).toBe(false)
  },
)
