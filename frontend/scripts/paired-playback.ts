// #5854. One local collector per viewer and episode. Times are monotonic
// milliseconds on each player's own clock. Supply only observed milestones:
// presented frame, moving picture, sound output and first visible dialogue cue.
// Numeric slots identify verified observations within this experiment only.
// Route includes the final delivery path, not just the addon or pack.
import {
  PLAYBACK_MODES,
  type PlaybackMode,
} from '../../packages/finder/playback-start.ts'

const caches = ['cold', 'warm', 'mixed'] as const
const outputs = ['audible', 'silent'] as const
const languages = ['original', 'other', 'unknown'] as const
type Language = (typeof languages)[number]

type Marks = {
  intent?: number
  prelisted?: number
  selected?: number
  resolverStart?: number
  resolved?: number
  firstByte?: number
  frame?: number
  motion?: number
  audio?: number
  cue?: number
}

type Stage = 'player' | 'intermediary' | 'upstream'
type Layer = 'local' | 'intermediary' | 'provider'
const cacheStates = [
  'hit',
  'miss',
  'absent',
  'mixed',
  'conflicting',
  'unknown',
] as const
export type StartupObservation = Partial<Record<Stage, string>> & {
  cache?: Partial<Record<Layer, (typeof cacheStates)[number]>>
}
const labels = [
  'absent',
  'mixed',
  'conflicting',
  'unknown',
  'unobserved',
] as const
type StageEvidence = symbol | (typeof labels)[number]
const evidence = Symbol()
type Startup = {
  [evidence]: {
    scope: symbol
    stages: Record<Stage, StageEvidence>
    cache: StartupObservation['cache']
  }
}

// Share one scope across clients. Supply only stages serving startup media,
// using the same key convention on both sides. Never use a listing or intent.
// Omit unobserved stages. Reserve absent for verified absence, unknown for
// inconclusive evidence, mixed for multiple paths and conflicting for disagreement.
// Report labels observed and unobserved are never identity keys.
export function deliveryScope() {
  const scope = Symbol()
  const keys = new Map<string, symbol>()
  function stage(value?: string): StageEvidence {
    if (typeof value !== 'string' || !value.trim()) return 'unobserved'
    if (value === 'observed') return 'unknown'
    const label = labels.find((known) => known === value)
    if (label) return label
    const key = keys.get(value) ?? Symbol()
    keys.set(value, key)
    return key
  }
  return {
    observe({
      player,
      intermediary,
      upstream,
      cache,
    }: StartupObservation): Startup {
      return {
        [evidence]: {
          scope,
          stages: {
            player: stage(player),
            intermediary: stage(intermediary),
            upstream: stage(upstream),
          },
          cache: { ...cache },
        },
      }
    },
  }
}

function compareDelivery(left?: Startup, right?: Startup) {
  const a = left?.[evidence]
  const b = right?.[evidence]
  function compare(x: string | symbol, y: string | symbol) {
    const finder = typeof x === 'symbol' ? 'observed' : x
    const desktop = typeof y === 'symbol' ? 'observed' : y
    const verified = (value: string) =>
      ['observed', 'absent', 'hit', 'miss'].includes(value)
    const reason =
      !verified(finder) || !verified(desktop)
        ? 'incomplete'
        : a?.scope !== b?.scope
          ? 'different-scope'
          : null
    return { finder, desktop, same: reason ? null : x === y, reason }
  }
  function stage(key: Stage) {
    return compare(
      a?.stages[key] ?? 'unobserved',
      b?.stages[key] ?? 'unobserved',
    )
  }
  function layer(key: Layer) {
    const x = a?.cache?.[key]
    const y = b?.cache?.[key]
    return compare(
      x === undefined ? 'unobserved' : known(cacheStates, x),
      y === undefined ? 'unobserved' : known(cacheStates, y),
    )
  }
  return {
    delivery: {
      player: stage('player'),
      intermediary: stage('intermediary'),
      upstream: stage('upstream'),
    },
    cacheLayers: {
      local: layer('local'),
      intermediary: layer('intermediary'),
      provider: layer('provider'),
    },
  }
}

function equivalent(
  kind: 'route' | 'cache',
  parts: Record<string, { same: boolean | null; finder: string }>,
) {
  const results = Object.values(parts)
  if (results.some((part) => part.same === false)) return false
  if (kind === 'route' && results.every((part) => part.finder === 'absent'))
    return null
  return results.every((part) => part.same) ? true : null
}

type Run = Marks & {
  startup?: Startup
  viewer?: number
  episode?: number
  opened?: { infoHash: string; fileIdx: number; indexProven: boolean }
  fallback?: boolean
  route?: number
  positionMs?: number
  cache?: (typeof caches)[number]
  platform?: PlaybackMode
  build?: number
  order: number
  output?: (typeof outputs)[number]
  track?: Language
  dialogue?: Language
  sourceHeight?: number
  presentedHeight?: number
}

export type PlaybackPair = { finder: Run; desktop: Run }

function slot(value?: number) {
  return value !== undefined && Number.isSafeInteger(value) && value >= 0
    ? value
    : null
}

function known<T extends string>(values: readonly T[], value?: T) {
  return value && values.includes(value) ? value : 'unknown'
}

function elapsed(from?: number, to?: number) {
  return typeof from === 'number' &&
    typeof to === 'number' &&
    Number.isFinite(from) &&
    Number.isFinite(to) &&
    from >= 0 &&
    to >= from
    ? to - from
    : null
}

// Signed offsets preserve resolver work that preceded either origin.
function offset(origin?: number, mark?: number) {
  const start = elapsed(0, origin)
  const end = elapsed(0, mark)
  return start === null || end === null ? null : end - start
}

function file(run: Run) {
  const item = run.opened
  if (
    run.fallback !== false ||
    item?.indexProven !== true ||
    typeof item.infoHash !== 'string' ||
    !/^[a-f\d]{40}$/i.test(item.infoHash) ||
    slot(item.fileIdx) === null
  )
    return null
  return item.infoHash.toLowerCase() + ':' + item.fileIdx
}

function quality(run: Run) {
  const source = slot(run.sourceHeight)
  const presented = slot(run.presentedHeight)
  if (!source || !presented) return 'unknown'
  if (source === presented) return 'native'
  return source < presented ? 'upscale' : 'downscale'
}

function report(run: Run) {
  const {
    intent,
    prelisted,
    selected,
    resolverStart,
    resolved,
    firstByte,
    frame,
    motion,
    audio,
    cue,
  } = run
  const audible = run.output === 'audible'
  function avFrom(origin?: number) {
    const picture = elapsed(origin, motion)
    const sound = audible ? elapsed(origin, audio) : null
    return picture === null || sound === null ? null : Math.max(picture, sound)
  }
  return {
    platform: known(PLAYBACK_MODES, run.platform),
    build: slot(run.build),
    order: slot(run.order),
    positionMs: slot(run.positionMs),
    cache: known(caches, run.cache),
    quality: quality(run),
    sourceHeight: slot(run.sourceHeight),
    presentedHeight: slot(run.presentedHeight),
    output: known(outputs, run.output),
    track: known(languages, run.track),
    dialogue: audible ? known(languages, run.dialogue) : 'unknown',
    prelistedBeforeIntentMs: elapsed(prelisted, intent),
    intentToListingMs: elapsed(intent, prelisted),
    intentToSelectionMs: elapsed(intent, selected),
    resolverStartFromIntentMs: offset(intent, resolverStart),
    resolvedFromIntentMs: offset(intent, resolved),
    resolverStartFromSelectionMs: offset(selected, resolverStart),
    resolvedFromSelectionMs: offset(selected, resolved),
    resolverMs: elapsed(resolverStart, resolved),
    firstByteFromIntentMs: elapsed(intent, firstByte),
    firstByteFromSelectionMs: elapsed(selected, firstByte),
    frameFromIntentMs: elapsed(intent, frame),
    frameFromSelectionMs: elapsed(selected, frame),
    motionFromIntentMs: elapsed(intent, motion),
    audioFromIntentMs: audible ? elapsed(intent, audio) : null,
    avFromIntentMs: avFrom(intent),
    avFromSelectionMs: avFrom(selected),
    cueFromIntentMs: elapsed(intent, cue),
    cueFromSelectionMs: elapsed(selected, cue),
  }
}

function same(a: string | number | null, b: string | number | null) {
  return a === null || b === null || a === 'unknown' || b === 'unknown'
    ? null
    : a === b
}

type Scope = Pick<Run, 'viewer' | 'episode'>

function mismatch(scope: Scope, run: Scope) {
  if (!same(slot(scope.viewer), slot(run.viewer))) return 'viewer'
  if (!same(slot(scope.episode), slot(run.episode))) return 'episode'
  return null
}

export function compareExperiment(pairs: readonly PlaybackPair[]) {
  return pairs.map((pair) => compareInScope(pair, pairs[0].finder))
}

export function comparePlayback(pair: PlaybackPair) {
  return compareInScope(pair, pair.finder)
}

function compareInScope({ finder, desktop }: PlaybackPair, scope: Scope) {
  const reason = mismatch(scope, finder) ?? mismatch(scope, desktop)
  if (reason) return { sameFile: null, sameRoute: null, reason }
  const left = report(finder)
  const right = report(desktop)
  const sameFile = same(file(finder), file(desktop))
  return {
    sameFile,
    reason:
      finder.fallback === true || desktop.fallback === true
        ? 'fallback'
        : reasonOf(sameFile),
    ...compareWay({ finder, desktop }, sameFile),
    samePosition: same(left.positionMs, right.positionMs),
    samePlatform: same(left.platform, right.platform),
    finder: left,
    desktop: right,
  }
}

/** Whether the file came the same way, and from the same caches. */
function compareWay(
  { finder, desktop }: PlaybackPair,
  sameFile: boolean | null,
) {
  if (!finder.startup && !desktop.startup) {
    const [left, right] = [report(finder).cache, report(desktop).cache]
    return {
      sameRoute: sameFile
        ? same(slot(finder.route), slot(desktop.route))
        : null,
      sameCache:
        left === 'mixed' || right === 'mixed' ? null : same(left, right),
    }
  }
  const startup = compareDelivery(finder.startup, desktop.startup)
  return {
    ...startup,
    sameRoute: sameFile ? equivalent('route', startup.delivery) : null,
    sameCache: sameFile ? equivalent('cache', startup.cacheLayers) : null,
  }
}

/** Why two runs cannot be compared, by whether they played the same file. */
function reasonOf(sameFile: boolean | null) {
  if (sameFile === null) return 'unverified'
  return sameFile ? null : 'different-file'
}

// The collector resets or primes each client before marking intent. The
// requested cache state never substitutes for what the collector observed.
// Keep returned observations in memory. Serialize only comparePlayback or
// pairedInventory output.
export async function measurePlayback(
  collect: (
    client: keyof PlaybackPair,
    target: 'cold' | 'warm',
    mark: (stage: keyof Marks) => void,
  ) => Promise<Omit<Run, keyof Marks | 'order'>>,
  now = () => performance.now(),
) {
  const pairs: PlaybackPair[] = []
  let scope: Scope | undefined
  for (const target of ['cold', 'warm'] as const) {
    for (let repeat = 0; repeat < 3; repeat++) {
      const finderFirst = pairs.length % 2 === 0
      const play = async (client: keyof PlaybackPair, order: number) => {
        const marks: Marks = {}
        const evidence = await collect(client, target, (stage) => {
          marks[stage] ??= now()
        })
        scope ??= { viewer: evidence.viewer, episode: evidence.episode }
        const reason = mismatch(scope, evidence)
        if (reason) throw new Error('playback_scope_' + reason)
        return { ...evidence, ...marks, order }
      }
      const first = await play(finderFirst ? 'finder' : 'desktop', 1)
      const second = await play(finderFirst ? 'desktop' : 'finder', 2)
      pairs.push(
        finderFirst
          ? { finder: first, desktop: second }
          : { finder: second, desktop: first },
      )
    }
  }
  return pairs
}
