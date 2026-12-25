// How often each provider's sources played, and how soon, on comparable
// devices and networks (#2576): the last tie-break of source ranking, after
// language, feasibility, sustainability and quality.
//
// Only counts and timing sums are kept, per provider, route, coarse device
// class, network type and UTC day. No play, title, link, file, address,
// account, Casa, profile or device is ever stored. The counts live in memory:
// a restart forgets them and ranking is neutral until enough plays come back.

import {
  DEVICE_CLASSES,
  NETWORK_TYPES,
  PLAYBACK_ROUTES,
  type PlaybackContext,
  type PlaybackRoute,
} from '@filmes/finder/playback-outcome'
import { object } from '#/platform/is-object'

export type { PlaybackContext, PlaybackRoute }

type PlaybackOutcome = {
  /** The addon that lists the file. */
  provider: string
  route: PlaybackRoute
  context: PlaybackContext
  /** Whether a first frame came. */
  played: boolean
  /** Milliseconds from the attempt to the first frame. */
  firstFrame?: number
  /** Why no first frame came, for the log alone. */
  failure?: Failure
}

/** The player's own code of a failure, the HTTP status that came with it and
 * how long the file was tried, in milliseconds. */
type Failure = { reason: string; status?: number; after: number }

/** Plays further back than this no longer count. */
const RECENT_DAYS = 14
/** Attempts a provider needs in the window, on comparable devices and
 * networks, before its success rate counts; fewer is sparse and neutral. */
const MIN_ATTEMPTS = 20
/** First frames a provider needs before its timing counts. */
const MIN_FRAMES = 10
/** Success rates closer than this are the same. */
const RATE_STEP = 0.05
/** First frames closer than this are the same. */
const TIME_STEP = 500
/** Distinct providers kept: a report from any more is dropped. */
const MAX_PROVIDERS = 16
const MAX_FIRST_FRAME = 120_000
const DAY = 86_400_000

/** An addon's name, as the logs and the counts take it. */
export const PROVIDER = /^[a-z0-9][a-z0-9-]{0,63}$/

const DEVICES: readonly string[] = DEVICE_CLASSES
const NETWORKS: readonly string[] = NETWORK_TYPES
const ROUTES: readonly string[] = PLAYBACK_ROUTES

/** The device class and network type a client sent, or none when either is
 * missing or outside the coarse categories. */
export function playbackContextOf(value: unknown): PlaybackContext | undefined {
  if (!object(value)) return undefined
  const { device, network } = value
  if (typeof device !== 'string' || !DEVICES.includes(device)) return undefined
  if (typeof network !== 'string' || !NETWORKS.includes(network))
    return undefined
  return { device, network } as PlaybackContext
}

const within = (value: unknown, least: number, most: number) =>
  typeof value === 'number' && value >= least && value <= most
    ? Math.round(value)
    : undefined

/** Why an attempt failed, as an app that says it does (#3245); none when any
 * of it is out of bounds. */
function failureOf(value: Record<string, unknown>): Failure | undefined {
  const reason = /^media_[a-z0-9_]{1,60}$/.exec(String(value.reason))?.[0]
  const after = within(value.failedAfter, 0, DAY)
  if (!reason || after === undefined) return undefined
  return { reason, after, status: within(value.status, 100, 599) }
}

/** The log's line of a file that failed, which the play may have recovered
 * from: never the file, the link or who watches. */
export const failureLine = ({
  context: { device, network },
  provider,
  route,
  failure,
}: PlaybackOutcome) =>
  failure &&
  `playback: ${device} ${network} ${route} ${provider} failed after ${failure.after}ms: ` +
    [failure.reason, failure.status].filter(Boolean).join(' ')

/** A client's report of one attempt, or none when anything in it is out of
 * bounds. */
export function playbackOutcomeOf(value: unknown): PlaybackOutcome | undefined {
  if (!object(value)) return undefined
  const { provider, route, played, firstFrame } = value
  const context = playbackContextOf(value.context)
  if (
    !context ||
    typeof provider !== 'string' ||
    !PROVIDER.test(provider) ||
    typeof route !== 'string' ||
    !ROUTES.includes(route) ||
    typeof played !== 'boolean'
  )
    return undefined
  if (!played)
    return {
      provider,
      route: route as PlaybackRoute,
      context,
      played,
      firstFrame: undefined,
      failure: failureOf(value),
    }
  if (
    typeof firstFrame !== 'number' ||
    !Number.isFinite(firstFrame) ||
    firstFrame < 0 ||
    firstFrame > MAX_FIRST_FRAME
  )
    return undefined
  return {
    provider,
    route: route as PlaybackRoute,
    context,
    played,
    firstFrame: Math.round(firstFrame),
  }
}

type Counts = { attempts: number; played: number; firstFrameTotal: number }
type Row = Counts & {
  provider: string
  route: PlaybackRoute
  device: PlaybackContext['device']
  network: PlaybackContext['network']
  day: number
}

/** The ranking key of a provider: success rate, then time to first frame,
 * lower first. `[0, 0]` for every provider is neutral. */
export type Standing = (provider: string) => readonly [number, number]
const NEUTRAL: Standing = () => [0, 0]

const rate = (c: Counts) => Math.round(c.played / c.attempts / RATE_STEP)
const firstFrame = (c: Counts) =>
  Math.round(c.firstFrameTotal / c.played / TIME_STEP)

function sum(rows: Iterable<Counts>) {
  const total = { attempts: 0, played: 0, firstFrameTotal: 0 }
  for (const row of rows) {
    total.attempts += row.attempts
    total.played += row.played
    total.firstFrameTotal += row.firstFrameTotal
  }
  return total
}

/** Counts one attempt in today's row, unless it would add a provider past
 * `MAX_PROVIDERS`. */
function count(
  rows: Map<string, Row>,
  day: number,
  { provider, route, context, played, firstFrame }: PlaybackOutcome,
) {
  const { device, network } = context
  const key = [provider, route, device, network, day].join(' ')
  let row = rows.get(key)
  if (!row) {
    const providers = new Set([...rows.values()].map((r) => r.provider))
    if (!providers.has(provider) && providers.size >= MAX_PROVIDERS) return
    const empty = { attempts: 0, played: 0, firstFrameTotal: 0 }
    row = { provider, route, device, network, day, ...empty }
    rows.set(key, row)
  }
  row.attempts++
  if (played) {
    row.played++
    row.firstFrameTotal += firstFrame ?? 0
  }
}

/** Each provider's totals on this route, device class and network type. */
function comparable(
  rows: Iterable<Row>,
  { device, network }: PlaybackContext,
  route: PlaybackRoute,
) {
  const byProvider = new Map<string, Row[]>()
  for (const row of rows)
    if (row.route === route && row.device === device && row.network === network)
      byProvider.set(row.provider, [
        ...(byProvider.get(row.provider) ?? []),
        row,
      ])
  return [...byProvider].map(
    ([provider, list]) => [provider, sum(list)] as const,
  )
}

/** How the providers compare on this device class and network type. With
 * fewer than two providers past `MIN_ATTEMPTS`, all are neutral; a sparse
 * one sits where the comparable providers do together. */
function compare(
  rows: Iterable<Row>,
  context: PlaybackContext,
  route: PlaybackRoute,
): Standing {
  const enough = comparable(rows, context, route).filter(
    ([, c]) => c.attempts >= MIN_ATTEMPTS,
  )
  if (enough.length < 2) return NEUTRAL
  const pooled = sum(enough.map(([, c]) => c))
  const pooledRate = rate(pooled)
  const pooledFrame = pooled.played >= MIN_FRAMES ? firstFrame(pooled) : 0
  const known = new Map(enough)
  return (provider) => {
    const counts = known.get(provider)
    if (!counts) return [-pooledRate, pooledFrame]
    return [
      -rate(counts),
      counts.played >= MIN_FRAMES ? firstFrame(counts) : pooledFrame,
    ]
  }
}

export function playbackAggregates(now: () => number = Date.now) {
  const rows = new Map<string, Row>()
  const today = () => Math.floor(now() / DAY)
  function recent() {
    const oldest = today() - RECENT_DAYS + 1
    for (const [key, row] of rows) if (row.day < oldest) rows.delete(key)
    return rows
  }
  return {
    record: (outcome: PlaybackOutcome) => count(recent(), today(), outcome),
    standing: (context: PlaybackContext, route: PlaybackRoute) =>
      compare(recent().values(), context, route),
    /** Every count kept, for inspection. */
    snapshot: (): Row[] => [...recent().values()].map((r) => ({ ...r })),
    forget: () => rows.clear(),
  }
}

/** The server's aggregates. */
export const aggregates = playbackAggregates()

/** Forgets every count: for tests. */
export function forgetPlaybackAggregates() {
  aggregates.forget()
}
