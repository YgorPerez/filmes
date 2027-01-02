// Plays drawn from a seed, through the real resolver, with accounts, addons and
// links that answer, refuse or hang by the clock of the test (#6242).
import { vi } from 'vite-plus/test'
import { AddonFailure, type Addon, type Stream } from '../server/addons/stremio'
import { DebridFailure, type DebridClient } from '../server/debrid-client'
import { forgetDirectLinks } from '../server/direct-probe'
import { closeFileTracks } from '../server/file-tracks'
import { forgetKeptLists } from '../server/kept-list'
import { playbackFile } from '../server/playback-file'
import { resolveAddon, type SourceOptions } from '../server/real-debrid'
import { forgetNumbers } from '../server/source-numbers'
import { forgetAddonAnswers } from '../server/sources'
import { audioTrack, matroska, videoTrack } from './matroska'

/** How long a search lasts. */
export const SEARCH_MS = 15_000
export type Mode = 'serial' | 1 | 2 | 3
export const MODES: readonly Mode[] = ['serial', 1, 2, 3]

/** `refused` and `missing` are the service's word on the file, or a 404 of a
 * link. The other two never answer. */
type Outcome = 'plays' | 'refused' | 'missing' | 'silent entry' | 'silent open'
/** What a service says when it is asked to add the file: that it downloads it, that
 * it has none, that the account has no free slot, asks for fewer requests or is
 * refused, or nothing. */
type Added = 'downloads' | 'missing' | 'full' | 'limited' | 'denied' | 'silent'
export type RaceFile = {
  id: string
  height: 480 | 720 | 1080 | 2160
  /** What its tracks say. */
  speaks: 'ja' | 'en'
  /** The listing names its language, or the ranking assumed it. */
  assumed?: true
  link?: true
  /** The accounts that have it. */
  heldBy: readonly number[]
  outcome: Outcome
  takes: number
  /** A download when nothing else is said. */
  added?: Added
}
export type Race = {
  seed: number
  step: boolean
  lastHeight?: 720 | 1080 | 2160
  /** The file that she picked. */
  picked?: string
  /** When each account says what it has. */
  accounts: readonly { service: DebridClient['service']; at?: number }[]
  /** When each addon answers; never without `at`. */
  addons: readonly { at?: number; fails?: true; files: readonly RaceFile[] }[]
}

/** A repeatable draw of numbers from 0 up to 1 (mulberry32). */
function draws(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let mixed = Math.imul(state ^ (state >>> 15), state | 1)
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61)
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32
  }
}

export function drawRace(seed: number): Race {
  const draw = draws(seed)
  const one = <A>(...of: readonly A[]) => of[Math.floor(draw() * of.length)]!
  const accounts = Array.from({ length: one(1, 1, 2) }, () => ({
    service: one('torbox' as const, 'real-debrid' as const),
    at: one<number | undefined>(0, 0, 0, 200, 900, 4000, undefined),
  }))
  // An account nobody hears from leaves nothing to check beside itself.
  if (accounts.length === 1) accounts[0]!.at ??= 0
  const letters = 'abcdef0123456789'.split('')
  const file = (): RaceFile => {
    const link = draw() < 0.3
    const ours = draw() < 0.85
    const outcome = one<Outcome>(
      'plays',
      'plays',
      'plays',
      'refused',
      'missing',
      'silent entry',
      'silent open',
    )
    return {
      id: letters.shift()!,
      height: one(480, 720, 720, 1080, 1080, 2160, 2160),
      speaks: ours ? 'ja' : 'en',
      ...(draw() < 0.1 && { assumed: true as const }),
      ...(link && { link: true as const }),
      heldBy: link ? [] : [...accounts.keys()].filter(() => draw() < 0.6),
      outcome,
      takes: one(0, 0, 100, 400, 1000),
      added: one<Added>(
        'downloads',
        'downloads',
        'downloads',
        'downloads',
        'missing',
        'missing',
        'full',
        'limited',
        'denied',
        'silent',
      ),
    }
  }
  const addons = Array.from({ length: one(1, 2, 2, 3) }, (_, index) => ({
    at:
      index === 0
        ? one(0, 0, 300)
        : one<number | undefined>(
            0,
            300,
            600,
            1500,
            4000,
            9000,
            undefined,
            undefined,
          ),
    ...(index > 0 && draw() < 0.1 && { fails: true as const }),
    files: Array.from({ length: one(1, 1, 2, 2, 3) }, file),
  }))
  const files = addons.flatMap((addon) => addon.files)
  return {
    seed,
    step: draw() < 0.5,
    ...(draw() < 0.1 && { picked: one(...files).id }),
    ...(draw() < 0.2 && { lastHeight: one(720 as const, 1080, 2160) }),
    accounts,
    addons,
  }
}

/** What an add takes. */
export const ADD_MS = 200
const ADDED = {
  downloads: 'file_not_ready',
  missing: 'file_not_found',
  full: 'account_full',
  limited: 'account_limited',
  denied: 'account_refused',
  silent: 'account_down',
} as const

const ADDRESS = 'https://93.184.215.14/'
const CDN = 'https://cdn.example/'
const streamOf = (file: RaceFile): Stream => ({
  hash: file.id.repeat(40),
  index: 0,
  filename: 'film.mkv',
  audio: [file.assumed ? 'ja' : file.speaks],
  ...(file.assumed && { assumedAudio: true as const, ambiguousAudio: true }),
  resolution: file.height,
  seeds: 10,
  addons: ['fake'],
  ...(file.link && {
    direct: { url: ADDRESS + file.id + '.mkv', showsAddon: () => false },
  }),
})
export const raceId = (file: RaceFile) => playbackFile(streamOf(file))

const headerOf = (language: string) =>
  matroska([
    videoTrack('V_MPEG4/ISO/AVC', 1920, 1080),
    audioTrack({ codec: 'A_AAC', language }),
  ])

/** What a play asked for, and when. */
type Work = {
  kind: 'inventory' | 'link' | 'entry' | 'open' | 'add'
  file?: string
  service?: string
  /** Which of the accounts. */
  account?: number
  from: number
  to?: number
  signal?: AbortSignal | null
}
export type Outcomes = {
  /** When the play ended, in milliseconds of its own clock. */
  at: number
  /** The file that plays; none after an error or a download. */
  file?: RaceFile
  error?: string
  preparing?: true
  rejected: string[]
  work: Work[]
  /** What the longest of its requests took. */
  longest: number
}

/** Until `ms` of the clock of the test, or never. */
const after = (ms: number | undefined) =>
  ms === undefined
    ? new Promise<never>(() => {})
    : ms > 0
      ? new Promise<void>((resolve) => setTimeout(resolve, ms))
      : Promise.resolve()

/** One clock for everything a play waits for; `restore` gives the real back. */
export function raceClock() {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'],
  })
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
    const ends = new AbortController()
    setTimeout(
      () => ends.abort(new DOMException('Timeout', 'TimeoutError')),
      ms,
    )
    return ends.signal
  })
  return () => {
    timeout.mockRestore()
    vi.useRealTimers()
  }
}

let plays = 0
export async function runRace(race: Race, mode: Mode): Promise<Outcomes> {
  forgetKeptLists()
  forgetDirectLinks()
  forgetAddonAnswers()
  forgetNumbers()
  vi.clearAllTimers()
  const play = 'race-' + String(plays++)
  const began = Date.now()
  const now = () => Date.now() - began
  const files = new Map(
    race.addons.flatMap(({ files }) => files).map((file) => [file.id, file]),
  )
  const work: Work[] = []
  async function working<A>(one: Omit<Work, 'from'>, done: () => Promise<A>) {
    const entry: Work = { ...one, from: now() }
    work.push(entry)
    const ends = Promise.withResolvers<never>()
    const stop = () => ends.reject(one.signal?.reason)
    if (one.signal?.aborted) stop()
    one.signal?.addEventListener('abort', stop, { once: true })
    try {
      return await Promise.race([done(), ends.promise])
    } finally {
      entry.to = now()
    }
  }
  vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
    const url = String(input)
    const file = files.get(url.slice(-5, -4))!
    const reply = () =>
      new Response(
        init.method === 'HEAD'
          ? null
          : headerOf(file.speaks === 'ja' ? 'jpn' : 'eng'),
        { headers: { 'content-type': 'video/x-matroska' } },
      )
    if (!url.startsWith(ADDRESS)) return reply()
    return working(
      { kind: 'link', file: file.id, signal: init.signal },
      async () => {
        const answers = !file.outcome.startsWith('silent')
        await after(answers ? file.takes : undefined)
        return file.outcome === 'plays'
          ? reply()
          : new Response(null, { status: 404 })
      },
    )
  })
  const said = new Map<number, Promise<void>>()
  const clients = race.accounts.map(({ service, at }, account) => {
    said.set(account, after(at))
    const refusal = (file: RaceFile) =>
      new DebridFailure(
        file.outcome === 'refused' ? 'file_refused' : 'file_not_found',
      )
    const entryOf = (id: string) => {
      const file = files.get(id)!
      return { position: 0, link: CDN + file.id + '.mkv' }
    }
    async function read(id: string, signal: AbortSignal) {
      const file = files.get(id)!
      return working(
        { kind: 'entry', file: id, service, account, signal },
        async () => {
          await after(file.outcome === 'silent entry' ? undefined : file.takes)
          if (file.outcome === 'refused' || file.outcome === 'missing')
            throw refusal(file)
          return entryOf(id)
        },
      )
    }
    const fetched = (source: { hash: string }, signal: AbortSignal) =>
      working(
        { kind: 'add', file: source.hash[0]!, account, signal },
        async () => {
          const { added = 'downloads' } = files.get(source.hash[0]!)!
          await after(added === 'silent' ? undefined : ADD_MS)
          throw new DebridFailure(ADDED[added])
        },
      )
    const client: DebridClient = {
      service,
      account: play + '-' + String(account),
      kinds: ['torrent'],
      checksCache: service === 'torbox',
      held: (signal) =>
        working({ kind: 'inventory', service, account, signal }, async () => {
          await said.get(account)
          return new Map(
            [...files.values()]
              .filter(({ heldBy }) => heldBy.includes(account))
              .map(({ id }) => [id.repeat(40), id]),
          )
        }),
      contents: async () => undefined,
      add: fetched,
      ...(service === 'torbox' && { fetch: fetched }),
      state: async (id, signal) => {
        const entry = await read(id, signal)
        return { isNew: false, file: () => entry }
      },
      ready: async (id, _, signal) => read(id, signal),
      open: (opened, signal) => {
        const id = opened.link!.slice(-5, -4)
        return working(
          { kind: 'open', file: id, service, account, signal },
          async () => {
            await after(
              files.get(id)!.outcome === 'silent open' ? undefined : 0,
            )
            return { url: opened.link!, position: 0 }
          },
        )
      },
      remove: async () => {},
    }
    return client
  })
  const from = race.addons.map(({ at, fails, files: listed }, index): Addon => {
    const answer = after(at).then(() => {
      if (fails) throw new AddonFailure('addon_unavailable')
      return listed.map(streamOf)
    })
    // A play that ends first never asks for it.
    answer.catch(() => undefined)
    return { name: 'addon-' + String(index), streams: () => answer }
  })
  const picked = race.picked && files.get(race.picked)
  const failedFiles = new Set<string>()
  const links: string[] = []
  const rejected = new Set<string>()
  let longest = 0
  async function playing(): Promise<
    Pick<Outcomes, 'file' | 'error' | 'preparing'>
  > {
    for (let next = 0; ;) {
      const options: SourceOptions = {
        language: 'ja',
        original: ['ja'],
        requestedAudio: 'ja',
        play,
        step: race.step || undefined,
        failedFiles: race.step ? new Set(failedFiles) : undefined,
        links: [...links],
        lastHeight: race.lastHeight,
        ...(picked && { pickedFile: true, preferredFile: raceId(picked) }),
        ...(mode !== 'serial' && { preparationWidth: mode }),
      }
      const asked = now()
      const found = await resolveAddon(
        { film: 'tt0063350', from: next },
        clients,
        options,
        async () => null,
        from,
      )
      longest = Math.max(longest, now() - asked)
      if (found instanceof Response) throw new Error('refused')
      for (const id of found.rejectedFiles ?? []) rejected.add(id)
      const url = found.url ?? found.link?.url
      if (url) return { file: files.get(url.slice(-5, -4)) }
      const { advance } = found
      if (!advance) {
        if (found.error === 'preparing') return { preparing: true }
        return { error: found.error ?? 'nothing' }
      }
      // A player waits for a download, and goes on after anything else.
      if (advance.reason === 'preparing') return { preparing: true }
      if (!advance.slow) rejected.add(advance.fileId)
      if (advance.remaining <= 0 || failedFiles.has(advance.fileId))
        return { error: advance.reason }
      failedFiles.add(advance.fileId)
      for (const id of found.rejectedFiles ?? []) failedFiles.add(id)
      links.push(...advance.links)
      next = advance.next
    }
  }
  let over: Omit<Outcomes, 'rejected' | 'work' | 'longest'> | undefined
  const end = playing().then(
    (answer) => (over = { ...answer, at: now() }),
    (error: unknown) => (over = { error: 'threw ' + String(error), at: now() }),
  )
  for (;;) {
    // What was there already comes to its end before the clock moves.
    for (let i = 0; i < 12 && !over; i++) await new Promise(setImmediate)
    if (over || now() > 6 * SEARCH_MS) break
    if (vi.getTimerCount()) await vi.advanceTimersToNextTimerAsync()
    else break
  }
  over ??= { error: 'never ended', at: now() }
  for (let i = 0; i < 3; i++) await new Promise(setImmediate)
  void end
  closeFileTracks()
  return { ...over, rejected: [...rejected], work, longest }
}
