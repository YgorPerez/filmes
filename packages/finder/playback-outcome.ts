// What the web player tells the server of a play for the anonymous ranking
// aggregates (#2576): a coarse device class and network type, the provider
// that lists the file and how it arrived. Never the file, the link or who
// watches.
import type { Failure } from './failure-report.ts'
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

type Connection = EventTarget & { type?: string }
const connected = () =>
  (navigator as { connection?: Partial<Connection> }).connection

/** Whether this browser says it is on Wi-Fi or a cable: most desktop ones
 * say nothing. */
export const onWifi = () =>
  ['wifi', 'wired'].includes(NETWORKS[connected()?.type ?? ''] ?? '')

/** Runs `change` as the connection changes; returns how to stop. */
export function watchConnection(change: () => void) {
  const connection = connected()
  connection?.addEventListener?.('change', change)
  return () => connection?.removeEventListener?.('change', change)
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

/** What "Relatar problema" (#2928) says of the title that is playing, or that
 * failed to: null when nothing about it may leave (a file of her own). */
type Playing = () =>
  | readonly [failure: Failure, watchers: readonly string[]]
  | null
  | undefined

let playing: Playing | undefined

/** The player says how to describe its play; returns how to stop. */
export function describePlaying(describe: Playing) {
  playing = describe
  return () => {
    if (playing === describe) playing = undefined
  }
}

/** The play as it is now; undefined with none. */
export const playingNow = () => playing?.()
