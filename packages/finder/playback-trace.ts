import { openingNetwork } from './playback-outcome'
import type { StartEvent, StartOutcome } from './playback-start'
import reasons from './search-reasons.json' with { type: 'json' }
import { discoveryOf } from '@filmes/engine/failure-fields'
import { startClock } from './start-intent'
import { measure, measuring } from './playback-start-guard'
import { startId } from './playback-start-report'
import type { Preparing } from './preparation-words.ts'
import type { FailureStep } from './failure-report'
import {
  isResolverCode,
  recoveryKind,
  resolverOrigin,
} from './playback-recovery'

// One file may appear in several providers and rounds. Keep reasons once,
// never a sum that could be mistaken for a count of different files.
function searchReasons(reply: unknown) {
  const field = (row: unknown, key: string) =>
    (row as Record<string, unknown> | null)?.[key]
  const counted = (row: unknown, fields?: string[]) =>
    fields?.some((key) => {
      const value = field(row, key)
      return (
        typeof value === 'number' &&
        Number.isInteger(value) &&
        value > 0 &&
        value <= 1_000_000
      )
    })
  const providers = field(reply, 'providers')
  const rows: unknown[] = Array.isArray(providers) ? providers.slice(0, 32) : []
  return reasons
    .filter(
      ({ totals, evaluation }) =>
        counted(reply, totals) ||
        rows.some((row) => counted(field(row, 'evaluation'), evaluation)),
    )
    .map(({ label }) => label)
}

type Operation = 'start' | 'replacement' | 'retry' | 'selection'
type AdvanceEvidence = Pick<FailureStep, 'remaining' | 'waitConfirmed'>
type Advance = Preparing & { remaining: number }

/** Keep only the resolver's count and confirmation, never the file or links. */
function advanceEvidence(reason?: string, advance?: Advance): AdvanceEvidence {
  if (!advance) return {}
  if (!Number.isSafeInteger(advance.remaining) || advance.remaining < 0)
    return {}
  const { remaining, unsure, unknown } = advance
  return reason === 'preparing'
    ? { remaining, waitConfirmed: remaining === 0 && !unsure && !unknown }
    : { remaining }
}

type Entry = AdvanceEvidence & {
  discovery?: ReturnType<typeof discoveryOf>
  operation: Operation | 'media'
  duration: number
  status: number
  reason: string
  format: 'json' | 'unreadable' | 'none'
  origin?: string
}

/** Reasons that say more than their kind: `torrent_only` has none, and
 * `cancelled` is the player that gave up on the request (#5287). */
const KEPT = new Set([
  'malformed',
  'network_timeout',
  'torrent_only',
  'cancelled',
])

function category(reason?: string) {
  if (reason === undefined) return 'success'
  if (KEPT.has(reason)) return reason
  const kind = recoveryKind(reason)
  return typeof kind === 'string' ? kind : 'unknown'
}

type WindowMs = { from: number; at: number }
type Layer = 'preparation' | 'conversion' | 'buffering' | 'upstream' | 'proxy'

/** Only completed requests to the selected same-origin video path. No
 * resource name or description crosses into the report. Keep the slowest
 * header exchange intact, never pair measurements from different ranges. */
function proxyWait(path: string, began: number) {
  const url = new URL(path, location.href)
  if (url.origin !== location.origin || !url.pathname.startsWith('/api/video/'))
    return
  const origin = startClock() - performance.now()
  let longest: (WindowMs & { upstreamMs: number; proxyMs: number }) | undefined
  for (const entry of performance.getEntriesByName(url.href, 'resource')) {
    const { startTime, responseStart, serverTiming } =
      entry as PerformanceResourceTiming
    const from = origin + startTime
    const at = origin + responseStart
    if (!(from >= began && at >= from && at <= startClock())) continue
    const upstreamMs = serverTiming?.find(
      (t) => t.name === 'finder-upstream',
    )?.duration
    const proxyMs = serverTiming?.find(
      (t) => t.name === 'finder-proxy',
    )?.duration
    if (
      upstreamMs === undefined ||
      proxyMs === undefined ||
      !Number.isFinite(upstreamMs + proxyMs) ||
      upstreamMs < 0 ||
      proxyMs < 0
    )
      continue
    if (!longest || upstreamMs + proxyMs > longest.upstreamMs + longest.proxyMs)
      longest = { from, at, upstreamMs, proxyMs }
  }
  return longest
}

function duration(span?: WindowMs) {
  return span && Math.round(span.at - span.from)
}

function observation() {
  let from: number | undefined
  let longest: WindowMs | undefined
  function read() {
    if (from === undefined) return longest
    const at = startClock()
    return longest && longest.at - longest.from >= at - from
      ? longest
      : { from, at }
  }
  function end() {
    longest = read()
    from = undefined
  }
  function begin() {
    from ??= startClock()
    return end
  }
  return { begin, end, read }
}

/** Longest observed wait of each kind in one attempt. Durations from
 * different layers must never be added to explain the viewer's wait. */
function deliveryAttempt(attempt: number, began: number) {
  const buffering = observation()
  const conversion = observation()
  let prepared: WindowMs | undefined
  let openMs: number | undefined
  let firstMotionMs: number | undefined
  function report(path?: string) {
    const range = path ? measure(() => proxyWait(path, began)) : undefined
    const wait = buffering.read()
    const converted = conversion.read()
    const bufferingMs = duration(wait)
    const conversionMs = duration(converted)
    // The initial resolver combines listing and opening. Only opening has
    // a measured duration, with no placement on the browser clock.
    const preparationMs = duration(prepared) ?? openMs
    const { upstreamMs, proxyMs } = range ?? {}
    const times: [Layer, number | undefined][] = [
      ['preparation', preparationMs],
      ['conversion', conversionMs],
      ['buffering', bufferingMs],
      ['upstream', upstreamMs],
      ['proxy', proxyMs],
    ]
    // A range is one exchange. Its two server durations have no independent
    // timestamps on the browser clock.
    const spans = [prepared, converted, wait, range].filter(
      (span): span is WindowMs => !!span && span.at > span.from,
    )
    const overlap = spans.some((a, i) =>
      spans.slice(i + 1).some((b) => a.from < b.at && b.from < a.at),
    )
    const [first, second] = times.sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))
    const delay: Layer | 'overlap' | 'unknown' = overlap
      ? 'overlap'
      : first?.[1] && first[1] !== second?.[1]
        ? first[0]
        : 'unknown'
    return {
      attempt,
      firstMotionMs,
      bufferingMs,
      preparationMs,
      conversionMs,
      upstreamMs,
      proxyMs,
      delay,
    } as const
  }
  return {
    attempt,
    buffering,
    motion(at: number) {
      if (at >= began) firstMotionMs ??= Math.round(at - began)
    },
    opened(ms: number) {
      openMs = Math.max(openMs ?? 0, ms)
    },
    converting: conversion.begin,
    report,
    stage(event: Extract<StartEvent, { type: 'stage' }>) {
      if (
        event.stage === 'preparation' &&
        event.from >= began &&
        event.at >= event.from &&
        (!prepared || event.at - event.from > prepared.at - prepared.from)
      )
        prepared = event
    },
  }
}

/** The player's last steps, for the debugger and for a Relatório de falha
 * (#2924). Never retain the Response, an exception or arbitrary text from
 * either side of the proxy. */
export function playbackTrace() {
  let found: string[] = []
  let generation = 0
  let delivery = deliveryAttempt(1, startClock())
  let previous: ReturnType<typeof delivery.report>[] = []
  let entries: { at: number; entry: Entry; generation: number }[] = []
  let notes: { at: number; said: Omit<FailureStep, 'ago'> }[] = []
  const first: typeof notes = []
  let before: ReturnType<typeof openingNetwork>
  function opening() {
    if (muted) return
    const now = performance.now()
    return {
      before,
      after: measure(openingNetwork),
      steps: first.map(({ at, said }) => ({
        ...said,
        ago: Math.round(now - at),
      })),
    }
  }
  let muted = false
  // Independent of the anonymous start id, even when both observe one tap.
  let id = measure(startId)
  let outcome: StartOutcome | undefined
  let moving = false
  let sound = false
  let movingAudioMs: number | undefined
  let stall: 'stalled' | 'recovered' | 'unavailable' = 'unavailable'
  function watchDelivery(video: HTMLVideoElement) {
    let attached = true
    const waiting = measuring(() => {
      if (attached && !video.paused && !video.seeking)
        delivery.buffering.begin()
    })
    const end = measuring(() => {
      if (attached) delivery.buffering.end()
    })
    const events = [
      'waiting',
      'playing',
      'pause',
      'seeking',
      'ended',
      'emptied',
    ]
    const listener = (event: string) => (event === 'waiting' ? waiting : end)
    const stop = () => {
      end()
      attached = false
      for (const event of events)
        measure(() => video.removeEventListener(event, listener(event)))
    }
    const registered = measure(() => {
      for (const event of events) video.addEventListener(event, listener(event))
      return true
    })
    if (!registered) stop()
    return stop
  }
  function retry(proxy?: string, at = startClock()) {
    previous = [...previous.slice(-6), delivery.report(proxy)]
    delivery = deliveryAttempt(delivery.attempt + 1, at)
  }
  function observe(event: StartEvent, result: StartOutcome, proxy?: string) {
    if (event.type === 'started') {
      before = measure(openingNetwork)
      first.length = 0
      previous = []
      delivery = deliveryAttempt(1, event.at)
    } else if (event.type === 'retry') {
      retry(proxy, event.at)
    } else if (event.type === 'stage') delivery.stage(event)
    if (event.type === 'started' && outcome) {
      id = measure(startId)
      generation++
      found = []
      notes = []
      stall = 'unavailable'
      movingAudioMs = undefined
    }
    if (event.type === 'started' || event.type === 'retry')
      moving = sound = false
    if (event.type === 'picture') {
      moving = event.moving
      if (moving) delivery.motion(event.at)
    }
    if (event.type === 'sound') sound = event.state === 'playing'
    if (moving && sound && outcome?.waiting) movingAudioMs = result.startMs
    if (result.reason === 'stalled') stall = 'stalled'
    outcome = result
  }
  function playbackStart(subtitles?: string | null, proxy?: string) {
    if (muted) return
    return {
      id,
      movingAudioMs,
      delivery: measure(() => previous.concat(delivery.report(proxy))) ?? [],
      movingAudio: movingAudioMs === undefined ? 'unavailable' : 'observed',
      cancelled: outcome?.cancelled,
      retries: outcome?.retries,
      captions:
        subtitles === undefined
          ? 'unavailable'
          : subtitles === null
            ? 'off'
            : 'selected',
      audible: 'unavailable',
      cues: 'unavailable',
      stall,
    } as const
  }
  /** What the player did besides asking the server (#2926), in a list of its
   * own: many seeks do not push the requests out. */
  function note(said: Omit<FailureStep, 'ago'>) {
    if (muted) return
    if (
      said.step === 'recovery' &&
      said.reason === 'playing' &&
      stall === 'stalled'
    )
      stall = 'recovered'
    const now = performance.now()
    const last = notes.at(-1)?.said
    // A drag along the bar is one seek; the one that went wrong stays.
    if (
      said.step === 'seek' &&
      said.reason !== 'elsewhere' &&
      last?.step === 'seek' &&
      last.reason !== 'elsewhere'
    )
      notes.pop()
    notes = notes.filter(({ at }) => now - at < 300000).slice(-23)
    if (first.length < 8) first.push({ at: now, said })
    notes.push({ at: now, said })
  }
  function recent() {
    const now = performance.now()
    entries = entries.filter(({ at }) => now - at < 300000)
    return entries
  }
  function record(entry: Entry) {
    const at = performance.now()
    if (!muted && first.length < 8) {
      const { operation, ...said } = entry
      first.push({ at, said: { ...said, step: operation } })
    }
    recent().push({ at, entry, generation })
    if (entries.length > 16) entries.shift()
  }
  function media(reason: 'silent' | 'stalled' | 'error') {
    if (reason === 'stalled') stall = 'stalled'
    record({
      operation: 'media',
      reason,
      status: 0,
      duration: 0,
      format: 'none',
    })
  }
  function begin(operation: Operation) {
    return () => {
      const mine = generation
      const current = delivery
      const start = performance.now()
      return (
        response?: Response,
        reason?: string,
        parsed = false,
        /** How the Casa's debrid failed, which left only torrents. */
        debrid?: string,
        advance?: Advance,
      ) => {
        if (generation !== mine) return
        const header = response?.headers.get('Finder-Resolver')
        const evidence = response?.headers.get('Finder-Discovery')
        const reply: unknown =
          evidence && evidence.length <= 12_288
            ? measure(() => JSON.parse(evidence))
            : undefined
        const discovery = measure(() => discoveryOf(reply))
        if (reason !== 'cancelled') found = searchReasons(reply)
        if (
          current === delivery &&
          reason !== 'cancelled' &&
          discovery?.openMs !== undefined
        )
          current.opened(discovery.openMs)
        record({
          operation,
          ...(discovery && { discovery }),
          ...advanceEvidence(reason, advance),
          duration: Math.round(performance.now() - start),
          status: response?.status ?? 0,
          reason: category(reason),
          format: parsed ? 'json' : response ? 'unreadable' : 'none',
          origin: isResolverCode(debrid) ? debrid : resolverOrigin(header),
        })
      }
    }
  }
  // Choosing a source after stopping recovery starts a new measurement.
  // Keep only why she reached the chooser, never the old request's evidence.
  function afterStop() {
    const stopped = recent()
      .filter(
        (item) =>
          item.generation === generation - 1 &&
          item.entry.operation === 'replacement',
      )
      .at(-1)
    if (stopped?.entry.reason === 'cancelled')
      notes.push({
        at: stopped.at,
        said: { step: 'replacement', reason: 'cancelled', status: 0 },
      })
  }
  /** As a Relatório de falha tells them, counted back from now. */
  function steps(): FailureStep[] {
    const now = performance.now()
    const asked = recent()
      .filter((item) => item.generation === generation)
      .map(({ at, entry: { operation, ...said } }) => ({
        at,
        said: { ...said, step: operation },
      }))
    return [...asked, ...notes.filter(({ at }) => now - at < 300000)]
      .sort((a, b) => a.at - b.at)
      .map(({ at, said }) => ({ ...said, ago: Math.round(now - at) }))
  }
  /** A file or link of her own plays: nothing about it is kept. */
  const mute = (on: boolean) => {
    muted = on
  }
  return {
    retry: measuring(retry),
    converting: () => {
      const end = measure(() => delivery.converting())
      return measuring(() => end?.())
    },
    watchDelivery,
    afterStop,
    observe: measuring(observe),
    opening,
    playbackStart,
    media,
    begin,
    note,
    mute,
    searchReasons: () => found,
    read: () => recent().map(({ entry }) => entry),
    steps,
  }
}
export type ResolverAttempt = ReturnType<
  ReturnType<typeof playbackTrace>['begin']
>
export type ResolverTrace = ReturnType<ResolverAttempt>
