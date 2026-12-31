// What a PR's short run measures (#5891, #5897): the changed paths give the
// affected flows and the one device that measures them, within the budget of
// device minutes. Nothing calls it yet: it waits for the pilot (#5895).
//
// The Android app's player is Kotlin. The playback rules in TypeScript
// (`playback-recovery.ts`, `slow-file.ts`) run on the site, and
// `tv-routes.ts`, `phone-routes.ts` and `*-latency*.ts` are tools that measure
// a device, so none of them asks for a run.
//
// Plain `node` runs files that import this, so only erasable TypeScript syntax
// is used.

import { DEVICE_PROFILES } from './devices.ts'
import { DEVICE_IDS, FLOWS, type DeviceFlow, type DeviceId } from './schema.ts'

/** `tv` is any TV that measures the planned flows. */
export type ShortRunTarget = 'tv' | DeviceId

export type ShortRunBudget = {
  /** Device minutes one PR may take. */
  readonly minutes: number
  /** Checking, installing both builds and restoring the device. */
  readonly setupMinutes: number
  /** Each flow, over the six builds of the three pairs. */
  readonly flowMinutes: Readonly<Record<DeviceFlow, number>>
}

/** The Owner's 10 minutes (#5891). The costs are estimates until the pilot
 * (#5895) measures them. */
export const DEFAULT_SHORT_RUN_BUDGET: ShortRunBudget = {
  minutes: 10,
  setupMinutes: 4,
  flowMinutes: {
    app_start: 1,
    navigation: 1,
    play_to_picture: 1,
    seek: 1,
    source_switch: 1,
    back: 1,
  },
}

export type ShortRunOptions = {
  readonly budget?: Partial<Omit<ShortRunBudget, 'flowMinutes'>> & {
    readonly flowMinutes?: Partial<ShortRunBudget['flowMinutes']>
  }
  /** The one model the change is about, when its paths do not say so. */
  readonly model?: DeviceId
  /** The PR fixes a bug that only a device shows, so it needs a device
   * whatever it changes. */
  readonly deviceOnlyBugFix?: boolean
}

/** An affected flow this run does not measure. */
export type OmittedFlow = {
  readonly flow: DeviceFlow
  readonly target: ShortRunTarget
  readonly reason: 'one_device' | 'unsupported' | 'over_budget'
}

export type RequiredShortRun = {
  readonly required: true
  readonly deviceOnlyBugFix: boolean
  readonly target: ShortRunTarget
  /** The devices that serve, any of them. One result is enough. */
  readonly devices: readonly DeviceId[]
  readonly affectedFlows: readonly DeviceFlow[]
  /** What the runner gets: the affected flows that fit, and the play that some
   * of them need before them. Empty when the suite can measure none. */
  readonly flows: readonly DeviceFlow[]
  readonly omitted: readonly OmittedFlow[]
  readonly estimatedMinutes: number
  readonly budgetMinutes: number
}

export type ShortRunPlan =
  | { readonly required: false; readonly reason: string }
  | RequiredShortRun

type Reach = 'any' | ShortRunTarget
type Rule = {
  readonly pattern: RegExp
  readonly flows: readonly DeviceFlow[]
  /** Which clients have it. Without it, both. */
  readonly on?: 'tv' | 'redmi'
}

const PLAYER: readonly DeviceFlow[] = [
  'play_to_picture',
  'seek',
  'source_switch',
]

const FINDER = 'packages/finder/'
const NATIVE = `${FINDER}modules/finder-device/`

const finder = (names: string) => new RegExp(`^${FINDER}(${names})$`)
const kotlin = (names: string) =>
  new RegExp(`^${NATIVE}android/src/main/java/.+/(${names})\\.kt$`)

/** No APK has these. */
const NOT_IN_THE_APP =
  /\.(test|stories)\.tsx?$|\/src\/(cast\/)?test\/|-golden\.json$|\.md$/

/** The first rule that matches a path decides. */
const RULES: readonly Rule[] = [
  // What the APK is built from.
  {
    pattern: finder(
      'app\\.config\\.ts|package\\.json|(metro|babel)\\.config\\.cjs|kotlin-forks\\.gradle|plugins/.+',
    ),
    flows: FLOWS,
  },
  {
    pattern: new RegExp(
      `^${NATIVE}(expo-module\\.config\\.json|android/build\\.gradle|android/src/(main|cast)/AndroidManifest\\.xml)$`,
    ),
    flows: FLOWS,
  },

  // The phone's part of the native code.
  {
    pattern: kotlin('SideTaps|SeekDrag'),
    flows: ['play_to_picture', 'seek'],
    on: 'redmi',
  },
  {
    pattern: kotlin('PhoneVideo|LevelBar'),
    flows: ['play_to_picture'],
    on: 'redmi',
  },
  {
    pattern: kotlin(
      'Phone\\w+|QrScanner|WholeTv\\w*|VolumeKeys|HandToTv|CastChannel|CastHandoff|GoogleTranslate',
    ),
    flows: ['app_start', 'play_to_picture'],
    on: 'redmi',
  },

  // The native player.
  {
    pattern: kotlin(
      'ViewingActivity|ViewingControls|TitlePlayback|PlayerControls|PlayerFrame|ResolverDevice|Torrent\\w+',
    ),
    flows: PLAYER,
  },
  { pattern: new RegExp(`^${NATIVE}android/engine/`), flows: PLAYER },
  {
    pattern: kotlin(
      'TitleBar|SeekThumbnails|PictureIndex|BufferedReads|CheckedRanges|EdgesLast|LateWrites|VideoCache',
    ),
    flows: ['play_to_picture', 'seek'],
  },
  {
    pattern: kotlin(
      'Source\\w+|SlowFile|EarlyUpgrade|File(Beside|InMemory|Trial)|LinkSource|OpeningBytes|PlayerPick|PickNotice|Quality(List)?|LeftFile|SetAsideFiles',
    ),
    flows: ['play_to_picture', 'source_switch'],
  },
  {
    pattern: kotlin(
      'Play(er|back)?[A-Z]\\w+|FinderPlaybackPlan|Picture(Check)?|Subtitle\\w+|Styled\\w+|LateSubtitles|EmbeddedText|Speech\\w+|TitleVolume|Film(Ahead|Eye)|Start(Guard|Reports)|SlowStartWatch|StutterWatch|NetworkSpeed|Arrivals|Delivery|SuppliedMedia|SkipMarkers|NextEpisode',
    ),
    flows: ['play_to_picture'],
  },

  // The TV's focus, and the app on its way up.
  {
    pattern: kotlin('FocusOutline|GridScroll|RowSlide'),
    flows: ['navigation'],
    on: 'tv',
  },
  { pattern: kotlin('RingTiming'), flows: ['navigation', 'back'], on: 'tv' },
  {
    pattern: kotlin(
      'FinderHost|FinderPackage|FinderDeviceModule|SavedPages|ProfiledInstall|AccountGuard|LastViewers',
    ),
    flows: ['app_start'],
  },
  // Any other native code: the app still opens and plays with it.
  {
    pattern: new RegExp(`^${NATIVE}android/src/(main|cast)/`),
    flows: ['app_start', 'play_to_picture'],
  },

  // The screens in TypeScript that hold the start, the focus, Back and Play.
  {
    pattern: finder(
      'index\\.tsx|use-app\\.ts|app-pages\\.tsx|app/_layout\\.tsx',
    ),
    flows: ['app_start', 'navigation'],
  },
  {
    pattern: finder('app/\\+native-intent\\.ts|app-reads\\.ts|page-cache\\.ts'),
    flows: ['app_start'],
  },
  {
    pattern: finder('(use-)?launch-shell\\.ts'),
    flows: ['app_start'],
    on: 'redmi',
  },
  {
    pattern: finder('(back|use-page-back|use-exit-hint)\\.ts'),
    flows: ['back'],
  },
  {
    pattern: finder(
      'phone-(tabs|page)\\.tsx|tab-pages\\.ts|app/\\(abas\\)/(\\(raiz\\)/)?_layout\\.tsx',
    ),
    flows: ['navigation', 'back'],
    on: 'redmi',
  },
  // `tv-bar.tsx` and its like are the phone's way to a TV.
  {
    pattern: finder('(phone-.+|tv-(action|bar|picker))\\.tsx'),
    flows: ['navigation'],
    on: 'redmi',
  },
  {
    pattern: finder('tv-shell\\.tsx'),
    flows: ['navigation', 'back'],
    on: 'tv',
  },
  {
    pattern: finder(
      'tv-.+\\.tsx|(tv-focus|use-home-focus)\\.ts|shelf-slide\\.ts|page-dissolve\\.tsx',
    ),
    flows: ['navigation'],
    on: 'tv',
  },
  {
    pattern: finder(
      '(focus-ring|navigation|shelf-window|own-scroller|flash-scroller|use-landing)\\.ts|(home-screen|title-scroll)\\.tsx',
    ),
    flows: ['navigation'],
  },
  {
    pattern: finder(
      'play-(action|row)\\.tsx|(app-viewing|app-start-intent|player-options)\\.ts',
    ),
    flows: ['play_to_picture'],
  },
  { pattern: finder('player-timing\\.json'), flows: PLAYER },
]

/** These press keys on the player that `play_to_picture` left open, so the
 * runner cannot measure them without it. */
const NEEDS_PLAY: ReadonlySet<DeviceFlow> = new Set([
  'seek',
  'source_switch',
  'back',
])

/** What stays when the budget does not fit everything, first to last. */
const PRIORITY: readonly DeviceFlow[] = [
  'play_to_picture',
  'app_start',
  'navigation',
  'source_switch',
  'seek',
  'back',
]

const inOrder = (flows: ReadonlySet<DeviceFlow>) =>
  FLOWS.filter((flow) => flows.has(flow))

const isTv = (device: DeviceId) => DEVICE_PROFILES[device].formFactor === 'tv'

const measures = (device: DeviceId, flow: DeviceFlow) =>
  DEVICE_PROFILES[device].flowMetrics[flow].length > 0

/** The device a file is named after: `TclAudio.kt`, `tv-firestick2-focus.tsx`. */
function modelInName(file: string): DeviceId | undefined {
  const name = file.slice(file.lastIndexOf('/') + 1)
  const words = name
    .replaceAll(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
  return DEVICE_IDS.find((device) => words.includes(device))
}

/** The affected flows, by the clients that have what changed. */
function readPaths(files: readonly string[]): Map<Reach, Set<DeviceFlow>> {
  const reached = new Map<Reach, Set<DeviceFlow>>()
  for (const file of files) {
    if (NOT_IN_THE_APP.test(file)) continue
    const rule = RULES.find(({ pattern }) => pattern.test(file))
    if (!rule) continue
    const reach = modelInName(file) ?? rule.on ?? 'any'
    const flows = reached.get(reach) ?? new Set()
    for (const flow of rule.flows) flows.add(flow)
    reached.set(reach, flows)
  }
  return reached
}

function pickTarget(
  reached: ReadonlyMap<Reach, unknown>,
  model: DeviceId | undefined,
): ShortRunTarget {
  if (model) return model
  const named = DEVICE_IDS.find((id) => id !== 'redmi' && reached.has(id))
  if (named) return named
  if (reached.has('tv')) return 'tv'
  return reached.has('redmi') ? 'redmi' : 'tv'
}

const covers = (target: ShortRunTarget, reach: ShortRunTarget) =>
  reach === target || (reach === 'tv' && target !== 'tv' && isTv(target))

function readBudget(budget: ShortRunOptions['budget']): ShortRunBudget {
  const read = {
    ...DEFAULT_SHORT_RUN_BUDGET,
    ...budget,
    flowMinutes: {
      ...DEFAULT_SHORT_RUN_BUDGET.flowMinutes,
      ...budget?.flowMinutes,
    },
  }
  if (!Number.isFinite(read.minutes) || read.minutes <= 0) {
    throw new RangeError(`Invalid device-minute budget: ${read.minutes}`)
  }
  const costs = [read.setupMinutes, ...Object.values(read.flowMinutes)]
  if (costs.some((cost) => !Number.isFinite(cost) || cost < 0)) {
    throw new RangeError('Invalid device-minute cost')
  }
  return read
}

/** The flows that fit, with the play some need, and the minutes they take. */
function fitBudget(wanted: ReadonlySet<DeviceFlow>, budget: ShortRunBudget) {
  const flows = new Set<DeviceFlow>()
  let minutes = budget.setupMinutes
  for (const flow of PRIORITY) {
    if (!wanted.has(flow)) continue
    const added = new Set<DeviceFlow>([flow])
    if (NEEDS_PLAY.has(flow) && !flows.has('play_to_picture')) {
      added.add('play_to_picture')
    }
    let cost = 0
    for (const each of added) cost += budget.flowMinutes[each]
    if (minutes + cost > budget.minutes) continue
    minutes += cost
    for (const each of added) flows.add(each)
  }
  return { flows, minutes: flows.size > 0 ? minutes : 0 }
}

/** The short run for a PR, from the files it changed, with paths from the repo
 * root. */
export function planShortRun(
  files: readonly string[],
  options: ShortRunOptions = {},
): ShortRunPlan {
  const budget = readBudget(options.budget)
  const deviceOnlyBugFix = options.deviceOnlyBugFix ?? false
  const reached = readPaths(files)
  if (reached.size === 0) {
    if (!deviceOnlyBugFix) {
      return { required: false, reason: 'no_device_dependent_path' }
    }
    reached.set('any', new Set(FLOWS))
  }

  const target = pickTarget(reached, options.model)
  const affected = new Set<DeviceFlow>()
  const omitted: OmittedFlow[] = []
  for (const [reach, flows] of reached) {
    if (reach === 'any' || covers(target, reach)) {
      for (const flow of flows) affected.add(flow)
    } else {
      for (const flow of inOrder(flows)) {
        omitted.push({ flow, target: reach, reason: 'one_device' })
      }
    }
  }

  const candidates = target === 'tv' ? DEVICE_IDS.filter(isTv) : [target]
  const measured = new Set(
    [...affected].filter((flow) =>
      candidates.some((device) => measures(device, flow)),
    ),
  )
  const fit = fitBudget(measured, budget)
  for (const flow of inOrder(affected)) {
    if (!measured.has(flow)) {
      omitted.push({ flow, target, reason: 'unsupported' })
    } else if (!fit.flows.has(flow)) {
      omitted.push({ flow, target, reason: 'over_budget' })
    }
  }

  const flows = inOrder(fit.flows)
  return {
    required: true,
    deviceOnlyBugFix,
    target,
    devices: candidates.filter((device) =>
      flows.every((flow) => measures(device, flow)),
    ),
    affectedFlows: inOrder(affected),
    flows,
    omitted,
    estimatedMinutes: fit.minutes,
    budgetMinutes: budget.minutes,
  }
}
