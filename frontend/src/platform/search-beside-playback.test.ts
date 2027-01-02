import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import { removeHouseholdDebrid } from '@filmes/engine'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { closeCheckEntries } from '../../server/check-entries'
import { closeFileTracks } from '../../server/file-tracks'
import { forgetKeyFailures } from '../../server/key-rests'
import { playbackFile } from '../../server/playback-file'
import { pairedDevice, saveDebrid, tvCasa, tvOrigin } from '../../test/finder'
import {
  hashOf,
  realDebrid,
  rejected,
  type Listed,
} from '../../test/real-debrid'
import { fakeTorBox, type TorBoxFile } from '../../test/torbox'
import { tvPairing, tvRequest } from './households'

// The search among the files that name no language, while a play tries the ones
// that say they have hers (#5012). Time only passes here when all wait for it.

type Service = 'real-debrid' | 'torbox'
/** `held`: Real-Debrid has it; `adds`: how long the answer to its add takes, and
 * `reads`, that to the reading of its start. */
type File = Listed &
  TorBoxFile & { held?: boolean; adds?: number; reads?: number }
type Answer = {
  status: number
  url?: string
  audio?: string[]
  fileId?: string
  advance?: { fileId: string; reason: string }
  failures?: Record<string, string>
}

const idOf = (letter: string) =>
  playbackFile({ hash: hashOf(letter), index: 0 })
const linkOf = (letter: string) => `https://cdn.example/${letter}1.mkv`
const film = { household: tvCasa, film: 'tt9000102', attendees: ['bruno'] }
const labelled = (more: File = {}): File => ({
  name: 'Filme Dublado 1080p',
  ...more,
})
/** It names no language, on a film made in Portuguese. */
const unstated = (language?: string, more: File = {}): File => ({
  name: 'Filme 1080p',
  language,
  ...more,
})

/** It names her language, in a lower picture. */
const lower = (more: File = {}): File => ({
  name: 'Filme Dublado 720p',
  quality: '720p',
  ...more,
})

let made = 0
let logged: string[]
beforeEach(() => {
  made++
  taking = 0
  logged = []
  forgetKeyFailures()
  vi.useFakeTimers({
    toFake: ['Date', 'setTimeout', 'clearTimeout'],
    now: Date.UTC(2026, 10, 20, 12),
  })
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
    const end = new AbortController()
    if (Number.isFinite(ms))
      setTimeout(() => end.abort(new DOMException('', 'TimeoutError')), ms + 1)
    return end.signal
  })
  for (const level of ['log', 'info', 'warn', 'error'] as const)
    vi.spyOn(console, level).mockImplementation((...line: unknown[]) => {
      logged.push(line.map(String).join(' '))
    })
  onTestFinished(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    closeCheckEntries()
    closeFileTracks()
    if (logged.some((line) => /fake-|Filme|cdn\.example|bruno/.test(line)))
      throw new Error('a key, a title, a link or a name in the log')
  })
})

/** Lets all that needs no time go on. */
async function settled() {
  for (let i = 0; i < 12; i++) await new Promise((go) => setImmediate(go))
}
async function pass(ms: number) {
  for (let left = ms; left > 0; left -= 50) {
    await settled()
    await vi.advanceTimersByTimeAsync(Math.min(50, left))
  }
  await settled()
}
/** Adds and readings that take time now. */
let taking = 0
async function takes(ms: number) {
  taking++
  await new Promise((go) => setTimeout(go, ms))
  taking--
}
/** The same, until whoever waits for it gives up. */
async function answers(ms: number, signal: AbortSignal) {
  const { promise, reject } = Promise.withResolvers<never>()
  const end = () => reject(signal.reason as Error)
  signal.addEventListener('abort', end, { once: true })
  await Promise.race([takes(ms), promise])
}
/** What `work` answers, and how long it took. While nothing here takes time, it
 * waits for the disk of this machine, which is not to count. */
async function timed<A>(work: Promise<A>) {
  const began = Date.now()
  let done = false
  const end = work.finally(() => (done = true))
  await settled()
  while (!done) await pass(taking ? 50 : 1)
  return { answer: await end, took: Date.now() - began }
}

async function casa(
  fixture: Fixture,
  files: [string, File][],
  services: Service[] = ['real-debrid'],
) {
  const { api, engine, deviceToken } = await pairedDevice(fixture)
  /** The `api` of a device that may leave before the answer. */
  const resolve = (body: object, signal?: AbortSignal) =>
    tvRequest(
      new Request(`${tvOrigin}/api/tv/resolver`, {
        method: 'POST',
        headers: { authorization: `Bearer ${deviceToken}` },
        body: JSON.stringify(body),
        signal,
      }),
      'resolver',
      engine,
      tvPairing(),
      tvOrigin,
      null,
    )
  for (const service of services)
    await saveDebrid(engine, service, `fake-${service}-beside-${made}`)
  const box = fakeTorBox(files)
  const toTorBox = fetch
  const rd = realDebrid(files)
  const toRealDebrid = fetch
  const about = Object.fromEntries(files)
  const adding = { now: 0, most: 0, letters: [] as string[] }
  vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
    const { host, pathname } = new URL(input)
    if (host !== 'api.real-debrid.com' && host !== 'cdn.example')
      return toTorBox(input, init)
    const reads = host === 'cdn.example' && about[pathname[1]!]?.reads
    if (reads) await answers(reads, init.signal!)
    if (!pathname.endsWith('addMagnet')) return toRealDebrid(input, init)
    const letter = String(new URLSearchParams(init.body as string)).at(-1)!
    adding.letters.push(letter)
    adding.most = Math.max(adding.most, ++adding.now)
    if (about[letter]?.adds) await takes(about[letter].adds)
    adding.now--
    return toRealDebrid(input, init)
  })
  for (const [letter, { held }] of files)
    if (held)
      rd.torrents.set(`KEPT${letter}`, {
        hash: hashOf(letter),
        status: 'downloaded',
        selected: [1],
      })
  const play = `play-beside-${made}`
  let asked = 0
  let revisions = [0]
  const ask = async (body: object, signal?: AbortSignal): Promise<Answer> => {
    asked++
    const reply = await resolve(
      {
        ...film,
        play,
        step: true,
        waits: true,
        requestedAudio: 'pt-BR',
        ...body,
      },
      signal,
    )
    return { status: reply.status, ...((await reply.json()) as object) }
  }
  /** Goes on from each file that does not open, as the app does, and from each
   * that opens without her language, `reading` later. */
  async function watch(lacking = '', reading = 4700) {
    const failedFiles: string[] = []
    for (;;) {
      const answer = await ask({ failedFiles })
      failedFiles.push(...Object.keys(answer.failures ?? {}))
      if (answer.advance) failedFiles.push(answer.advance.fileId)
      else if (
        lacking.split('').some((letter) => answer.url === linkOf(letter))
      ) {
        await takes(reading)
        failedFiles.push(answer.fileId!)
      } else return answer
    }
  }
  return {
    engine,
    rd,
    box,
    adding,
    /** How many requests the play made. */
    asked: () => asked,
    ask,
    watch,
    async report() {
      const saved = await api('posicao', deviceToken, {
        film: film.film,
        attendees: film.attendees,
        position: 500,
        revisions,
      })
      const place = (await saved.json()) as { revisions: number[] }
      expect(place).toMatchObject({ position: 500 })
      revisions = place.revisions
    },
    /** The letters of the torrents the account has. */
    has: () => [...rd.torrents.values()].map(({ hash }) => hash[0]).sort(),
  }
}

test('the search goes on while the labelled files are refused, over the requests of the play, and only the file that plays stays in the account', async () => {
  const it = await casa(useFixture(), [
    ['a', labelled({ refused: true, adds: 3900 })],
    ['b', labelled({ refused: true, adds: 3900 })],
    ['1', unstated('eng', { adds: 1500 })],
    ['2', unstated('por', { adds: 6000 })],
    ['3', unstated('eng', { adds: 1500 })],
  ])
  const { answer, took } = await timed(it.watch())
  expect(answer).toMatchObject({ url: linkOf('2'), audio: ['pt'] })
  // One after the other: 3.9 + 3.9 + 1.5 + 6.
  expect(took).toBeGreaterThan(6000)
  expect(took).toBeLessThan(8800)
  await pass(1000)
  expect(it.has()).toEqual(['2'])
  expect(it.rd.downloads.size).toBe(1)
})

test('what the search reads of a file listed without a place is known by the next play, when its torrent has one video (#5229)', async () => {
  const it = await casa(useFixture(), [
    ['a', labelled({ refused: true, adds: 3900 })],
    ['1', unstated('eng', { unplaced: true, alone: true })],
    ['2', unstated('por', { adds: 1500 })],
  ])
  expect((await timed(it.watch())).answer).toMatchObject({ url: linkOf('2') })
  expect(it.rd.reads.filter((letter) => letter === '1')).toHaveLength(1)
  const next = { play: `next-${made}`, failedFiles: [] }
  const { answer } = await timed(it.ask(next))
  expect(answer).toMatchObject({ url: linkOf('2') })
  expect(it.rd.reads.filter((letter) => letter === '1')).toHaveLength(1)
  expect(it.adding.letters.filter((letter) => letter === '1')).toHaveLength(1)
})

test('a file proved to have the language plays before one that only says so, once the first is found to lack it', async () => {
  const it = await casa(useFixture(), [
    ['a', labelled({ held: true, language: 'eng' })],
    ['b', labelled({ held: true, language: 'eng' })],
    ['1', unstated('por', { adds: 3000 })],
  ])
  const { answer, took } = await timed(it.watch('ab'))
  expect(answer).toMatchObject({ url: linkOf('1'), audio: ['pt'] })
  // The time the app takes to read the first file, and no more.
  expect(took).toBeLessThan(5500)
  expect(it.rd.reads).toEqual(['a', '1'])
})

test('the search passes over a file that the device cannot show, and takes the next one (#5014)', async () => {
  const it = await casa(useFixture(), [
    ['a', labelled({ refused: true, adds: 3900 })],
    ['1', unstated('por', { bits: 10, adds: 500 })],
    ['2', unstated('por', { bits: 8, adds: 1500 })],
  ])
  const capabilities = {
    video: ['H.264', 'HEVC'],
    tenBits: [],
    skipUnplayable: true,
  }
  const first = await timed(it.ask({ failedFiles: [], capabilities }))
  expect(first.answer).toMatchObject({ advance: { fileId: idOf('a') } })
  const { answer } = await timed(
    it.ask({ failedFiles: [idOf('a')], capabilities }),
  )
  expect(answer).toMatchObject({ url: linkOf('2') })
  // It is the last one left, and is tried.
  const last = await timed(
    it.ask({ failedFiles: ['a', '2'].map(idOf), capabilities }),
  )
  expect(last.answer).toMatchObject({ url: linkOf('1') })
})

/** A device with an 8-bit decoder of each codec. */
const eightBits = {
  video: ['H.264', 'HEVC'],
  tenBits: [] as string[],
  skipUnplayable: true,
}

test('the file that the search found goes before one the device cannot show, though that one has the language too (#5014)', async () => {
  const it = await casa(useFixture(), [
    ['a', labelled({ refused: true, adds: 3900 })],
    ['1', unstated('por', { bits: 10, adds: 500 })],
    ['2', unstated('por', { bits: 8, adds: 1500 })],
  ])
  const capabilities = eightBits
  await timed(it.ask({ failedFiles: [], capabilities }))
  // It is known from here on, by its tracks, and is her last file.
  const { answer } = await timed(
    it.ask({
      failedFiles: [idOf('a')],
      preferredFile: idOf('1'),
      capabilities,
    }),
  )
  expect(answer).toMatchObject({ url: linkOf('2') })
})

test.each([
  ['has her language', 'por'],
  ['says nothing of its language', undefined],
])(
  'a file the device cannot show that %s is tried once the search ends with nothing else (#5014)',
  async (_, language) => {
    const it = await casa(useFixture(), [
      ['a', labelled({ refused: true, adds: 1000 })],
      ['1', unstated(language, { bits: 10, adds: 500 })],
      ...Array.from('23456', (letter): [string, File] => [
        letter,
        unstated('eng', { adds: 900 }),
      ]),
    ])
    const { answer } = await timed(
      it.ask({ step: undefined, capabilities: eightBits }),
    )
    expect(answer).toMatchObject({ url: linkOf('1') })
  },
)

test('a file the device cannot show and that lacks her language is not given for it (#5014)', async () => {
  const it = await casa(useFixture(), [
    ['a', labelled({ refused: true, adds: 1000 })],
    ['1', unstated('eng', { bits: 10, adds: 500 })],
    ['2', unstated('eng', { adds: 900 })],
  ])
  const { answer } = await timed(
    it.ask({ step: undefined, capabilities: eightBits }),
  )
  expect(answer).toMatchObject({ status: 404, error: 'no_source' })
})

test.each([
  ['more than the search may try', '12345678'],
  ['fewer', '123'],
])(
  'after three labelled files fail, an answer passes over all the unstated files found refused meanwhile, %s, and the next language plays',
  async (_, letters) => {
    const it = await casa(useFixture(), [
      ['a', labelled({ refused: true, adds: 3900 })],
      ['b', labelled({ held: true, language: 'eng' })],
      ['c', labelled({ held: true, language: 'eng' })],
      ...Array.from(letters, (letter): [string, File] => [
        letter,
        unstated(undefined, { refused: true, adds: 800 }),
      ]),
      ['f', { name: 'Film English 1080p', held: true, language: 'eng' }],
    ])
    const { answer } = await timed(it.watch('bc'))
    expect(answer).toMatchObject({ status: 404, error: 'no_source' })
    // One for each labelled file, and one for all the others.
    expect(it.asked()).toBe(4)
    expect(it.adding.letters).toHaveLength(1 + Math.min(letters.length, 6))
    const failedFiles = 'abc'.split('').map(idOf)
    expect(
      await it.ask({ failedFiles, requestedAudio: undefined }),
    ).toMatchObject({ url: linkOf('f') })
  },
)

test('a labelled file that opens at once and has the language costs no request for the others', async () => {
  const it = await casa(useFixture(), [
    ['a', labelled({ held: true, language: 'por' })],
    ['1', unstated('por')],
    ['2', unstated('por', { held: true })],
  ])
  const { answer } = await timed(it.ask({ failedFiles: [] }))
  expect(answer).toMatchObject({ url: linkOf('a') })
  await pass(12_000)
  expect(it.rd.log).toEqual([
    'torrents',
    'torrents/info/KEPTa',
    'unrestrict/link',
  ])
  expect(it.rd.reads).toEqual(['a'])
})

test('a slow labelled file that has the language ends the search it began, and nothing of it stays', async () => {
  const it = await casa(useFixture(), [
    ['a', labelled({ adds: 2500, language: 'por' })],
    ['1', unstated('por', { adds: 5000 })],
    ['2', unstated('por', { adds: 7000 })],
  ])
  const { answer } = await timed(it.ask({ failedFiles: [] }))
  expect(answer).toMatchObject({ url: linkOf('a') })
  await pass(12_000)
  expect(it.has()).toEqual(['a'])
  expect(it.rd.reads).toEqual(['a'])
})

/** How many requests of each kind, whatever the entry they are about. */
function requestsByKind(log: readonly string[]) {
  const counts: Record<string, number> = {}
  for (const path of log) {
    const [kind, action] = path.split('/')
    const name = action ? `${kind}/${action}` : kind!
    counts[name] = (counts[name] ?? 0) + 1
  }
  return counts
}

test('a play looks at four files side by side and six in all, far from the 250 requests a minute', async () => {
  const letters = '12345678'.split('')
  const it = await casa(useFixture(), [
    ['a', labelled({ refused: true, adds: 1500 })],
    ['b', labelled({ refused: true, adds: 1500 })],
    ...letters.map((letter): [string, File] => [
      letter,
      unstated('eng', { adds: 700 }),
    ]),
  ])
  const { answer } = await timed(it.watch())
  expect(answer).toMatchObject({ status: 404, error: 'no_source' })
  await pass(12_000)
  // One of them is the labelled file.
  expect(it.adding.most).toBe(5)
  expect(it.adding.letters.filter((one) => one > '9')).toEqual(['a', 'b'])
  expect(it.adding.letters.filter((one) => one <= '9').sort()).toEqual(
    '123456'.split(''),
  )
  expect(it.has()).toEqual([])
  expect(it.rd.downloads.size).toBe(0)
  // For each of the six: add, three looks, the choice, the link, two removals.
  // Then the lists of the account, and the add of each labelled file. The whole list
  // is read again before each add that does not start with another (#4669): of the
  // two labelled files, the fifth and the sixth.
  const readAgain = 4
  expect(it.rd.log.length).toBeLessThanOrEqual(6 * 8 + 3 + 2 + readAgain)
  expect(requestsByKind(it.rd.log)).toEqual({
    // Two on master, and the only kind with more than there.
    torrents: 2 + readAgain,
    downloads: 1,
    'torrents/addMagnet': 8,
    'torrents/info': 18,
    'torrents/selectFiles': 6,
    'unrestrict/link': 6,
    'torrents/delete': 6,
    'downloads/delete': 6,
  })
})

test('with a second key, a file goes through the one that has it, and the six are for both', async () => {
  const it = await casa(
    useFixture(),
    [
      ['a', labelled({ refused: true, adds: 1500 })],
      ...'1234'
        .split('')
        .map((letter): [string, File] => [
          letter,
          unstated('eng', { cached: true }),
        ]),
      ...'5678'
        .split('')
        .map((letter): [string, File] => [
          letter,
          unstated('eng', { held: true }),
        ]),
    ],
    ['torbox', 'real-debrid'],
  )
  await timed(it.watch())
  await pass(12_000)
  expect(it.has()).toEqual('5678'.split(''))
  // Its own play had TorBox fetch the first, as before.
  expect([...it.box.torrents.values()]).toEqual(['a'])
  expect(it.rd.log.length + it.box.log.length).toBeLessThanOrEqual(6 * 8 + 10)
})

test('of two files proved, the better one plays, and one the service has to fetch is only heard of once nothing else is left', async () => {
  const it = await casa(useFixture(), [
    ['a', labelled({ refused: true, adds: 1500 })],
    ['1', unstated('por', { adds: 1500 })],
    ['2', unstated('por', { adds: 1100 })],
  ])
  const { answer } = await timed(it.watch())
  expect(answer).toMatchObject({ url: linkOf('1') })
  await pass(2000)
  expect(it.has()).toEqual(['1'])
  made++
  const unready = await casa(useFixture(), [
    ['c', labelled({ refused: true, adds: 3000 })],
    ['5', unstated('por', { neverReady: true })],
  ])
  await timed(unready.ask({ failedFiles: [] }))
  expect(unready.has()).toEqual([])
  const { answer: left } = await timed(
    unready.ask({ failedFiles: [idOf('c')] }),
  )
  expect(left.advance).toEqual(
    expect.objectContaining({ fileId: idOf('5'), reason: 'preparing' }),
  )
})

test('the nine seconds are those of the play, and an add that comes later is removed', async () => {
  const it = await casa(useFixture(), [
    ['a', labelled({ refused: true, adds: 3000 })],
    ['1', unstated('por', { adds: 11_000 })],
    ['2', unstated('por', { adds: 11_000 })],
  ])
  const { answer, took } = await timed(it.watch())
  expect(answer).toMatchObject({ status: 404 })
  expect(took).toBeGreaterThan(9000)
  expect(took).toBeLessThan(11_000)
  await pass(4000)
  expect(it.adding.letters).toHaveLength(3)
  expect(it.has()).toEqual([])
})

test('an entry or a download that the account had is never removed', async () => {
  const it = await casa(useFixture(), [
    ['a', labelled({ refused: true, adds: 1500 })],
    ['1', unstated('eng', { held: true })],
    ['2', unstated('eng')],
    ['3', unstated('eng')],
  ])
  it.rd.reuses = true
  it.rd.repeats = true
  it.rd.downloads.add('DOWNLOAD11')
  const hers = { hash: hashOf('2'), status: 'waiting_files_selection' }
  it.rd.torrents.set('HERS', { ...hers, selected: [] })
  await timed(it.watch())
  await pass(12_000)
  expect([...it.rd.torrents.keys()].sort()).toEqual(['HERS', 'KEPT1'])
  expect(it.rd.torrents.get('HERS')).toEqual({ ...hers, selected: [] })
  expect([...it.rd.downloads]).toEqual(['DOWNLOAD11'])
})

test('nothing is added when nobody can tell what the account had', async () => {
  const it = await casa(useFixture(), [
    ['a', labelled({ refused: true, adds: 1500 })],
    ['1', unstated('por')],
  ])
  it.rd.hooks.set('downloads', () => rejected(503, 25))
  await timed(it.ask({ failedFiles: [] }))
  await pass(3000)
  expect(it.adding.letters).toEqual(['a'])
})

test('a key asked for fewer requests is asked for no more by the search', async () => {
  const it = await casa(useFixture(), [
    ['a', labelled({ refused: true, adds: 1500 })],
    ...'123456'
      .split('')
      .map((letter): [string, File] => [letter, unstated('por')]),
  ])
  it.rd.hooks.set('downloads', () => rejected(429, 34))
  await timed(it.ask({ failedFiles: [] }))
  const asked = it.rd.log.length
  await pass(12_000)
  expect(it.rd.log.length).toBe(asked)
  expect(it.rd.waits).toEqual([])
  expect(it.adding.letters).toEqual(['a'])
})

type Casa = Awaited<ReturnType<typeof casa>>
test.each<[string, (it: Casa) => Promise<unknown>, string]>([
  ['has a picture', (it) => it.report(), ''],
  [
    // Which has a search of its own, that goes on with the four under way (#4669).
    'goes on to another play',
    (it) => timed(it.ask({ play: `play-other-${made}`, failedFiles: [] })),
    '56',
  ],
])('the search ends when the player %s', async (_, ends, more) => {
  const it = await casa(useFixture(), [
    ['a', labelled({ refused: true, adds: 1500 })],
    ...'123456'
      .split('')
      .map((letter): [string, File] => [
        letter,
        unstated('eng', { adds: 8000 }),
      ]),
  ])
  await timed(it.ask({ failedFiles: [] }))
  expect(it.adding.letters).toEqual(['a', '1', '2', '3', '4'])
  await ends(it)
  await pass(20_000)
  expect(it.adding.letters.slice(5).join('')).toBe(more)
  expect(it.has()).toEqual([])
})

/** What a player that converts links says: Real-Debrid's of a picture it does
 * not decode, and TorBox has none. */
const converting = {
  browser: true,
  capabilities: {
    nativeContainers: ['mkv'],
    extension: false,
    video: ['H.264'],
    audio: [],
    convertLinks: true,
    skipUnplayable: true,
  },
}

test('with "Só estes", a file found to lack her first language still plays in her second', async () => {
  const it = await casa(useFixture(), [
    ['a', labelled({ refused: true, adds: 1500 })],
    ['1', unstated('eng', { adds: 500 })],
  ])
  const hers = { requestedAudio: undefined, acceptedAudio: ['pt-BR', 'en'] }
  await timed(it.ask({ ...hers, failedFiles: [] }))
  const { answer } = await timed(it.ask({ ...hers, failedFiles: [idOf('a')] }))
  expect(answer).toMatchObject({ url: linkOf('1'), audio: ['en'] })
})

test('with "Só estes", the six files are for all her languages', async () => {
  const letters = '12345678'.split('')
  const it = await casa(useFixture(), [
    ['a', labelled({ refused: true, adds: 1500 })],
    ...letters.map((letter): [string, File] => [
      letter,
      unstated('fre', { adds: 700 }),
    ]),
  ])
  const hers = { requestedAudio: undefined, acceptedAudio: ['pt-BR', 'en'] }
  await timed(it.ask({ ...hers, failedFiles: [] }))
  const { answer, took } = await timed(
    it.ask({ ...hers, failedFiles: [idOf('a')] }),
  )
  expect(answer).toMatchObject({ status: 404 })
  expect(took).toBeLessThan(9000)
  expect(it.adding.letters.slice(1).sort()).toEqual('123456'.split(''))
})

// Each of these went round for ever, and the server with it.
test.each<[string, File, object, number]>([
  ['whose language nobody can tell', unstated(), {}, 0],
  ['that lacks her language', unstated('eng'), {}, 0],
  ['that took too long', unstated('por', { adds: 9500 }), {}, 9000],
])(
  'the last file left, one %s, plays when any language will do in the end',
  async (_, file, more, wait) => {
    const it = await casa(useFixture(), [
      ['a', labelled({ refused: true, adds: 1500 })],
      ['1', file],
    ])
    const any = { ...more, requestedAudio: undefined }
    await timed(it.ask({ ...any, failedFiles: [] }))
    await pass(wait)
    const { answer } = await timed(it.ask({ ...any, failedFiles: [idOf('a')] }))
    expect(answer).toMatchObject({ url: linkOf('1') })
  },
)

test('a file that only another key delivers plays through that one, with another file found meanwhile', async () => {
  const it = await casa(
    useFixture(),
    [
      ['a', labelled({ held: true, refused: true })],
      [
        '1',
        unstated('por', {
          cached: true,
          held: true,
          videoCodec: 'V_MPEGH/ISO/HEVC',
        }),
      ],
      [
        '2',
        unstated('eng', {
          cached: true,
          held: true,
          second: 'por',
          name: 'Filme 720p',
        }),
      ],
    ],
    ['torbox', 'real-debrid'],
  )
  it.rd.hooks.set('torrents/info/KEPTa', async () => {
    await takes(1500)
    return rejected(404, 7)
  })
  const { answer: first } = await timed(
    it.ask({ ...converting, failedFiles: [] }),
  )
  expect(first.advance).toMatchObject({ fileId: idOf('a') })
  const { answer } = await timed(
    it.ask({ ...converting, failedFiles: [idOf('a')] }),
  )
  expect(answer).toMatchObject({ url: linkOf('1'), audio: ['pt'] })
})

/** A film plays, and the same player goes on to look for something else. */
async function playing(fixture: Fixture, files: [string, File][]) {
  const it = await casa(fixture, [
    ['a', labelled({ held: true, language: 'por' })],
    ...files,
  ])
  const { answer } = await timed(it.ask({ failedFiles: [] }))
  expect(answer).toMatchObject({ url: linkOf('a') })
  await it.report()
  return it
}

test.each([
  ['in another quality', { pickedQuality: true }],
  ['for another film', { film: 'tt9000103' }],
])(
  'the place of the film on screen does not end the search the player began %s',
  async (_, other) => {
    const it = await playing(useFixture(), [
      ['b', labelled({ refused: true, adds: 1500 })],
      ['1', unstated('por', { adds: 4000 })],
    ])
    const next = { ...other, blocked: [idOf('a')] }
    await timed(it.ask({ ...next, failedFiles: [] }))
    expect(it.adding.letters).toEqual(['b', '1'])
    await it.report()
    const { answer } = await timed(
      it.ask({ ...next, failedFiles: [idOf('b')] }),
    )
    expect(answer).toMatchObject({ url: linkOf('1') })
    expect(it.adding.letters).toEqual(['b', '1'])
    await pass(2000)
    expect(it.has()).toEqual(['1', 'a'])
  },
)

test('once what it looked for plays, its place ends the search', async () => {
  const it = await playing(useFixture(), [
    ['b', labelled({ held: true, language: 'eng' })],
    ...'123456'
      .split('')
      .map((letter): [string, File] => [
        letter,
        unstated('eng', { adds: 3000 }),
      ]),
  ])
  const next = { pickedQuality: true, blocked: [idOf('a')] }
  const { answer } = await timed(it.ask({ ...next, failedFiles: [] }))
  expect(answer).toMatchObject({ url: linkOf('b') })
  await pass(200)
  expect(it.adding.letters).toEqual('1234'.split(''))
  await it.report()
  await pass(12_000)
  expect(it.adding.letters).toEqual('1234'.split(''))
  expect(it.has()).toEqual(['a', 'b'])
})

test('another quality picked during a search ends that one', async () => {
  const it = await casa(useFixture(), [
    ['a', labelled({ refused: true, adds: 1500 })],
    ...'12345678'
      .split('')
      .map((letter): [string, File] => [
        letter,
        unstated('eng', { adds: 8000 }),
      ]),
  ])
  await timed(it.ask({ failedFiles: [] }))
  expect(it.adding.letters).toEqual('a1234'.split(''))
  await timed(it.ask({ pickedQuality: true, failedFiles: [idOf('a')] }))
  await pass(12_000)
  // The new one looks at the same six, and goes on with the four on their way: no
  // torrent is added twice (#4669).
  expect(it.adding.letters.slice(1)).toEqual('123456'.split(''))
  expect(it.has()).toEqual([])
})

test.each([
  ['when nobody can tell whether it was there', ''],
  ['when the search ends meanwhile', 'ends'],
])(
  'an entry another app made since the account was read stays, %s',
  async (_, ends) => {
    const it = await casa(useFixture(), [
      ['a', labelled({ refused: true, adds: 1500 })],
      ['1', unstated('eng', { adds: 6000 })],
    ])
    it.rd.reuses = true
    const release = it.rd.hold('torrents/info/HERS')
    if (!ends) it.rd.hooks.set('torrents/info/HERS', () => rejected(503, 25))
    await timed(it.ask({ failedFiles: [] }))
    expect(it.adding.letters).toEqual(['a', '1'])
    it.rd.torrents.set('HERS', {
      hash: hashOf('1'),
      status: 'downloaded',
      selected: [1],
    })
    await pass(6000)
    expect(it.rd.log).toContain('torrents/info/HERS')
    if (ends) await it.report()
    release()
    await pass(12_000)
    expect(it.has()).toEqual(['1'])
  },
)

test('a file found through a key the Casa took out since does not stay in its account', async () => {
  const it = await casa(
    useFixture(),
    [
      ['a', labelled({ refused: true, adds: 1500 })],
      ['1', unstated('por')],
    ],
    ['torbox', 'real-debrid'],
  )
  // TorBox does not have it, and is out of the search.
  it.box.hooks.set('torrents/mylist', () => new Response(null, { status: 503 }))
  await timed(it.ask({ failedFiles: [] }))
  await pass(2000)
  expect(it.has()).toEqual(['1'])
  await it.engine.run(
    removeHouseholdDebrid({ household: tvCasa, service: 'real-debrid' }),
    { owner: 'bruno' },
  )
  await timed(it.ask({ failedFiles: [idOf('a')] }))
  await pass(2000)
  expect(it.has()).toEqual([])
})

// A wait of 1, 2 or 4 s passes at once here (`realDebrid`): no `adds` below is one.

/** The links that Real-Debrid was asked to open. */
const opensOf = ({ rd }: Casa) =>
  rd.log.filter((path) => path === 'unrestrict/link').length

/** It opens, and its start does not come. */
const late = (more: File = {}): File =>
  unstated('por', { reads: 60_000, ...more })

test('a file whose tracks come late plays before a lower one that proves the language, from the search that has it open: one add and one link (#6081)', async () => {
  const it = await casa(useFixture(), [
    ['1', late()],
    ['2', unstated('por', { name: 'Filme 480p', quality: '480p' })],
  ])
  const { answer } = await timed(it.ask({ failedFiles: [] }))
  expect(answer).toMatchObject({ url: linkOf('1') })
  // As many as before: the search looked at both, and nothing is opened twice.
  expect(it.adding.letters).toEqual(['1', '2'])
  expect(opensOf(it)).toBe(2)
  await it.report()
  await pass(1000)
  expect(it.has()).toEqual(['1'])
  expect(it.rd.downloads.size).toBe(1)
})

test.each<[string, File, object]>([
  ['was read and names no language', unstated(), {}],
  ['nobody can read', unstated('por', { mp4: true }), {}],
  ['was late, with "Só estes"', late(), { acceptedAudio: ['pt-BR'] }],
  ['was late, for a voice she picked', late(), { audio: 'de' }],
])(
  'a file that %s stays behind a lower one that names the language (#6081)',
  async (_, better, body) => {
    const it = await casa(useFixture(), [
      ['1', better],
      ['b', lower({ language: 'por' })],
    ])
    const only = 'acceptedAudio' in body && { requestedAudio: undefined }
    const { answer } = await timed(
      it.ask({ failedFiles: [], ...body, ...only }),
    )
    expect(answer).toMatchObject({ url: linkOf('b') })
    await it.report()
    await pass(1000)
    expect(it.has()).toEqual(['b'])
  },
)

test('one of the same picture that names the language plays before the late one, which has its turn before a lower one in the next request, and is not added again (#6081)', async () => {
  const it = await casa(useFixture(), [
    ['a', labelled({ adds: 3000 })],
    ['1', late()],
    ['b', lower()],
  ])
  const first = await timed(it.ask({ failedFiles: [] }))
  expect(first.answer).toMatchObject({ url: linkOf('a') })
  await pass(3000)
  const next = await timed(it.ask({ failedFiles: [idOf('a')] }))
  expect(next.answer).toMatchObject({ url: linkOf('1') })
  expect(next.took).toBeLessThan(100)
  expect(it.adding.letters).toEqual(['a', '1'])
  // Once it fails too, the lower one.
  const last = await timed(it.ask({ failedFiles: [idOf('a'), idOf('1')] }))
  expect(last.answer).toMatchObject({ url: linkOf('b') })
})

test('the late file that the play does not need leaves the account (#6081)', async () => {
  const it = await casa(useFixture(), [
    ['a', labelled({ refused: true, adds: 1500 })],
    ['1', late()],
    ['2', late()],
    ['b', labelled({ language: 'por', adds: 6000 })],
  ])
  const { answer } = await timed(it.watch())
  expect(answer).toMatchObject({ url: linkOf('b') })
  await it.report()
  await pass(1000)
  expect(it.has()).toEqual(['b'])
  expect(it.rd.downloads.size).toBe(1)
})

test('a request that is cancelled does not stop the search that another of its play waits for (#6081)', async () => {
  const it = await casa(useFixture(), [
    ['1', unstated('por', { adds: 3000 })],
    ['b', lower()],
  ])
  const gone = new AbortController()
  const first = it.ask({ failedFiles: [] }, gone.signal).catch(() => undefined)
  await settled()
  await pass(1000)
  const second = it.ask({ failedFiles: [] })
  await settled()
  await pass(500)
  gone.abort()
  const { answer } = await timed(second)
  await first
  expect(answer).toMatchObject({ url: linkOf('1'), audio: ['pt'] })
  expect(it.adding.letters).toEqual(['1'])
  expect(opensOf(it)).toBe(1)
  await it.report()
  await pass(1000)
  expect(it.has()).toEqual(['1'])
})

test('the search ends once the last request that waits for it is cancelled (#6081)', async () => {
  const it = await casa(useFixture(), [
    ['1', unstated('por', { adds: 3000 })],
    ['b', lower()],
  ])
  const gone = [new AbortController(), new AbortController()]
  const asks = gone.map(({ signal }) =>
    it.ask({ failedFiles: [] }, signal).catch(() => undefined),
  )
  await settled()
  await pass(1000)
  for (const one of gone) one.abort()
  await pass(8000)
  await Promise.all(asks)
  expect(it.has()).toEqual([])
  expect(it.rd.downloads.size).toBe(0)
})

test.each<[string, File, string, number]>([
  ['whose tracks never come', late(), '1', 2700],
  ['whose tracks come in time', unstated('por', { reads: 1500 }), '1', 1700],
  ['that did not even open', unstated('por', { adds: 6000 }), '2', 900],
])(
  'once a lower file proves the language, a better one %s has the time of its tracks if it is open (#6081)',
  async (_, better, plays, limit) => {
    const it = await casa(useFixture(), [
      ['1', better],
      ['2', unstated('por', { name: 'Filme 480p', quality: '480p' })],
    ])
    const { answer, took } = await timed(it.ask({ failedFiles: [] }))
    expect(answer).toMatchObject({ url: linkOf(plays) })
    expect(took).toBeLessThan(limit)
  },
)

test('of several late files each stays open for its turn, and none is added twice (#6081)', async () => {
  const it = await casa(useFixture(), [
    ['1', late({ name: 'Filme 2160p', quality: '2160p' })],
    ['2', late()],
    ['b', lower()],
  ])
  const failedFiles: string[] = []
  for (const letter of '12b') {
    const { answer } = await timed(it.ask({ failedFiles }))
    expect(answer).toMatchObject({ url: linkOf(letter) })
    failedFiles.push(idOf(letter))
  }
  expect(it.adding.letters).toEqual(['1', '2', 'b'])
})

test.each<[string, File]>([
  ['found', unstated('por', { adds: 2100 })],
  ['late', late()],
])(
  'two requests of one play get the one file the search has %s, and add nothing twice (#6081)',
  async (_, file) => {
    const it = await casa(useFixture(), [
      ['1', file],
      ['2', unstated('eng', { adds: 4100 })],
      ['b', lower()],
    ])
    const asks = [it.ask({ failedFiles: [] }), it.ask({ failedFiles: [] })]
    const { answer } = await timed(Promise.all(asks))
    for (const one of answer) expect(one).toMatchObject({ url: linkOf('1') })
    expect(it.adding.letters).toEqual(['1', '2'])
    await it.report()
    await pass(5000)
    expect(it.has()).toEqual(['1'])
  },
)

test('a request that got its file does not stop the search that another of its play waits for (#6081)', async () => {
  const it = await casa(useFixture(), [
    ['a', labelled({ language: 'por', adds: 1100 })],
    ['1', unstated('por', { adds: 3000 })],
    ['b', lower()],
  ])
  const asks = [
    it.ask({ failedFiles: [] }),
    it.ask({ failedFiles: [idOf('a')] }),
  ]
  const { answer } = await timed(Promise.all(asks))
  expect(answer[0]).toMatchObject({ url: linkOf('a') })
  expect(answer[1]).toMatchObject({ url: linkOf('1') })
  expect(it.adding.letters.toSorted()).toEqual(['1', 'a'])
  expect(logged).toContain('Finder resolver search beside proven')
})

/** A file with the language that opens while another one is late. */
const breaks: [string, File][] = [
  ['a', labelled({ language: 'por', adds: 4500 })],
  ['1', late()],
  ['b', lower()],
]

test('a late file is ready for when the one with the language breaks (#6081)', async () => {
  const it = await casa(useFixture(), breaks)
  await timed(it.ask({ failedFiles: [] }))
  await pass(1000)
  const { answer } = await timed(it.ask({ failedFiles: [idOf('a')] }))
  expect(answer).toMatchObject({ url: linkOf('1') })
  expect(it.adding.letters).toEqual(['a', '1'])
})

test('a late file that nobody asks for again leaves the account after a minute (#6081)', async () => {
  const idle = await casa(useFixture(), breaks)
  await timed(idle.ask({ failedFiles: [] }))
  await pass(1000)
  expect(idle.has()).toEqual(['1', 'a'])
  await pass(60_000)
  expect(idle.has()).toEqual(['a'])
})

test('the turn of a late file waits for no lower one, and starts no look at any (#6081)', async () => {
  const it = await casa(useFixture(), [
    ['a', labelled({ adds: 3400 })],
    ...'1234'.split('').map((letter): [string, File] => [letter, late()]),
    ...'56'
      .split('')
      .map((letter): [string, File] => [
        letter,
        unstated('eng', { name: 'Filme 480p', quality: '480p', adds: 3000 }),
      ]),
  ])
  await timed(it.ask({ failedFiles: [] }))
  const added = it.adding.letters.length
  const { answer, took } = await timed(it.ask({ failedFiles: [idOf('a')] }))
  expect(answer).toMatchObject({ url: linkOf('1') })
  expect(took).toBeLessThan(100)
  expect(it.adding.letters).toHaveLength(added)
})

test('a late file that the account has not goes before no file that is ready and ranks before it (#6081)', async () => {
  const it = await casa(useFixture(), [
    ['1', late({ held: true })],
    ['2', late({ name: 'Filme 2160p', quality: '2160p' })],
    ['3', unstated('por', { name: 'Filme 480p', quality: '480p', held: true })],
  ])
  const { answer } = await timed(it.ask({ failedFiles: [] }))
  expect(answer).toMatchObject({ url: linkOf('1') })
})

test('for a voice she picked, a late file keeps none waiting that has it (#6081)', async () => {
  const it = await casa(useFixture(), [
    ['1', late()],
    ['2', unstated('por', { name: 'Filme 480p', quality: '480p' })],
  ])
  const { answer, took } = await timed(it.ask({ audio: 'de', failedFiles: [] }))
  expect(answer).toMatchObject({ url: linkOf('2') })
  expect(took).toBeLessThan(900)
})

const proved480 = unstated('por', { name: 'Filme 480p', quality: '480p' })
/** The better of two that prove the language is the last to. */
const better: [string, File][] = [
  ['4', unstated('eng', { quality: '2160p', name: 'Filme 2160p' })],
  ['1', unstated('por', { reads: 1500 })],
  ['2', proved480],
]

test('of two files proved, the better one plays though the other proved it first, and none is added twice (#6081)', async () => {
  const it = await casa(useFixture(), better)
  const { answer } = await timed(it.ask({ failedFiles: [] }))
  expect(answer).toMatchObject({ url: linkOf('1') })
  expect(it.adding.letters).toEqual(['4', '1', '2'])
})

test('the file that one request took plays for the other too, with nothing looked at again (#6081)', async () => {
  const it = await casa(useFixture(), [
    ['4', unstated('eng', { quality: '2160p', name: '2160p', adds: 6000 })],
    ['1', unstated('por', { adds: 2100 })],
  ])
  const asks = [it.ask({ failedFiles: [] }), it.ask({ failedFiles: [] })]
  const { answer } = await timed(Promise.all(asks))
  for (const one of answer) expect(one).toMatchObject({ url: linkOf('1') })
  expect(it.adding.letters).toEqual(['4', '1'])
  expect(opensOf(it)).toBe(1)
})

test('a late file that is open no more still has its turn before a lower one that the search has open (#6081)', async () => {
  const it = await casa(useFixture(), [
    ['a', labelled({ adds: 5000 })],
    ['1', late()],
    ['2', { ...proved480, adds: 6000 }],
  ])
  await timed(it.ask({ failedFiles: [] }))
  await pass(59_200)
  expect(it.has()).toEqual(['2', 'a'])
  const { answer } = await timed(it.ask({ failedFiles: [idOf('a')] }))
  expect(answer).toMatchObject({ url: linkOf('1') })
})

test('a late file that was opened beside a slow one has its turn once, with the other request of the play cancelled (#6081)', async () => {
  const it = await casa(useFixture(), [
    [
      '1',
      {
        ...late({ adds: 6000 }),
        name: 'Filme Dublado 2160p',
        quality: '2160p',
      },
    ],
    [
      '2',
      late({
        name: 'Filme 2160p',
        quality: '2160p',
        refused: true,
        held: true,
      }),
    ],
    ['3', labelled({ language: 'por', adds: 3500 })],
  ])
  const gone = new AbortController()
  const first = it.ask({ failedFiles: [] }, gone.signal).catch(() => undefined)
  await settled()
  await pass(300)
  const second = it.watch()
  await settled()
  await pass(2600)
  gone.abort()
  expect((await timed(second)).answer).toMatchObject({ status: 200 })
  await first
  expect(logged.filter((line) => line.includes('goes round'))).toEqual([])
})

test('a request that is over keeps no search from ending with the next one, which is cancelled (#6081)', async () => {
  const it = await casa(useFixture(), [
    ['a', labelled({ refused: true, adds: 1500 })],
    ['1', unstated('por', { adds: 5000 })],
  ])
  const first = await timed(it.ask({ failedFiles: [] }))
  expect(first.answer).toMatchObject({ advance: { fileId: idOf('a') } })
  const gone = new AbortController()
  const next = it
    .ask({ failedFiles: [idOf('a')] }, gone.signal)
    .catch(() => undefined)
  await settled()
  await pass(500)
  gone.abort()
  await pass(9000)
  await next
  expect(it.has()).toEqual([])
})

test('a client that names no play keeps the late file it opened, and opens nothing lower (#6081)', async () => {
  const it = await casa(useFixture(), [
    ['1', late()],
    ['2', unstated('por', { name: 'Filme 480p', quality: '480p' })],
    ['b', lower({ held: true })],
  ])
  const { answer } = await timed(it.ask({ play: undefined, failedFiles: [] }))
  expect(answer).toMatchObject({ url: linkOf('1') })
  expect(it.adding.letters).toEqual(['1'])
  // The same once another file failed, with one that the account has.
  made++
  const again = await casa(useFixture(), [
    ['1', late()],
    ['b', lower({ held: true })],
  ])
  const failedFiles = ['f'.repeat(64)]
  const next = await timed(again.ask({ play: undefined, failedFiles }))
  expect(next.answer).toMatchObject({ url: linkOf('1') })
  expect(again.adding.letters).toEqual(['1'])
  expect(opensOf(again)).toBe(1)
})

test.each([
  ['the play', {}],
  ['a client that names no play', { play: undefined }],
])(
  'past the nine seconds of %s, a better file that opened is only late: it plays before a lower one (#6081)',
  async (_, body) => {
    const it = await casa(useFixture(), [
      ['1', late({ adds: 7000 })],
      ['b', lower()],
    ])
    const { answer, took } = await timed(it.ask({ ...body, failedFiles: [] }))
    expect(answer).toMatchObject({ url: linkOf('1') })
    expect(took).toBeLessThan(9500)
    expect(it.adding.letters).toEqual(['1'])
  },
)

test.each([
  ['is added late', unstated('por', { adds: 6000 }), 1],
  ['shows its tracks late', late(), 2],
])(
  'two requests at once add a proved file once while the better one %s (#6135)',
  async (_, better, links) => {
    const it = await casa(useFixture(), [
      ['4', better],
      ['1', unstated('por')],
    ])
    const asks = [it.ask({ failedFiles: [] }), it.ask({ failedFiles: [] })]
    const { answer } = await timed(Promise.all(asks))
    for (const one of answer) expect(one).toMatchObject({ url: linkOf('1') })
    await it.report()
    await pass(9000)
    expect(it.adding.letters).toEqual(['4', '1'])
    expect(opensOf(it)).toBe(links)
    expect(it.has()).toEqual(['1'])
  },
)

test('two requests of one play open no file twice while one is read (#6135)', async () => {
  const it = await casa(useFixture(), [
    ['1', late()],
    ['2', unstated('por', { held: true, reads: 1500 })],
  ])
  const first = it.ask({ failedFiles: [] })
  await settled()
  await pass(300)
  await timed(Promise.all([first, it.ask({ failedFiles: [] })]))
  expect(opensOf(it)).toBe(2)
})

test('while the first file downloads, one that gives way to the file the search found is the last to open (#6135)', async () => {
  const it = await casa(useFixture(), [
    ['a', labelled({ neverReady: true })],
    ['b', labelled({ adds: 1100 })],
    ['c', labelled()],
    ['1', unstated('por', { adds: 500 })],
  ])
  const { answer } = await timed(it.watch())
  expect(answer).toMatchObject({ url: linkOf('1') })
  await it.report()
  await pass(9000)
  expect(it.adding.letters).toEqual(['a', 'b', '1'])
  expect(opensOf(it)).toBe(2)
})

test('what the account already had stays when it is the file the search found, though it is left later (#6135)', async () => {
  const it = await casa(useFixture(), [
    ['a', labelled({ neverReady: true })],
    ['b', labelled({ adds: 1100 })],
    ['1', unstated('por', { adds: 500, held: true })],
  ])
  const { answer } = await timed(it.watch())
  expect(answer).toMatchObject({ url: linkOf('1') })
  await timed(it.ask({ failedFiles: [idOf('1')] }))
  await pass(70_000)
  expect(it.has()).toContain('1')
})

test('a file that failed before the one that gave way to the search is not tried again, and counts as passed over (#6135)', async () => {
  const it = await casa(useFixture(), [
    ['d', labelled({ refused: true })],
    ['a', labelled({ neverReady: true })],
    ['b', labelled({ adds: 1100 })],
    ['1', unstated('por', { adds: 500 })],
  ])
  const { answer } = await timed(it.ask({ step: undefined, failedFiles: [] }))
  expect(answer).toMatchObject({ url: linkOf('1'), skipped: 1 })
  expect(it.adding.letters.filter((letter) => letter === 'd')).toEqual(['d'])
  expect(it.adding.letters).toContain('b')
})
