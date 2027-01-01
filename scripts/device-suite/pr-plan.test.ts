import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { planShortRun, type ShortRunOptions } from './pr-plan.ts'

const ROOT = resolve(import.meta.dirname, '../..')
const FINDER = 'packages/finder'
const NATIVE = `${FINDER}/modules/finder-device/android`
const KOTLIN = `${NATIVE}/src/main/java/cloud/temestudo/finder`

const TVS = ['firestick2', 'firestick', 'tcl']
const FIRE_STICKS = ['firestick2', 'firestick']
const ALL_FLOWS = [
  'app_start',
  'navigation',
  'play_to_picture',
  'seek',
  'source_switch',
  'back',
]

function planned(files: readonly string[], options?: ShortRunOptions) {
  const plan = planShortRun(files, options)
  if (!plan.required) throw new Error(`no device run: ${plan.reason}`)
  return plan
}

/** A path that moved would quietly stop asking for a device. */
function expectInTree(file: string) {
  expect(existsSync(resolve(ROOT, file)), `${file} is not in the tree`).toBe(
    true,
  )
}

describe('changes no device run is needed for (#5897)', () => {
  it.each([
    'packages/engine/src/index.ts',
    'packages/mcp-server/src/index.ts',
    'packages/pc-service/main.go',
    'frontend/src/ui/shadcn/button.tsx',
    'docs/agents/testing.md',
    'AGENTS.md',
    // The site's player and the rules it shares only with the site.
    `${FINDER}/web-player.ts`,
    `${FINDER}/slow-file.ts`,
    `${FINDER}/playback-recovery.ts`,
    // Screens with nothing of the player, the focus or the start.
    `${FINDER}/stats-page.ts`,
    // Tests, stories and the tools that measure a device.
    `${FINDER}/tv-latency.ts`,
    `${FINDER}/tv-routes.ts`,
    `${FINDER}/phone-routes.ts`,
    `${FINDER}/tv-guide.ts`,
    `${FINDER}/phone-latency-run.ts`,
    `${FINDER}/tv-columns.stories.tsx`,
    `${FINDER}/app-version.json`,
    `${NATIVE}/src/test/java/SeekBarTest.kt`,
    `${NATIVE}/src/cast/test/NativeCastConnectTest.kt`,
  ])('%s', (file) => {
    expectInTree(file)
    expect(planShortRun([file])).toMatchObject({ required: false })
  })

  it('an empty diff', () => {
    expect(planShortRun([])).toMatchObject({ required: false })
  })
})

describe('changed paths to affected flows and one device (#5897)', () => {
  it.each([
    // Any TV plays, the TCL too.
    [
      `${KOTLIN}/ViewingActivity.kt`,
      ['play_to_picture', 'seek', 'source_switch'],
      'tv',
      TVS,
    ],
    [`${KOTLIN}/PictureCheck.kt`, ['play_to_picture'], 'tv', TVS],
    [`${KOTLIN}/SeekThumbnails.kt`, ['play_to_picture', 'seek'], 'tv', TVS],
    [
      `${KOTLIN}/SourceRace.kt`,
      ['play_to_picture', 'source_switch'],
      'tv',
      TVS,
    ],
    [
      `${NATIVE}/engine/engine_jni.c`,
      ['play_to_picture', 'seek', 'source_switch'],
      'tv',
      TVS,
    ],
    [`${FINDER}/play-action.tsx`, ['play_to_picture'], 'tv', TVS],
    // The TCL reports only the player.
    [`${KOTLIN}/FocusOutline.kt`, ['navigation'], 'tv', FIRE_STICKS],
    [`${FINDER}/tv-focus.ts`, ['navigation'], 'tv', FIRE_STICKS],
    [`${FINDER}/tv-shell.tsx`, ['navigation', 'back'], 'tv', FIRE_STICKS],
    [`${FINDER}/back.ts`, ['back'], 'tv', FIRE_STICKS],
    [`${KOTLIN}/FinderHost.kt`, ['app_start'], 'tv', FIRE_STICKS],
    [
      `${FINDER}/app/_layout.tsx`,
      ['app_start', 'navigation'],
      'tv',
      FIRE_STICKS,
    ],
    // Native code with no rule of its own still starts and plays once.
    [
      `${KOTLIN}/CsvExport.kt`,
      ['app_start', 'play_to_picture'],
      'tv',
      FIRE_STICKS,
    ],
    // What the whole APK is built from.
    [`${FINDER}/package.json`, ALL_FLOWS, 'tv', FIRE_STICKS],
    [`${NATIVE}/build.gradle`, ALL_FLOWS, 'tv', FIRE_STICKS],
    // Only the phone has these.
    [`${FINDER}/phone-tabs.tsx`, ['navigation', 'back'], 'redmi', ['redmi']],
    [
      `${FINDER}/app/(abas)/_layout.tsx`,
      ['navigation', 'back'],
      'redmi',
      ['redmi'],
    ],
    [`${FINDER}/launch-shell.ts`, ['app_start'], 'redmi', ['redmi']],
    // Named after the TV that the phone controls.
    [`${FINDER}/tv-bar.tsx`, ['navigation'], 'redmi', ['redmi']],
    [`${KOTLIN}/SideTaps.kt`, ['play_to_picture', 'seek'], 'redmi', ['redmi']],
  ])('%s', (file, affectedFlows, target, devices) => {
    expectInTree(file)
    expect(planned([file])).toMatchObject({
      affectedFlows,
      target,
      devices,
      omitted: [],
    })
  })

  it('joins the flows of every changed path, in the order the runner takes', () => {
    const plan = planned([
      `${KOTLIN}/SourceRace.kt`,
      'docs/agents/testing.md',
      `${KOTLIN}/FinderHost.kt`,
      `${FINDER}/tv-focus.ts`,
    ])
    expect(plan.flows).toEqual([
      'app_start',
      'navigation',
      'play_to_picture',
      'source_switch',
    ])
  })

  it('plays before Back, which the runner presses on the open player', () => {
    const plan = planned([`${FINDER}/back.ts`])
    expect(plan.affectedFlows).toEqual(['back'])
    expect(plan.flows).toEqual(['play_to_picture', 'back'])
  })

  it('takes the phone for a phone change beside one both clients share', () => {
    const plan = planned([
      `${FINDER}/phone-tabs.tsx`,
      `${KOTLIN}/PictureCheck.kt`,
    ])
    expect(plan).toMatchObject({
      target: 'redmi',
      affectedFlows: ['navigation', 'play_to_picture', 'back'],
      omitted: [],
    })
  })

  it('says what one device leaves out when the TV and the phone both changed', () => {
    const plan = planned([`${FINDER}/tv-focus.ts`, `${FINDER}/launch-shell.ts`])
    expect(plan).toMatchObject({
      target: 'tv',
      flows: ['navigation'],
      omitted: [{ flow: 'app_start', target: 'redmi', reason: 'one_device' }],
    })
  })
})

describe('changes specific to a model (#5897)', () => {
  it('runs only on the model the PR names', () => {
    expect(
      planned([`${KOTLIN}/PictureCheck.kt`], { model: 'tcl' }),
    ).toMatchObject({
      target: 'tcl',
      devices: ['tcl'],
      flows: ['play_to_picture'],
    })
  })

  it.each([
    [`${KOTLIN}/TclAudio.kt`, 'tcl'],
    [`${KOTLIN}/Firestick2Decoder.kt`, 'firestick2'],
    [`${KOTLIN}/FirestickDecoder.kt`, 'firestick'],
    [`${FINDER}/tv-firestick2-focus.tsx`, 'firestick2'],
    [`${KOTLIN}/RedmiCodec.kt`, 'redmi'],
  ])('reads the model in %s', (file, device) => {
    expect(planned([file])).toMatchObject({
      target: device,
      devices: [device],
    })
  })

  it('says which flows the model cannot measure', () => {
    expect(planned([`${FINDER}/tv-focus.ts`], { model: 'tcl' })).toMatchObject({
      devices: ['tcl'],
      flows: [],
      omitted: [{ flow: 'navigation', target: 'tcl', reason: 'unsupported' }],
    })
  })
})

describe('a fix for a bug only a device shows (#5897)', () => {
  it('needs a device even when it changes nothing of the app', () => {
    expect(
      planned(['frontend/src/ui/shadcn/button.tsx'], {
        deviceOnlyBugFix: true,
      }),
    ).toMatchObject({
      deviceOnlyBugFix: true,
      target: 'tv',
      flows: ALL_FLOWS,
    })
  })
})

describe('the device-minute budget (#5897)', () => {
  it('fits the whole suite in 10 minutes by default', () => {
    const plan = planned([`${FINDER}/package.json`])
    expect(plan.budgetMinutes).toBe(10)
    expect(plan.estimatedMinutes).toBeLessThanOrEqual(10)
    expect(plan.omitted).toEqual([])
  })

  it('drops flows over the budget and says which', () => {
    const plan = planned([`${FINDER}/package.json`], {
      budget: { setupMinutes: 5, flowMinutes: { play_to_picture: 3 } },
    })
    // 5 of setup, 3 to play, 1 to start and 1 to navigate.
    expect(plan.flows).toEqual(['app_start', 'navigation', 'play_to_picture'])
    expect(plan.estimatedMinutes).toBe(10)
    expect(plan.omitted).toEqual([
      { flow: 'seek', target: 'tv', reason: 'over_budget' },
      { flow: 'source_switch', target: 'tv', reason: 'over_budget' },
      { flow: 'back', target: 'tv', reason: 'over_budget' },
    ])
  })

  it('counts the play that a flow needs before it', () => {
    const plan = planned([`${FINDER}/back.ts`], {
      budget: { minutes: 5, setupMinutes: 4 },
    })
    expect(plan.flows).toEqual([])
    expect(plan.estimatedMinutes).toBe(0)
    expect(plan.omitted).toEqual([
      { flow: 'back', target: 'tv', reason: 'over_budget' },
    ])
  })

  it("takes the pilot's number in place of the 10 minutes", () => {
    const costs = { setupMinutes: 9 }
    const file = `${KOTLIN}/ViewingActivity.kt`
    expect(planned([file], { budget: costs }).flows).toEqual([
      'play_to_picture',
    ])
    expect(
      planned([file], { budget: { ...costs, minutes: 12 } }),
    ).toMatchObject({ budgetMinutes: 12, estimatedMinutes: 12, omitted: [] })
  })

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])(
    'refuses a budget of %s minutes',
    (minutes) => {
      expect(() =>
        planShortRun([`${FINDER}/back.ts`], { budget: { minutes } }),
      ).toThrow(RangeError)
    },
  )
})
