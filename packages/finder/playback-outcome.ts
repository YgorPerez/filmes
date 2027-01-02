// What the web player tells the server of a play for the anonymous ranking
// aggregates (#2576): a coarse device class and network type, the provider
// that lists the file and how it arrived. Never the file, the link or who
// watches.
import type { SourceDetail } from './source-details.ts'

/** The coarse device classes and network types the anonymous history
 * compares by, and the routes a file arrives by: the server reads a report
 * against these same lists. */
export const DEVICE_CLASSES = ['phone', 'tablet', 'tv', 'desktop'] as const
/** `unknown`: the device does not say (most desktop browsers); it compares
 * only with others that do not say either. */
export const NETWORK_TYPES = ['wifi', 'cellular', 'wired', 'unknown'] as const
/** Through the Casa's debrid, or a torrent played on the device. */
export const PLAYBACK_ROUTES = ['debrid', 'torrent'] as const
export type PlaybackRoute = (typeof PLAYBACK_ROUTES)[number]

// One report per play, from the tap (#3236): how long until each stage first
// happened, for the server's counts. It says as little as an outcome does.

/** The site in a browser, or the Android app on a phone or a TV. */
export const PLAY_CLIENTS = ['site', 'app'] as const
/** `kept`: from the link or the bytes the device kept of the last play.
 * `none`: nothing was found, or it came by no route above. */
export const PLAY_ROUTES = [...PLAYBACK_ROUTES, 'kept', 'none'] as const
export type PlayRoute = (typeof PLAY_ROUTES)[number]
/** Milliseconds from the tap to the server's list, the first peer of a
 * torrent, the first bytes of the film, a player with enough of it to start,
 * and the one end of the wait, a `PLAY_ENDS`. */
export const PLAY_STAGES = [
  'list',
  'firstPeer',
  'firstBytes',
  'playerReady',
  'firstFrame',
  'awaitingTap',
  'failed',
  'left',
] as const
/** What each end says of the play. `awaitingTap`: the browser refused to
 * start by itself, so the wait ended with the player ready; the rest is hers.
 * `left`: she gave up before the first frame. */
export const PLAY_ENDS = {
  firstFrame: 'ok',
  awaitingTap: 'ok',
  failed: 'failed',
  left: 'left',
} as const
export type PlayEnd = keyof typeof PLAY_ENDS
/** What is told of a film that had started (#3245), each in a report of its
 * own: the first two by the app alone. `stalled`: how long it stood still in all, once she leaves it.
 * `switched`: how long after it began it went on from another source by
 * itself. `slow`: the same, when it left a source for arriving slower than it
 * played (#4999), by the route of the source it left. */
export const PLAY_TROUBLES = ['stalled', 'switched', 'slow'] as const
type PlayStage = (typeof PLAY_STAGES)[number]
type PlayReport = {
  route: PlayRoute
  stages: Partial<Record<PlayStage, number>>
}

/** An automatic episode may prepare one alternative after this much silence. */
export const EPISODE_IDLE_MS = 3000

/** Starting playback past this wait emits `playback/slow_start` (#4420). */
export const SLOW_START_MS = 8_000

/** How long a slow playback start waited, or undefined when fast or failed. */
export function slowStartMs(
  stage: PlayEnd,
  stages: Partial<Record<PlayStage, number>>,
): number | undefined {
  if (stage !== 'firstFrame' && stage !== 'left') return undefined
  const took = stages[stage]
  return took !== undefined && took > SLOW_START_MS ? took : undefined
}

/** Times one play at a time. Each stage counts once, the first time it
 * happens, whichever file it was of. */
export function playTimer(now: () => number = () => performance.now()) {
  let play: (PlayReport & { began: number }) | undefined
  function mark(stage: PlayStage) {
    if (play) play.stages[stage] ??= Math.round(now() - play.began)
  }
  return {
    /** The tap. While a play is on its way, another is still the same wait. */
    start() {
      play ??= { began: now(), route: 'none', stages: {} }
    },
    /** Refused on purpose, or the wait is hers: the play says nothing. */
    drop() {
      play = undefined
    },
    mark,
    /** How the file on its way comes. */
    via(route: PlayRoute) {
      if (play) play.route = route
    },
    /** The play's report, once; none when no play is being timed. */
    end(stage: PlayEnd): PlayReport | undefined {
      const ready = play?.stages.playerReady
      if (stage === 'awaitingTap' && ready !== undefined)
        play!.stages.awaitingTap = ready
      mark(stage)
      // A torrent that prepared beside the link that played.
      if (play?.route === 'debrid') delete play.stages.firstPeer
      const ended = play
      play = undefined
      return ended && { route: ended.route, stages: ended.stages }
    },
  }
}

export type PlaybackContext = {
  device: (typeof DEVICE_CLASSES)[number]
  network: (typeof NETWORK_TYPES)[number]
}

const NETWORKS: Record<string, PlaybackContext['network']> = {
  wifi: 'wifi',
  cellular: 'cellular',
  ethernet: 'wired',
}

/** The device class from its pointer and screen, and the network type the
 * browser exposes (`navigator.connection`), else `unknown`. */
export function playbackContext(
  screen: { coarse: boolean; width: number; height: number },
  connection: { type?: string } | undefined,
): PlaybackContext {
  const short = Math.min(screen.width, screen.height)
  const device = !screen.coarse ? 'desktop' : short < 600 ? 'phone' : 'tablet'
  const network = NETWORKS[connection?.type ?? ''] ?? 'unknown'
  return { device, network }
}

type Connection = EventTarget & { type?: string; saveData?: boolean }
const connected = () =>
  (navigator as { connection?: Partial<Connection> }).connection

/** Whether this browser says it is on Wi-Fi or a cable: most desktop ones
 * say nothing. */
export const onWifi = () =>
  ['wifi', 'wired'].includes(NETWORKS[connected()?.type ?? ''] ?? '')

/** Whether this browser says that what it downloads is counted: mobile data, or
 * data saving on. One that says nothing, as an iPhone, counts as free (Owner,
 * 2026-12-29, #5457): `secondsAhead`, of the film itself, is more careful. */
export const isMetered = () =>
  connected()?.saveData === true ||
  NETWORKS[connected()?.type ?? ''] === 'cellular'

/** Whether a file of `height` may open beside one of `first`. On a network that
 * she pays for, nothing goes up: one whose height nobody knows stays out, and
 * beside one of those only what is `enough` for the play opens. */
export const mayOpenBeside = (
  height: number | undefined,
  first: number | undefined,
  enough: number,
) => !isMetered() || (!!height && height <= (first || enough))

/** Whether another file may be opened beside a silent one. A device that says
 * it has little memory is taken for one with a single decoder, and data saving
 * asks for less. One that says neither counts as able: episodes do the same. */
export const holdsTwo = () =>
  connected()?.saveData !== true &&
  ((navigator as { deviceMemory?: number }).deviceMemory ?? 4) >= 4

/** Seconds of film the page holds ahead of what plays, where it is the page
 * that decides: about two minutes on Wi-Fi or a cable, as the app (#3722), and
 * fewer on mobile data. A computer that does not say counts as on a cable, a
 * phone as on mobile data. */
export function secondsAhead() {
  const { device, network } = browserContext() ?? {}
  const unmetered =
    network === 'wifi' ||
    network === 'wired' ||
    (network === 'unknown' && device === 'desktop')
  return unmetered ? 120 : SHORT_AHEAD
}
export const SHORT_AHEAD = 30

/** Runs `change` as the device moves to another kind of network, or begins or
 * stops to save data; returns how to stop. A browser also tells each new
 * estimate of the speed of the same network, which changes nothing here. */
export function watchConnection(change: () => void) {
  const connection = connected()
  const kind = () => `${connection?.type} ${connection?.saveData}`
  let last = kind()
  const look = () => {
    const now = kind()
    if (now === last) return
    last = now
    change()
  }
  connection?.addEventListener?.('change', look)
  return () => connection?.removeEventListener?.('change', look)
}

/** A player that asks its `config` before each piece holds `secondsAhead` of
 * the network the device is on, followed during the film: hls.js does. A ref,
 * it gives how to stop. */
export function holdsWithNetwork(
  media: {
    readonly engine: { readonly config: { maxBufferLength: number } } | null
  } | null,
) {
  if (!media) return undefined
  return watchConnection(() => {
    if (media.engine) media.engine.config.maxBufferLength = secondsAhead()
  })
}

/** This browser's context, or none outside one. */
export function browserContext(): PlaybackContext | undefined {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function')
    return undefined
  return playbackContext(
    {
      coarse: window.matchMedia('(pointer: coarse)').matches,
      width: window.screen.width,
      height: window.screen.height,
    },
    connected(),
  )
}

export type OutcomeAttempt = {
  fileId: string
  provider: string
  route: PlaybackRoute
}

/** What a report of this source would say, or none for a file no addon
 * lists, one she supplied, or one that came neither through the debrid nor
 * as a torrent on the device. */
export function outcomeAttempt(source: {
  fileId?: string
  linkId?: string
  local?: boolean
  supplied?: boolean
  sourceDetails?: SourceDetail[]
}): OutcomeAttempt | undefined {
  const { fileId, linkId, local, supplied, sourceDetails } = source
  if (!fileId || supplied) return undefined
  const route = linkId ? 'debrid' : local ? 'torrent' : undefined
  const provider = sourceDetails?.find((d) => d.fileId === fileId)?.addons?.[0]
  return route && provider ? { fileId, provider, route } : undefined
}

export type DeliveryPath = 'direct' | 'proxy' | 'conversion'
export type DeliveryResult = 'failed' | 'stalled' | 'completed'

export function deliveryOutcome(
  deliveryAttempt: string | undefined,
  deliveryResult: DeliveryResult,
  deliveryPath: DeliveryPath,
) {
  return deliveryAttempt
    ? { deliveryAttempt, deliveryResult, deliveryPath }
    : undefined
}

/** Send only a sustained rate, never the reader's timestamps or the URL. */
export function deliveryMeasurement(
  deliveryAttempt: string | undefined,
  sample: import('./delivery.ts').DeliverySample,
  deliveryPath: DeliveryPath,
) {
  if (
    !deliveryAttempt ||
    sample.state !== 'active' ||
    sample.activeMs < 3000 ||
    sample.bytesPerSecond === null
  )
    return
  const deliveryRate = Math.round(sample.bytesPerSecond)
  if (Number.isSafeInteger(deliveryRate) && deliveryRate > 0)
    return {
      deliveryAttempt,
      deliveryResult: 'measured' as const,
      deliveryPath,
      deliveryRate,
    }
}
