// What the web player tells the server of a play for the anonymous ranking
// aggregates (#2576): a coarse device class and network type, the provider
// that lists the file and how it arrived. Never the file, the link or who
// watches.
import type { SourceDetail } from './source-details.ts'

type PlaybackContext = {
  device: 'phone' | 'tablet' | 'desktop'
  network: 'wifi' | 'cellular' | 'wired' | 'unknown'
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

/** This browser's context, or none outside one. */
export function browserContext(): PlaybackContext | undefined {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function')
    return undefined
  const connection = (navigator as { connection?: { type?: string } })
    .connection
  return playbackContext(
    {
      coarse: window.matchMedia('(pointer: coarse)').matches,
      width: window.screen.width,
      height: window.screen.height,
    },
    connection,
  )
}

export type OutcomeAttempt = {
  fileId: string
  provider: string
  route: 'debrid' | 'torrent'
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
