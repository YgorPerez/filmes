// What a Relatório de falha may say (#2923). The stored report is built from this list and nothing else: a field
// that is not here is dropped, and one that is here is kept only when its value has the field's own form. A client
// is not trusted to clean what it sends. No field takes a link, a key, a cookie or an address, and the one free text,
// the file's name, loses whatever looks like one. A new field goes in this list with the narrowest form it has.

import { isFailureCode } from './codes.ts'
import { LEFT_FILE, LEFT_FILE_WORDS } from './words.ts'

/** A value in the field's form, or undefined. */
type Read<A> = (value: unknown) => A | undefined

const matching =
  (form: RegExp): Read<string> =>
  (value) =>
    typeof value === 'string' && form.test(value) ? value : undefined

const oneOf =
  <const T extends string>(values: readonly T[]): Read<T> =>
  (value) =>
    values.find((known) => known === value)

/** A whole number from 0 to `max`; a fraction is rounded. */
const upTo =
  (max: number): Read<number> =>
  (value) =>
    typeof value === 'number' && value >= 0 && value <= max
      ? Math.round(value)
      : undefined

const flag: Read<boolean> = (value) =>
  typeof value === 'boolean' ? value : undefined

/** As `upTo`, and `max` for what is over it. */
const atMost =
  (max: number): Read<number> =>
  (value) =>
    typeof value === 'number' && value > max ? max : upTo(max)(value)

/** At most `max` items; the ones out of form are left out. */
const listOf =
  <A>(read: Read<A>, max: number): Read<A[]> =>
  (value) => {
    if (!Array.isArray(value)) return undefined
    const items = value
      .slice(-max)
      .map(read)
      .filter((item) => item !== undefined)
    return items.length > 0 ? items : undefined
  }

type Fields = Readonly<Record<string, Read<unknown>>>
type Shaped<F extends Fields> = {
  readonly [K in keyof F]?: Exclude<ReturnType<F[K]>, undefined>
}

/** Only the fields named, each in its form; undefined with none. */
const shape =
  <F extends Fields>(fields: F): Read<Shaped<F>> =>
  (value) => {
    if (typeof value !== 'object' || value === null) return undefined
    const kept: Record<string, unknown> = {}
    for (const [name, read] of Object.entries(fields)) {
      const field = read((value as Record<string, unknown>)[name])
      if (field !== undefined) kept[name] = field
    }
    return Object.keys(kept).length > 0 ? (kept as Shaped<F>) : undefined
  }

const IPV4 = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g
const IPV6 = /(?:[\da-f]{0,4}:){2,}[\da-f.:]*/gi
const LINK = /\b[a-z][a-z\d+.-]*:(?:\/\/|\?)\S*/gi
/** `session=…` and `Authorization: …`, to the end: no release name has one. */
const ASSIGNED =
  /[^\s=]*=.*|\b(?:cookie|authorization|token|api[_-]?key|key|senha|password|secret)\s*:.*/gis
/** As `ASSIGNED`, in a text she writes: the value goes, and what she says
 * after it stays. */
const ASSIGNED_WORD =
  /[^\s=]+=\S*|\b(?:cookie|authorization|token|api[_-]?key|key|senha|password|secret)\s*:\s*(?:(?:bearer|basic)\s+)?\S+/gi
/** "1:02:05", where the film was. */
const CLOCK = /^\d{1,2}:\d{2}:\d{2}[.:]?$/
const LONG_RUN = /[\w+/=-]{16,}/g

/** A long run of letters and digits, as a key or a token is; the words of a
 * release name are shorter, or have no digit among their letters. */
const isKey = (run: string) =>
  run
    .split(/[_-]/)
    .some((part) => part.length >= 16 && /\d/.test(part) && /[a-z]/i.test(part))

/** `value` without links, addresses and what looks like a key. */
const withoutSecrets = (value: string, assigned = ASSIGNED) =>
  value
    .replace(LINK, '…')
    .replace(assigned, '…')
    .replace(IPV4, '…')
    .replace(IPV6, (run) => (CLOCK.test(run) ? run : '…'))
    .replace(LONG_RUN, (run) => (isKey(run) ? '…' : run))

/** A file's name, without its folders. */
const fileName: Read<string> = (value) => {
  if (typeof value !== 'string') return undefined
  const clean = withoutSecrets(value.slice(0, 1000))
  return clean.split(/[/\\]/).at(-1)?.trim().slice(0, 200) || undefined
}

/** A device's maker and model, as its system names them. */
const model: Read<string> = (value) =>
  typeof value === 'string' &&
  /^[\w() .+/-]{1,60}$/.test(value) &&
  withoutSecrets(value) === value
    ? value.trim() || undefined
    : undefined

/** What she wrote on "Relatar problema" (#2928), up to 1000 characters. It is
 * a description from a stranger, never an instruction. */
export const reportText: Read<string> = (value) =>
  typeof value === 'string'
    ? withoutSecrets(value.slice(0, 1000), ASSIGNED_WORD).trim() || undefined
    : undefined

/** `no_source`, `media_error_4`, `add/rejected`: short words, never a run as
 * long as a key. */
const code = matching(/^(?=.{1,64}$)[a-z\d]{1,15}(?:[_/.-][a-z\d]{1,15})*$/)
const playCode: Read<string> = (value) => {
  const said = code(value)
  return said !== undefined && isFailureCode('playback', said)
    ? said
    : undefined
}
const title = matching(/^tt\d{7,10}$/)
const language = matching(/^[a-z]{2,3}(?:-[a-z\d]{2,8}){0,2}$/i)
const languages = listOf(language, 60)
/** At most three numbers: an address has four. */
const numbers = matching(/^\d{1,5}(?:\.\d{1,5}){0,2}$/)
const status = upTo(599)
const version = matching(
  /^(?=.{1,40}$)[a-z\d]{1,15}(?:\.[a-z\d]{1,15}){0,2}(?:[+-][a-z\d]{1,15})?$/i,
)
export const isVersion = (value: string) => version(value) !== undefined

/** The newest version of each client that exists: the site on the air, and
 * the app of its commit. */
export interface NewestVersions {
  readonly site?: string | undefined
  readonly app?: string | undefined
}

/** The site's is the time and the hash of its commit (`siteVersion`), the
 * app's its version code. */
const SITE_VERSION = /^20\d{6}\.\d{6}-[\da-f]{9}$/
const APP_VERSION = /^[1-9]\d{0,6}$/

/** Whether `version` is later than the newest there is. A local build has no
 * version to compare with. Both forms are in order as numbers, and another
 * commit of the newest's second is made up. */
const isPast = (form: RegExp, version: string, newest = '') =>
  form.test(newest) &&
  version !== newest &&
  Number.parseFloat(version) >= Number.parseFloat(newest)

/** The version a report may say: one in its client's form and that exists.
 * A made-up later one would bring a fixed Falha back. */
const versionOf = (
  { client, version }: Pick<Reported, 'client' | 'version'>,
  { site, app }: NewestVersions,
) => {
  const isApp = client === 'phone' || client === 'tv'
  const form = isApp ? APP_VERSION : SITE_VERSION
  if (version === undefined || !form.test(version)) return undefined
  return isPast(form, version, isApp ? app : site) ? undefined : version
}
const DAY_MS = 86_400_000

/** Counts of this request only, before the resolver returned (#5350). */
const count = upTo(1_000_000)
const provider = shape({
  slot: count,
  variant: oneOf(['canonical', 'mapped']),
  state: oneOf([
    'pending',
    'empty',
    'answered',
    'failed',
    'timeout',
    'cancelled',
    'disabled',
  ]),
  cached: flag,
  limit: oneOf(['unknown', 'truncated']),
  listed: count,
  matched: count,
  byteLimit: flag,
  raw: upTo(1_048_576),
  omittedRows: upTo(1_048_576),
  unique: count,
  merged: count,
  admitted: count,
  eligible: count,
  selected: count,
})
export const discoveryOf = shape({
  providers: listOf(provider, 32),
  omittedProviders: count,
  inspections: count,
  inspected: count,
  listed: count,
  listMs: upTo(DAY_MS),
  /** The wait for the addons' lists, in both numberings (#6003). */
  listWaitMs: upTo(DAY_MS),
  resolveMs: upTo(DAY_MS),
  inventoryMs: upTo(DAY_MS),
  openMs: upTo(DAY_MS),
  /** The wait for the check of the debrid's converter, and for the links that
   * the addons open themselves (#5921). */
  converterMs: upTo(DAY_MS),
  directMs: upTo(DAY_MS),
  empty: count,
  failed: count,
  mapped: count,
  conflicts: count,
  rejected: count,
  tried: count,
  uncertain: count,
  inventory: count,
  opened: count,
  exhausted: count,
})

/** One of the last steps before the failure, oldest first. */
const anyStep = shape({
  step: code,
  discovery: discoveryOf,
  // Temporary playback diagnostics for failures 162, 163 and 164.
  converterMs: upTo(DAY_MS),
  proxyMs: upTo(DAY_MS),
  remaining: upTo(100_000),
  waitConfirmed: flag,
  resolution: upTo(10_000),
  videoMs: upTo(DAY_MS),
  catalogMs: upTo(DAY_MS),
  previousMs: upTo(DAY_MS),
  /** Milliseconds before the failure. */
  ago: upTo(DAY_MS),
  /** How long it took, in milliseconds. */
  duration: upTo(DAY_MS),
  status,
  reason: code,
  format: code,
  origin: code,
  /** The Via of the file a `pick` step left; `link` for one that has none. */
  route: oneOf(['debrid', 'torrent', 'link']),
  /** The audio or subtitle a `track` step turned to; `off` for none. */
  language,
  /** Of a `left_file` step left for its audio (#5256): the languages the play
   * looked for, the ones the listing gave the file and the ones of its tracks. */
  wanted: listOf(language, 8),
  advertised: listOf(language, 8),
  actual: listOf(language, 8),
  /** In seconds. */
  position: upTo(1_000_000),
  /** Of a `network` step (#5448): the bytes a second that the device said its
   * network brings. */
  speed: upTo(10_000_000_000),
})

/** A file left before its picture (#5013) says why from a closed list, and a
 * reason that only a later client knows is `unknown`. */
const step: typeof anyStep = (value) => {
  const kept = anyStep(value)
  if (kept?.step !== LEFT_FILE) return kept
  const { reason = 'unknown' } = kept
  const known = Object.hasOwn(LEFT_FILE_WORDS, reason)
  return { ...kept, reason: known ? reason : 'unknown' }
}

/** A line of ours, or of a package or a built file with no source map. The
 * edge writes it from the build's own maps, never from what a client says. */
const frame = shape({
  file: matching(
    /^(?=.{1,200}$)(?:[\w@$.~+()[\]-]+\/)*[\w$.~+[\]-]+\.(?:[cm]?[jt]sx?|kt|java|so)$/,
  ),
  /** Of a library of the app's (`.so`), the byte in it (#2935). */
  line: upTo(4_000_000_000),
  /** Only of a built file. */
  column: upTo(10_000_000),
  /** The function it is in. */
  name: matching(/^[\w$]{1,60}$/),
})

const network = oneOf(['wifi', 'cellular', 'wired', 'unknown'])
const openingNetwork = shape({
  network,
  connected: flag,
  validated: flag,
  metered: flag,
  // Link estimate from the OS or browser, not a transfer measurement.
  downKbps: upTo(100_000_000),
  rttMs: upTo(60_000),
})

const report = shape({
  /** Who sends it; `server` is only the server itself. */
  client: oneOf(['site', 'phone', 'tv', 'server']),
  /** What was being done: a play, a page on screen, an action of hers, or a
   * request the server was answering; of the app only (#2935), a Download and
   * a crash, told on the next opening. */
  operation: oneOf([
    'playback',
    'page',
    'action',
    'request',
    'download',
    'crash',
  ]),
  /** Why it failed, as the client's own code. */
  code,
  /** What the error said, as one of the messages every engine has. */
  reason: oneOf([
    'empty_value',
    'not_a_function',
    'not_defined',
    'not_iterable',
    'recursion',
    'storage_full',
    'database_busy',
    'database_schema',
  ]),
  /** The HTTP status that came with it. */
  status,
  /** The number the server gave the request that failed: the page's report and
   * the server's say the same one. */
  request: matching(/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/),
  /** The page's route, with its parameters' names; never the address, which
   * may carry a name or a key. */
  route: matching(/^\/[\w$/.-]{0,100}$/),
  /** Of a slow screen (#3167) or slow playback start (#4420), how long it took
   * to open or to give up, in milliseconds. */
  took: atMost(DAY_MS),
  /** Of a slow screen, by its slowest read (#4867), in milliseconds: how long
   * the server's answer took, how much of it was the server's own work, and how
   * long the screen took after it. A client that does not know one says none.
   * `serverWait` is the wait before that work, for the busy server, and `redirect`
   * what came before the page itself was asked for, out of `answer` (#5288). */
  redirect: atMost(DAY_MS),
  answer: atMost(DAY_MS),
  serverWait: atMost(DAY_MS),
  server: atMost(DAY_MS),
  after: atMost(DAY_MS),
  /** Of a screen whose UI dropped frames during active interaction
   * (`low_fps`, #4420): 1% low FPS, average FPS, worst frame time in ms, and
   * measured active window duration in ms. Then (#5290) its frames and the late
   * ones, the ms since the launch and since the screen opened, and the screen's
   * refresh rate, which only the app knows. */
  fps: shape({
    low: upTo(1000),
    mean: upTo(1000),
    worst: upTo(DAY_MS),
    ms: upTo(DAY_MS),
    frames: atMost(100_000),
    late: atMost(100_000),
    launch: atMost(DAY_MS),
    open: atMost(DAY_MS),
    refresh: upTo(1000),
  }),
  /** Where it failed, the innermost first. */
  stack: listOf(frame, 12),
  /** Of a pick in Qualidade, Voz or Fonte that found no source (`no_source`),
   * which ending it had (#4866): the file found is the film's own, its quality
   * does not take the film's place, the source left the list, the files in the
   * language ran out, or nothing that opens was found. */
  ending: oneOf([
    'same_file',
    'not_better',
    'left_list',
    'no_language',
    'nothing_found',
  ]),
  /** Of a play whose code is of its last file, how it ended (#5287): a name a
   * play may have, and the status of the answer that said so. */
  playEnd: shape({ code: playCode, status }),
  /** Of a page or an action, as it failed (#5282): whether the page was hidden
   * and whether the browser had no connection. */
  hidden: flag,
  offline: flag,
  /** How long it waited on the device before it left, in milliseconds. */
  waited: atMost(31 * DAY_MS),
  /** How many times it failed before it left. */
  times: upTo(100),
  /** The client's version, in its own form (`versionOf`). */
  version,
  film: title,
  episodeId: title,
  season: upTo(10_000),
  episode: upTo(100_000),
  file: shape({
    /** The opaque id the resolver gives a file (`playbackFile`). */
    id: matching(/^[\da-f]{64}$/),
    name: fileName,
    /** In bytes. */
    size: upTo(Number.MAX_SAFE_INTEGER),
    container: code,
    codec: code,
    audioCodec: code,
    /** The picture's height. */
    resolution: upTo(10_000),
    audio: languages,
    subtitles: languages,
    provider: code,
    route: oneOf(['debrid', 'torrent']),
    infoHash: matching(/^[\da-f]{40}$/i),
    fileIndex: upTo(100_000),
    /** What came of reading its link once, after it failed; never the link. */
    link: shape({
      readable: flag,
      status,
      type: code,
      ranges: flag,
      cache: oneOf(['answered', 'idle', 'none', 'silent']),
    }),
  }),
  /** Of a film that kept stopping (`media_paused`) or whose picture did not
   * follow it (`picture_stutter`), until she left the file or for five minutes
   * (#4057). In milliseconds: all of it together, the longest one and what
   * played. */
  stutter: shape({
    times: atMost(100_000),
    total: atMost(DAY_MS),
    longest: atMost(DAY_MS),
    played: atMost(DAY_MS),
    /** Frames on the screen, and the ones that came too late for it. */
    shown: atMost(100_000_000),
    dropped: atMost(100_000_000),
    /** Of the first stop (#5290): how long after the file began to play, what
     * it followed, the film held as it began and as it stopped, and how fast it
     * came until then, 100 being as fast as it plays. */
    first: atMost(DAY_MS),
    after: oneOf(['start', 'jump', 'change', 'subtitle']),
    heldStart: atMost(DAY_MS),
    heldStop: atMost(DAY_MS),
    pace: atMost(100_000),
  }),
  /** Of a play that is not as she asked (`missed_quality`, `missed_audio`):
   * the height she asked for, the highest listed, the highest listed in her
   * language (0 for none) and the language she hears (#4057). */
  missed: shape({
    resolution: upTo(10_000),
    listed: upTo(10_000),
    inLanguage: upTo(10_000),
    heard: language,
  }),
  /** Where the play was, in seconds. */
  position: upTo(1_000_000),
  /** The audio and the subtitle chosen; `off` for no subtitle. */
  audio: language,
  subtitle: language,
  device: shape({
    kind: oneOf(['phone', 'tablet', 'tv', 'desktop']),
    /** The app's only (#2930): a browser does not know it. */
    model,
    network,
    browser: code,
    browserVersion: numbers,
    engine: oneOf(['blink', 'webkit', 'gecko']),
    system: code,
    systemVersion: numbers,
    /** A test drives it (#5290), as the kept devices' queue marks it. */
    test: flag,
  }),
  playbackStart: shape({
    id: matching(/^[a-f0-9]{32}$/),
    movingAudioMs: upTo(DAY_MS),
    delivery: listOf(
      shape({
        attempt: count,
        firstMotionMs: upTo(DAY_MS),
        preparationMs: upTo(DAY_MS),
        upstreamMs: upTo(DAY_MS),
        proxyMs: upTo(DAY_MS),
        conversionMs: upTo(DAY_MS),
        bufferingMs: upTo(DAY_MS),
        delay: oneOf([
          'unknown',
          'preparation',
          'upstream',
          'proxy',
          'conversion',
          'buffering',
          'overlap',
        ]),
      }),
      8,
    ),
    // Decoder progress (#4323) cannot establish audible dialogue.
    movingAudio: oneOf(['observed', 'unavailable']),
    audible: oneOf(['unavailable']),
    captions: oneOf(['selected', 'off', 'unavailable']),
    cues: oneOf(['unavailable']),
    stall: oneOf(['stalled', 'recovered', 'unavailable']),
    cancelled: flag,
    retries: count,
  }),
  opening: shape({
    before: openingNetwork,
    after: openingNetwork,
    steps: listOf(step, 8),
  }),
  steps: listOf(step, 40),
})

type Reported = Exclude<ReturnType<typeof report>, undefined>
/** A Relatório de falha as it is kept. */
export type FailureReport = Reported &
  Required<Pick<Reported, 'client' | 'operation' | 'code'>> & {
    /** Someone sent it with "Relatar problema" (#2928), and what she wrote. */
    readonly button?: true
    readonly text?: string
  }

/** What may be kept of `value`, or undefined when it does not say who
 * reports, what was being done and why it failed. */
export const failureReportOf = (
  value: unknown,
  newest: NewestVersions = {},
): FailureReport | undefined => {
  const kept = report(value)
  if (!kept?.client || !kept.operation || !kept.code) return undefined
  const { client, operation, code: said, version: _, ...rest } = kept
  const from = versionOf(kept, newest)
  return {
    client,
    operation,
    code: isFailureCode(operation, said) ? said : 'error',
    ...(from && { version: from }),
    ...rest,
  }
}

/** Whether a string a client chose may be a name of ours, which a new version
 * gives a failure: short, and of few words. */
const looksOurs = (code: string) =>
  code.length <= 40 && code.split(/[_/.-]/).length <= 5

/** The code of `value` that no list has, which `failureReportOf` keeps as
 * `error`, when it looks like one of ours. */
export const unknownCodeOf = (value: unknown) => {
  const { operation, code: said } = report(value) ?? {}
  return operation && said && !isFailureCode(operation, said) && looksOurs(said)
    ? said
    : undefined
}
