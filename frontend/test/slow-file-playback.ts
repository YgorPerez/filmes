import { beforeEach, onTestFinished, vi } from 'vite-plus/test'
import {
  setHouseholdPlatformKey,
  setPlatformKey,
  type DebridService,
} from '@filmes/engine'
import { type Fixture } from '../../packages/engine/test/fixture.ts'
import { asAdmin } from '../../packages/engine/test/data/accounts.ts'
import { closeCheckEntries } from '../server/check-entries'
import { closeFileTracks } from '../server/file-tracks'
import { forgetKeyFailures } from '../server/key-rests'
import { forgetKeptLists } from '../server/kept-list'
import { forgetOutsideFailures } from '../server/outside-failure'
import { playbackFile } from '../server/playback-file'
import { pairedDevice, saveDebrid, tvCasa, tvOrigin, tvOwner } from './finder'
import { hashOf, realDebrid, rejected, type Listed } from './real-debrid'
import { fakeTorBox, refusedBy, type TorBoxFile } from './torbox'
import { tvPairing, tvRequest } from '../src/platform/households'

/** A link's host is public. */
vi.mock('node:dns/promises', async (original) => ({
  ...(await original<typeof import('node:dns/promises')>()),
  lookup: async () => [{ address: '93.184.215.14', family: 4 }],
}))

// A file the debrid is slow to open, and the one after it (#4673). The clock is
// the test's: it only goes on while a request that gets no answer waits.

const film = { household: tvCasa, film: 'tt9000102', attendees: ['bruno'] }
export const stepped = {
  pressed: true,
  waits: true,
  step: true,
  failedFiles: [] as string[],
}
/** What a player asks after another file failed. */
export const recovering = { step: true, failedFiles: ['gone'] }
export const idOf = (letter: string) =>
  playbackFile({ hash: hashOf(letter), index: 0 })
export const urlOf = (letter: string) => `https://cdn.example/${letter}1.mkv`
export const viaTorBox = (letter: string) =>
  `https://cdn.example/${letter}/film/0`
export const byHand = (letter: string) => ({
  manual: true,
  expectedFile: idOf(letter),
  from: 0,
  failedFiles: [],
})

export const sequence = { made: 0 }
let logged: string[]
beforeEach(() => {
  sequence.made++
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

export type File = Listed & TorBoxFile & { held?: boolean }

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
export async function casa(
  fixture: Fixture,
  files: Record<string, File>,
  {
    services = ['real-debrid'],
    links = [],
  }: { services?: DebridService[]; links?: string[] } = {},
) {
  const { api, engine, deviceToken } = await pairedDevice(fixture)
  for (const service of services)
    await saveDebrid(engine, service, `fake-${service}-${sequence.made}`)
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
    deliveryAttempt?: string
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
    outcome: (body: object) => api('desfecho', deviceToken, body),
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
      const key = `fake-lent-${sequence.made}`
      await engine.run(setPlatformKey({ service: 'real-debrid', key }), as)
      await engine.run(
        setHouseholdPlatformKey({ household: tvCasa, enabled: true }),
        as,
      )
    },
  }
}
export const held = { held: true }
export const lower = { held: true, quality: '720p' }

export const abc = { a: held, b: lower, c: lower }
export const HALF = 7500
export const ALL = 15_000
export const said = (what: string) =>
  logged.filter((line) => line.includes(what))

/** Her pick in Qualidade, over a film that plays. */
export const picks4K = { ...stepped, exactQuality: 2160, anyAudio: true }

export const bothKeys = { held: true, cached: true }
export const english = { held: true, name: 'Film English 1080p' }
/** The first file is of both keys: one says nothing of it, and the other refuses
 * it, `after` so long. `first` is the one asked first. */
export async function silentAndRefused(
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
export const ORDERS = [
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
export const TV = { browser: true }
export const HELD_720 = {
  ...TV,
  exactQuality: 720,
  anyAudio: true,
  failedFiles: [],
}

export const picks720 = { ...stepped, exactQuality: 720, anyAudio: true }
export const sd = { held: true, quality: '480p' }
export const hd = { ...bothKeys, quality: '720p' }

type Copy = (typeof LAST_COPY)[number]
/** What a client that picked 720p does with each answer, until a file or the
 * end. `a` is its first copy, which is slow, as the ones `slow` names are. */
export async function playsPicked(
  fixture: Fixture,
  copy: Copy,
  body: object,
  left: Record<string, File>,
  slow: readonly string[] = [],
) {
  sequence.made++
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

export const PICKS: [string, object][] = [
  ['the web', { ...picks720, browser: true }],
  ['the app', picks720],
  ['Cast', HELD_720],
  ['Cast in a voice she picked', { ...HELD_720, requestedAudio: 'pt' }],
]
/** The last copy of 720p is slow with the only key, or with one of two of which
 * the other refuses it. */
export const LAST_COPY = ['single', 'silent', 'refused'] as const
