import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { closeCheckEntries } from '../../server/check-entries'
import { closeFileTracks } from '../../server/file-tracks'
import { forgetKeyFailures } from '../../server/key-rests'
import { playbackFile } from '../../server/playback-file'
import { forgetLooks } from '../../server/look-ahead'
import { pairedDevice, saveDebrid, tvCasa, tvOrigin } from '../../test/finder'
import { hashOf, realDebrid, type Listed } from '../../test/real-debrid'
import { fakeTorBox, type TorBoxFile } from '../../test/torbox'
import { tvPairing, tvRequest } from './households'

// Looks at the same torrents that meet (#4669): a search beside a play (#5012) and
// the one that takes its place, or the look of a title's page (#5015) and the play
// that a tap begins. Time only passes here when all wait for it.

type Service = 'real-debrid' | 'torbox'
/** `held`: Real-Debrid has it; `adds`: how long the answer to its add takes. */
type File = Listed & TorBoxFile & { held?: boolean; adds?: number }
type Answer = {
  status: number
  url?: string
  audio?: string[]
  fileId?: string
  advance?: { fileId: string; reason: string }
  error?: string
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

let made = 0
let logged: string[]
beforeEach(() => {
  made++
  taking = 0
  logged = []
  forgetKeyFailures()
  forgetLooks()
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
  let revisions = [0]
  const ask = async (body: object): Promise<Answer> => {
    const reply = await api('resolver', deviceToken, {
      ...film,
      play,
      step: true,
      waits: true,
      requestedAudio: 'pt-BR',
      ...body,
    })
    return { status: reply.status, ...((await reply.json()) as object) }
  }
  /** Goes on from each file that does not open, as the app does. */
  async function watch(body: object, failedFiles: string[] = []) {
    for (;;) {
      const answer = await ask({ ...body, failedFiles })
      failedFiles.push(...Object.keys(answer.failures ?? {}))
      if (!answer.advance) return answer
      failedFiles.push(answer.advance.fileId)
    }
  }
  /** The look of the title's page; `page` closes it. */
  const look = async (page: AbortController) => {
    const reply = await tvRequest(
      new Request(`${tvOrigin}/api/tv/conferir`, {
        method: 'POST',
        headers: { authorization: `Bearer ${deviceToken}` },
        body: JSON.stringify({ ...film, requestedAudio: 'pt-BR' }),
        signal: page.signal,
      }),
      'conferir',
      engine,
      tvPairing(),
      tvOrigin,
      null,
    )
    return (await reply.json()) as { fileId?: string }
  }
  return {
    rd,
    box,
    adding,
    ask,
    watch,
    look,
    /** The key of the Casa becomes one of another account. */
    otherAccount: () =>
      saveDebrid(engine, 'real-debrid', `fake-other-beside-${made}`),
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

/** The labelled file, which the service refuses, and six that name no language; `hers`
 * is the one in Portuguese. */
const six = (hers: string, adds: number): [string, File][] => [
  ['a', labelled({ refused: true, adds: 1500 })],
  ...'123456'
    .split('')
    .map((letter): [string, File] => [
      letter,
      unstated(letter === hers ? 'por' : 'eng', { adds }),
    ]),
]

type Way = {
  name: string
  extra: () => object
  failed: () => string[]
}
const WAYS: Way[] = [
  {
    name: 'another play',
    extra: () => ({ play: `play-other-${made}` }),
    failed: () => [],
  },
  {
    name: 'another quality',
    extra: () => ({ pickedQuality: true }),
    failed: () => [idOf('a')],
  },
]
/** The longest that master took to the film, measured the same way on a61f3d012. */
type Row = { adds: number; hers: string; master: number }
/** The first search was over before the second came, and what it added was gone. */
const APART: Row[] = [
  { adds: 300, hers: '3', master: 301 },
  { adds: 300, hers: '5', master: 301 },
  { adds: 600, hers: '3', master: 601 },
]
/** The second came while the adds of the first were under way. */
const MEET: Row[] = [
  { adds: 600, hers: '5', master: 601 },
  { adds: 3000, hers: '3', master: 3001 },
  { adds: 3000, hers: '5', master: 6002 },
  { adds: 8000, hers: '3', master: 8001 },
]
const inEach = (rows: Row[]) =>
  rows.flatMap((row) => WAYS.map((way) => ({ ...row, ...way })))
const once = (letters: string[]) => new Set(letters).size === letters.length

async function twoPlays(
  fixture: Fixture,
  { adds, hers, extra, failed }: Way & Omit<Row, 'master'>,
) {
  const it = await casa(fixture, six(hers, adds))
  await timed(it.ask({ failedFiles: [] }))
  const { answer, took } = await timed(it.watch(extra(), failed()))
  await pass(12_000)
  return { it, answer, took }
}

test.each(inEach([...APART, ...MEET]))(
  'the film comes no later than on master, and is all that stays, for $name: adds of $adds ms, her file is $hers',
  async (row) => {
    const { it, answer, took } = await twoPlays(useFixture(), row)
    expect(answer).toMatchObject({ url: linkOf(row.hers) })
    expect(took).toBeLessThanOrEqual(row.master)
    expect(it.has()).toEqual([row.hers])
    expect(it.rd.downloads.size).toBe(1)
  },
)

test.each(inEach(MEET))(
  'what one search was adding goes on in the next, and is added once, for $name: adds of $adds ms, her file is $hers',
  async (row) => {
    const { it } = await twoPlays(useFixture(), row)
    expect(once(it.adding.letters)).toBe(true)
  },
)

test.each(WAYS)(
  'with adds of 8 s all six are looked at, each added once, and nothing stays without a film: $name',
  async (way) => {
    const { it, answer } = await twoPlays(useFixture(), {
      ...way,
      adds: 8000,
      hers: '5',
    })
    expect(answer).toMatchObject({ status: 404 })
    expect([...it.adding.letters].sort()).toEqual('123456a'.split(''))
    expect(it.has()).toEqual([])
    expect(it.rd.downloads.size).toBe(0)
  },
)

type Tap = { adds: number; hers: string; tap: number; limit: number }
/** What the look of the title's page added goes on in the play of a tap on Assistir,
 * `tap` ms after the page opened. */
const TAPS: Tap[] = [
  { adds: 3000, hers: '3', tap: 2000, limit: 3001 },
  { adds: 3000, hers: '5', tap: 2000, limit: 6002 },
  { adds: 8000, hers: '3', tap: 2000, limit: 8001 },
  { adds: 3000, hers: '3', tap: 500, limit: 3801 },
  { adds: 3000, hers: '5', tap: 500, limit: 6802 },
  { adds: 8000, hers: '3', tap: 500, limit: 8801 },
  // Master finds no film here: the three on their way fail there.
  { adds: 600, hers: '3', tap: 500, limit: 1500 },
  // The one exception, accepted for #4669: 1500 on master, where
  // those three fail at once and leave their places among the four to this one.
  { adds: 600, hers: '5', tap: 500, limit: 1650 },
]
test.each(TAPS)(
  "a tap goes on with what the look of the title's page was adding, no later than on master: adds of $adds ms, her file is $hers, tapped after $tap ms",
  async ({ adds, hers, tap, limit }) => {
    const it = await casa(useFixture(), six(hers, adds))
    const page = new AbortController()
    const looking = it.look(page).catch(() => undefined)
    await settled()
    await pass(tap)
    page.abort()
    const { answer, took } = await timed(it.watch({}))
    expect(answer).toMatchObject({ url: linkOf(hers) })
    expect(took).toBeLessThanOrEqual(limit)
    await pass(30_000)
    await looking
    // The labelled file, which is refused, may be asked for by both.
    const unstatedOnes = it.adding.letters.filter((letter) => letter !== 'a')
    expect(once(unstatedOnes)).toBe(true)
    expect(it.has()).toEqual([hers])
  },
)

const deletions = ({ rd }: { rd: { log: string[] } }) =>
  rd.log.filter((path) => path.startsWith('torrents/delete/')).sort()

test('the last look that leaves removes what was added, once, and nothing stays', async () => {
  const it = await casa(useFixture(), six('none', 3000))
  await timed(it.ask({ failedFiles: [] }))
  const second = it.ask({ play: `play-other-${made}`, failedFiles: [] })
  await settled()
  await pass(3500)
  // The second went on with them, and its player leaves without a film.
  await it.report()
  await timed(second)
  await pass(12_000)
  expect(it.has()).toEqual([])
  expect(it.rd.downloads.size).toBe(0)
  const removed = deletions(it)
  expect(once(removed)).toBe(true)
  expect(removed).toHaveLength(it.adding.letters.length - 1)
})

test('a play that gives up is no failure for the one that goes on with its adds, nor later', async () => {
  const it = await casa(useFixture(), six('3', 3000))
  await timed(it.ask({ failedFiles: [] }))
  const next = { play: `play-other-${made}` }
  const { answer } = await timed(it.watch(next))
  expect(answer).toMatchObject({ url: linkOf('3') })
  expect(answer.failures ?? {}).toEqual({})
  await pass(12_000)
  // Neither the file nor the key is left behind for a third play.
  const { answer: later } = await timed(
    it.watch({ play: `play-third-${made}` }),
  )
  expect(later).toMatchObject({ url: linkOf('3') })
  expect(later.failures ?? {}).toEqual({})
})

test('an entry the Casa has is only read by both looks, and stays', async () => {
  const it = await casa(useFixture(), six('none', 3000))
  const hers = {
    hash: hashOf('2'),
    status: 'waiting_files_selection',
    selected: [],
  }
  it.rd.torrents.set('HERS', { ...hers })
  await timed(it.ask({ failedFiles: [] }))
  await timed(it.ask({ play: `play-other-${made}`, failedFiles: [] }))
  await it.report()
  await pass(20_000)
  expect(it.adding.letters).not.toContain('2')
  expect(Object.fromEntries(it.rd.torrents)).toEqual({ HERS: hers })
})

test('two accounts share no add of a torrent', async () => {
  const it = await casa(useFixture(), six('3', 3000))
  await timed(it.ask({ failedFiles: [] }))
  expect(it.adding.letters).toEqual('a1234'.split(''))
  await it.otherAccount()
  const { answer } = await timed(it.watch({ play: `play-other-${made}` }))
  expect(answer).toMatchObject({ url: linkOf('3') })
  expect(it.adding.letters.slice(5, 10)).toEqual('a1234'.split(''))
})

const listsRead = ({ rd }: { rd: { log: string[] } }) =>
  rd.log.filter((path) => path === 'torrents').length

test('a list that says nothing takes its 7.5 s once from the search and its play together, refuses nothing, and the next play has the file', async () => {
  const it = await casa(useFixture(), [
    ['a', labelled({ held: true, language: 'eng' })],
    ['1', unstated('por')],
    ['2', unstated('por')],
  ])
  // The play has what the account holds; the list before an add never comes.
  const lists: (() => void)[] = []
  let read = 0
  it.rd.hooks.set('torrents', async () => {
    if (++read > 1) await new Promise<void>((go) => lists.push(go))
    return undefined
  })
  const { took } = await timed(it.watch({}, [idOf('a')]))
  expect(took).toBeLessThanOrEqual(7600)
  expect(it.adding.letters).toEqual([])
  expect(listsRead(it)).toBeLessThanOrEqual(2)
  it.rd.hooks.clear()
  for (const go of lists) go()
  await pass(12_000)
  const { answer } = await timed(
    it.watch({ play: `play-other-${made}` }, [idOf('a')]),
  )
  expect(answer).toMatchObject({ url: linkOf('1') })
})

test('a file that only lost its connection in the search is no failure: the play looks at it itself', async () => {
  const it = await casa(useFixture(), [
    ['a', labelled({ refused: true, adds: 1500 })],
    ['1', unstated('por')],
  ])
  it.rd.hooks.set('unrestrict/link', () => {
    it.rd.hooks.delete('unrestrict/link')
    throw new TypeError('fetch failed')
  })
  const { answer } = await timed(it.watch({}))
  expect(answer).toMatchObject({ url: linkOf('1') })
})

test('a picked quality has one search beside it, over all its requests, and all the files that may have her language', async () => {
  const letters = '12345678'.split('')
  const it = await casa(useFixture(), [
    ['a', labelled({ refused: true, adds: 1500 })],
    ['b', labelled({ refused: true, adds: 1500 })],
    ...letters.map((letter): [string, File] => [
      letter,
      unstated(letter === '8' ? 'por' : 'eng', { adds: 300 }),
    ]),
  ])
  const { answer } = await timed(
    it.watch({ exactQuality: 1080, anyAudio: true, pickedQuality: true }),
  )
  expect(answer).toMatchObject({ url: linkOf('8') })
  expect(once(it.adding.letters)).toBe(true)
  await pass(12_000)
  // The search took out its six; the play itself opened the seventh, as any play does.
  expect(it.has()).toEqual(['7', '8'])
})

/** Looks again every 10 s, as a player that waits; how long until the film. */
async function waits(it: Awaited<ReturnType<typeof casa>>, body: object = {}) {
  const began = Date.now()
  let answer = await it.ask({ ...body, failedFiles: [] })
  const said = new Set<string>()
  while (!answer.url && Date.now() - began < 5 * 60_000) {
    said.add(answer.advance?.reason ?? answer.error ?? '')
    await takes(10_000)
    answer = await it.ask({ ...body, failedFiles: [], waiting: true })
  }
  return { answer, took: Date.now() - began, said: [...said] }
}

test('a file that names no language and has to be downloaded plays once it is ready, though the search saw it before that', async () => {
  const files: [string, File][] = [
    ['1', unstated('por', { neverReady: true })],
    ['2', unstated('por', { neverReady: true })],
  ]
  const it = await casa(useFixture(), files)
  // Both are there after a minute.
  setTimeout(() => {
    for (const [, file] of files) file.neverReady = false
    for (const torrent of it.rd.torrents.values()) torrent.status = 'downloaded'
  }, 60_000)
  const { answer: end } = await timed(waits(it))
  expect(end.said).toEqual(['preparing'])
  expect(end.answer).toMatchObject({ url: linkOf('1') })
  expect(end.took).toBeLessThanOrEqual(71_000)
  // What it waited for is a download that the service has.
  expect(it.has()).toEqual(['1'])
})
