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

type Run = Marks & {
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
  const av =
    audible && elapsed(0, motion) !== null && elapsed(0, audio) !== null
      ? Math.max(motion!, audio!)
      : undefined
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
    resolverMs: elapsed(resolverStart, resolved),
    firstByteFromIntentMs: elapsed(intent, firstByte),
    firstByteFromSelectionMs: elapsed(selected, firstByte),
    frameFromIntentMs: elapsed(intent, frame),
    frameFromSelectionMs: elapsed(selected, frame),
    motionFromIntentMs: elapsed(intent, motion),
    audioFromIntentMs: audible ? elapsed(intent, audio) : null,
    avFromIntentMs: elapsed(intent, av),
    avFromSelectionMs: elapsed(selected, av),
    cueFromIntentMs: elapsed(intent, cue),
    cueFromSelectionMs: elapsed(selected, cue),
  }
}

function same(a: string | number | null, b: string | number | null) {
  return a === null || b === null || a === 'unknown' || b === 'unknown'
    ? null
    : a === b
}

export function comparePlayback({ finder, desktop }: PlaybackPair) {
  const excluded = { sameFile: null, sameRoute: null }
  if (!same(slot(finder.viewer), slot(desktop.viewer)))
    return { ...excluded, reason: 'viewer' }
  if (!same(slot(finder.episode), slot(desktop.episode)))
    return { ...excluded, reason: 'episode' }
  const left = report(finder)
  const right = report(desktop)
  const sameFile = same(file(finder), file(desktop))
  const fallback = finder.fallback === true || desktop.fallback === true
  return {
    sameFile,
    reason: fallback
      ? 'fallback'
      : sameFile === null
        ? 'unverified'
        : sameFile
          ? null
          : 'different-file',
    sameRoute: sameFile ? same(slot(finder.route), slot(desktop.route)) : null,
    samePosition: same(left.positionMs, right.positionMs),
    sameCache:
      left.cache === 'mixed' || right.cache === 'mixed'
        ? null
        : same(left.cache, right.cache),
    samePlatform: same(left.platform, right.platform),
    finder: left,
    desktop: right,
  }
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
  for (const target of ['cold', 'warm'] as const) {
    for (let repeat = 0; repeat < 3; repeat++) {
      const finderFirst = pairs.length % 2 === 0
      const play = async (client: keyof PlaybackPair, order: number) => {
        const marks: Marks = {}
        const evidence = await collect(client, target, (stage) => {
          marks[stage] ??= now()
        })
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
