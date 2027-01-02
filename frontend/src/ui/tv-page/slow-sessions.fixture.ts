// Whole plays on a TV and on a Chromecast, drawn by a seed (#6252): the videos
// that are open share one network that varies, a link expires, a copy breaks or
// has no sound, and the device may have one decoder. The clock is the test's.
import { vi } from 'vite-plus/test'
import { playbackStarts } from '@filmes/finder/playback-start-gather'
import type { ReadAlignment } from '@filmes/finder/slow-change'
import controls from '../../../../packages/finder/alignment-golden.json' with { type: 'json' }
import { openStorage } from '../open-storage'
import { Reel } from '../reel.fixture'
import { CAST_CAPABILITIES, castPlays } from './cast-files'
import { titleSources } from './converted-sources'
import { Openings } from './openings'
import { videoPlayer } from './player'
import type { Answer, Profile } from './site'
import { Viewing } from './viewing'
import { readMessages } from './words'

/** `steals`: with one decoder, a second video takes it from the film; on the
 * others with one it is the second that does not open. */
export const DEVICES = {
  'TV browser, two decoders': { decoders: 2, memory: undefined },
  'TV browser, one decoder': { decoders: 1, memory: undefined },
  'Chromecast, two decoders': { decoders: 2, memory: 8, cast: true },
  'Chromecast, one decoder': { decoders: 1, memory: 2, cast: true },
} satisfies Record<
  string,
  { decoders: number; memory?: number; cast?: boolean }
>
export type Device = keyof typeof DEVICES

const STEP_S = 0.5
const LASTS_S = 150
const LONG_S = 600
/** For how long the network is good at the end of a play with picks. */
const ENDS_WELL_S = 240
/** How much a browser reads ahead, in seconds. */
const AHEAD_S = 60
/** What a file takes, in Mb for a second of film. */
const WEIGHS: Record<number, number> = { 1080: 8, 720: 4, 480: 2 }

type Copy = {
  height: number
  /** What its server sends at most, in Mb/s. */
  sends: number
  link: number
  fault?: 'breaks' | 'silent' | 'short'
}
/** What she picks by hand: a file by its place in the list, or a quality. */
type Pick = { source: number } | { quality: number }
export type Session = {
  files: Copy[]
  /** In Mb/s, for each five seconds. */
  network: number[]
  kind: 'wifi' | 'cellular'
  /** For how long a link is good, in seconds. */
  good: number
  shows: 'aligned' | 'cut' | 'nothing'
  dubbed: boolean
  steals: boolean
  held: number
  acts: Map<number, 'pause' | 'ahead' | 'back' | 'source' | 'return' | Pick>
  /** How many seconds are played. */
  lasts: number
  /** The profile's: with none, a Chromecast offers no other file. */
  ceiling?: number
  /** Nothing opens while the network brings nothing. */
  dies?: boolean
  /** It is an Episódio, which ends at this second. */
  ends?: number
}

function draws(seed: number) {
  let state = (seed * 7919 + 6252) >>> 0
  return <T>(among: readonly T[]) => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0
    return among[Math.floor((state / 2 ** 32) * among.length)]!
  }
}

export function session(seed: number): Session {
  const one = draws(seed)
  const usual = one([7, 10, 14, 20, 40])
  const waves = one([[1], [1, 1, 1, 0.5], [1, 1, 0.6, 0.3], [1, 1, 1, 1, 1, 0]])
  const copy = (): Copy => ({
    height: one([1080, 1080, 720, 720, 480]),
    sends: one([40, 40, 12, 3]),
    link: one([0, 0.5, 3, 8]),
    fault: one([
      undefined,
      undefined,
      undefined,
      undefined,
      'breaks',
      'silent',
      'short',
    ] as const),
  })
  const files = [
    { height: 1080, sends: one([4, 5.5, 7, 40]), link: 0.5 },
    ...Array.from({ length: one([1, 2, 3]) }, copy),
  ]
  const network = Array.from({ length: LASTS_S / 5 }, () => usual * one(waves))
  const acts: Session['acts'] = new Map()
  for (let act = one([0, 0, 1, 2]); act > 0; act--)
    acts.set(
      one([15, 25, 35, 50, 70, 90]),
      one(['pause', 'pause', 'ahead', 'back', 'source', 'return'] as const),
    )
  return {
    files,
    network,
    acts,
    kind: one(['wifi', 'wifi', 'wifi', 'cellular'] as const),
    good: one([Infinity, Infinity, 20]),
    shows: one(['aligned', 'aligned', 'cut', 'nothing'] as const),
    dubbed: one([false, false, false, true]),
    steals: one([true, false]),
    held: one([5, 10, 20]),
    ends: one([undefined, undefined, undefined, 60]),
    lasts: LASTS_S,
  }
}

/** Ten minutes that begin on a slow network, which gets better for good and
 * drops now and then for a moment. Each server sends at its own pace. */
export function recovery(seed: number): Session {
  const one = draws(seed + 100_000)
  const copy = (): Copy => ({
    height: one([1080, 1080, 720, 720, 480]),
    sends: one([40, 40, 12, 3]),
    link: one([0, 0.5, 3]),
    fault: one([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      'breaks',
    ]),
  })
  const files = [
    { height: 1080, sends: one([7, 40, 40, 40]), link: 0.5 },
    ...Array.from({ length: one([1, 2, 3]) }, copy),
  ]
  const slow = one([4, 5])
  const until = one([30, 45, 60, 120])
  const fast = one([12, 20, 40])
  const drops = one([0, 0.05, 0.1])
  const network: number[] = []
  while (network.length < LONG_S / 5) {
    const drop = one(Array.from({ length: 100 }, (_, i) => i / 100)) < drops
    if (network.length < until / 5) network.push(slow)
    else if (!drop) network.push(fast)
    else for (let n = one([1, 2, 4]); n > 0; n--) network.push(one([0, 2]))
  }
  return {
    files,
    network,
    acts: new Map(),
    kind: 'wifi',
    good: one([Infinity, Infinity, 20]),
    shows: one(['aligned', 'cut', 'nothing'] as const),
    dubbed: false,
    steals: one([true, false]),
    held: one([5, 10, 20]),
    lasts: LONG_S,
  }
}

/** What she picks by hand on a network that is good at first, falls a few times
 * and recovers, in ten minutes (#6253). */
export function picks(seed: number): Session {
  const one = draws(seed + 200_000)
  const copy = (): Copy => ({
    height: one([1080, 1080, 720, 720, 480]),
    sends: one([40, 40, 40, 12, 3]),
    link: one([0, 0.5, 3, 8, 14]),
    fault: one([
      ...Array.from({ length: 8 }, () => undefined),
      'breaks',
      'silent',
    ] as const),
  })
  const files = [
    { height: 1080, sends: 40, link: 0.5 },
    { height: one([1080, 1080, 720]), sends: 40, link: one([0, 0.5, 3]) },
    { height: 720, sends: 40, link: one([0, 3, 8]) },
    ...Array.from({ length: one([0, 1]) }, copy),
  ]
  const network: number[] = []
  const part = (lasts: number, sends: number) => {
    for (let n = lasts / 5; n > 0; n--) network.push(sends)
  }
  part(40, 40)
  while (network.length < (LONG_S - ENDS_WELL_S) / 5) {
    part(one([70, 100, 130]), one([1, 2, 3, 4]))
    part(one([90, 150, 200]), one([16, 20, 40]))
  }
  part(ENDS_WELL_S, 40)
  const source = { source: one([1, 2, 2]) }
  const quality = { quality: one([1080, 1080, 720]) }
  const acts: Session['acts'] = new Map<number, Pick>(
    one([
      [[10, source]],
      [[10, quality]],
      [
        [10, source],
        [20, quality],
      ],
      [
        [10, quality],
        [20, source],
      ],
    ] as [number, Pick][][]),
  )
  for (let act = one([0, 0, 1, 2]); act > 0; act--)
    acts.set(
      one([45, 52, 60, 75, 100, 180, 260, 400]),
      one(['pause', 'ahead', 'back', source, quality] as const),
    )
  return {
    files,
    network,
    acts,
    kind: one(['wifi', 'wifi', 'wifi', 'wifi', 'cellular'] as const),
    good: one([Infinity, Infinity, 20]),
    shows: one(['aligned', 'aligned', 'aligned', 'cut', 'nothing'] as const),
    dubbed: false,
    steals: one([true, false]),
    held: one([5, 10, 20]),
    lasts: network.length * 5,
    ceiling: 1080,
  }
}

type Screen = {
  reel: Reel
  video: HTMLVideoElement
  copy?: Copy
  letter: string
  /** For how long it played since it opened or jumped. */
  played: number
  stood: boolean
  error?: number
}

/** What a play came to. */
export type Result = {
  /** Seconds it should have played, and did not. */
  stood: number
  changes: number
  openings: number
  /** What the videos beside the film read, in MB. */
  beside: number
  /** Everything read, in MB. */
  read: number
  on: string
  /** What plays at the end, and whether it is what she picked last: none when
   * nothing of hers opened. */
  height: number
  hers?: boolean
  /** Seconds played above the quality that she picked, or in another file before
   * the one she picked stopped. */
  over: number
}

const letterOf = (at: number) => 'abcd'[at]!

export async function plays(given: Session, device: Device): Promise<Result> {
  const { decoders, memory, cast } = DEVICES[device] as {
    decoders: number
    memory?: number
    cast?: boolean
  }
  const connection = Object.assign(new EventTarget(), { type: given.kind })
  vi.stubGlobal('navigator', {
    connection,
    ...(memory && { deviceMemory: memory, hardwareConcurrency: 4 }),
  })
  vi.stubGlobal('innerWidth', 1920)
  vi.stubGlobal('innerHeight', 1080)
  openStorage()?.clear()
  document.body.replaceChildren()
  const clock = performance.now()
  const seconds = () => (performance.now() - clock) / 1000
  const open = new Map<HTMLVideoElement, Screen>()
  const result = {
    stood: 0,
    changes: 0,
    openings: 0,
    beside: 0,
    read: 0,
    over: 0,
  }
  const details = given.files.map(({ height }, i) => ({
    next: i + 1,
    fileId: letterOf(i).repeat(64),
    resolution: height,
    audio: ['pt-BR'],
    release: `${letterOf(i)}.H264.AAC.mp4`,
    audioEvidence: 'confirmed' as const,
    codec: 'H.264',
    channels: '2.0',
    audioCodec: 'AAC',
  }))

  const fails = (screen: Screen, code: number) => {
    screen.error = code
    screen.reel.rate = 0
    screen.video.dispatchEvent(new Event('error'))
  }
  const loads = (screen: Screen) => {
    const { video, reel } = screen
    const url = video.getAttribute('src')
    open.delete(video)
    screen.error = undefined
    if (!url) return
    result.openings++
    const [letter, asked] = url.split('@')
    screen.letter = letter!
    screen.copy = given.files['abcd'.indexOf(letter!)]!
    screen.played = 0
    reel.lasts = screen.copy.fault === 'short' ? 3000 : (given.ends ?? 5400)
    reel.from = reel.at = reel.end = 0
    reel.rate = 0
    const beside = open.size > 0
    open.set(video, screen)
    const comes = () => {
      if (video.getAttribute('src') !== url) return
      const brings = given.network[Math.floor(seconds() / 5)]
      if (given.dies && !brings) return void setTimeout(comes, 500)
      if (seconds() - Number(asked) > given.good) return fails(screen, 4)
      if (beside && open.size > decoders) {
        if (!given.steals) return fails(screen, 3)
        for (const other of open.values()) if (other !== screen) fails(other, 3)
      }
      video.dispatchEvent(new Event('loadedmetadata'))
      reel.end += 1
      video.dispatchEvent(new Event('canplay'))
    }
    setTimeout(comes, 300)
  }
  const create = document.createElement.bind(document)
  const made = vi
    .spyOn(document, 'createElement')
    .mockImplementation((name: string) => {
      if (name !== 'video') return create(name)
      const reel: Reel = new Reel(0, {
        webkitAudioDecodedByteCount: {
          get: () => (screen.copy?.fault === 'silent' ? 0 : reel.heard),
        },
      })
      const { video } = reel
      reel.paused = true
      const screen: Screen = {
        reel,
        video,
        letter: '',
        played: 0,
        stood: false,
      }
      video.play = async () => {
        reel.paused = false
        video.dispatchEvent(new Event('playing'))
      }
      video.pause = () => void (reel.paused = true)
      video.load = () => loads(screen)
      video.addEventListener('seeking', () => (screen.played = 0))
      const height = () => screen.copy?.height ?? 1080
      Object.defineProperties(video, {
        videoWidth: { get: () => Math.round((height() * 16) / 9) },
        videoHeight: { get: height },
        error: { get: () => screen.error && { code: screen.error } },
        played: {
          get: () => ({
            length: screen.played ? 1 : 0,
            start: () => 0,
            end: () => screen.played,
          }),
        },
        src: {
          set(url: string) {
            video.setAttribute('src', url)
          },
        },
      })
      return video
    })

  const read: ReadAlignment = async (video, at) => {
    if (given.shows === 'nothing') return null
    const { samples, ...rest } =
      controls[video.isConnected ? 'film' : given.shows]
    return {
      ...rest,
      language: 'pt',
      captions: null,
      continuousPcm: samples
        .map(({ pcm }, i) =>
          i === samples.length - 1 ? pcm : pcm.padEnd(250 * 8 * 4, '0'),
        )
        .join(''),
      samples: samples.map((s) => ({
        ...s,
        ms: s.ms + at,
        audioMs: s.audioMs + at,
      })),
    }
  }

  /** As the server gives them: her quality, the ones below, and then the ones
   * above. */
  const ofQuality = (quality: number) => {
    const far = ({ resolution }: { resolution: number }) =>
      resolution > quality ? resolution : quality - resolution
    return details.toSorted((a, b) => far(a) - far(b))
  }
  let place = given.ends ? 0 : 40_000
  const answers: Record<string, (body: Record<string, unknown>) => Answer> = {
    posicao: ({ position }) => {
      if (typeof position === 'number') place = position
      return { status: 200, body: { position: place, revisions: [1] } }
    },
    legendas: () => ({ status: 200, body: { subtitles: [] } }),
    resolver: ({ expectedFile, from, list, exactQuality, failedFiles }) => {
      const all = {
        sourceDetails: details,
        sources: details.map((f) => f.next),
      }
      if (list) return { status: 200, body: all }
      const found = expectedFile
        ? details.find(({ fileId }) => fileId === expectedFile)
        : exactQuality
          ? ofQuality(Number(exactQuality)).find(
              ({ fileId }) => !(failedFiles as string[]).includes(fileId),
            )
          : details[Number(from)]
      if (!found) return { status: 404, body: { error: 'no_source' } }
      const body = {
        ...found,
        url: `${found.fileId[0]}@${seconds()}`,
        sourceDetails: details,
        originalAudio: [given.dubbed ? 'en' : 'pt-BR'],
        ...(given.ends && {
          nextEpisode: { episode: 'tt9000106', season: 1, number: 6 },
        }),
      }
      return { status: 200, body }
    },
  }
  const { player, video, line } = videoPlayer()
  document.body.append(video, line)
  const starts = () =>
    new Viewing({
      openings: new Openings(),
      readMessages,
      ask: async (action, body) => {
        const answer = () =>
          answers[action]?.(body as Record<string, unknown>) ?? {
            status: 204,
            body: null,
          }
        const { fileId, next } = (answer()?.body ?? {}) as Partial<
          (typeof details)[number]
        >
        const wait = (fileId && given.files[next! - 1]?.link) || 0
        if (wait) await new Promise((done) => setTimeout(done, wait * 1000))
        // Its link is good from now on.
        return answer()
      },
      household: 'casa',
      profile: {
        person: 'bruno',
        name: 'Bruno',
        playbackProfile: {
          preferredAudioLanguage: 'pt-BR',
          fallbackAudioLanguage: 'en',
          subtitleLanguage: 'pt-BR',
          subtitleFallbacks: [],
          maxResolution: given.ceiling ?? 0,
          autoplay: true,
        },
      } as unknown as Profile,
      title: given.ends
        ? { film: 'tt9000101', episodeId: 'tt9000105', season: 1, episode: 5 }
        : { film: 'tt1' },
      starts: playbackStarts(
        (sample) => ({ id: 'one', mode: 'tv-browser', sample, events: [] }),
        () => undefined,
      ),
      player,
      readAlignment: read,
      capabilities: async () => (cast ? CAST_CAPABILITIES : {}),
      sources: (ask, body) =>
        titleSources(
          ask,
          body,
          async () => () => undefined,
          cast ? castPlays : undefined,
        ),
      kind: cast ? 'chromecast' : undefined,
      named: { title: 'Filme' },
      changed: () => undefined,
      advanced: () => undefined,
      invalidateChoices: () => undefined,
      over: () => undefined,
    })

  /** The videos that read share what the network brings. */
  const shares = (brings: number) => {
    const reads = [...open.values()].filter(
      ({ video: { preload }, reel, error }) =>
        !error &&
        reel.end > 0 &&
        preload !== 'metadata' &&
        reel.end - reel.at < AHEAD_S &&
        reel.end < reel.lasts,
    )
    for (const { reel } of open.values()) reel.rate = 0
    let left = brings
    const byNeed = reads.sort((a, b) => a.copy!.sends - b.copy!.sends)
    for (const [i, { copy, reel, video }] of byNeed.entries()) {
      const gets = Math.min(copy!.sends, left / (byNeed.length - i))
      left -= gets
      reel.rate = gets / WEIGHS[copy!.height]!
      const bytes = (gets * STEP_S) / 8
      result.read += bytes
      if (video !== player.video()) result.beside += bytes
    }
  }
  const passes = (screen: Screen) => {
    const { reel, video: each, copy } = screen
    const { at, paused } = reel
    reel.goes(!screen.error)
    reel.end = Math.min(reel.end, reel.lasts)
    const moved = reel.at - at
    if (moved > 0) {
      screen.played += moved
      if (screen.stood) each.dispatchEvent(new Event('playing'))
      each.dispatchEvent(new Event('timeupdate'))
    } else if (!paused && !screen.stood && !screen.error)
      each.dispatchEvent(new Event('waiting'))
    screen.stood = !paused && moved <= 0
    if (moved > 0 && reel.at >= reel.lasts) {
      reel.paused = true
      each.dispatchEvent(new Event('ended'))
    } else if (copy?.fault === 'breaks' && screen.played > 12) fails(screen, 2)
  }

  let viewing = starts()
  viewing.start()
  let on = ''
  let held = false
  let pausedUntil = -1
  let asked: Pick | undefined
  /** What she asked for last played, and since then the film stood. */
  let reached = false
  let stoodSince = 0
  const isHers = ({ letter, copy }: Screen) =>
    asked && 'source' in asked
      ? letter === letterOf(asked.source - 1)
      : copy!.height === asked?.quality
  try {
    await vi.advanceTimersByTimeAsync(0)
    for (let step = 0; step * STEP_S < given.lasts; step++) {
      const now = step * STEP_S
      if (now % 5 === 0) connection.dispatchEvent(new Event('change'))
      const act = given.acts.get(now)
      const at = viewing.now().position
      if (act === 'pause') {
        viewing.pause()
        pausedUntil = now + 10
      } else if (act === 'ahead') viewing.seek(at + 90_000)
      else if (act === 'back') viewing.seek(Math.max(0, at - 30_000))
      else if (act === 'source' && viewing.view().at === 'playing')
        void viewing.select('source', 2)
      else if (typeof act === 'object' && viewing.view().at === 'playing') {
        const [kind, value] = Object.entries(act)[0]!
        void viewing.select(kind as 'source' | 'quality', value)
        asked = act
        reached = false
      } else if (act === 'return') {
        await viewing.close()
        viewing = starts()
        viewing.start()
      }
      if (now === pausedUntil) viewing.play()
      shares(given.network[Math.floor(now / 5)]!)
      const film = open.get(player.video())
      const from = film?.reel.at ?? 0
      for (const screen of open.values()) passes(screen)
      const audible = [...open.values()].filter(
        ({ reel, video: { muted }, stood }) => !reel.paused && !muted && !stood,
      )
      if (audible.length > 1) throw new Error('Two audible players')
      const moved = film ? film.reel.at - from : 0
      if (film && !held && film.letter === 'a' && moved > 0) {
        film.reel.end = film.reel.at + given.held
        held = true
      }
      const { at: screen } = viewing.view()
      // A file that only trickles in plays in bits.
      if (now >= pausedUntil && screen !== 'next')
        result.stood += Math.max(0, STEP_S - moved)
      if (film && asked && moved > 0) {
        if (isHers(film)) {
          if (!reached || film.letter !== on.at(-1)) stoodSince = 0
          reached = true
        } else if (reached && !stoodSince) result.over += moved
        else if (
          reached &&
          'quality' in asked &&
          film.copy!.height > asked.quality
        )
          result.over += moved
      }
      // A film that comes in bits stands too.
      if (reached && moved < STEP_S && now >= pausedUntil) stoodSince += STEP_S
      if (film && moved > 0 && film.letter !== on.at(-1)) on += film.letter
      await vi.advanceTimersByTimeAsync(STEP_S * 1000)
    }
  } finally {
    await viewing.close()
    player.close()
    made.mockRestore()
  }
  result.changes = Math.max(0, on.length - 1)
  const last = given.files['abcd'.indexOf(on.at(-1) ?? 'a')]!
  return {
    ...result,
    on,
    height: last.height,
    hers: reached
      ? isHers({ letter: on.at(-1)!, copy: last } as Screen)
      : undefined,
  }
}
