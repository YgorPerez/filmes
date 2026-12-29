import type { StartEvent, StartOutcome } from './playback-start'
import { discoveryOf } from '@filmes/engine/failure-fields'
import { measure } from './playback-start-guard'
import { startId } from './playback-start-report'
import type { FailureStep } from './failure-report'
import {
  isResolverCode,
  recoveryKind,
  resolverOrigin,
} from './playback-recovery'

type Operation = 'start' | 'replacement' | 'retry' | 'selection'
type Entry = {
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

/** The player's last steps, for the debugger and for a Relatório de falha
 * (#2924). Never retain the Response, an exception or arbitrary text from
 * either side of the proxy. */
export function playbackTrace() {
  let generation = 0
  let entries: { at: number; entry: Entry; generation: number }[] = []
  let notes: { at: number; said: Omit<FailureStep, 'ago'> }[] = []
  let muted = false
  // Independent of the anonymous start id, even when both observe one tap.
  let id = measure(startId)
  let outcome: StartOutcome | undefined
  let moving = false
  let sound = false
  let movingAudioMs: number | undefined
  let stall: 'stalled' | 'recovered' | 'unavailable' = 'unavailable'
  function observe(event: StartEvent, result: StartOutcome) {
    if (event.type === 'started' && outcome) {
      id = measure(startId)
      generation++
      notes = []
      stall = 'unavailable'
      movingAudioMs = undefined
    }
    if (event.type === 'started' || event.type === 'retry')
      moving = sound = false
    if (event.type === 'picture') moving = event.moving
    if (event.type === 'sound') sound = event.state === 'playing'
    if (moving && sound && outcome?.waiting) movingAudioMs = result.startMs
    if (result.reason === 'stalled') stall = 'stalled'
    outcome = result
  }
  function playbackStart(subtitles?: string | null) {
    if (muted) return
    return {
      id,
      movingAudioMs,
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
    notes.push({ at: now, said })
  }
  function recent() {
    const now = performance.now()
    entries = entries.filter(({ at }) => now - at < 300000)
    return entries
  }
  function record(entry: Entry) {
    recent().push({ at: performance.now(), entry, generation })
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
      const start = performance.now()
      return (
        response?: Response,
        reason?: string,
        parsed = false,
        /** How the Casa's debrid failed, which left only torrents. */
        debrid?: string,
      ) => {
        if (generation !== mine) return
        const header = response?.headers.get('Finder-Resolver')
        const evidence = response?.headers.get('Finder-Discovery')
        const discovery =
          evidence && evidence.length <= 512
            ? measure(() => discoveryOf(JSON.parse(evidence)))
            : undefined
        record({
          operation,
          ...(discovery && { discovery }),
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
    afterStop,
    observe,
    playbackStart,
    media,
    begin,
    note,
    mute,
    read: () => recent().map(({ entry }) => entry),
    steps,
  }
}
export type ResolverAttempt = ReturnType<
  ReturnType<typeof playbackTrace>['begin']
>
export type ResolverTrace = ReturnType<ResolverAttempt>
