import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  setHouseholdPlatformKey,
  setPlatformKey,
  type DebridService,
} from '@filmes/engine'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { asAdmin } from '../../../packages/engine/test/data/accounts.ts'
import { closeCheckEntries } from '../../server/check-entries'
import { closeFileTracks } from '../../server/file-tracks'
import { forgetKeyFailures } from '../../server/key-rests'
import { forgetKeptLists } from '../../server/kept-list'
import { forgetOutsideFailures } from '../../server/outside-failure'
import { playbackFile } from '../../server/playback-file'
import {
  pairedDevice,
  saveDebrid,
  tvCasa,
  tvOrigin,
  tvOwner,
} from '../../test/finder'
import {
  hashOf,
  realDebrid,
  rejected,
  type Listed,
} from '../../test/real-debrid'
import { SLOW_LAST_FILE, SLOW_STEP } from '../../test/slow-last-file'
import { fakeTorBox, refusedBy, type TorBoxFile } from '../../test/torbox'
import { tvPairing, tvRequest } from './households'

/** A link's host is public. */
vi.mock('node:dns/promises', async (original) => ({
  ...(await original<typeof import('node:dns/promises')>()),
  lookup: async () => [{ address: '93.184.215.14', family: 4 }],
}))

// A file the debrid is slow to open, and the one after it (#4673). The clock is
// the test's: it only goes on while a request that gets no answer waits.

const film = { household: tvCasa, film: 'tt9000102', attendees: ['bruno'] }
const stepped = {
  pressed: true,
  waits: true,
  step: true,
  failedFiles: [] as string[],
}
/** What a player asks after another file failed. */
const recovering = { step: true, failedFiles: ['gone'] }
const idOf = (letter: string) =>
  playbackFile({ hash: hashOf(letter), index: 0 })
const urlOf = (letter: string) => `https://cdn.example/${letter}1.mkv`
const viaTorBox = (letter: string) => `https://cdn.example/${letter}/film/0`
const byHand = (letter: string) => ({
  manual: true,
  expectedFile: idOf(letter),
  from: 0,
  failedFiles: [],
})

let made = 0
let logged: string[]
beforeEach(() => {
  made++
  logged = []
  forgetKeyFailures()
  forgetKeptLists()
  forgetOutsideFailures()
  vi.useFakeTimers({
    toFake: ['Date', 'setTimeout', 'clearTimeout'],
    now: Date.UTC(2026, 10, 20, 12),
  })
  // Node's own runs on the real clock.
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
    const end = new AbortController()
    setTimeout(() => end.abort(new DOMException('late', 'TimeoutError')), ms)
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
    if (logged.some((line) => /fake-|SECRET|Filme/.test(line)))
      throw new Error('a key, a title or a message in the log')
  })
})

type File = Listed & TorBoxFile & { held?: boolean }

/** What a request to a debrid asks, in a few words: `info a`, `link a`. */
function requestOf(url: URL, init: RequestInit) {
  const torbox = url.host === 'api.torbox.app'
  const path = url.pathname.replace(torbox ? '/v1/api/' : '/rest/1.0/', '')
  if (torbox) return 'torbox ' + path.replace('torrents/', '')
  if (['torrents', 'downloads', 'user'].includes(path)) return path
  const body = new URLSearchParams(init.body as string)
  const letter =
    body.get('link')?.split('/').at(-1)?.[0] ??
    body.get('magnet')?.at(-1) ??
    path.replace('KEPT', '').split('/').at(-1)
  return `${path.split('/')[1]!.replace('unrestrict', 'link').replace('Magnet', '')} ${letter}`
}

/** Bruno's Casa with a key of each of `services` and `files`, best first;
 * Real-Debrid has the ones `held`. */
async function casa(
  fixture: Fixture,
  files: Record<string, File>,
  {
    services = ['real-debrid'],
    links = [],
  }: { services?: DebridService[]; links?: string[] } = {},
) {
  const { api, engine, deviceToken } = await pairedDevice(fixture)
  for (const service of services)
    await saveDebrid(engine, service, `fake-${service}-${made}`)
  const listed = Object.entries(files)
  const box = fakeTorBox(listed)
  const toTorBox = fetch
  const rd = realDebrid(listed)
  const toRealDebrid = fetch
  // The pause between two looks at a torrent: no request waits meanwhile.
  const clock = setTimeout
  vi.stubGlobal('setTimeout', (then: () => void, ms?: number) =>
    ms === 500 ? setImmediate(then) : clock(then, ms),
  )
  for (const [letter, { held }] of listed)
    if (held)
      rd.torrents.set(`KEPT${letter}`, {
        hash: hashOf(letter),
        status: 'downloaded',
        selected: [1],
      })
  /** The requests that get no answer until released, and how to. */
  const silent = new Set<string>()
  /** The ones that the debrid refuses, for good. */
  const refuses = new Set<string>()
  /** The ones that take this long. */
  const slow = new Map<string, number>()
  const waiting = new Map<string, () => void>()
  let look = () => {}
  /** One that nobody aborted waits. */
  const stuck = async () => {
    while (!waiting.size)
      await new Promise<void>((resolve) => {
        look = resolve
      })
  }
  const asked: string[] = []
  /** The ones whose abort is not heard: the answer comes all the same. */
  const deaf = new Set<string>()
  const wait = async (name: string, signal?: AbortSignal | null) => {
    const { promise, resolve, reject } = Promise.withResolvers<void>()
    const left = () => {
      waiting.delete(name)
      if (!deaf.has(name)) reject(signal!.reason as Error)
    }
    waiting.set(name, resolve)
    signal?.addEventListener('abort', left, { once: true })
    look()
    late.set(name, resolve)
    await promise
    waiting.delete(name)
  }
  const late = new Map<string, () => void>()
  /** Waits as `silent` and `slow` say. */
  const debridWait = async (name: string, signal?: AbortSignal | null) => {
    signal?.throwIfAborted()
    asked.push(name)
    if (silent.has(name) || silent.has(name.split(' ')[0]!))
      await wait(name, signal)
    const ms = slow.get(name)
    if (ms === undefined) return
    const answered = wait(name, signal)
    setTimeout(late.get(name)!, ms)
    await answered
  }
  const listing = async (reply: Response) => {
    const { streams } = (await reply.json()) as {
      streams: { behaviorHints: { filename: string } }[]
    }
    for (const [at, [, { filename }]] of listed.entries())
      if (filename) streams[at]!.behaviorHints.filename = filename
    const direct = links.map((url) => ({
      name: '1080p',
      title: 'Filme Dublado',
      url,
    }))
    return Response.json({ streams: [...streams, ...direct] })
  }
  type Fetch = (input: string, init: RequestInit) => Promise<Response>
  const hosts: Record<string, Fetch> = {
    'api.real-debrid.com': async (input, init) => {
      const name = requestOf(new URL(input), init)
      await debridWait(name, init.signal)
      return refuses.has(name) ? rejected(451, 35) : toRealDebrid(input, init)
    },
    'api.torbox.app': async (input, init) => {
      await debridWait(requestOf(new URL(input), init), init.signal)
      return toTorBox(input, init)
    },
    'torrentio.test': async (input, init) =>
      listing(await toRealDebrid(input, init)),
    'cdn.example': toRealDebrid,
    'vod.example': async () =>
      new Response(null, { headers: { 'content-type': 'video/mp4' } }),
  }
  vi.stubGlobal('fetch', (input: string, init: RequestInit = {}) =>
    (hosts[new URL(input).host] ?? toTorBox)(input, init),
  )
  type Answer = {
    url?: string
    error?: string
    fileId?: string
    skipped?: number
    remaining?: number
    rejectedFiles?: string[]
    sourceDetails?: { fileId?: string }[]
    failures?: Record<string, string>
    asks?: { languages: { label: string }[] }
    advance?: {
      fileId: string
      reason: string
      slow?: true
      remaining: number
    }
  }
  const read = async (answer: Response) => ({
    status: answer.status,
    ...((await answer.json()) as Answer),
  })
  /** What `ask` answers, and how long it took by the clock of the test. */
  const timed = async (ask: () => Promise<Response>) => {
    asked.length = 0
    const began = Date.now()
    let answer: Response | undefined
    const asking = ask().then((got) => {
      answer = got
      look()
    })
    while (!answer) {
      await Promise.race([asking, stuck()])
      // A slow file may go on beside what is still being done: only once all of that
      // waits does the clock go on.
      for (let turns = 0; turns < 40 && !answer; turns++)
        await new Promise((next) => setImmediate(next))
      if (!answer) await vi.advanceTimersToNextTimerAsync()
    }
    const ms = Date.now() - began
    return { ms, asked: [...asked], ...(await read(answer)) }
  }
  const ask = (body: object) =>
    api('resolver', deviceToken, { ...film, ...body })
  return {
    rd,
    box,
    asked,
    silent,
    refuses,
    slow,
    deaf,
    stuck,
    /** Answers a request that waited, even one given up. */
    answerLate: (name: string) => late.get(name)!(),
    /** The phone or the TV. */
    device: (body: object = stepped) => timed(() => ask(body)),
    /** The same, while the test moves the clock. */
    asking: (body: object = stepped) => ask(body).then(read),
    /** Bruno's browser, whose tab `signal` closes. */
    site: (body: object, signal: AbortSignal) =>
      tvRequest(
        new Request(`${tvOrigin}/api/tv/resolver`, {
          method: 'POST',
          signal,
          headers: { origin: tvOrigin },
          body: JSON.stringify({ ...film, browser: true, ...body }),
        }),
        'resolver',
        engine,
        tvPairing(),
        tvOrigin,
        tvOwner,
      ).then(read),
    /** An admin lets the Casa use a Chave do Finder. */
    lend: async () => {
      const as = await asAdmin(fixture)
      const key = `fake-lent-${made}`
      await engine.run(setPlatformKey({ service: 'real-debrid', key }), as)
      await engine.run(
        setHouseholdPlatformKey({ household: tvCasa, enabled: true }),
        as,
      )
    },
  }
}
const held = { held: true }
const lower = { held: true, quality: '720p' }

const abc = { a: held, b: lower, c: lower }
const HALF = 7500
const ALL = 15_000
const said = (what: string) => logged.filter((line) => line.includes(what))

test.each([
  ['its state', 'info a', stepped, ['info a', 'info b', 'link b']],
  ['its link', 'link a', stepped, ['info a', 'link a', 'info b', 'link b']],
  [
    'its state, for an older client',
    'info a',
    {},
    ['info a', 'info b', 'link b'],
  ],
  [
    'its state, after another file failed',
    'info a',
    recovering,
    ['info a', 'info b', 'link b'],
  ],
  [
    'its link, after another file failed',
    'link a',
    recovering,
    ['info a', 'info b', 'link a', 'link b'],
  ],
])(
  'a file that gives no answer to %s leaves half of the time to the next, and the key works on',
  async (_, name, body, requests) => {
    const { silent, device } = await casa(useFixture(), {
      a: held,
      b: lower,
    })
    silent.add(name)
    expect(await device(body)).toMatchObject({
      status: 200,
      ms: HALF,
      url: urlOf('b'),
      skipped: 1,
      asked: ['torrents', ...requests],
    })
    expect(said('file stalled')).toEqual([
      'Finder resolver file stalled real-debrid',
    ])
    expect(said('account_down')).toEqual([])
    // It is no refusal: the next play asks for it again.
    silent.clear()
    expect(await device()).toMatchObject({ ms: 0, url: urlOf('a') })
  },
)

test('a player learns which file was slow, and asks for it no more in the play', async () => {
  const { silent, device } = await casa(useFixture(), abc)
  silent.add('info a')
  const played = await device()
  expect(played).toMatchObject({
    fileId: idOf('b'),
    failures: { [idOf('a')]: 'file_stalled' },
    remaining: 1,
  })
  const next = { step: true, failedFiles: [idOf('a'), idOf('b')] }
  expect(await device(next)).toMatchObject({
    ms: 0,
    url: urlOf('c'),
    asked: ['info c', 'link c'],
  })
})

test.each([
  ['at first', stepped],
  ['after another file failed', recovering],
])(
  'when the next file does not open either, %s, the player goes on without both',
  async (_, body) => {
    const { rd, silent, device } = await casa(useFixture(), abc)
    silent.add('info a')
    rd.hooks.set('unrestrict/link', () => rejected(451, 35))
    expect(await device(body)).toMatchObject({
      status: 202,
      advance: { fileId: idOf('b'), reason: 'file_restricted', remaining: 1 },
      failures: { [idOf('a')]: 'file_stalled' },
    })
  },
)

test('of three files after a failure, the two read together may both be slow', async () => {
  const { silent, device } = await casa(useFixture(), abc)
  silent.add('info a').add('info b')
  expect(await device(recovering)).toMatchObject({
    ms: HALF,
    url: urlOf('c'),
    failures: { [idOf('a')]: 'file_stalled', [idOf('b')]: 'file_stalled' },
    asked: ['torrents', 'info a', 'info b', 'info c', 'link c'],
  })
})

test('a file that answers within its half plays', async () => {
  const { slow, device } = await casa(useFixture(), { a: held, b: lower })
  slow.set('info a', 7000)
  expect(await device()).toMatchObject({
    ms: 7000,
    url: urlOf('a'),
    asked: ['torrents', 'info a', 'link a'],
  })
})

test('the next file has all the time that is left', async () => {
  const { silent, slow, device } = await casa(useFixture(), abc)
  silent.add('info a')
  slow.set('info b', 7000)
  expect(await device()).toMatchObject({ ms: HALF + 7000, url: urlOf('b') })
})

/** Her pick in Qualidade, over a film that plays. */
const picks4K = { ...stepped, exactQuality: 2160, anyAudio: true }
const uhd = { held: true, quality: '2160p' }

test('no lower quality takes the place of a slow file of the quality she picked', async () => {
  const { slow, device } = await casa(useFixture(), { a: uhd, b: held })
  slow.set('info a', 9000)
  expect(await device(picks4K)).toMatchObject({
    ms: 9000,
    url: urlOf('a'),
    asked: ['torrents', 'info a', 'link a'],
  })
})

test.each([
  ['a film', {}],
  ['the next episode', { film: 'tt9050703', season: 2, episode: 1 }],
])(
  'a quality kept from an earlier play gives way in %s, as Automática does',
  async (_, title) => {
    const { silent, device } = await casa(useFixture(), { a: uhd, b: held })
    silent.add('info a')
    const kept = { ...stepped, ...title, exactQuality: 2160 }
    expect(await device(kept)).toMatchObject({
      ms: HALF,
      url: urlOf('b'),
      failures: { [idOf('a')]: 'file_stalled' },
    })
  },
)

test('another file of the quality she picked takes the place of a silent one', async () => {
  const files = { a: uhd, b: uhd, c: held }
  const { silent, device } = await casa(useFixture(), files)
  silent.add('info a')
  expect(await device(picks4K)).toMatchObject({
    ms: HALF,
    url: urlOf('b'),
    fileId: idOf('b'),
    failures: { [idOf('a')]: 'file_stalled' },
  })
  // After it, what is left is only lower: the last one keeps its time, and the
  // next request goes down.
  silent.add('info b')
  const left = { ...picks4K, failedFiles: [idOf('a')] }
  expect(await device(left)).toMatchObject({
    status: 202,
    ms: ALL,
    advance: { fileId: idOf('b'), slow: true, remaining: 1 },
  })
  const both = { ...picks4K, failedFiles: [idOf('a'), idOf('b')] }
  expect(await device(both)).toMatchObject({ ms: 0, url: urlOf('c') })
})

test('a slow file stays in the list, with its own reason', async () => {
  const { silent, device } = await casa(useFixture(), { a: uhd, b: held })
  silent.add('info a')
  for (const body of [stepped, recovering]) {
    const { rejectedFiles, sourceDetails, failures, remaining } = await device({
      ...body,
      sources: true,
    })
    expect(rejectedFiles).toBeUndefined()
    expect(failures).toEqual({ [idOf('a')]: 'file_stalled' })
    expect(sourceDetails!.map(({ fileId }) => fileId)).toEqual([
      idOf('a'),
      idOf('b'),
    ])
    // The search goes on without it.
    expect(remaining).toBe(0)
  }
})

const bothKeys = { held: true, cached: true }
const english = { held: true, name: 'Film English 1080p' }
/** The first file is of both keys: one says nothing of it, and the other refuses
 * it, `after` so long. `first` is the one asked first. */
async function silentAndRefused(
  fixture: Fixture,
  files: Record<string, File>,
  { first, after = 0 }: { first: 'silent' | 'refused'; after?: number },
) {
  const services: DebridService[] = ['real-debrid', 'torbox']
  const made = await casa(fixture, files, { services })
  const [silent, refusing] =
    first === 'silent'
      ? ['info a', 'torbox requestdl']
      : ['torbox requestdl', 'link a']
  made.silent.add(silent!)
  if (after) made.slow.set(refusing!, after)
  if (first === 'silent')
    made.box.hooks.set('torrents/requestdl', refusedBy(403, 'ITEM_NOT_ALLOWED'))
  // Only that file.
  else
    made.rd.hooks.set('unrestrict/link', () =>
      made.asked.at(-1) === 'link a' ? rejected(451, 35) : undefined,
    )
  return made
}
/** Each order of the two, how long the refusal takes, and then the answer. */
const ORDERS = [
  ['the silent key first', { first: 'silent' }, ALL],
  [
    'the silent key first, a late refusal',
    { first: 'silent', after: 3000 },
    ALL,
  ],
  ['the refusing key first', { first: 'refused' }, ALL],
  [
    'the refusing key first, a late refusal',
    { first: 'refused', after: 3000 },
    ALL,
  ],
] as const

test.each(ORDERS)(
  'the last file of hers slow with one key and refused by the other, %s: the answer asks for another language',
  async (_, order, ms) => {
    const { device } = await silentAndRefused(
      useFixture(),
      { a: bothKeys, b: english },
      order,
    )
    const only = { ...stepped, audio: 'pt-BR', acceptedAudio: ['pt-BR'] }
    const { asked, ...answer } = await device(only)
    expect(answer).toEqual({ status: 404, ms, ...SLOW_LAST_FILE })
    // Nothing of the English file is asked for, and nothing of hers twice.
    expect(asked.filter((name) => name.endsWith(' b'))).toEqual([])
    for (const name of ['link a', 'torbox requestdl'])
      expect(asked.filter((one) => one === name).length).toBeLessThan(2)
    expect(said('household key account_down')).toEqual([])
  },
)

test.each(ORDERS)(
  'with no other file, %s, it did not open and is told as slow',
  async (_, order, ms) => {
    for (const body of [stepped, {}, byHand('a')]) {
      made++
      const { device } = await silentAndRefused(
        useFixture(),
        { a: bothKeys },
        order,
      )
      const { asks, ...answer } = await device(body)
      expect(answer).toMatchObject({
        status: 404,
        ms,
        error: 'no_source',
        failures: { [idOf('a')]: 'file_stalled' },
      })
      expect(asks).toBeUndefined()
    }
  },
)

test.each(['silent', 'refused'] as const)(
  'a last file slow with one key and refused by the other after another one failed, the %s key first, takes no more than the play has',
  async (first) => {
    const { device } = await silentAndRefused(
      useFixture(),
      { a: bothKeys },
      { first },
    )
    expect(await device(recovering)).toMatchObject({
      status: 404,
      ms: ALL,
      error: 'no_source',
      failures: { [idOf('a')]: 'file_stalled' },
    })
  },
)

/** Nothing of the first file, and then nothing in time of the one that the first
 * key refuses: the time ends with another file never asked for. */
const leftOver = async (fixture: Fixture, files: Record<string, File>) => {
  const made = await silentAndRefused(fixture, files, { first: 'refused' })
  made.silent.add('info d')
  return made
}

test.each([
  ['at first', stepped],
  ['after another file failed', recovering],
])(
  'when the time ends on a slow file, %s, a stepped play goes on to the file never asked for',
  async (_, body) => {
    const files = { d: held, a: bothKeys, c: lower }
    const { rd, silent, device } = await leftOver(useFixture(), files)
    const { asked, ...answer } = await device(body)
    expect(answer).toEqual({ status: 202, ms: ALL, ...SLOW_STEP })
    expect(asked).not.toContain('link c')
    silent.clear()
    rd.hooks.clear()
    const next = { step: true, failedFiles: [idOf('d'), idOf('a')] }
    expect(await device(next)).toMatchObject({ ms: 0, url: urlOf('c') })
  },
)

/** One key refuses A at once and the other says nothing of it until the time
 * ends. B is of neither, and has to be downloaded. */
async function toDownload(
  fixture: Fixture,
  services: readonly DebridService[],
  before: Record<string, File> = {},
  after: Record<string, File> = {},
) {
  const quality = '720p'
  const made = await casa(
    fixture,
    {
      ...before,
      a: { ...bothKeys, quality },
      b: { quality, neverReady: true },
      ...after,
    },
    { services: [...services] },
  )
  if (services[0] === 'torbox')
    made.box.hooks.set('torrents/requestdl', refusedBy(403, 'ITEM_NOT_ALLOWED'))
  else
    made.rd.hooks.set('unrestrict/link', () =>
      made.asked.at(-1) === 'link a' ? rejected(451, 35) : undefined,
    )
  made.silent.add(services[0] === 'torbox' ? 'info a' : 'torbox requestdl')
  return made
}
const TV = { browser: true }
const HELD_720 = { ...TV, exactQuality: 720, anyAudio: true, failedFiles: [] }

test.each<[string, object, number]>([
  ['the page of a TV and Cast', TV, ALL],
  ['Cast after a quality she picked', HELD_720, ALL],
  ['Cast with "Só estes"', { ...HELD_720, acceptedAudio: ['pt-BR'] }, ALL],
  ['an older client', {}, ALL],
])(
  'when the time ends on a slow file %s, with no steps, waits for the one to download',
  async (_, body, withAnother) => {
    const first = await toDownload(useFixture(), ['torbox', 'real-debrid'])
    const waits = {
      status: 409,
      error: 'preparing',
      failures: { [idOf('a')]: 'file_stalled' },
    }
    expect(await first.device(body)).toMatchObject({ ...waits, ms: ALL })
    expect(first.box.fetched).toEqual(['b'])
    made++
    const mirrored = await toDownload(useFixture(), ['real-debrid', 'torbox'])
    expect(await mirrored.device(body)).toMatchObject({ ...waits, ms: ALL })
    expect(mirrored.asked).toContain('add b')
    // Also after another slow one, which left it out of the first files tried.
    made++
    const later = await toDownload(useFixture(), ['torbox', 'real-debrid'], {
      d: held,
    })
    later.silent.add('info d')
    expect(await later.device(body)).toMatchObject({
      status: 409,
      error: 'preparing',
      ms: withAnother,
    })
    expect(later.box.fetched).toEqual(['b'])
  },
)

test.each([
  ['the page of a TV and Cast', TV],
  ['an older client', {}],
])(
  'when the time ends on a slow file %s, with no steps, waits for the one of hers to download with one of another language ready',
  async (_, body) => {
    const { asked, box, device } = await toDownload(
      useFixture(),
      ['torbox', 'real-debrid'],
      {},
      { e: { ...english, held: true, quality: '720p' } },
    )
    const hers = { ...body, marksAudio: true, audio: 'pt-BR' }
    expect(await device(hers)).toMatchObject({
      status: 409,
      error: 'preparing',
    })
    expect(box.fetched).toEqual(['b'])
    expect(asked.filter((request) => request.endsWith(' e'))).toEqual([])
  },
)

const picks720 = { ...stepped, exactQuality: 720, anyAudio: true }
const sd = { held: true, quality: '480p' }

/** A stepped play has another file of hers to ask for, and goes on to it as the share
 * of the slow one is over. */
const STEPS = [HALF, HALF + 3000, ALL, ALL]
test.each(ORDERS.map(([name, order], at) => [name, order, STEPS[at]] as const))(
  'the last copy of a picked quality slow with one key and refused by the other, %s: the play goes on to the one below',
  async (_, order, ms) => {
    const files = { a: { ...bothKeys, quality: '720p' }, b: held, c: sd }
    const { rd, silent, device } = await silentAndRefused(
      useFixture(),
      files,
      order,
    )
    const answer = await device(picks720)
    expect(answer).toMatchObject({
      status: 202,
      ms,
      advance: { fileId: idOf('a'), slow: true, remaining: 2 },
    })
    silent.clear()
    rd.hooks.clear()
    const next = { ...picks720, failedFiles: [idOf('a')] }
    expect(await device(next)).toMatchObject({ ms: 0, url: urlOf('c') })
  },
)

test.each([
  ['an older client', {}],
  ['the page of a TV and Cast', TV],
  ['them after another file', { ...TV, failedFiles: ['f'.repeat(64)] }],
])(
  'when the time ends on a slow file %s, with no steps, gets the one that is ready',
  async (_, body) => {
    const files = { d: held, a: bothKeys, c: lower }
    const { device } = await leftOver(useFixture(), files)
    expect(await device(body)).toMatchObject({
      ms: ALL,
      url: urlOf('c'),
      failures: { [idOf('d')]: 'file_stalled', [idOf('a')]: 'file_stalled' },
    })
  },
)

type Copy = (typeof LAST_COPY)[number]
/** What a client that picked 720p does with each answer, until a file or the
 * end. `a` is its first copy, which is slow, as the ones `slow` names are. */
async function playsPicked(
  fixture: Fixture,
  copy: Copy,
  body: object,
  left: Record<string, File>,
  slow: readonly string[] = [],
) {
  made++
  const files = { a: hd, ...left }
  const { silent, device } =
    copy === 'single'
      ? await casa(fixture, files)
      : await silentAndRefused(fixture, files, { first: copy })
  silent.add(copy === 'refused' ? 'torbox requestdl' : 'info a')
  for (const letter of slow) silent.add('info ' + letter)
  let ask = { failedFiles: [] as string[], ...body }
  let answer = await device(ask)
  while (answer.status === 202) {
    const { advance, failures = {} } = answer
    const gone = [advance!.fileId, ...Object.keys(failures)]
    ask = { ...ask, failedFiles: [...ask.failedFiles, ...gone] }
    answer = await device(ask)
  }
  return answer.url ?? answer.status
}

const PICKS: [string, object][] = [
  ['the web', { ...picks720, browser: true }],
  ['the app', picks720],
  ['Cast', HELD_720],
  ['Cast in a voice she picked', { ...HELD_720, requestedAudio: 'pt' }],
]
/** The last copy of 720p is slow with the only key, or with one of two of which
 * the other refuses it. */
const LAST_COPY = ['single', 'silent', 'refused'] as const
const hd = { ...bothKeys, quality: '720p' }

test.each(
  PICKS.flatMap(([who, body]) =>
    [
      { who, body, only: false },
      {
        who,
        body: { ...body, audio: 'pt-BR', acceptedAudio: ['pt-BR'] },
        only: true,
      },
    ].flatMap((asks) => LAST_COPY.map((copy) => ({ ...asks, copy }))),
  ),
)(
  'a picked quality whose last copy is slow ($copy): $who goes down, and up only then, up to Ajustes; "Só estes" $only',
  async ({ body, copy }) => {
    const plays = (
      fixture: Fixture,
      left: Record<string, File>,
      more: object = {},
    ) => playsPicked(fixture, copy, { ...body, ...more }, left)
    const slow = { ...lower, neverReady: true, held: false }
    expect(await plays(useFixture(), { b: held, c: sd })).toBe(urlOf('c'))
    const other = { failedFiles: [idOf('f')] }
    expect(await plays(useFixture(), { b: held, c: sd }, other)).toBe(
      urlOf('c'),
    )
    // One that is ready goes before one to download.
    expect(await plays(useFixture(), { b: slow, c: sd })).toBe(urlOf('c'))
    expect(await plays(useFixture(), { c: held })).toBe(urlOf('c'))
    expect([404, 502]).toContain(
      await plays(useFixture(), { c: held }, { maxResolution: 720 }),
    )
  },
)

// "Sempre priorize o áudio" (#4669): hers down and up, and then the other
// language, though each of hers is slow and the list is longer.
test.each(
  PICKS.flatMap(([who, body]) =>
    LAST_COPY.flatMap((copy) =>
      [undefined, ['pt-BR', 'en']].map((acceptedAudio) => ({
        who,
        copy,
        body: { ...body, audio: 'pt-BR', marksAudio: true, acceptedAudio },
        only: Boolean(acceptedAudio),
        voice: 'requestedAudio' in body,
      })),
    ),
  ),
)(
  'a picked quality whose last copy in her language is slow ($copy): $who has another language only once hers is spent; "Só estes" $only',
  async ({ body, copy, voice }) => {
    const other = { ...english, held: true }
    const en720 = { ...other, quality: '720p' }
    const en480 = { ...other, quality: '480p' }
    const plays = (
      fixture: Fixture,
      left: Record<string, File>,
      slow?: string[],
      more: object = {},
    ) => playsPicked(fixture, copy, { ...body, ...more }, left, slow)
    // With a voice she picked, nothing is left.
    const spent = (letter: string) => (voice ? [404, 502] : [urlOf(letter)])
    expect(await plays(useFixture(), { b: en720, c: sd })).toBe(urlOf('c'))
    expect(await plays(useFixture(), { b: en720, c: en480, d: held })).toBe(
      urlOf('d'),
    )
    expect(spent('b')).toContain(
      await plays(useFixture(), { b: en720, d: held }, [], {
        maxResolution: 720,
      }),
    )
    expect(spent('c')).toContain(
      await plays(useFixture(), { c: en480, d: other }),
    )
    // With two keys the slow one would rest after three silent files, and the
    // other has none of these.
    const single = copy === 'single'
    expect(single ? spent('b') : [urlOf('c')]).toContain(
      await plays(
        useFixture(),
        { b: en720, c: sd, d: held },
        single ? ['c', 'd'] : [],
      ),
    )
  },
)

test('the files a client leaves out are left out of that request alone', async () => {
  const { device } = await casa(useFixture(), abc)
  const without = { ...stepped, failedFiles: [idOf('a'), idOf('b')] }
  expect(await device(without)).toMatchObject({ url: urlOf('c') })
  expect(await device(stepped)).toMatchObject({ url: urlOf('a') })
})

test('a client with no steps hears of every slow file, those of its last turn too', async () => {
  const other = { ...english, quality: '720p' }
  const files = { a: { ...lower }, c: sd, d: held, b: other }
  const { silent, device } = await casa(useFixture(), files)
  for (const letter of 'acd') silent.add('info ' + letter)
  const body = { ...HELD_720, marksAudio: true, audio: 'pt-BR' }
  const slow = (letter: string) => [idOf(letter), 'file_stalled']
  expect(await device(body)).toMatchObject({
    url: urlOf('b'),
    ms: ALL + 5000,
    failures: Object.fromEntries(['a', 'c', 'd'].map(slow)),
  })
})

// "Continua tentando o idioma que pediu até esgotar as opções" (#4669).
test.each([
  ['with every language', undefined],
  ['with "Só estes"', ['pt-BR', 'en']],
])(
  'a picked quality whose time ends with files of hers never tried has no other language, %s: the next request goes on with them',
  async (_, acceptedAudio) => {
    const hers = ['1', '2', '3', '4', 'a', 'c', 'd', 'e', 'f']
    const { silent, device } = await casa(useFixture(), {
      ...Object.fromEntries(hers.map((letter) => [letter, hd])),
      b: { ...english, quality: '720p' },
    })
    for (const letter of hers) silent.add('info ' + letter)
    const body = { ...HELD_720, marksAudio: true, audio: 'pt-BR' }
    const first = await device({ ...body, acceptedAudio })
    expect(first).toMatchObject({ status: 404, ms: 2 * ALL, left: true })
    expect(first).not.toHaveProperty('asks')
    const failedFiles = Object.keys(first.failures!)
    expect(failedFiles.length).toBeLessThan(hers.length)
    const next = await device({ ...body, acceptedAudio, failedFiles })
    expect(next).toMatchObject({ status: 200, url: urlOf('b') })
    expect(next).not.toHaveProperty('left')
    expect(new Set([...failedFiles, ...Object.keys(next.failures!)]).size).toBe(
      hers.length,
    )
  },
)

test.each(
  [['torbox'], ['torbox', 'real-debrid']].flatMap((services) =>
    ['pt-BR', 'en'].map((language) => ({ services, language })),
  ) as { services: DebridService[]; language: string }[],
)(
  'a picked quality whose time ends with ready files never tried starts no download of one in $language ($services)',
  async ({ services, language }) => {
    const hers = ['1', '2', '3', '4', 'a', 'c', 'd', 'e', 'f']
    const other = language === 'en' ? { name: english.name } : {}
    const { box, asked, silent, device } = await casa(
      useFixture(),
      {
        ...Object.fromEntries(hers.map((letter) => [letter, hd])),
        b: { ...other, quality: '720p', neverReady: true },
      },
      { services },
    )
    silent.add('torbox requestdl').add('info')
    const answer = await device({
      ...HELD_720,
      marksAudio: true,
      audio: 'pt-BR',
    })
    expect(answer).toMatchObject({
      status: 404,
      error: 'no_source',
      left: true,
    })
    expect(box.fetched).toEqual([])
    expect(asked.filter((name) => name.startsWith('add'))).toEqual([])
  },
)

// Only a quality she picked for this very play is searched to the end.
test('a quality kept from another play goes on to her other language when the time ends, for a client with no steps', async () => {
  const hers = ['1', '2', '3', '4', 'a', 'c', 'd', 'e', 'f']
  const { rd, asked, silent, device } = await casa(
    useFixture(),
    {
      ...Object.fromEntries(hers.map((letter) => [letter, hd])),
      b: { ...english, quality: '720p' },
    },
    { services: ['real-debrid', 'torbox'] },
  )
  rd.hooks.set('unrestrict/link', () =>
    asked.at(-1) === 'link b' ? undefined : rejected(451, 35),
  )
  silent.add('torbox requestdl')
  const { anyAudio: _, ...kept } = HELD_720
  const body = { ...kept, marksAudio: true, audio: 'pt-BR' }
  const answer = await device({ ...body, acceptedAudio: ['pt-BR', 'en'] })
  expect(answer).toMatchObject({ status: 200, url: urlOf('b') })
  expect(await device(body)).not.toHaveProperty('left')
})

test('when the time ends on a slow file after another one failed, a file to download is still left', async () => {
  const files = { a: bothKeys, b: { quality: '720p' } }
  const { box, device } = await silentAndRefused(useFixture(), files, {
    first: 'silent',
  })
  expect(await device(recovering)).toMatchObject({
    status: 202,
    ms: ALL,
    advance: { fileId: idOf('a'), slow: true, remaining: 1 },
  })
  expect(box.fetched).toEqual([])
  for (const body of [stepped, {}]) {
    made++
    const fresh = await silentAndRefused(useFixture(), files, {
      first: 'silent',
    })
    expect(await fresh.device(body)).toMatchObject({
      ms: HALF,
      url: urlOf('b'),
    })
  }
})

test('neither key is blamed for a file that one is slow with and the other refused', async () => {
  const files = { a: bothKeys, b: bothKeys, c: held }
  const { rd, device } = await silentAndRefused(useFixture(), files, {
    first: 'refused',
  })
  rd.hooks.set('unrestrict/link', () => rejected(451, 35))
  const slow = (letter: string) => ({
    status: 404,
    ms: ALL,
    failures: { [idOf(letter)]: 'file_stalled' },
  })
  // The refusal is remembered: that key is not asked about the file again.
  expect(await device(byHand('a'))).toMatchObject(slow('a'))
  const again = await device(byHand('a'))
  expect(again).toMatchObject(slow('a'))
  expect(again.asked).not.toContain('link a')
  expect(await device(byHand('b'))).toMatchObject(slow('b'))
  expect(said('account_down')).toEqual([])
})

test.each(ORDERS)(
  'her settings allow another language, %s: it plays by itself',
  async (_, order, ms) => {
    const { device } = await silentAndRefused(
      useFixture(),
      { a: bothKeys, b: english },
      order,
    )
    expect(await device({ ...stepped, audio: 'pt-BR' })).toMatchObject({
      status: 200,
      ms,
      url: urlOf('b'),
      failures: { [idOf('a')]: 'file_stalled' },
    })
  },
)

test.each(
  ORDERS.flatMap(([order, how]) =>
    (
      [
        ['the file', byHand('a')],
        [
          'the file last time',
          { ...stepped, preferredFile: idOf('a'), pickedFile: true },
        ],
        ['a language', { ...stepped, requestedAudio: 'pt' }],
      ] as const
    ).map(([what, pick]) => [what, order, how, pick] as const),
  ),
)('she picked %s, %s: nothing else is opened', async (_, _order, how, pick) => {
  const files = { a: { ...bothKeys, quality: '2160p' }, b: english }
  const { device } = await silentAndRefused(useFixture(), files, how)
  const { asked, ms, ...answer } = await device(pick)
  expect(answer).toMatchObject({
    status: 404,
    error: 'no_source',
    failures: { [idOf('a')]: 'file_stalled' },
  })
  expect(answer.asks).toBeUndefined()
  expect(ms).toBeLessThanOrEqual(ALL)
  // Its entry may be read beside hers, which opens nothing.
  expect(asked).not.toContain('link b')
})

// Its copies had their turn: the next request goes down from it.
test.each(
  ORDERS.flatMap(([order, how]) =>
    (
      [
        ['a quality', picks4K],
        ['a quality after another file failed', { ...picks4K, ...recovering }],
      ] as const
    ).map(([what, pick]) => [what, order, how, pick] as const),
  ),
)(
  'she picked %s, %s: nothing else is opened in its time',
  async (_, _order, how, pick) => {
    const files = { a: { ...bothKeys, quality: '2160p' }, b: english }
    const { device } = await silentAndRefused(useFixture(), files, how)
    const { asked, ms, ...answer } = await device(pick)
    expect(answer).toMatchObject({
      status: 202,
      advance: { fileId: idOf('a'), slow: true, remaining: 1 },
    })
    expect(answer.asks).toBeUndefined()
    expect(ms).toBeLessThanOrEqual(ALL)
    expect(asked).not.toContain('link b')
  },
)

test('when no key answers about the last file, it is an outage', async () => {
  const { silent, device } = await silentAndRefused(
    useFixture(),
    { a: bothKeys },
    { first: 'silent' },
  )
  silent.add('info').add('add').add('torbox')
  expect(await device()).toMatchObject({
    status: 502,
    error: 'provider_unavailable',
  })
})

const other = { held: true, name: 'Film English 1080p' }
test.each<[string, Record<string, File>, object, string[]]>([
  ['the only one', { a: held }, stepped, []],
  [
    'the only one left',
    abc,
    { step: true, failedFiles: [idOf('b'), idOf('c')] },
    [],
  ],
  ['the one she picked', abc, byHand('a'), []],
  [
    'the one she picked last time',
    abc,
    { ...stepped, preferredFile: idOf('a'), pickedFile: true },
    [],
  ],
  [
    'the only one in her language, with nothing else ready,',
    { a: held, b: { name: other.name } },
    stepped,
    [],
  ],
  [
    'the only one in the language she asks for in the player',
    { a: held, b: other },
    { ...stepped, requestedAudio: 'pt' },
    [],
  ],
  [
    'the only one within the limit of the device',
    { a: lower, b: { held: true, quality: '2160p' } },
    { ...stepped, maxResolution: 1080 },
    [],
  ],
])('a slow file that is %s has all the time', async (_, files, body) => {
  const { silent, slow, device } = await casa(useFixture(), files)
  silent.add('info a')
  expect(await device(body)).toMatchObject({
    status: 502,
    ms: ALL,
    error: 'provider_unavailable',
    asked: ['torrents', 'info a'],
  })
  silent.clear()
  slow.set('info a', 14_000)
  forgetKeyFailures()
  expect(await device(body)).toMatchObject({ ms: 14_000, url: urlOf('a') })
})

test.each([
  ['one by one', stepped, ['info a', 'info b']],
  ['two together', recovering, ['info a', 'info b', 'info c', 'info d']],
])(
  'a service silent about every file, asked %s, fails when the time ends, and is not asked about each',
  async (_, body, requests) => {
    const { silent, device } = await casa(useFixture(), {
      ...abc,
      d: lower,
      e: lower,
    })
    silent.add('info')
    const answer = await device(body)
    expect(answer).toMatchObject({
      status: 502,
      ms: ALL,
      error: 'provider_unavailable',
      asked: ['torrents', ...requests],
    })
    expect(answer.failures).toBeUndefined()
    expect(said('household key account_down')).toHaveLength(1)
  },
)

test('a service that says it is down ends the play at once', async () => {
  const { rd, device } = await casa(useFixture(), abc)
  rd.hooks.set('unrestrict/link', () => rejected(503, 25))
  expect(await device()).toMatchObject({
    status: 502,
    ms: 0,
    asked: ['torrents', 'info a', 'link a'],
  })
  expect(said('file stalled')).toEqual([])
})

test.each([
  ['before its half is over', 1000, ['info a']],
  ['while the next one is asked for', HALF + 1000, ['info a', 'info b']],
])('a tab closed %s asks for nothing more', async (_, ms, requests) => {
  const { silent, asked, stuck, site } = await casa(useFixture(), abc)
  silent.add('info')
  const tab = new AbortController()
  const playing = site(stepped, tab.signal)
  await stuck()
  for (let gone = 0; gone < ms; gone += 500) {
    await vi.advanceTimersByTimeAsync(500)
    await stuck()
  }
  tab.abort()
  expect(await playing).toMatchObject({ error: 'provider_unavailable' })
  await vi.advanceTimersByTimeAsync(60_000)
  expect(asked).toEqual(['torrents', ...requests])
  expect(said('account_down:')).toEqual([])
})

test('a slow file that answers once another one plays changes nothing', async () => {
  const { silent, slow, deaf, asked, answerLate, device } = await casa(
    useFixture(),
    abc,
  )
  silent.add('link a')
  deaf.add('link a')
  slow.set('link b', 3000)
  expect(await device()).toMatchObject({ url: urlOf('b'), fileId: idOf('b') })
  answerLate('link a')
  await vi.advanceTimersByTimeAsync(60_000)
  expect(asked).toEqual(['torrents', 'info a', 'link a', 'info b', 'link b'])
})

test('another key that has the slow file opens it in the other half', async () => {
  const { silent, device } = await casa(
    useFixture(),
    { a: { held: true, cached: true }, b: lower },
    { services: ['real-debrid', 'torbox'] },
  )
  silent.add('info a')
  for (const body of [stepped, byHand('a')])
    expect(await device(body)).toMatchObject({ ms: HALF, url: viaTorBox('a') })
  expect(said('account_down')).toEqual([])
})

test('no download starts for a file that is only slow', async () => {
  const { box, slow, device } = await casa(
    useFixture(),
    { a: held, b: { quality: '720p' } },
    { services: ['torbox', 'real-debrid'] },
  )
  // Real-Debrid holds the first alone, and TorBox would have to fetch the other.
  slow.set('info a', 14_000)
  expect(await device()).toMatchObject({ ms: 14_000, url: urlOf('a') })
  expect(box.fetched).toEqual([])
})

test('a link and the peers of the device take the place of a slow file too', async () => {
  const at = 'https://vod.example/film.mp4'
  for (const body of [stepped, recovering]) {
    made++
    const { silent, device } = await casa(
      useFixture(),
      { a: held },
      { links: [at] },
    )
    silent.add('info a')
    expect(await device(body)).toMatchObject({
      ms: HALF,
      url: at,
      failures: { [idOf('a')]: 'file_stalled' },
    })
    made++
    const peers = await casa(useFixture(), { a: held, b: { quality: '720p' } })
    peers.silent.add('info a')
    expect(await peers.device({ ...body, torrents: true })).toMatchObject({
      ms: HALF,
      torrent: { infoHash: hashOf('b') },
      failures: { [idOf('a')]: 'file_stalled' },
    })
  }
})

test('the Chave do Finder leaves a slow file to the next, and nothing in its account', async () => {
  const { slow, asked, lend, device } = await casa(
    useFixture(),
    { a: {}, b: { quality: '720p' } },
    { services: [] },
  )
  await lend()
  slow.set('add a', 9000)
  const { ms, url } = await device()
  expect(url).toBe(urlOf('b'))
  expect(ms).toBeLessThan(9000)
  // Its add was not cancelled: the entry it made goes away.
  await vi.advanceTimersByTimeAsync(2000)
  while (!asked.some((name) => name.startsWith('delete')))
    await new Promise(setImmediate)
  expect(asked.filter((name) => /a$|^delete/.test(name))).toEqual([
    'add a',
    expect.stringMatching(/^delete/),
  ])
})

test('a play that waits for the add of another goes on when that one gives up', async () => {
  const { silent, asked, stuck, asking } = await casa(useFixture(), {
    a: {},
    b: { quality: '720p' },
  })
  silent.add('add a')
  const first = asking()
  await stuck()
  const second = asking(byHand('a'))
  await vi.advanceTimersByTimeAsync(HALF - 1)
  silent.clear()
  await vi.advanceTimersByTimeAsync(1)
  expect(await first).toMatchObject({ url: urlOf('b') })
  expect(await second).toMatchObject({ url: urlOf('a') })
  expect(asked.filter((name) => name === 'add a')).toHaveLength(2)
  expect(said('account_down')).toEqual([])
})

/** Three files that both keys hold, and the requests Real-Debrid got. */
async function twoKeys(fixture: Fixture) {
  const both = { held: true, cached: true }
  const made = await casa(
    fixture,
    { a: both, b: both, c: both },
    { services: ['real-debrid', 'torbox'] },
  )
  return {
    ...made,
    play: async (letter: string) => {
      const { asked, ms, url } = await made.device(byHand(letter))
      const slow = asked.filter((name) => !name.startsWith('torbox'))
      const all = asked.length
      return { ms, url, asked: slow, all }
    },
  }
}
const files = (asked: string[]) => asked.filter((name) => name !== 'torrents')

test('a key silent about two files in a row rests, and the plays after them skip it', async () => {
  const { silent, play } = await twoKeys(useFixture())
  silent.add('info').add('add')
  const plays = [await play('a'), await play('b'), await play('c')]
  expect(plays.map(({ ms, url }) => [ms, url])).toEqual([
    [HALF, viaTorBox('a')],
    [HALF, viaTorBox('b')],
    [0, viaTorBox('c')],
  ])
  expect(plays.map(({ asked }) => files(asked))).toEqual([
    ['info a'],
    ['info b'],
    [],
  ])
  expect(said('account_down: timeout')).toHaveLength(1)
  // As long as after any other outage.
  silent.clear()
  vi.setSystemTime(Date.now() + 59_000)
  expect((await play('c')).url).toBe(viaTorBox('c'))
  vi.setSystemTime(Date.now() + 1000)
  expect((await play('c')).url).toBe(urlOf('c'))
})

test('one slow file never rests a key, however many times it is played', async () => {
  const { silent, play } = await twoKeys(useFixture())
  silent.add('info a')
  for (let i = 0; i < 3; i++)
    expect(await play('a')).toMatchObject({ ms: HALF, url: viaTorBox('a') })
  expect(await play('b')).toMatchObject({ ms: 0, url: urlOf('b') })
  expect(said('account_down')).toEqual([])
})

test('two slow files do not rest a key that answered about another between them', async () => {
  const { rd, silent, play } = await twoKeys(useFixture())
  silent.add('info a').add('info c')
  await play('a')
  // It answers that it refuses the file: an answer all the same.
  rd.hooks.set('unrestrict/link', () => rejected(451, 35))
  expect(await play('b')).toMatchObject({ ms: 0, url: viaTorBox('b') })
  rd.hooks.clear()
  expect(await play('c')).toMatchObject({ ms: HALF, url: viaTorBox('c') })
  silent.clear()
  expect(await play('a')).toMatchObject({ ms: 0, url: urlOf('a') })
  expect(said('account_down')).toEqual([])
})

test('two slow files read together do not rest a key that opens the third', async () => {
  const { silent, device } = await casa(useFixture(), abc)
  silent.add('info a').add('info b')
  expect(await device(recovering)).toMatchObject({ url: urlOf('c') })
  silent.clear()
  expect(await device()).toMatchObject({ ms: 0, url: urlOf('a') })
  // Then the silence before counts no more.
  silent.add('info a')
  expect(await device()).toMatchObject({ url: urlOf('b') })
  expect(await device(byHand('c'))).toMatchObject({ ms: 0, url: urlOf('c') })
})

// With the source classification (#4772): what does not play here by any route
// is spent, and what nobody could tell or was slow is not.
const H264 = {
  capabilities: { video: ['H.264'], audio: [], skipUnplayable: true },
}
const x264 = 'Filme Dublado x264'
const hevc = {
  held: true,
  quality: '720p',
  videoCodec: 'V_MPEGH/ISO/HEVC',
} as const

test.each<[string, File]>([
  ['by its name', { ...hevc, name: 'Filme Dublado x265' }],
  ['by its header', hevc],
])(
  'a picked quality whose one copy does not play here, %s, goes down, and up only with nothing below',
  async (_, copy) => {
    const above = { held: true, name: x264 }
    const below = { ...sd, name: x264 }
    const picks = { ...picks720, ...H264, sources: true }
    const down = await casa(useFixture(), { a: copy, b: above, c: below })
    expect(await down.device(picks)).toMatchObject({ url: urlOf('c') })
    made++
    const up = await casa(useFixture(), { a: copy, b: above })
    const played = await up.device(picks)
    expect(played).toMatchObject({ url: urlOf('b') })
    expect(
      played.sourceDetails!.find(({ fileId }) => fileId === idOf('a')),
    ).toMatchObject({ unplayable: true })
    // Nor does a later request go back to it.
    const later = await up.device({ ...picks, failedFiles: [idOf('b')] })
    expect(later).toMatchObject({ status: 404, error: 'no_source' })
    expect(later.asked).not.toContain('link a')
  },
)

test('a file that does not play here is not one of those left', async () => {
  const dead = { ...hevc, name: 'Filme Dublado x265' }
  const files = { a: { refused: true, name: x264 }, b: dead, c: sd }
  const { device } = await casa(useFixture(), files)
  expect(await device({ ...stepped, ...H264 })).toMatchObject({
    status: 202,
    advance: { fileId: idOf('a'), remaining: 1 },
  })
})

test('a slow copy of a picked quality beside one that does not play here still has its turn', async () => {
  const files = {
    a: { ...lower, name: x264 },
    b: { ...hevc, name: 'Filme Dublado x265' },
    c: { held: true, name: x264 },
    d: { ...sd, name: x264 },
  }
  const { slow, device } = await casa(useFixture(), files)
  slow.set('info a', 9000)
  const { asked, ...played } = await device({ ...picks720, ...H264 })
  expect(played).toMatchObject({ ms: 9000, url: urlOf('a') })
  expect(asked).toEqual(['torrents', 'info a', 'link a'])
})

test('a copy whose codec nobody could tell plays when no other of the quality is left', async () => {
  const { rd, device } = await casa(useFixture(), {
    a: lower,
    b: { held: true, name: x264 },
  })
  rd.hooks.set('read', () => new Response('not a film'))
  expect(await device({ ...picks720, ...H264 })).toMatchObject({
    url: urlOf('a'),
  })
})

test('a header moves the file to the key that plays it, which may be slow with it: the next file has its turn', async () => {
  const files = {
    a: {
      ...bothKeys,
      filename: 'a.1080p.mp4',
      videoCodec: 'V_MPEGH/ISO/HEVC',
    },
    b: { ...lower, name: x264 },
  } as const
  const { silent, device } = await casa(useFixture(), files, {
    services: ['torbox', 'real-debrid'],
  })
  silent.add('link a')
  const { asked, ...played } = await device({
    ...stepped,
    browser: true,
    context: { device: 'tv', network: 'unknown' },
    capabilities: {
      ...H264.capabilities,
      nativeContainers: ['mp4'],
      convertLinks: true,
    },
  })
  expect(asked.filter((what) => /requestdl|link/.test(what))).toEqual([
    'torbox requestdl',
    'link a',
    'link b',
  ])
  expect(played).toMatchObject({
    ms: HALF,
    url: urlOf('b'),
    failures: { [idOf('a')]: 'file_stalled' },
  })
})
test.each([
  ['the silent key first', 'silent', ALL],
  ['the refusing key first', 'refused', ALL],
] as const)(
  'with "Só estes" the slow copy of a picked quality has its time once, however many languages and heights are looked in, %s',
  async (_, first, ms) => {
    const picks = {
      ...picks720,
      audio: 'pt-BR',
      acceptedAudio: ['pt-BR', 'en'],
    }
    const failures = { [idOf('a')]: 'file_stalled' }
    const a = { ...bothKeys, quality: '720p' }
    const alone = await silentAndRefused(useFixture(), { a }, { first })
    expect(await alone.device(picks)).toMatchObject({
      status: 404,
      ms,
      failures,
    })
    for (const quality of ['480p', '1080p']) {
      made++
      const b = { ...english, quality }
      const more = await silentAndRefused(useFixture(), { a, b }, { first })
      expect(await more.device(picks)).toMatchObject({
        ms,
        url: urlOf('b'),
        failures,
      })
    }
  },
)

// The whole list of the account, which a play that nobody pressed reads before it
// adds a file, has 7.5 s in all (#4669). Decision of the Owner, 2026-12-28: "Após 7,5
// segundos, pular o arquivo só nessa reprodução e tentar outros no idioma preferido
// antes de outro idioma permitido. Em contas grandes e lentas, isso pode impedir a
// adição automática."
const LIST = 7500
const byItself = {
  audio: 'pt-BR',
  waits: true,
  failedFiles: [] as string[],
  play: 'play-one',
}
const HOW: [string, object][] = [
  ['in steps', { step: true }],
  ['with no steps', {}],
]
/** The only key, or beside a TorBox that takes no more downloads. */
const KEYS: DebridService[][] = [
  ['real-debrid'],
  ['real-debrid', 'torbox'],
  ['torbox', 'real-debrid'],
]
let plays = 0
type Asked = { play?: string; failedFiles: string[]; step?: boolean }
/** `lists` begins with the second list: the first only orders the files. */
async function unlisted(
  fixture: Fixture,
  files: Record<string, File>,
  lists: (made: Awaited<ReturnType<typeof casa>>) => void,
  services: DebridService[] = ['real-debrid'],
) {
  const made = await casa(fixture, files, { services })
  const { box, rd, asked } = made
  box.hooks.set('torrents/createtorrent', refusedBy(403, 'ACTIVE_LIMIT'))
  let first = true
  rd.hooks.set('torrents', () => {
    if (first) lists(made)
    first = false
  })
  const turn = plays++
  let listed = 0
  const adds: string[] = []
  return {
    ...made,
    device: async ({ play, ...body }: Asked) => {
      // No play of another test has the same name.
      const named = play && { play: play + String(turn) }
      const answer = await made.device({ ...body, ...named })
      listed += answer.asked.filter((name) => name === 'torrents').length
      adds.push(...answer.asked.filter((name) => name.startsWith('add ')))
      return answer
    },
    /** In every request, and what was asked after the last one. */
    added: () => {
      const last = asked.filter((name) => name.startsWith('add '))
      return adds.length > last.length ? adds : last
    },
    /** The entries that nobody but this play put there. */
    left: () => [...rd.torrents.keys()].filter((id) => !id.startsWith('KEPT')),
    lists: () => listed - 1,
  }
}
const silently = ({ silent }: { silent: Set<string> }) =>
  void silent.add('torrents')

test.each(
  KEYS.flatMap((services) =>
    HOW.flatMap(([how, body]) =>
      [true, false].map((neverReady) => ({ services, how, body, neverReady })),
    ),
  ),
)(
  'when the list says nothing for 7.5 s her file is passed over and English plays: $services, $how, to download: $neverReady',
  async ({ services, body, neverReady }) => {
    const files = { a: { neverReady }, b: english }
    const { left, lists, device } = await unlisted(
      useFixture(),
      files,
      silently,
      services,
    )
    expect(await device({ ...byItself, ...body })).toMatchObject({
      status: 200,
      ms: LIST,
      url: urlOf('b'),
    })
    expect(lists()).toBe(1)
    expect(left()).toEqual([])
    expect(said('account_down')).toEqual([])
  },
)

test.each(HOW)(
  'after a list that says nothing, what is ready in her language goes before English: %s',
  async (_, body) => {
    const files = { a: {}, b: english, c: lower }
    const { left, device } = await unlisted(useFixture(), files, silently)
    const answer = await device({ ...byItself, ...body })
    expect(answer).toMatchObject({ ms: LIST, url: urlOf('c') })
    expect(left()).toEqual([])
  },
)

test.each(HOW)(
  'after a list that fails, the next to download in her language goes before English: %s',
  async (_, body) => {
    const files = {
      a: { neverReady: true },
      b: english,
      c: { quality: '720p', neverReady: true },
    }
    const { rd, added, device } = await unlisted(useFixture(), files, () =>
      rd.hooks.set('torrents', () => {
        rd.hooks.delete('torrents')
        return rejected(503, 25)
      }),
    )
    const answer = await device({ ...byItself, ...body })
    expect(answer.advance?.fileId ?? answer.fileId).toBe(idOf('c'))
    expect(answer.advance?.reason ?? answer.error).toBe('preparing')
    expect(added()).toEqual(['add c'])
  },
)

test.each([
  // Two pages, read twice.
  { page: 1800, ms: 7200, url: urlOf('a'), adds: ['add a'] },
  { page: 1900, ms: LIST, url: urlOf('b'), adds: [] },
])(
  'the pages of a long account share the 7.5 s: $page ms each',
  async ({ page, ms, url, adds }) => {
    const files = { a: {}, b: english }
    const { added, device } = await unlisted(
      useFixture(),
      files,
      ({ rd, slow }) => {
        rd.hooks.set('torrents', () => void (rd.others = 5000))
        slow.set('torrents', page)
      },
    )
    expect(await device(byItself)).toMatchObject({ ms, url })
    expect(added()).toEqual(adds)
  },
)

test.each(['the only page', 'one of two'])(
  'a list that answers late, on %s, starts nothing',
  async (which) => {
    const files = { a: {}, b: english }
    const { asked, left, device } = await unlisted(
      useFixture(),
      files,
      ({ rd, slow, deaf }) => {
        if (which === 'one of two')
          rd.hooks.set('torrents', () => void (rd.others = 5000))
        // Its answer comes though nobody waits for it any more.
        deaf.add('torrents')
        slow.set('torrents', which === 'one of two' ? 4100 : 9000)
      },
    )
    expect(await device(byItself)).toMatchObject({ ms: LIST, url: urlOf('b') })
    const before = asked.length
    await vi.advanceTimersByTimeAsync(60_000)
    expect(asked.slice(before).filter((name) => name !== 'torrents')).toEqual(
      [],
    )
    expect(left()).toEqual([])
  },
)

test.each(
  HOW.flatMap(([how, body]) => [
    { how, body, only: 'with "Só estes"', more: { acceptedAudio: ['pt-BR'] } },
    {
      how,
      body,
      only: 'a voice picked by hand',
      more: { requestedAudio: 'pt' },
    },
  ]),
)(
  'with nothing else that may play, the end says what kind of failure it was: $only, $how',
  async ({ body, more }) => {
    const files = { a: {}, b: english }
    const { asked, left, device } = await unlisted(
      useFixture(),
      files,
      silently,
    )
    const answer = await device({ ...byItself, ...body, ...more })
    expect(answer).toMatchObject({ ms: LIST })
    expect(answer.advance ?? answer).toMatchObject(
      answer.advance
        ? { fileId: idOf('a'), reason: 'no_source', slow: true }
        : { error: 'no_source', failures: { [idOf('a')]: 'file_stalled' } },
    )
    expect(left()).toEqual([])
    expect(asked).not.toContain('link b')
  },
)

test.each(HOW)(
  'the same play asks no more for a file that was passed over, though its player does not say so, and the next play has it: %s',
  async (_, body) => {
    const files = { a: {}, b: english }
    const { silent, left, lists, device } = await unlisted(
      useFixture(),
      files,
      silently,
    )
    const play = { ...byItself, ...body }
    expect(await device(play)).toMatchObject({ ms: LIST, url: urlOf('b') })
    silent.clear()
    // English broke: that is all that this player tells.
    const broken = { ...play, failedFiles: [idOf('b')] }
    expect(await device(broken)).toMatchObject({ ms: 0, error: 'no_source' })
    expect(await device(play)).toMatchObject({ ms: 0, url: urlOf('b') })
    expect(lists()).toBe(1)
    expect(left()).toEqual([])
    const next = { ...play, play: 'play-two' }
    expect(await device(next)).toMatchObject({ ms: 0, url: urlOf('a') })
  },
)

/** An app from before it named its plays, which leaves out what each answer names. */
const OLD_APP = { audio: 'pt-BR', step: true }
const leavesOut = (
  out: string[],
  {
    failures = {},
    advance,
    fileId = '',
  }: {
    failures?: Record<string, string>
    advance?: { fileId: string }
    fileId?: string
  },
) => [...out, ...Object.keys(failures), advance?.fileId ?? fileId]

test('an app that names no play leaves the file out by the answer, and its play ends', async () => {
  const files = { a: {}, b: english }
  const { left, lists, device } = await unlisted(useFixture(), files, silently)
  const first = await device({ ...OLD_APP, failedFiles: [] })
  expect(first).toMatchObject({
    ms: LIST,
    url: urlOf('b'),
    failures: { [idOf('a')]: 'file_stalled' },
  })
  // English broke.
  const second = { ...OLD_APP, failedFiles: leavesOut([], first) }
  expect(await device(second)).toMatchObject({ ms: 0, error: 'no_source' })
  expect(lists()).toBe(1)
  expect(left()).toEqual([])
})

test('nor does it ask for that file again at each look at a download', async () => {
  const files = {
    a: {},
    b: english,
    c: { quality: '720p', neverReady: true },
  }
  const { rd, asked, asking } = await unlisted(useFixture(), files, () =>
    rd.hooks.set('torrents', () => {
      rd.hooks.delete('torrents')
      return rejected(503, 25)
    }),
  )
  let out: string[] = []
  for (let n = 0; n < 4; n++) {
    asked.length = 0
    const look = asking({ ...OLD_APP, failedFiles: out })
    // The server answers it when its next look is due.
    for (let i = 0; i < 20; i++) await vi.advanceTimersByTimeAsync(1000)
    const answer = await look
    expect(answer.advance).toMatchObject({ reason: 'preparing' })
    expect(asked).not.toContain('add a')
    // One orders the files, once in a while.
    const lists = asked.filter((name) => name === 'torrents').length
    expect(lists).toBeLessThanOrEqual(n ? 1 : 3)
    out = leavesOut(out, answer)
  }
})

test.each(HOW)(
  'a file that is picked, or that she presses for, is asked for all the same: %s',
  async (_, body) => {
    const files = { a: {}, b: english }
    const { left, lists, device } = await unlisted(
      useFixture(),
      files,
      silently,
    )
    const play = { ...byItself, ...body }
    expect(await device(play)).toMatchObject({ url: urlOf('b') })
    const pressed = { ...play, pressed: true }
    expect(await device(pressed)).toMatchObject({ ms: 0, url: urlOf('a') })
    expect(lists()).toBe(1)
    expect(left()).toHaveLength(1)
  },
)

const UNHEARD: [string, number, () => Response | undefined][] = [
  ['says nothing', LIST, () => undefined],
  ['fails', 0, () => rejected(503, 25)],
  ['is no list', 0, () => Response.json({ odd: true })],
]
test.each(
  UNHEARD.flatMap(([how, ms, answer]) =>
    (
      [
        ['real-debrid', 'torbox'],
        ['torbox', 'real-debrid'],
      ] as DebridService[][]
    ).flatMap((services) =>
      HOW.map(([steps, body]) => ({ how, ms, answer, services, steps, body })),
    ),
  ),
)(
  'a list that $how passes over its key, and one with room downloads her file: $services, $steps',
  async ({ services, ms, answer, body }) => {
    const files = { a: { neverReady: true }, b: english }
    const { box, rd, silent, left, device } = await unlisted(
      useFixture(),
      files,
      () => {
        if (ms) silent.add('torrents')
        else rd.hooks.set('torrents', () => answer())
      },
      services,
    )
    box.hooks.clear()
    const waited = services[0] === 'real-debrid' ? ms : 0
    const play = { ...byItself, ...body }
    for (const wait of [waited, 0, 0]) {
      const look = await device(play)
      expect(look).toMatchObject({ ms: wait })
      expect(look.advance?.reason ?? look.error).toBe('preparing')
      expect(look.advance?.fileId ?? look.fileId).toBe(idOf('a'))
    }
    expect(box.fetched).toEqual(['a'])
    expect(left()).toEqual([])
    box.prepares('a', 'ready')
    expect(await device(play)).toMatchObject({ url: viaTorBox('a') })
  },
)

/** One of her files after another is refused, and each needs the list again. */
const refusedInTurn = {
  a: { refused: true },
  c: { refused: true, quality: '720p' },
  d: { refused: true, quality: '480p' },
  e: { quality: '360p' },
}
test('the 7.5 s of an account are of the whole play: a slow list that does come has no more, however many files are refused', async () => {
  const files = { ...refusedInTurn, b: english }
  const { added, lists, device } = await unlisted(
    useFixture(),
    files,
    ({ slow }) => void slow.set('torrents', 3000),
  )
  let failedFiles: string[] = []
  let waited = 0
  let url: string | undefined
  for (let n = 0; n < 8 && !url; n++) {
    const answer = await device({
      ...byItself,
      step: true,
      failedFiles,
    })
    waited += answer.ms
    url = answer.url
    failedFiles = leavesOut(failedFiles, answer)
  }
  // Two lists came, and the third had what was left.
  expect({ waited, url }).toEqual({ waited: LIST, url: urlOf('b') })
  expect(lists()).toBe(3)
  expect(added()).toEqual(['add a', 'add c'])
})

test('an account that listed itself once in 6.9 s and then says nothing has only the rest, and it has none after a pause of the film', async () => {
  const files = {
    ...refusedInTurn,
    b: english,
    f: { ...english, quality: '720p' },
  }
  const { slow, silent, added, device } = await unlisted(
    useFixture(),
    files,
    ({ slow }) => void slow.set('torrents', 6900),
  )
  const play = { ...byItself, step: true }
  const first = await device(play)
  expect(first).toMatchObject({ ms: 6900 })
  slow.clear()
  silent.add('torrents')
  let failedFiles = leavesOut([], first)
  const second = await device({ ...play, failedFiles })
  expect(second).toMatchObject({ ms: LIST - 6900, url: urlOf('b') })
  // English breaks, now and then much later: the account is asked for no list.
  for (const minutes of [1, 10]) {
    failedFiles = leavesOut(failedFiles, second)
    vi.setSystemTime(Date.now() + minutes * 61_000)
    forgetKeptLists()
    silent.clear()
    const next = await device({ ...play, failedFiles })
    expect(next).toMatchObject({ ms: 0, url: urlOf('f') })
  }
  expect(added()).toEqual(['add a'])
  // Another play has its own time, and a turn for each of them.
  const next = { play: 'play-two', failedFiles: ['a', 'c', 'd'].map(idOf) }
  expect(await device({ ...play, ...next })).toMatchObject({
    ms: 0,
    url: urlOf('e'),
  })
})

test.each(HOW)(
  'the time of one account is taken from no other: TorBox downloads the next file of hers, before English: %s',
  async (_, body) => {
    const files = {
      a: { refused: true },
      b: english,
      c: { quality: '720p', neverReady: true },
    }
    const { box, added, device } = await unlisted(
      useFixture(),
      files,
      ({ slow }) => void slow.set('torrents', 6900),
      ['real-debrid', 'torbox'],
    )
    box.hooks.clear()
    const play = { ...byItself, ...body }
    let answer = await device(play)
    let waited = answer.ms
    if (answer.advance && answer.advance.reason !== 'preparing') {
      const failedFiles = leavesOut([], answer)
      answer = await device({ ...play, failedFiles })
      waited += answer.ms
    }
    expect(answer.advance?.fileId ?? answer.fileId).toBe(idOf('c'))
    expect(waited).toBe(LIST)
    expect(added()).toEqual(['add a'])
    expect(box.fetched).toEqual(['c'])
  },
)

test('a player with no steps that names no play has the limit in each request alone, and the file has a turn in the next one', async () => {
  const files = { a: {}, b: english }
  const { silent, lists, device } = await unlisted(
    useFixture(),
    files,
    silently,
  )
  const { play: _, ...unnamed } = byItself
  expect(await device(unnamed)).toMatchObject({ ms: LIST, url: urlOf('b') })
  // Nobody can tell whether this is the same play: it waits again.
  expect(await device(unnamed)).toMatchObject({ ms: LIST, url: urlOf('b') })
  expect(lists()).toBe(2)
  silent.clear()
  expect(await device(unnamed)).toMatchObject({ ms: 0, url: urlOf('a') })
})

test('once no key is left that can bring it, the file is passed over for the play', async () => {
  const files = { a: { neverReady: true }, b: english }
  const { box, device } = await unlisted(useFixture(), files, silently, [
    'real-debrid',
    'torbox',
  ])
  box.hooks.set('torrents/createtorrent', refusedBy(400, 'DOWNLOAD_TOO_LARGE'))
  expect(await device(byItself)).toMatchObject({ ms: LIST, url: urlOf('b') })
  box.hooks.clear()
  expect(await device(byItself)).toMatchObject({ ms: 0, url: urlOf('b') })
  expect(box.fetched).toEqual([])
})

test('the list has its 7.5 s after a file that took 3 s', async () => {
  const files = { d: held, a: { quality: '720p' }, b: english }
  const { rd, slow, left, device } = await unlisted(
    useFixture(),
    files,
    silently,
  )
  slow.set('link d', 3000)
  rd.hooks.set('unrestrict/link', () => {
    rd.hooks.delete('unrestrict/link')
    return rejected(451, 35)
  })
  expect(await device(byItself)).toMatchObject({
    ms: 3000 + LIST,
    url: urlOf('b'),
  })
  expect(left()).toEqual([])
})

test.each([
  // What is left of the request is more than that, and then less.
  { spent: 3000, ms: 3000 + LIST },
  { spent: 9000, ms: ALL },
])(
  'the list has its 7.5 s, or what is left of the request after $spent ms',
  async ({ spent, ms }) => {
    for (const [, body] of HOW) {
      made++
      const { slow, left, device } = await unlisted(
        useFixture(),
        { a: {}, b: english },
        (at) => {
          at.slow.clear()
          silently(at)
        },
      )
      slow.set('torrents', spent)
      const play = { ...byItself, ...body }
      const first = await device(play)
      expect(first.ms).toBe(ms)
      expect(
        first.failures ?? { [first.advance!.fileId]: 'file_stalled' },
      ).toEqual({
        [idOf('a')]: 'file_stalled',
      })
      // In steps the next request has it when the time of this one is over.
      const last = first.url
        ? first
        : await device({ ...play, failedFiles: [idOf('a')] })
      expect(last).toMatchObject({ url: urlOf('b') })
      expect(left()).toEqual([])
    }
  },
)

test.each([
  ['English ready', english],
  ['another of hers ready', lower],
])(
  'a list that comes whole just as the time ends has one outcome alone: %s',
  async (_, b) => {
    for (const [pages, page] of [
      [1, LIST],
      [4, LIST / 4],
    ] as const) {
      made++
      const files = { a: {}, b }
      const { added, left, device } = await unlisted(
        useFixture(),
        files,
        ({ rd, slow }) => {
          if (pages > 1) rd.hooks.set('torrents', () => void (rd.others = 5000))
          slow.set('torrents', page)
        },
      )
      const answer = await device(byItself)
      expect(answer).toMatchObject({ ms: LIST, status: 200 })
      const plays = answer.url === urlOf('a')
      await vi.advanceTimersByTimeAsync(60_000)
      expect(added()).toEqual(plays ? ['add a'] : [])
      expect(left()).toHaveLength(plays ? 1 : 0)
    }
  },
)

test('an add that began in time is a slow file as any other, and nothing is added after it', async () => {
  for (const [b, answer] of [
    // It takes the place of a slow file of hers only as the time ends (#4669).
    [english, { status: 200, ms: ALL, url: urlOf('b') }],
    [{ name: english.name }, { status: 502, ms: ALL }],
    [lower, { status: 200, ms: LIST, url: urlOf('b') }],
  ] as const) {
    made++
    const files = { a: {}, b }
    const { added, left, device } = await unlisted(
      useFixture(),
      files,
      ({ slow, silent }) => {
        slow.set('torrents', 7000)
        silent.add('add a')
      },
    )
    expect(await device(byItself)).toMatchObject(answer)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(added()).toEqual(['add a'])
    expect(left()).toEqual([])
  }
})

test.each(HOW)(
  'one play waits 7.5 s in all for an account that says nothing, however many files and heights need its list: %s',
  async (_, body) => {
    const quality = '720p'
    const files = {
      a: { quality },
      c: { quality },
      d: { quality: '480p' },
      e: { quality: '360p' },
      b: { ...english, quality },
    }
    const { left, lists, device } = await unlisted(
      useFixture(),
      files,
      silently,
    )
    const picked = {
      ...byItself,
      ...body,
      ...HELD_720,
      browser: undefined,
      step: 'step' in body || undefined,
      marksAudio: true,
    }
    let failedFiles: string[] = []
    let waited = 0
    let url: string | undefined
    for (let n = 0; n < 8 && !url; n++) {
      const answer = await device({ ...picked, failedFiles })
      waited += answer.ms
      url = answer.url
      failedFiles = leavesOut(failedFiles, answer)
    }
    expect({ waited, url }).toEqual({ waited: LIST, url: urlOf('b') })
    expect(lists()).toBe(1)
    expect(left()).toEqual([])
  },
)

test('what one play passed over is not left out of another one: another person, another title or no name', async () => {
  const files = { a: {}, b: english }
  const { silent, device } = await unlisted(useFixture(), files, silently)
  expect(await device(byItself)).toMatchObject({ url: urlOf('b') })
  silent.clear()
  expect(await device(byItself)).toMatchObject({ url: urlOf('b') })
  const { play: _, ...unnamed } = byItself
  for (const other of [
    { ...byItself, attendees: ['iara'] },
    { ...byItself, film: 'tt9000101' },
    unnamed,
  ])
    expect(await device(other)).toMatchObject({ ms: 0, url: urlOf('a') })
})

type Lists = () => Response | Promise<Response>
const FAILED: [string, Lists][] = [
  ['fails', () => rejected(503, 25)],
  ['is refused for too many requests', () => rejected(429, 34)],
  ['gets no answer', () => Promise.reject(new TypeError('no route'))],
  ['is no list', () => Response.json({ odd: true })],
  ['names an entry with no id', () => Response.json([{ hash: 'x' }])],
]
test.each(
  FAILED.flatMap(([how, lists]) =>
    HOW.map(([steps, body]) => ({ how, lists, steps, body })),
  ),
)(
  'a list that $how is as one that says nothing, at once: $steps',
  async ({ lists, body }) => {
    const files = { a: {}, b: english }
    const { left, device, rd, asked } = await unlisted(
      useFixture(),
      files,
      () => rd.hooks.set('torrents', lists),
    )
    const play = { ...byItself, ...body }
    expect(await device(play)).toMatchObject({
      status: 200,
      ms: 0,
      url: urlOf('b'),
      failures: { [idOf('a')]: 'file_stalled' },
    })
    expect(left()).toEqual([])
    expect(await device(play)).toMatchObject({ url: urlOf('b') })
    expect(asked).not.toContain('torrents')
  },
)

// The end of the search among the files that name no language (#4864) meets the
// 7.5 s: 9 seconds and six files for the whole play.
test.each(HOW)(
  'a silent list takes its 7.5 s once from the 9 s of the files that name no language, and English plays: %s',
  async (_, body) => {
    const unstated = { name: 'Filme 1080p', language: 'por' }
    const files = { a: unstated, c: unstated, d: unstated, b: english }
    const { left, lists, device } = await unlisted(
      useFixture(),
      files,
      silently,
    )
    let spent = 0
    const failedFiles: string[] = []
    let answer
    for (let asked = 0; asked < 9; asked++) {
      answer = await device({ ...byItself, ...body, failedFiles })
      spent += answer.ms
      if (!answer.advance) break
      failedFiles.push(answer.advance.fileId)
    }
    expect(answer).toMatchObject({ url: urlOf('b') })
    expect(spent).toBe(LIST)
    expect(lists()).toBe(1)
    expect(left()).toEqual([])
  },
)

// Every file takes longer than half of the time, as with a slow connection to the
// debrid (#4669): the first one is not let go of when the next one begins, and the
// first that opens plays.
const ASKS: [string, object][] = [
  ['the app', stepped],
  ['the site', { ...stepped, browser: true }],
  ['the page of a TV and Cast', { browser: true, pressed: true, waits: true }],
  ['an older client', {}],
  ['a player after another file failed', recovering],
]
const linksOf = (asked: readonly string[]) =>
  asked.filter((name) => name.startsWith('link'))

test.each(
  ASKS.flatMap(([who, body]) =>
    [8000, 10_000, 14_000].map((ms) => ({ who, body, ms })),
  ),
)(
  'every link takes $ms ms: $who plays the best file as soon as it opens',
  async ({ body, ms }) => {
    for (const files of [{ a: held, b: lower }, abc]) {
      made++
      const { slow, device } = await casa(useFixture(), files)
      for (const letter of 'abc') slow.set(`link ${letter}`, ms)
      const answer = await device(body)
      expect(answer).toMatchObject({ status: 200, ms, url: urlOf('a') })
      expect(answer.failures).toBeUndefined()
      // The third has no turn: the second takes all that is left.
      expect(linksOf(answer.asked)).toEqual(['link a', 'link b'])
    }
  },
)

test('one file that two keys are slow with plays through the first that opens it', async () => {
  const { slow, device } = await casa(
    useFixture(),
    { a: bothKeys },
    { services: ['real-debrid', 'torbox'] },
  )
  slow.set('link a', 10_000)
  slow.set('torbox requestdl', 10_000)
  expect(await device()).toMatchObject({ ms: 10_000, url: urlOf('a') })
})

test('the second of two slow files plays when it opens first, and each is asked for once', async () => {
  const { rd, slow, device } = await casa(useFixture(), abc)
  slow.set('link a', 12_000)
  slow.set('link b', 3000)
  const played = await device()
  expect(played).toMatchObject({
    ms: HALF + 3000,
    url: urlOf('b'),
    failures: { [idOf('a')]: 'file_stalled' },
  })
  const each = ['torrents', 'info a', 'link a', 'info b', 'link b']
  expect(played.asked).toEqual(each)
  expect([...rd.torrents.keys()]).toEqual(['KEPTa', 'KEPTb', 'KEPTc'])
})

test('the file that loses changes nothing in the account, and is neither refused nor held against its key', async () => {
  const { rd, slow, deaf, asked, answerLate, device } = await casa(
    useFixture(),
    { a: {}, b: { quality: '720p' } },
  )
  for (const letter of 'ab') slow.set(`link ${letter}`, 10_000)
  // It does not hear that nobody waits, and answers then.
  deaf.add('link b')
  expect(await device()).toMatchObject({ ms: 10_000, url: urlOf('a') })
  const account = () =>
    [...rd.torrents].map(([id, { hash, selected }]) => [id, hash, selected])
  // The second was added as its turn came, as ever, and stays.
  const before = account()
  expect(before.map(([, hash]) => hash)).toEqual([hashOf('a'), hashOf('b')])
  answerLate('link b')
  await vi.advanceTimersByTimeAsync(60_000)
  expect(account()).toEqual(before)
  const adds = asked.filter((name) => name.startsWith('add'))
  expect(adds).toEqual(['add a', 'add b'])
  expect(asked.some((name) => name.startsWith('delete'))).toBe(false)
  expect(said('account_down')).toEqual([])
  slow.clear()
  expect(await device(byHand('b'))).toMatchObject({ ms: 0, url: urlOf('b') })
})

const PT = { audio: 'pt-BR' }
test.each([
  ['after the error', lower, undefined],
  ['after the error, one of them held back', english, undefined],
  ['after she leaves', lower, 9000],
  ['after she leaves, one of them held back', english, 9000],
] as const)('files that open %s change nothing', async (_, other, leaves) => {
  const { rd, silent, deaf, asked, answerLate, stuck, site } = await casa(
    useFixture(),
    { a: held, b: other },
  )
  for (const letter of 'ab') {
    silent.add(`link ${letter}`)
    deaf.add(`link ${letter}`)
  }
  const tab = new AbortController()
  const asking = site({ ...stepped, ...PT }, tab.signal).catch(() => 'left')
  await stuck()
  await vi.advanceTimersByTimeAsync(HALF)
  while (!asked.includes('link b')) await new Promise(setImmediate)
  await vi.advanceTimersByTimeAsync((leaves ?? ALL) - HALF)
  if (leaves) tab.abort()
  for (let turns = 0; turns < 40; turns++) await new Promise(setImmediate)
  for (const letter of 'ab') answerLate(`link ${letter}`)
  expect(await asking).not.toMatchObject({ status: 200 })
  const [entries, times] = [[...rd.torrents.keys()], asked.length]
  await vi.advanceTimersByTimeAsync(60_000)
  expect(asked).toHaveLength(times)
  expect([...rd.torrents.keys()]).toEqual(entries)
})

test.each(ASKS.slice(0, 4))(
  'hers never opens and one in another language is ready: %s has that one as the time ends, and not before',
  async (_, body) => {
    const { silent, slow, asked, answerLate, device } = await casa(
      useFixture(),
      { a: held, b: english },
    )
    silent.add('link a')
    slow.set('link b', 3000)
    const answer = await device({ ...body, ...PT })
    expect(answer).toMatchObject({
      status: 200,
      ms: ALL,
      url: urlOf('b'),
      failures: { [idOf('a')]: 'file_stalled' },
    })
    expect(linksOf(answer.asked)).toEqual(['link a', 'link b'])
    // Hers comes when the other one plays.
    answerLate('link a')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(asked).toEqual(answer.asked)
  },
)

test('hers wins over one in another language that opened before it, until the last moment', async () => {
  const next = { held: true, refused: true, quality: '720p' }
  const each: Record<string, File>[] = [
    { a: held, b: english },
    // The next of hers fails at once, and English has its turn.
    { a: held, c: next, b: english },
  ]
  for (const files of each) {
    made++
    const { refuses, slow, asked, device } = await casa(useFixture(), files)
    refuses.add('link c')
    slow.set('link a', 14_900)
    const body = { browser: true, ...PT }
    expect(await device(body)).toMatchObject({ ms: 14_900, url: urlOf('a') })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(asked.some((name) => name.startsWith('delete'))).toBe(false)
  }
})

test('one in another language that is not ready as the time ends has no more', async () => {
  const { silent, slow, device } = await casa(useFixture(), {
    a: held,
    b: english,
  })
  silent.add('link a')
  slow.set('link b', 9000)
  expect(await device({ ...stepped, ...PT })).toMatchObject({
    status: 502,
    ms: ALL,
    error: 'provider_unavailable',
  })
})

test.each([
  ['she picked a voice', { ...stepped, requestedAudio: 'pt-BR' }, english],
  ['she picked the file', byHand('a'), english],
  [
    'she picked the file last time',
    { ...stepped, preferredFile: idOf('a'), pickedFile: true },
    english,
  ],
  ['the account lacks it', stepped, { name: 'Film English 1080p' }],
])(
  'no other language is opened beside hers when %s',
  async (_, body, other) => {
    const { silent, device } = await casa(useFixture(), { a: held, b: other })
    silent.add('link a')
    const { asked, ms } = await device({ ...PT, ...body })
    expect(ms).toBe(ALL)
    expect(asked.filter((name) => name.endsWith(' b'))).toEqual([])
  },
)

// What the debrid downloads (#5084) beside a slow file.
const COMING = {
  status: 'downloading',
  selected: [1],
  progress: 40,
  speed: 9e6,
}
test('one in another language that the debrid still downloads is not what she waits for', async () => {
  const { rd, silent, device } = await casa(useFixture(), {
    a: held,
    b: english,
  })
  rd.torrents.set('KEPTb', { hash: hashOf('b'), ...COMING })
  silent.add('link a')
  for (const body of [stepped, { browser: true, waits: true, pressed: true }]) {
    const answer = await device({ ...body, ...PT, play: `coming-${made}` })
    expect(answer).toMatchObject({
      status: 502,
      ms: ALL,
      error: 'provider_unavailable',
    })
    expect(JSON.stringify(answer)).not.toContain(idOf('b'))
  }
})

test('one in another language that the debrid still downloads is waited for once hers was refused', async () => {
  const { rd, slow, device } = await casa(useFixture(), { a: held, b: english })
  rd.torrents.set('KEPTb', { hash: hashOf('b'), ...COMING })
  slow.set('link a', 9000)
  rd.hooks.set('unrestrict/link', () => rejected(451, 35))
  const body = { browser: true, waits: true, pressed: true, ...PT }
  expect(await device(body)).toMatchObject({
    status: 409,
    ms: 9000,
    error: 'preparing',
    fileId: idOf('b'),
  })
})

test.each([
  ['its state', 'info a', { status: 409, error: 'preparing' }],
  // It is there, and slow to open: the answer says why, as ever.
  ['its link', 'link a', { status: 502, error: 'provider_unavailable' }],
])(
  'a file of hers that she waits for is waited for still when %s has no answer, and none in another language plays',
  async (_, hangs, answer) => {
    const { rd, silent, device } = await casa(useFixture(), {
      a: held,
      b: english,
    })
    const play = { browser: true, waits: true, ...PT, play: `waits-${made}` }
    rd.torrents.set('KEPTa', { hash: hashOf('a'), ...COMING })
    const waits = { status: 409, error: 'preparing', fileId: idOf('a') }
    expect(await device({ ...play, pressed: true })).toMatchObject(waits)
    rd.torrents.set('KEPTa', {
      hash: hashOf('a'),
      status: 'downloaded',
      selected: [1],
    })
    silent.add(hangs)
    expect(await device({ ...play, waiting: true })).toMatchObject(answer)
  },
)

const STEPLESS = { browser: true, pressed: true, waits: true }
test.each([
  ['hang', undefined],
  ['take 16 s', 16_000],
] as const)(
  'two of hers that %s: the one in another language that is ready plays as the time ends',
  async (_, ms) => {
    for (const [, body] of ASKS.slice(0, 4)) {
      made++
      const { silent, slow, device } = await casa(useFixture(), {
        a: held,
        b: lower,
        c: english,
      })
      for (const letter of 'ab')
        if (ms) slow.set(`link ${letter}`, ms)
        else silent.add(`link ${letter}`)
      const answer = await device({ ...body, ...PT })
      expect(answer).toMatchObject({ status: 200, ms: ALL, url: urlOf('c') })
      expect(answer.failures).toMatchObject({ [idOf('a')]: 'file_stalled' })
      expect(linksOf(answer.asked).toSorted()).toEqual([
        'link a',
        'link b',
        'link c',
      ])
    }
  },
)

test('three of hers that hang: the one in another language that is ready plays', async () => {
  const files = { a: held, b: lower, c: lower, d: english }
  const { silent, device } = await casa(useFixture(), files)
  for (const letter of 'abc') silent.add(`link ${letter}`)
  // The third has no turn: the time of the request is over.
  for (const body of [stepped, STEPLESS])
    expect(await device({ ...body, ...PT })).toMatchObject({
      status: 200,
      ms: ALL,
      url: urlOf('d'),
    })
})

test('one of the two of hers is refused early, and the other hangs: the one in another language plays as the time ends', async () => {
  for (const letter of ['a', 'b']) {
    made++
    const { refuses, silent, device } = await casa(useFixture(), {
      a: held,
      b: lower,
      c: english,
    })
    refuses.add(`link ${letter}`)
    silent.add(letter === 'a' ? 'link b' : 'link a')
    const answer = await device({ ...STEPLESS, ...PT })
    expect(answer).toMatchObject({ status: 200, ms: ALL, url: urlOf('c') })
  }
})

test('the second of hers that opens before the time ends wins over one held back', async () => {
  const { silent, slow, device } = await casa(useFixture(), {
    a: held,
    b: lower,
    c: english,
  })
  silent.add('link a')
  slow.set('link b', 7000)
  for (const body of [stepped, STEPLESS])
    expect(await device({ ...body, ...PT })).toMatchObject({
      ms: HALF + 7000,
      url: urlOf('b'),
    })
})

test('the next one that is ready is held back when the first was refused', async () => {
  const { refuses, silent, device } = await casa(useFixture(), {
    a: held,
    b: english,
    c: { ...english, quality: '720p' },
  })
  silent.add('link a')
  refuses.add('link b')
  const answer = await device({ ...stepped, ...PT })
  expect(answer).toMatchObject({ status: 200, ms: ALL, url: urlOf('c') })
  expect(linksOf(answer.asked)).toEqual(['link a', 'link b', 'link c'])
})

test('one of hers that is refused after its share of the time was refused, and not slow', async () => {
  const { refuses, slow, device } = await casa(useFixture(), {
    a: held,
    b: english,
  })
  slow.set('link a', 9000)
  refuses.add('link a')
  const answer = await device({ ...STEPLESS, ...PT })
  expect(answer).toMatchObject({
    status: 200,
    ms: 9000,
    url: urlOf('b'),
    rejectedFiles: [idOf('a')],
  })
  expect(answer.failures).toBeUndefined()
})

test('a quality kept from an earlier play gives way to another language as the time ends', async () => {
  const { silent, device } = await casa(useFixture(), { a: held, b: english })
  silent.add('link a')
  const kept = { ...stepped, ...PT, exactQuality: 1080 }
  expect(await device(kept)).toMatchObject({ ms: ALL, url: urlOf('b') })
  const picked = { ...kept, anyAudio: true }
  expect(await device(picked)).not.toMatchObject({ status: 200 })
})

test("the device's own peers bring hers before another language plays, which comes at once when they do not", async () => {
  const { silent, slow, device } = await casa(useFixture(), {
    a: held,
    b: english,
  })
  silent.add('link a')
  slow.set('link b', 3000)
  const app = { ...stepped, ...PT, torrents: true }
  const first = await device(app)
  expect(first).toMatchObject({
    status: 200,
    ms: ALL,
    torrent: { infoHash: hashOf('a') },
  })
  expect(first.asked).not.toContain('link b')
  // They did not.
  const next = await device({
    ...app,
    pressed: undefined,
    failedFiles: [idOf('a')],
  })
  expect(next).toMatchObject({ status: 200, ms: 3000, url: urlOf('b') })
})
