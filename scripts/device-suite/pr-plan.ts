// Offline suggestion only (#5897). Read repository paths from git diff --name-only -z.
//
// The Android app's player is Kotlin. The playback rules in TypeScript
// (`playback-recovery.ts`, `slow-file.ts`) run on the site, and
// `tv-routes.ts`, `phone-routes.ts` and `*-latency*.ts` are tools that measure
// a device, so none of them asks for a run.
//
// Plain `node` runs files that import this, so only erasable TypeScript syntax
// is used.

import { readFileSync } from 'node:fs'
import { DEVICE_PROFILES, isDeviceId } from './devices.ts'
import { DEVICE_IDS, FLOWS, type DeviceFlow, type DeviceId } from './schema.ts'

/** `tv` is any TV that measures the planned flows. */
export type ShortRunTarget = 'tv' | DeviceId

// The pilot measured whole runs, not costs per flow.
const SHORT_RUN_MINUTES = 10

export type ShortRunOptions = {
  /** The one model the change is about, when its paths do not say so. */
  readonly model?: DeviceId
  /** The reason documented in the PR, independent of the changed paths. */
  readonly reason?: 'device_only_bug' | 'functional' | 'performance'
}

/** An affected flow this run does not measure. */
export type OmittedFlow = {
  readonly flow: DeviceFlow
  readonly target: ShortRunTarget
  readonly reason: 'one_device' | 'unsupported'
}

export type SuggestedShortRun = {
  readonly suggested: true
  readonly reason: ShortRunOptions['reason']
  readonly target: ShortRunTarget
  /** The devices that serve, any of them. One result is enough. */
  readonly devices: readonly DeviceId[]
  readonly affectedFlows: readonly DeviceFlow[]
  /** What the runner gets: the supported flows, and the play that some
   * of them need before them. Empty when the suite can measure none. */
  readonly flows: readonly DeviceFlow[]
  readonly omitted: readonly OmittedFlow[]
  readonly runnerArgs: readonly string[]
  readonly budgetMinutes: number
}

export type ShortRunPlan =
  | { readonly suggested: false; readonly reason: string }
  | SuggestedShortRun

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

/** The short run for a PR, from the files it changed, with paths from the repo
 * root. */
export function planShortRun(
  files: readonly string[],
  options: ShortRunOptions = {},
): ShortRunPlan {
  const { reason } = options
  const reached = readPaths(files)
  if (reached.size === 0) {
    if (reason !== 'device_only_bug') {
      return { suggested: false, reason: 'no_device_dependent_path' }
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
  for (const flow of inOrder(affected)) {
    if (!measured.has(flow))
      omitted.push({ flow, target, reason: 'unsupported' })
  }

  if ([...measured].some((flow) => NEEDS_PLAY.has(flow))) {
    measured.add('play_to_picture')
  }
  const flows = inOrder(measured)
  const devices = candidates.filter((device) =>
    flows.every((flow) => measures(device, flow)),
  )
  const [first] = devices
  const minutes = String(SHORT_RUN_MINUTES)
  return {
    suggested: true,
    reason,
    target,
    devices,
    affectedFlows: inOrder(affected),
    flows,
    omitted,
    budgetMinutes: SHORT_RUN_MINUTES,
    runnerArgs:
      !first || flows.length === 0
        ? []
        : [
            '--device',
            first,
            '--minutes',
            minutes,
            '--max-minutes',
            minutes,
            '--flows',
            flows.join(','),
          ],
  }
}

if (import.meta.main) {
  const model = process.argv[2]
  if (model !== undefined && !isDeviceId(model))
    throw new Error('Invalid device model')
  const files = readFileSync(0, 'utf8').split('\0')
  const plan = planShortRun(files, model ? { model } : {})
  console.log(JSON.stringify(plan, null, 2))
}
