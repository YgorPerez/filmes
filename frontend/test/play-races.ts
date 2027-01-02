// Plays drawn from a seed, through the real resolver, with accounts, addons and
// links that answer, refuse or hang by the clock of the test (#6242).
import { vi } from 'vite-plus/test'
import { AddonFailure, type Addon, type Stream } from '../server/addons/stremio'
import {
  DebridFailure,
  episodeIdentity,
  type DebridClient,
} from '../server/debrid-client'
import { forgetDirectLinks } from '../server/direct-probe'
import { FileTrackChecks } from '../server/debrid-tracks'
import { closeFileTracks } from '../server/file-tracks'
import { forgetKeptLists } from '../server/kept-list'
import { playbackFile } from '../server/playback-file'
import { resolveAddon, type SourceOptions } from '../server/real-debrid'
import { forgetNumbers } from '../server/source-numbers'
import { forgetAddonAnswers } from '../server/sources'
import { audioTrack, matroska, videoTrack } from './matroska'
import { arrangeOf } from './real-clock-play'

/** How long a search lasts. */
export const SEARCH_MS = 15_000
export type Mode = 'serial' | 1 | 2 | 3
export const MODES: readonly Mode[] = ['serial', 1, 2, 3]

/** `refused` and `missing` are the service's word on the file, or a 404 of a
 * link. The other two never answer. */
type Outcome = 'plays' | 'refused' | 'missing' | 'silent entry' | 'silent open'
/** What a service says when it is asked for a file that the account does not have:
 * that it downloads it, that it has none, that the account has no free slot, asks for
 * fewer requests or is refused, or nothing. Real-Debrid tells no cache: it takes one
 * that is `ready` as it takes one to download, and only its entry tells them apart.
 * TorBox says what it has cached, and downloads anything else. */
type Added =
  | 'downloads'
  | 'ready'
  | 'missing'
  | 'full'
  | 'limited'
  | 'denied'
  | 'silent'
export type RaceFile = {
  id: string
  height: 480 | 720 | 1080 | 2160
  /** What its tracks say. */
  speaks: 'ja' | 'en' | 'none'
  /** The listing names its language, or the ranking assumed it. */
  assumed?: true
  /** The listing says nothing of its language. */
  untold?: true
  link?: true
  /** The accounts that have it. */
  heldBy: readonly number[]
  outcome: Outcome
  /** What the link, or the entry in the account, takes to answer or to refuse. */
  takes: number
  /** What the file takes to open after that. */
  opens?: number
  /** What an add takes to answer. */
  adds?: number
  /** A download when nothing else is said. */
  added?: Added
  /** An NZB, which only TorBox takes. */
  usenet?: true
  /** The season that an addon lists it under, when that is not the one asked for. */
  season?: number
}
export type Race = {
  seed: number
  step: boolean
  lastHeight?: 720 | 1080 | 2160
  /** The file that she picked. */
  picked?: string
  /** The only file that may play: she picked it in the list of this title. */
  expected?: string
  /** The only height that may play: she picked it for this play. */
  exact?: RaceFile['height']
  /** Her language is only what she prefers: another one may play last (#2703). */
  prefers?: true
  /** She accepts other languages too, and the play is at this one of them: what the
   * listing says of it will do. With none of these, only the original will. */
  accepts?: true
  /** An episode of a series, or one whose addons number it in two ways. */
  episode?: 'plain' | 'mapped'
  /** When each account says what it has, from when TorBox is asked; `shared` is a
   * key of the Finder. */
  accounts: readonly {
    service: DebridClient['service']
    at?: number
    shared?: true
  }[]
  /** When each addon answers; never without `at`. */
  addons: readonly {
    at?: number
    /** What it takes under the other numbering of the episode, from when that one is
     * asked for; as the first one when not said. */
    other?: number | 'never'
    fails?: true
    files: readonly RaceFile[]
  }[]
  /** What the page took before it asked, when that is not `STARTUP_MS`. */
  startupMs?: number
}
/** What a player takes from her tap to the request. */
const STARTUP_MS = 200

export const named = (id: string, more: Partial<RaceFile>): RaceFile => ({
  id,
  height: 1080,
  speaks: 'ja',
  heldBy: more.link ? [] : [0],
  outcome: 'plays',
  takes: 0,
  ...more,
})

/** A file, and when its addon lists it. */
export type Found = RaceFile & { listed: number }
export const filesOf = (race: Race): Found[] =>
  race.addons.flatMap(({ at, fails, files }) =>
    fails ? [] : files.map((file) => ({ ...file, listed: at ?? Infinity })),
  )

/** Whether the file plays for her, and every listing says so. */
export const isGood = (file: RaceFile) =>
  file.outcome === 'plays' &&
  file.speaks === 'ja' &&
  !file.assumed &&
  !file.untold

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

/** What a service, a link, an account or an addon takes: most of them little, and
 * some of them nearly all the time of a search, or more than a file's share. */
const SLOW = [
  0, 0, 0, 300, 1000, 2000, 3000, 4500, 5200, 6000, 7000, 8500, 10_000, 12_000,
  14_000,
] as const

/** With `isSlow`, everything that answers takes up to 14 seconds. */
export function drawRace(seed: number, isSlow = false): Race {
  const draw = draws(isSlow ? seed + 0x5105 : seed)
  const one = <A>(...of: readonly A[]) => of[Math.floor(draw() * of.length)]!
  const slow = (ms: number) => (isSlow ? one(...SLOW) : ms)
  const accounts = Array.from({ length: one(1, 1, 2) }, () => ({
    service: one('torbox' as const, 'real-debrid' as const),
    at: isSlow
      ? one<number | undefined>(0, 0, 0, one(...SLOW), undefined)
      : one<number | undefined>(0, 0, 0, 200, 900, 4000, undefined),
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
      takes: slow(one(0, 0, 100, 400, 1000)),
      ...(isSlow && { opens: one(0, 0, 0, ...SLOW), adds: one(...SLOW) }),
      added: one<Added>(
        ...(isSlow ? (['ready', 'ready', 'ready', 'ready'] as const) : []),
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
            ...(isSlow ? SLOW : []),
            ...(isSlow ? [undefined, undefined, undefined] : []),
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

export type Draw = {
  isSlow?: boolean
  /** How many of the files open as soon as they are added, from 0 to 1. */
  ready?: number
  /** The services of the accounts; each its own, when not said. */
  services?: readonly DebridClient['service'][]
  usenet?: true
  shared?: true
  episodes?: true
  /** The second addon of a long play answers after a language is searched for, or
   * never. */
  late?: true
  /** Some of the listings name no language, and some of those files are dubbed. */
  untold?: true
  /** Half of the titles were last watched at some height. */
  watched?: true
  prefers?: true
  /** Only for `drawListed`: some files are links, and the accounts take long. */
  links?: true
  slowAccounts?: true
}

/** The play with what `more` says of any of them, from draws of its own. */
function withMore(race: Race, { untold, watched, prefers }: Draw): Race {
  const draw = draws(race.seed + 0x0a11_0000)
  const quiet = (file: RaceFile): RaceFile =>
    file.assumed || draw() >= 0.35
      ? file
      : {
          ...file,
          untold: true,
          ...(draw() < 0.3 && { speaks: 'en' as const }),
        }
  const heights = [720, 1080, 2160] as const
  return {
    ...race,
    ...(prefers && { prefers }),
    ...(untold && {
      addons: race.addons.map((addon) => ({
        ...addon,
        files: addon.files.map(quiet),
      })),
    }),
    ...(watched &&
      draw() < 0.5 && { lastHeight: heights[Math.floor(draw() * 3)]! }),
  }
}

/** The play of `drawRace` with more of what the services do, from draws of its own:
 * the rest of it stays as it was. */
export function drawPlay(seed: number, more: Draw = {}): Race {
  const race = drawRace(seed, more.isSlow)
  const draw = draws(seed + 0x6242_0000)
  const { services } = more
  const accounts = (services ?? race.accounts).map((of, index) => ({
    at: 0,
    ...race.accounts[index],
    ...(typeof of === 'string' && { service: of }),
    ...(more.shared && draw() < 0.6 && { shared: true as const }),
  }))
  // An account nobody hears from leaves nothing to check beside itself.
  if (accounts.length === 1) accounts[0]!.at ??= 0
  const episode = more.episodes && (draw() < 0.5 ? 'plain' : 'mapped')
  const again = (file: RaceFile): RaceFile => {
    const usenet = more.usenet && !file.link && draw() < 0.5
    const heldBy = accounts.flatMap(({ service }, account) => {
      const isKnown = account < race.accounts.length
      const isHeld = isKnown ? file.heldBy.includes(account) : draw() < 0.4
      const isOpen = !file.link && !(usenet && service !== 'torbox')
      return isHeld && isOpen ? [account] : []
    })
    return {
      ...file,
      heldBy,
      ...(usenet && { usenet }),
      ...(more.ready !== undefined &&
        draw() < more.ready && { added: 'ready' as const }),
      ...(episode === 'mapped' && draw() < 0.5 && { season: 2 }),
    }
  }
  const drawn: Race = {
    ...race,
    accounts,
    ...(episode && { episode }),
    addons: race.addons.map((addon) => ({
      ...addon,
      files: addon.files.map(again),
    })),
  }
  return withMore(drawn, more)
}

/** A play with up to twelve files, most of them to download, from addons that take
 * their time, and with accounts that may be slow to say what they have. */
export function drawLong(seed: number, more: Draw = {}): Race {
  const draw = draws(seed + 0x1242_0000)
  const one = <A>(...of: readonly A[]) => of[Math.floor(draw() * of.length)]!
  const { services = [one('torbox' as const, 'real-debrid' as const)] } = more
  const accounts = services.map((service) => ({
    service,
    at: one(0, 0, 300, 900, 1400, 2000, 4000),
    ...(more.shared && draw() < 0.6 && { shared: true as const }),
  }))
  const episode = more.episodes && (draw() < 0.3 ? 'plain' : 'mapped')
  const letters = 'abcdef0123456789'.split('')
  const ready = more.ready ?? 0.2
  const file = (): RaceFile => {
    const usenet = more.usenet && draw() < 0.3
    const isOdd = draw() < 0.2
    return {
      id: letters.shift()!,
      height: one(720, 720, 1080, 1080, 1080, 2160),
      speaks: draw() < 0.9 ? 'ja' : 'en',
      heldBy: services.flatMap((service, account) =>
        draw() < (service === 'torbox' ? ready : ready / 4) &&
        !(usenet && service !== 'torbox')
          ? [account]
          : [],
      ),
      outcome: isOdd ? one('refused', 'missing', 'silent open') : 'plays',
      takes: one(0, 100, 400, 1000),
      adds: one(ADD_MS, ADD_MS, 600, 1000),
      added: draw() < ready ? 'ready' : 'downloads',
      ...(usenet && { usenet }),
      ...(episode === 'mapped' && draw() < 0.5 && { season: 2 }),
    }
  }
  const many = one(2, 4, 6, 8, 10, 12)
  const first = one(1, 0.8, 0.5)
  const files = Array.from({ length: many }, file)
  const split = Math.ceil(many * first)
  const drawn: Race = {
    seed,
    step: draw() < 0.5,
    ...(episode && { episode }),
    accounts,
    addons: [
      { at: one(0, 300, 500, 1500), files: files.slice(0, split) },
      {
        at: more.late
          ? one<number | undefined>(
              8300,
              8700,
              9000,
              9300,
              9600,
              12_000,
              undefined,
            )
          : one<number | undefined>(0, 600, 3000, 5000, 8000, undefined),
        files: files.slice(split),
      },
    ],
  }
  return withMore(drawn, more)
}

const ACCOUNTS = [100, 200, 300, 400, 700, 1000] as const
const SLOW_ACCOUNTS = [...ACCOUNTS, 1600, 2500, 5000] as const
/** An ordinary play: a list of up to thirteen files, some of them cached, some with no
 * language in the listing, and an account and an addon that take a little. Each of
 * its numbers is that of the review of #6258. */
export function drawListed(seed: number, more: Draw = {}): Race {
  let state = (seed * 2654435761 + 777) >>> 0 || 1
  const draw = () => {
    state ^= state << 13
    state >>>= 0
    state ^= state >>> 17
    state ^= state << 5
    state >>>= 0
    return state / 2 ** 32
  }
  for (let i = 0; i < 6; i++) draw()
  const one = <A>(...of: readonly A[]) => of[Math.floor(draw() * of.length)]!
  const { services = ['torbox' as const] } = more
  const accounts = services.map((service) => ({
    service,
    at: one(...(more.slowAccounts ? SLOW_ACCOUNTS : ACCOUNTS)),
    ...(more.shared && { shared: true as const }),
  }))
  const many = 2 + Math.floor(draw() * 12)
  const cached = draw() * 0.8
  const letters = '0123456789abcdef'.split('')
  const episode = more.episodes && (draw() < 0.6 ? 'plain' : 'mapped')
  const dubbed = draw() < 0.4 ? 0.5 : 0.15
  const file = (): RaceFile => {
    const usenet = more.usenet && draw() < 0.3
    const link = more.links && draw() < 0.2
    const ready = draw() < cached
    const bad = draw()
    const says = draw()
    const speaks =
      draw() < dubbed ? one<RaceFile['speaks']>('en', 'en', 'en', 'none') : 'ja'
    const isUntold = says < 0.3 || (speaks === 'none' && says < 0.8)
    const isAssumed = !isUntold && (says < 0.4 || speaks === 'none')
    const isHeld = (service: string) =>
      service === 'torbox' ? ready : !usenet && ready && draw() < 0.15
    const good = bad < 0.12 ? ('silent open' as const) : ('plays' as const)
    const known = bad < 0.1 ? ('missing' as const) : good
    return {
      id: letters.shift()!,
      height: one(480, 720, 720, 1080, 1080, 1080, 2160, 2160),
      speaks,
      ...(isUntold && { untold: true as const }),
      ...(isAssumed && { assumed: true as const }),
      ...(link && { link: true as const }),
      heldBy: link
        ? []
        : services.flatMap((service, account) =>
            isHeld(service) ? [account] : [],
          ),
      outcome: bad < 0.06 ? 'refused' : known,
      takes: one(100, 200, 300, 600),
      opens: one(0, 100, 300),
      adds: one(150, 250, 400),
      added: ready ? 'ready' : 'downloads',
      ...(usenet && { usenet }),
      ...(episode === 'mapped' && draw() < 0.4 && { season: 2 }),
    }
  }
  const files = Array.from({ length: many }, file)
  const cut = Math.ceil(many * one(1, 0.7, 0.5, 0.3))
  return {
    seed,
    step: draw() < 0.5,
    ...(episode && { episode }),
    ...(more.prefers && { prefers: true }),
    ...(draw() < 0.15 && { lastHeight: one(720 as const, 1080, 2160) }),
    accounts,
    addons: [
      { at: one(200, 500, 900, 1500), files: files.slice(0, cut) },
      {
        at: one<number | undefined>(
          ...(more.late
            ? [8300, 8700, 9000, 9300, 9600, 12_000, undefined]
            : [400, 800, 1500, 3000, 6000, 9000, undefined]),
        ),
        files: files.slice(cut),
      },
    ],
  }
}

/** A few low files that an account has, of which the first may never answer and some
 * have tracks that name no language, whatever the listing says: the reserve reads one
 * before the play comes to it. */
export function drawUnread(seed: number, more: Draw = {}): Race {
  const draw = draws(seed + 0x0904_0000)
  const one = <A>(...of: readonly A[]) => of[Math.floor(draw() * of.length)]!
  const { services = [one('torbox' as const, 'real-debrid' as const)] } = more
  const letters = 'abcdef'.split('')
  const file = (isFirst: boolean): RaceFile => ({
    id: letters.shift()!,
    height: one(480, 720, 720, 720, 1080),
    speaks: isFirst || draw() < 0.3 ? 'ja' : one('none', 'none', 'en'),
    ...one<Partial<RaceFile>>({}, { untold: true }, { assumed: true }),
    heldBy: [...services.keys()],
    outcome:
      draw() < (isFirst ? 0.8 : 0.1)
        ? one('silent open', 'silent entry')
        : 'plays',
    takes: one(0, 100, 400),
    opens: one(0, 200, 1000),
  })
  const files = Array.from({ length: one(2, 2, 3, 4) }, (_, at) => file(!at))
  return {
    seed,
    step: draw() < 0.5,
    ...(more.prefers && { prefers: true }),
    ...(draw() < 0.5 && { episode: 'plain' }),
    accounts: services.map((service) => ({
      service,
      at: one(0, 300, 300, 900),
    })),
    addons: [
      { at: one(0, 300, 300, 600), files },
      { at: one<number | undefined>(0, 300, 4000, undefined), files: [] },
    ],
  }
}

/** A play of one file, or of one height, that she picked, or of neither: most of the files are in no
 * account, the links are slow to answer, and the addons of an episode number it in two
 * ways, each in its own time. */
export function drawPicked(seed: number): Race {
  const draw = draws(seed + 0x0c12_0000)
  const one = <A>(...of: readonly A[]) => of[Math.floor(draw() * of.length)]!
  const services = one<readonly DebridClient['service'][]>(
    ['torbox'],
    ['real-debrid'],
    ['torbox', 'real-debrid'],
  )
  const episode = one<Race['episode']>('mapped', 'mapped', 'mapped', undefined)
  const letters = 'abcdef0123456789'.split('')
  const file = (): RaceFile => {
    const link = draw() < 0.5
    const isOther = episode === 'mapped' && draw() < 0.5
    return {
      id: letters.shift()!,
      height: one(720, 1080, 1080, 2160),
      speaks: draw() < 0.85 ? 'ja' : 'en',
      ...(link && { link: true as const }),
      heldBy: link ? [] : [...services.keys()].filter(() => draw() < 0.15),
      outcome: one<Outcome>('plays', 'missing', 'refused', 'silent open'),
      takes: link ? one(300, 2000, 2000, 4500, 7000) : one(0, 400),
      opens: one(0, 300),
      added: one<Added>('downloads', 'missing', 'missing', 'full', 'silent'),
      ...(isOther && { season: 2 }),
    }
  }
  const addons = Array.from({ length: one(2, 2, 3) }, () => ({
    at: one<number | undefined>(0, 200, 200, 1500, 4000, 8000, undefined),
    other: one<number | 'never'>(0, 1500, 1500, 4000, 8000, 'never'),
    files: Array.from({ length: one(0, 1, 1, 2) }, file),
  }))
  addons[0]!.at ??= 200
  if (!addons.some(({ files }) => files.length)) addons[0]!.files.push(file())
  const asks = one('picked', 'picked', 'expected', 'exact', 'nothing')
  // Half of the plays go back to a torrent that no account has, which only the other
  // numbering lists, while a slow link of the first one is asked.
  const goesBack = episode === 'mapped' && asks === 'picked' && draw() < 0.5
  if (goesBack)
    addons[0] = {
      at: 200,
      other: one<number>(0, 1500, 1500, 4000),
      files: [
        { ...file(), season: 2, link: undefined, heldBy: [] },
        named(letters.shift()!, {
          link: true,
          outcome: one('plays', 'missing', 'silent open'),
          takes: one(1000, 2000, 2000, 4500, 7000),
        }),
      ],
    }
  const files = addons.flatMap((addon) => addon.files)
  return {
    seed,
    step: draw() < 0.5,
    ...(draw() < 0.3 && { prefers: true }),
    ...(episode && { episode }),
    ...(asks === 'picked' && {
      picked: goesBack ? files[0]!.id : one(...files).id,
    }),
    ...(asks === 'expected' && { expected: one(...files).id }),
    ...(asks === 'exact' && { exact: one(...files).height }),
    // A slow account keeps the clock going, whatever the play does.
    accounts: services.map((service) => ({ service, at: one(0, 0, 250, 900) })),
    addons,
  }
}

/** How long TorBox has to say what is cached; then nobody knows. */
export const CACHE_MS = 1500
/** What an add takes. */
export const ADD_MS = 200
/** How long Real-Debrid is asked about a file that it downloads, and how long when
 * the first look at it is enough. */
const LOOKS_MS = 2000
const LOOK_MS = 500
const REFUSALS = {
  missing: 'file_not_found',
  full: 'account_full',
  limited: 'account_limited',
  denied: 'account_refused',
  silent: 'account_down',
} as const

const ADDRESS = 'https://93.184.215.14/'
const CDN = 'https://cdn.example/'
const ASKED = { film: 'tt0063350' }
const EPISODES = {
  plain: { ...ASKED, season: 1, episode: 3 },
  mapped: { film: 'tt7441658', season: 5, episode: 13 },
}
const NAMES = { plain: 'Show.S01E03.mkv', mapped: 'Black.Clover.S05E13.mkv' }
const nameOf = ({ season }: RaceFile, { episode }: Pick<Race, 'episode'>) => {
  if (season !== undefined) return 'Black Clover 183.mkv'
  return episode ? NAMES[episode] : 'film.mkv'
}
const streamOf = (
  file: RaceFile,
  race: Pick<Race, 'episode'> = {},
): Stream => ({
  ...(file.usenet && {
    kind: 'usenet' as const,
    nzb: ADDRESS + file.id + '.nzb',
  }),
  hash: file.id.repeat(40),
  index: 0,
  filename: nameOf(file, race),
  audio: file.untold ? [] : [file.assumed ? 'ja' : file.speaks],
  ...(file.assumed && { assumedAudio: true as const, ambiguousAudio: true }),
  resolution: file.height,
  seeds: 10,
  addons: ['fake'],
  ...(file.link && {
    direct: { url: ADDRESS + file.id + '.mkv', showsAddon: () => false },
  }),
})
export const raceId = (file: RaceFile) => playbackFile(streamOf(file))

/** What the track of a file says of its language. */
const TAGS = { ja: 'jpn', en: 'eng', none: 'und' }

const headerOf = (language: string) =>
  matroska([
    videoTrack('V_MPEG4/ISO/AVC', 1920, 1080),
    audioTrack({ codec: 'A_AAC', language }),
  ])

/** What a play asked for, and when. A `read` is of the tracks of a file. */
type Work = {
  kind: 'inventory' | 'list' | 'link' | 'entry' | 'open' | 'read' | 'add'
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
  /** The files that a service was left to download. */
  downloads: string[]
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

/** How many waits a play begins while its clock stands still, and how many times it
 * arranges its files, at most. One that goes round on what is settled already never
 * lets a timer run: the whole server would stop with it. The second needs no wait to
 * be seen, for a list that is arranged again for nothing has none. */
const MOST_WAITS = 20_000
const MOST_TURNS = 2000
/** How many times a play asks one account what it has, at most: once for each list. One
 * that asks on each turn waits for the account, and its clock goes on. */
const MOST_ASKED = 40
function turnsCounted() {
  let isStuck = false
  /** What a play that goes round waits for from then on: it may go on after an error. */
  const never = new Promise<never>(() => {})
  /** Whether it is within `most` while the clock stands still. */
  const counter = (most: number) => {
    let turns = 0
    let at = 0
    return () => {
      const now = Date.now()
      if (now !== at) turns = 0
      at = now
      if (++turns > most) isStuck = true
      return turns <= most
    }
  }
  const race = Promise.race.bind(Promise)
  const waits = counter(MOST_WAITS)
  const raced = vi.spyOn(Promise, 'race').mockImplementation((some) => {
    return waits() ? race(some) : never
  })
  const arrange = arrangeOf()
  const turns = counter(MOST_TURNS)
  const arranged = vi
    .spyOn(FileTrackChecks.prototype, 'arrange')
    .mockImplementation(function (this: FileTrackChecks<never, never>, files) {
      if (!turns()) throw new Error('goes round without a wait')
      return arrange.call(this, files)
    })
  const asked = new Map<number, number>()
  return {
    /** An account is asked what it has. */
    asks(account: number) {
      const times = (asked.get(account) ?? 0) + 1
      asked.set(account, times)
      if (times > MOST_ASKED) isStuck = true
    },
    /** Ends a play that is stuck, where each list begins: not all of them wait for
     * an account. */
    begins() {
      if (isStuck) throw new Error('goes round without a wait')
    },
    isStuck: () => isStuck,
    restore: () => {
      raced.mockRestore()
      arranged.mockRestore()
    },
  }
}

/** More than a server remembers an add. */
const FORGOTTEN_MS = 12 * 3_600_000
let plays = 0

type Around = {
  play: string
  race: Race
  files: ReadonlyMap<string, RaceFile>
  working: <A>(one: Omit<Work, 'from'>, done: () => Promise<A>) => Promise<A>
  turns: ReturnType<typeof turnsCounted>
  downloads: Map<string, string>
}
/** An account that answers as its service does. */
function fakeClient(
  { service, at, shared }: Race['accounts'][number],
  account: number,
  { play, race, files, working, turns, downloads }: Around,
): DebridClient {
  const said = after(at)
  /** Whether TorBox answers a cache check in the time that one has. */
  const isCacheTold = async () =>
    Promise.race([
      after(at).then(() => true),
      after(CACHE_MS).then(() => false),
    ])
  const isTorBox = service === 'torbox'
  const mine = (signal: AbortSignal) => ({ service, account, signal })
  /** No two plays have an entry of one name. */
  const entryOf = (id: string, kind: string) =>
    [play, account, kind, id].join('-')
  const fileIn = (entry: string) => files.get(entry.at(-1)!)!
  const isAdded = (entry: string) => entry.includes('-added-')
  const isHeld = (file: RaceFile) => file.heldBy.includes(account)
  const held = () => [...files.values()].filter(isHeld)
  const added = new Set<string>()
  const placeOf = (file: RaceFile) => ({
    position: 0,
    link: CDN + file.id + '.mkv',
    episodeIdentity: episodeIdentity(nameOf(file, race)),
  })
  const read = (entry: string, signal: AbortSignal) => {
    const file = fileIn(entry)
    return working(
      { kind: 'entry', file: file.id, ...mine(signal) },
      async () => {
        await after(file.outcome === 'silent entry' ? undefined : file.takes)
        if (file.outcome === 'refused') throw new DebridFailure('file_refused')
        if (file.outcome === 'missing')
          throw new DebridFailure('file_not_found')
        return placeOf(file)
      },
    )
  }
  const notReady = (isGoing = false) =>
    new DebridFailure('file_not_ready', {
      ...(isGoing && { reading: { state: 'going' } }),
      ...(!isGoing && { reason: 'no_source' }),
    })
  /** The entry of a file that the account did not have. */
  const addedEntry = ({ hash }: { hash: string }, signal: AbortSignal) => {
    const {
      id,
      added: answer = 'downloads',
      adds = ADD_MS,
    } = files.get(hash[0]!)!
    return working({ kind: 'add', file: id, ...mine(signal) }, async () => {
      const entry = entryOf(id, 'added')
      const isTaken = answer === 'downloads' || answer === 'ready'
      // It is asked for now, whether the play hears of it or not.
      if (isTorBox && isTaken) downloads.set(entry, id)
      await after(answer === 'silent' ? undefined : adds)
      if (!isTaken) throw new DebridFailure(REFUSALS[answer])
      added.add(entry)
      return entry
    })
  }
  const isReady = (entry: string) =>
    !isAdded(entry) || (!isTorBox && fileIn(entry).added === 'ready')
  return {
    service,
    account: play + '-' + String(account),
    kinds: isTorBox ? ['torrent', 'usenet'] : ['torrent'],
    checksCache: isTorBox,
    get converted() {
      turns.begins()
      return undefined
    },
    ...(shared && { cachedOnly: true as const }),
    held: (signal, listed) =>
      working({ kind: 'inventory', ...mine(signal) }, async () => {
        turns.asks(account)
        // TorBox is asked about the files, and names no entry of them.
        const asked =
          isTorBox && new Set((await listed()).map(({ hash }) => hash[0]!))
        if (asked && !(await isCacheTold()))
          return Object.assign(new Map<string, string>(), {
            unknown: new Set([...asked].map((id) => id.repeat(40))),
          })
        if (!asked) await said
        return new Map(
          held()
            .filter(({ id }) => !asked || asked.has(id))
            .map(({ id }) => [
              id.repeat(40),
              isTorBox ? '' : entryOf(id, 'held'),
            ]),
        )
      }),
    contents: async () => undefined,
    ...(!isTorBox && {
      torrents: (signal: AbortSignal) =>
        working({ kind: 'list' as const, ...mine(signal) }, async () => {
          await said
          const entries = new Map(
            held().map(({ id }) => [id.repeat(40), entryOf(id, 'held')]),
          )
          for (const entry of added)
            entries.set(fileIn(entry).id.repeat(40), entry)
          return { ids: new Set(entries.values()), entries }
        }),
    }),
    add: async (source, signal) => {
      if (!isTorBox) return { id: await addedEntry(source, signal) }
      const file = files.get(source.hash[0]!)!
      if (!isHeld(file)) throw notReady()
      return { id: entryOf(file.id, 'held') }
    },
    ...(isTorBox && !shared && { fetch: addedEntry }),
    state: async (entry, signal) => {
      const isNew = isAdded(entry)
      const place = isNew ? undefined : await read(entry, signal)
      return { isNew, file: () => place }
    },
    ready: async (entry, _, signal, { mayPrepare, atOnce } = {}) => {
      if (isReady(entry)) return read(entry, signal)
      const { id } = fileIn(entry)
      if (!isTorBox) {
        // Real-Debrid fetches what is chosen in the entry, and says so later.
        if (mayPrepare && !(await mayPrepare()))
          throw new DebridFailure('file_not_found')
        if (added.has(entry)) downloads.set(entry, id)
        await working({ kind: 'entry', file: id, ...mine(signal) }, () =>
          after(atOnce ? LOOK_MS : LOOKS_MS),
        )
      }
      throw notReady(true)
    },
    open: ({ link }, signal) => {
      const file = files.get(link!.slice(-5, -4))!
      const { id, outcome, opens = 0 } = file
      return working({ kind: 'open', file: id, ...mine(signal) }, async () => {
        await after(outcome === 'silent open' ? undefined : opens)
        const { position, episodeIdentity: names } = placeOf(file)
        return { url: link!, position, episodeIdentity: names }
      })
    },
    remove: async ({ id }) => {
      added.delete(id)
      downloads.delete(id)
    },
  }
}

/** Plays it, and fails the test if the play went round without a wait, whatever it
 * ended with: no answer of its own says so. */
export async function runRace(race: Race, mode: Mode): Promise<Outcomes> {
  const turns = turnsCounted()
  try {
    const played = await raced(race, mode, turns)
    if (turns.isStuck())
      throw new Error(`seed ${String(race.seed)} goes round without a wait`)
    return played
  } finally {
    turns.restore()
  }
}

async function raced(
  race: Race,
  mode: Mode,
  turns: ReturnType<typeof turnsCounted>,
): Promise<Outcomes> {
  forgetKeptLists()
  forgetDirectLinks()
  forgetAddonAnswers()
  forgetNumbers()
  vi.clearAllTimers()
  // That takes the clock back to where it was first set.
  vi.setSystemTime(Date.now() + (plays + 1) * FORGOTTEN_MS)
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
        init.method === 'HEAD' ? null : headerOf(TAGS[file.speaks]),
        { headers: { 'content-type': 'video/x-matroska' } },
      )
    const { signal } = init
    if (!url.startsWith(ADDRESS))
      return working({ kind: 'read', file: file.id, signal }, async () =>
        reply(),
      )
    return working(
      { kind: init.method === 'HEAD' ? 'link' : 'read', file: file.id, signal },
      async () => {
        const answers = !file.outcome.startsWith('silent')
        await after(answers ? file.takes : undefined)
        return file.outcome === 'plays'
          ? reply()
          : new Response(null, { status: 404 })
      },
    )
  })
  /** What each service was asked to download, by entry, until it is removed. */
  const downloads = new Map<string, string>()
  const clients = race.accounts.map((account, index) =>
    fakeClient(account, index, {
      play,
      race,
      files,
      working,
      turns,
      downloads,
    }),
  )
  const from = race.addons.map(
    ({ at, other, fails, files: listed }, index): Addon => {
      const answer = after(at).then(() => {
        if (fails) throw new AddonFailure('addon_unavailable')
        return listed
      })
      // A play that ends first never asks for it.
      answer.catch(() => undefined)
      return {
        name: 'addon-' + String(index),
        streams: async ({ season }) => {
          const isOther = season === 2
          if (isOther && other !== undefined)
            await after(other === 'never' ? undefined : other)
          const files = isOther && other !== undefined ? listed : await answer
          return files
            .filter((file) => isOther === (file.season === 2))
            .map((file) => streamOf(file, race))
        },
      }
    },
  )
  const picked = race.picked && files.get(race.picked)
  const expected = race.expected && files.get(race.expected)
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
        // As `sourceOptions`, for a film too. A mapped episode asks for the proof in
        // the resolver, whatever she prefers.
        ...(!race.prefers && {
          requestedAudio: 'ja',
          onlyAudio: true,
          verifyOriginal: !race.accepts,
        }),
        play,
        startupMs: race.startupMs ?? STARTUP_MS,
        capabilities: { skipUnplayable: true },
        step: race.step || undefined,
        failedFiles: race.step ? new Set(failedFiles) : undefined,
        links: [...links],
        lastHeight: race.lastHeight,
        ...(picked && { pickedFile: true, preferredFile: raceId(picked) }),
        ...(expected && { expectedFile: raceId(expected) }),
        ...(race.exact && { exactQuality: race.exact, anyAudio: true }),
        ...(mode !== 'serial' && { preparationWidth: mode }),
      }
      const asked = now()
      const found = await resolveAddon(
        { ...(race.episode ? EPISODES[race.episode] : ASKED), from: next },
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
  let over: Pick<Outcomes, 'at' | 'file' | 'error' | 'preparing'> | undefined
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
  return {
    ...over,
    rejected: [...rejected],
    work,
    downloads: [...new Set(downloads.values())],
    longest,
  }
}

/** When an account says that it has the file, or an addon that the link is there;
 * never when none does. */
export const toldAt = (
  { accounts }: Race,
  { heldBy, link, listed }: Found,
): number =>
  link
    ? listed
    : Math.max(
        listed,
        Math.min(
          ...heldBy.map((account) => {
            const { service, at = Infinity } = accounts[account]!
            // TorBox is asked of every list, and only for so long.
            if (service !== 'torbox') return at
            return at > CACHE_MS ? Infinity : listed + at
          }),
        ),
      )

/** When an unstated file is opened no more (#4864), and when TorBox may be asked for
 * a download although something did not answer. */
const SEARCHED_MS = 9000
const LAST_CALL_MS = 13_000

/** A download that TorBox was asked for while a file that was ready played later, or
 * was left untried. */
export type EarlyDownload = {
  file: string
  at: number
  ready: string
  why: 'plays' | 'left'
}
/** The downloads that a play began too early (#6242). There is none in the play of a
 * file that she picked, and one of the last call is none when what is ready did not
 * answer before it. */
export function earlyDownloads(
  race: Race,
  { work, file: played }: Pick<Outcomes, 'work' | 'file'>,
): EarlyDownload[] {
  if (race.picked) return []
  const files = filesOf(race)
  // Only what the tracks say will do: with the original alone, and in an episode with
  // two numberings.
  const needsProof = !race.prefers || race.episode === 'mapped'
  return work.flatMap(({ kind, service, file, from: at }) => {
    if (kind !== 'add' || service !== 'torbox') return []
    const before = work.filter((its) => its.file && its.from <= at)
    const hasSearched = before.some(({ kind }) => kind !== 'add')
    return files.flatMap((one): EarlyDownload[] => {
      const { id, untold, assumed, speaks, link } = one
      const told = toldAt(race, one)
      if (id === file || told > at) return []
      const tries = before.filter((its) => its.file === id)
      const isSilent = tries.some(({ to = Infinity }) => to >= at)
      if (at >= LAST_CALL_MS && (told >= LAST_CALL_MS || isSilent)) return []
      // A dubbed one has its turn only once no original opens (#2703).
      const isRead = before.some(
        (its) => its.kind === 'read' && its.file === id && its.to! <= at,
      )
      const isDub =
        speaks !== 'ja' && (isRead || (speaks === 'en' && !untold && !assumed))
      if (id === played?.id)
        return isDub ? [] : [{ file: file!, at, ready: id, why: 'plays' }]
      const isOver =
        needsProof &&
        at >= SEARCHED_MS &&
        (!link || ((untold || assumed) && hasSearched))
      return one.outcome === 'plays' &&
        speaks === 'ja' &&
        !tries.length &&
        !isOver
        ? [{ file: file!, at, ready: id, why: 'left' }]
        : []
    })
  })
}
