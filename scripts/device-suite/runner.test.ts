import { describe, expect, it } from 'vite-plus/test'
import { resolveCliExitCode } from './run.ts'
import { LAB_PACKAGE } from '../lab-apk-check.ts'
import type { DeviceSession, ShellResult } from './devq.ts'
import type { ApkInspector, MediaProbe } from './preflight.ts'
import {
  planAlternatingSchedule,
  runDeviceSuite,
  type Clock,
  type SuiteRunOptions,
} from './runner.ts'
import { FLOWS, parseDeviceResult, validateDeviceResult } from './index.ts'

function okShell(stdout: string): ShellResult {
  return { exitCode: 0, stdout, stderr: '' }
}

/** What the lab build logs for a picked source, as in request 556. */
const SWITCH_LOG = [
  '   12355.000  5012  5012 I SUITE_MARK: switch_start',
  '   12359.269  4321  4321 I FinderOpening: step file_change, picked, route link, duration 14209',
  '   12359.270  4321  4321 I FinderOpening: step source, manual, format direct',
  '   12359.282  4321  4321 I FinderOpening: step link, opened',
].join('\n')

function createFakeClock() {
  let now = 1_000
  const clock: Clock = {
    nowMs: () => now,
    async sleep(ms: number) {
      now += ms
    },
  }
  return {
    clock,
    advance: (ms: number) => {
      now += ms
    },
  }
}

type FakeDeviceBehavior = {
  readonly baseSlowdownMs?: number
  readonly candidateSlowdownMs?: number
  readonly humanAtSlot?: number
  readonly throwAtSlot?: number
  readonly missingTempAtSlot?: number
  readonly failRestore?: boolean
  readonly screenOffInitially?: boolean
  readonly hdmiCecOn?: boolean
}

const node = (words: string, bounds: string, more = '') =>
  `<node text="${words}" content-desc="" ${more} bounds="${bounds}" />`

/** What the phone shows on each screen, all at once. */
const PHONE_SCREEN = [
  node('Bruno', '[939,2190][1005,2256]'),
  node('Bruno', '[354,443][728,900]', 'clickable="true"'),
  node('Continuar assistindo', '[44,1748][576,1798]'),
  node('Continuar de 18:17', '[91,1287][989,1429]', 'clickable="true"'),
  // As request 588 read them, but the row of all the sources.
  `<node text="1080p" content-desc="Qualidade: 1080p" clickable="true" bounds="[937,920][1069,1052]" />`,
  node('Ver todas as fontes (2), abre outra página', '[1500,800][2300,900]'),
  node('96p', '[1575,198][2345,306]'),
  node('96p', '[1575,312][2345,444]', 'clickable="true"'),
  node(
    '48p, recomendada, em reprodução',
    '[1575,558][2345,690]',
    'clickable="true" selected="true"',
  ),
].join('')

function createFakeHarness(behavior: FakeDeviceBehavior = {}) {
  const { clock, advance } = createFakeClock()
  const commands: string[] = []
  const installs: string[] = []
  const restoredActions: string[] = []
  let activeBuild: 'base' | 'candidate' = 'base'
  let slotCounter = 0
  let inMeasurement = false

  const session: DeviceSession = {
    device: 'firestick2',
    requestId: 77,
    async checkInUse() {
      if (
        behavior.humanAtSlot !== undefined &&
        slotCounter >= behavior.humanAtSlot
      ) {
        return { state: 'human', reason: 'remote_button_pressed' }
      }
      return { state: 'free' }
    },
    async open() {
      advance(40)
      commands.push('devq:open')
      return okShell('opened')
    },
    async relay(devicePort, hostPort) {
      advance(15)
      commands.push(`devq:relay:${devicePort}:${hostPort}`)
      return okShell('relayed')
    },
    async recordDid(what, opts) {
      advance(10)
      commands.push(
        `devq:did:${what}:${opts?.persist ? 'persist' : (opts?.undo ?? '')}`,
      )
      return okShell('recorded')
    },
    async installApk(apkPath: string) {
      advance(250)
      installs.push(apkPath)
      commands.push(`install:${apkPath}`)
      activeBuild = apkPath.includes('candidate') ? 'candidate' : 'base'
      return okShell('Success')
    },
    async begin() {
      advance(20)
      slotCounter++
      inMeasurement = true
      commands.push(`devq:begin:${slotCounter}`)
      if (
        behavior.humanAtSlot !== undefined &&
        slotCounter === behavior.humanAtSlot
      ) {
        inMeasurement = false
        return { ok: false, cause: 'human', reason: 'remote_button_pressed' }
      }
      return { ok: true }
    },
    async end() {
      advance(20)
      inMeasurement = false
      commands.push(`devq:end:${slotCounter}`)
      return { ok: true }
    },
    async startSample(pkg) {
      advance(5)
      commands.push(`devq:sample:start:${pkg}`)
      return okShell('sampling')
    },
    async stopSample() {
      advance(5)
      commands.push('devq:sample:stop')
      restoredActions.push('stopSample')
      return { frames: 60, lateFrames: 1, relayBytes: 8192 }
    },
    async clearAppData(pkg) {
      advance(35)
      commands.push(`devq:clear:${pkg}`)
      restoredActions.push(`clear:${pkg}`)
      if (behavior.failRestore && slotCounter > 0) {
        return { exitCode: 1, stdout: '', stderr: 'device offline' }
      }
      return okShell('Success')
    },
    async close() {
      advance(30)
      commands.push('devq:close')
      restoredActions.push('close')
      return okShell('closed')
    },
    async shell(command: string) {
      advance(inMeasurement ? 25 : 10)
      commands.push(`shell:${command}`)
      if (
        inMeasurement &&
        behavior.throwAtSlot !== undefined &&
        slotCounter === behavior.throwAtSlot &&
        command.includes('am start')
      ) {
        throw new Error('adb transport closed unexpectedly')
      }
      if (command.includes('ro.product.model')) {
        return okShell('model=AFTMM\nrelease=7.1.2\nsdk=25\nfireos=6.7.0.2\n')
      }
      if (command.includes('uiautomator dump')) return okShell(PHONE_SCREEN)
      if (command.includes('dumpsys power')) {
        return okShell(
          behavior.screenOffInitially
            ? '  Display Power: state=OFF\n  mWakefulness=Asleep\n'
            : '  Display Power: state=ON\n  mWakefulness=Awake\n',
        )
      }
      if (command.includes('hdmi_control_enabled')) {
        return okShell(behavior.hdmiCecOn ? '1\n' : '0\n')
      }
      if (command.includes('dumpsys hdmi_control')) {
        return okShell(
          behavior.hdmiCecOn
            ? 'mHdmiControlEnabled: true\n'
            : 'mHdmiControlEnabled: false\n',
        )
      }
      if (command.includes('df /data')) {
        return okShell(
          'Filesystem Size Used Free Blksize\n/data 5.2G 2.1G 3.1G 4096\n',
        )
      }
      if (command.includes('am force-stop')) {
        if (!inMeasurement) restoredActions.push(`force-stop:${command}`)
        return okShell('')
      }
      const extra =
        activeBuild === 'candidate'
          ? (behavior.candidateSlowdownMs ?? 0)
          : (behavior.baseSlowdownMs ?? 0)
      const jitter = (slotCounter % 3) * 4

      if (command.includes('am start -W')) {
        return okShell(
          `Status: ok\nTotalTime: ${1100 + extra + jitter}\nComplete\n`,
        )
      }
      if (
        command.includes('dumpsys gfxinfo') &&
        command.includes('framestats')
      ) {
        const lateDuration =
          activeBuild === 'candidate' && extra > 0 ? 32_000_000 : 12_000_000
        return okShell(
          [
            'Total frames rendered: 10',
            `Janky frames: ${extra > 0 ? 3 : 1} (${extra > 0 ? '30.00' : '10.00'}%)`,
            '---PROFILEDATA---',
            'Flags,IntendedVsync,Vsync,OldestInputEvent,NewestInputEvent,HandleInputStart,AnimationStart,PerformTraversalsStart,DrawStart,SyncQueued,SyncStart,IssueDrawCommandsStart,SwapBuffers,FrameCompleted,',
            `0,100000000,100000000,0,0,101000000,102000000,103000000,104000000,105000000,106000000,107000000,108000000,${100_000_000 + lateDuration},`,
            '0,116666667,116666667,0,0,117000000,118000000,119000000,120000000,121000000,122000000,123000000,124000000,126000000,',
            '---PROFILEDATA---',
          ].join('\n'),
        )
      }
      if (command.includes('dumpsys meminfo')) {
        const pssKb = (175 + Math.round(extra / 20)) * 1024
        return okShell(
          `        TOTAL:   ${pssKb}      TOTAL SWAP (KB):        0\n`,
        )
      }
      if (command.includes('logcat -d')) {
        const drawNs =
          1_000_000_000 + (40 + Math.round(extra / 5) + jitter) * 1_000_000
        const openMs = 1200 + extra + jitter
        const seekMs = 420 + Math.round(extra / 2) + jitter
        const switchMs = 820 + Math.round(extra / 2) + jitter
        return okShell(
          [
            '01-01 12:00:00.100  1000  1000 I RingTiming: key 1 1000000000 22',
            `01-01 12:00:00.150  1000  1000 I RingTiming: draw 1 ${drawNs} 0`,
            'I SUITE_MARK: play_start',
            'I FinderLab: watch 5000',
            `I FinderLab: ready 5000 ${openMs - 12}`,
            `I FinderLab: frame 5000 ${openMs}`,
            `I FinderLab: moving 5000 ${openMs + 100}`,
            `01-01 12:00:01.000  1000  1000 I FinderOpening: step link, opened, duration ${openMs}`,
            `01-01 12:00:06.000  1000  1000 I FinderOpening: step seek, landed, position 120, duration ${seekMs}`,
            `01-01 12:00:09.000  1000  1000 I FinderOpening: step file_change, manual, route direct, duration ${switchMs}`,
            '01-01 12:00:10.000  1000  1000 W VideoFrameReleaseHelper: droppedFrames=0',
          ].join('\n'),
        )
      }
      if (command.includes('/sys/class/thermal')) {
        if (
          behavior.missingTempAtSlot !== undefined &&
          slotCounter === behavior.missingTempAtSlot
        ) {
          return okShell('0\n')
        }
        return okShell(`${43000 + slotCounter * 200}\n`)
      }
      if (command.includes('dumpsys battery')) {
        return okShell('  temperature: 0\n')
      }
      return okShell('')
    },
  }

  const apkInspector: ApkInspector = async (path) => ({
    status: 'pass',
    sha256: path.includes('candidate') ? 'b'.repeat(64) : 'a'.repeat(64),
    reasons: [],
  })

  const mediaProbe: MediaProbe = async () => {
    advance(30)
    return {
      reachable: true,
      speedMBps: 22.5,
      bytesRead: 4 * 1024 * 1024,
      durationMs: 180,
    }
  }

  const baseOptions: SuiteRunOptions = {
    session,
    noiseCalibration: {
      status: 'calibrated',
      deviceId: 'firestick2',
      model: 'AFTMM',
      floors: {
        app_start_usable: 0,
        key_response: 0,
        touch_response: 0,
        late_frames: 0,
        late_frame_rate: 0,
        watch_to_frame: 0,
        watch_to_ready: 0,
        watch_to_motion: 0,
        stalls: 0,
        stall_time: 0,
        dropped_frames: 0,
        switch_time: 0,
        seek_time: 0,
        memory: 0,
      },
      calibratedAt: '2026-12-31',
      note: 'Calibrated fixture for Fire Stick runner tests',
    },
    apkInspector,
    mediaProbe,
    clock,
    baseApkPath: '/tmp/base.apk',
    candidateApkPath: '/tmp/candidate.apk',
    builds: {
      base: {
        id: 'finder-1.4.0',
        version: '1.4.0',
        commit: '62f1cd6fe7072475bebcc2a48eb5ebea27947f18',
      },
      candidate: {
        id: 'finder-1.4.1',
        version: '1.4.1',
        commit: '9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b',
      },
    },
    clipUrl: 'http://192.168.1.10:5181/clip.mp4',
    minLinkMBps: 5,
    manageSession: true,
    relayPorts: [
      { devicePort: 5182, hostPort: 5182 },
      { devicePort: 5181, hostPort: 5181 },
    ],
    settleMs: 10,
    playbackWindowMs: 20,
  }

  return { baseOptions, commands, installs, restoredActions }
}

describe('Fire Stick device suite runner (#5894)', () => {
  it('plans alternating AB/BA/AB schedule that skips redundant consecutive reinstalls', () => {
    const plan = planAlternatingSchedule({ includeControls: false })
    expect(plan.map((s) => `${s.scope}:${s.pair}:${s.role}`)).toEqual([
      'pair:1:base',
      'pair:1:candidate',
      'pair:2:candidate',
      'pair:2:base',
      'pair:3:base',
      'pair:3:candidate',
    ])

    const withControls = planAlternatingSchedule({ includeControls: true })
    expect(withControls.slice(0, 4).map((s) => s.role)).toEqual([
      'base',
      'base',
      'base',
      'base',
    ])
  })

  it('aborts with not_run before mutating device when preflight or link-speed gate fails', async () => {
    const { baseOptions, installs, commands } = createFakeHarness({
      hdmiCecOn: true,
    })

    const report = await runDeviceSuite({
      ...baseOptions,
      mediaProbe: async () => ({
        reachable: true,
        speedMBps: 1.0,
        bytesRead: 1024 * 1024,
        durationMs: 1000,
      }),
    })

    expect(report.preflight.ok).toBe(false)
    expect(report.overallVerdict).toBe('not_run')
    expect(installs).toEqual([])
    expect(report.restoration.executed).toBe(false)
    expect(report.timings.measureMs).toBe(0)
    expect(report.timings.restoreMs).toBe(0)
    expect(commands.some((c) => c.startsWith('devq:open'))).toBe(false)
    expect(commands.some((c) => c.includes('am start'))).toBe(false)
    expect(report.results.length).toBeGreaterThan(0)
    for (const result of report.results) {
      expect(result.verdict).toBe('not_run')
      expect(validateDeviceResult(result).ok).toBe(true)
    }
  })

  it('stops before a build that would not fit in the time limit, says so and still restores (#5898)', async () => {
    const whole = await runDeviceSuite(createFakeHarness().baseOptions)
    expect(whole.schedule).toHaveLength(6)

    const { baseOptions, restoredActions } = createFakeHarness()
    const report = await runDeviceSuite({
      ...baseOptions,
      maxMinutes: whole.timings.totalMs / 2 / 60_000,
    })

    expect(report.schedule.length).toBeGreaterThan(0)
    expect(report.schedule.length).toBeLessThan(6)
    expect(report.timings.totalMs).toBeLessThan(whole.timings.totalMs * 0.6)
    expect(report.overallVerdict).toBe('inconclusive')
    for (const result of report.results) {
      expect(result.status).toBe('interrupted')
      expect(result.reason).toBe('time_limit_reached')
    }
    expect(restoredActions).toContain('close')
    expect(report.restoration).toMatchObject({ executed: true, verified: true })
  })

  it('runs all 6 flows with minimal reinstalls (4 instead of 6), separate phase timings, API 25 commands, and valid #5893 passed results', async () => {
    const { baseOptions, installs, commands } = createFakeHarness({
      screenOffInitially: true,
    })

    const report = await runDeviceSuite(baseOptions)

    expect(report.preflight.ok).toBe(true)
    expect(report.overallVerdict).toBe('passed')
    // AB, BA, AB -> base, candidate, (skip candidate), base, (skip base), candidate = 4 installs
    expect(installs).toEqual([
      '/tmp/base.apk',
      '/tmp/candidate.apk',
      '/tmp/base.apk',
      '/tmp/candidate.apk',
    ])
    expect(report.schedule.filter((s) => s.skippedInstall)).toHaveLength(2)

    // Separate prepare, measure, restore timings
    expect(report.timings.prepareMs).toBeGreaterThan(0)
    expect(report.timings.measureMs).toBeGreaterThan(0)
    expect(report.timings.restoreMs).toBeGreaterThan(0)
    expect(report.timings.totalMs).toBe(
      report.timings.prepareMs +
        report.timings.measureMs +
        report.timings.restoreMs,
    )

    // Covers all 6 canonical flows and every #5891 metric
    const coveredFlows = new Set(report.results.map((r) => r.flow))
    expect(coveredFlows).toEqual(new Set(FLOWS))
    const coveredMetrics = new Set(report.results.map((r) => r.metric))
    expect(coveredMetrics).toEqual(
      new Set([
        'app_start_usable',
        'key_response',
        'late_frames',
        'late_frame_rate',
        'watch_to_frame',
        'watch_to_ready',
        'watch_to_motion',
        'stalls',
        'stall_time',
        'dropped_frames',
        'seek_time',
        'switch_time',
        'memory',
      ]),
    )

    // Every result round-trips cleanly through #5893 strict parser + privacy checks
    for (const result of report.results) {
      expect(result.verdict).toBe('passed')
      const roundTripped = parseDeviceResult(JSON.stringify(result))
      expect(roundTripped).toEqual(result)
    }

    // API 25 compatibility: no API 26+-only commands, no screenrecord, no force-stop of launcher
    const shellCmds = commands.filter((c) => c.startsWith('shell:'))
    for (const cmd of shellCmds) {
      expect(cmd).not.toMatch(
        /\bcmd\s+(package|activity|thermalservice|connectivity)\b/,
      )
      expect(cmd).not.toMatch(/\bhead\s+-c\b/)
      expect(cmd).not.toMatch(/\bstat\s+-c\b/)
      expect(cmd).not.toMatch(/\bscreenrecord\b/)
      expect(cmd).not.toMatch(/--bypass-low-target-sdk-block/)
    }

    // Restoration ran and verified
    expect(report.restoration).toEqual({
      executed: true,
      verified: true,
      errors: [],
    })
  })

  it('detects a real slowdown in candidate as regressed across alternating pairs', async () => {
    const { baseOptions } = createFakeHarness({
      candidateSlowdownMs: 400,
    })

    const report = await runDeviceSuite({
      ...baseOptions,
      flows: ['app_start', 'play_to_picture'],
    })

    expect(report.overallVerdict).toBe('regressed')
    const appStart = report.results.find((r) => r.metric === 'app_start_usable')
    const play = report.results.find((r) => r.metric === 'watch_to_frame')
    expect(appStart?.verdict).toBe('regressed')
    expect(play?.verdict).toBe('regressed')
  })

  it('stops immediately on human interruption, yields interrupted/inconclusive without fake zeros, and restores device', async () => {
    const { baseOptions, restoredActions } = createFakeHarness({
      humanAtSlot: 3,
    })

    const report = await runDeviceSuite({
      ...baseOptions,
      flows: ['app_start', 'navigation'],
    })

    expect(report.overallVerdict).toBe('inconclusive')
    expect(report.schedule.length).toBeLessThanOrEqual(3)
    expect(report.restoration.executed).toBe(true)
    expect(report.restoration.verified).toBe(true)
    expect(restoredActions).toContain(`clear:${LAB_PACKAGE}`)
    expect(restoredActions).toContain('close')

    for (const result of report.results) {
      expect(result.status).toBe('interrupted')
      expect(result.verdict).toBe('inconclusive')
      expect(validateDeviceResult(result).ok).toBe(true)
    }
  })

  it('always restores the device in finally after an unexpected mid-run transport failure', async () => {
    const { baseOptions, restoredActions } = createFakeHarness({
      throwAtSlot: 2,
      failRestore: false,
    })

    const report = await runDeviceSuite({
      ...baseOptions,
      flows: ['app_start'],
    })

    expect(report.overallVerdict).toBe('inconclusive')
    expect(report.restoration.executed).toBe(true)
    expect(report.restoration.verified).toBe(true)
    expect(report.timings.restoreMs).toBeGreaterThan(0)
    expect(restoredActions).toContain(`clear:${LAB_PACKAGE}`)
    expect(restoredActions).toContain('close')
    for (const result of report.results) {
      expect(result.verdict).toBe('inconclusive')
      expect(result.reason).toBe('unexpected_device_error_error')
      expect(result.reason).not.toContain('adb transport')
      expect(validateDeviceResult(result).ok).toBe(true)
    }
  })

  it('skips the first install too when initialInstalledSha256 already matches base', async () => {
    const { baseOptions, installs } = createFakeHarness()

    const report = await runDeviceSuite({
      ...baseOptions,
      flows: ['app_start'],
      initialInstalledSha256: 'a'.repeat(64),
    })

    expect(report.overallVerdict).toBe('passed')
    expect(installs).toEqual([
      '/tmp/candidate.apk',
      '/tmp/base.apk',
      '/tmp/candidate.apk',
    ])
  })

  it('marks missing temperature as inconclusive rather than faking 0', async () => {
    const { baseOptions } = createFakeHarness({ missingTempAtSlot: 2 })

    const report = await runDeviceSuite({
      ...baseOptions,
      session: { ...baseOptions.session, device: 'firestick' },
      noiseCalibration: {
        ...baseOptions.noiseCalibration!,
        deviceId: 'firestick',
      },
      flows: ['app_start'],
    })

    expect(report.overallVerdict).toBe('inconclusive')
    expect(report.results[0]?.reason).toBe('missing_temperature')
    expect(report.results[0]?.pairs[0]?.candidate?.temperatureC).toBeNull()
  })

  it('reports unverified restoration errors when cleanup fails but still attempts session close', async () => {
    const { baseOptions, restoredActions } = createFakeHarness({
      throwAtSlot: 1,
      failRestore: true,
    })

    const report = await runDeviceSuite({
      ...baseOptions,
      flows: ['app_start'],
    })

    expect(report.restoration.executed).toBe(true)
    expect(report.restoration.verified).toBe(false)
    expect(report.restoration.errors.length).toBeGreaterThan(0)
    expect(restoredActions).toContain('close')
  })

  it('shares a single base install across optional control runs and Pair 1 base', async () => {
    const { baseOptions, installs } = createFakeHarness()

    const report = await runDeviceSuite({
      ...baseOptions,
      flows: ['app_start'],
      includeControls: true,
    })

    expect(report.overallVerdict).toBe('passed')
    expect(report.schedule).toHaveLength(9)
    expect(installs).toHaveLength(4)
    expect(report.results[0]?.controls).toHaveLength(3)
  })

  it('preserves every raw multi-event sample intact so verdict computes the true sorted median (#5893, #5894)', async () => {
    const { baseOptions } = createFakeHarness()
    const multiSampleSession: DeviceSession = {
      ...baseOptions.session,
      async shell(command: string) {
        if (command.includes('logcat -d') && command.includes('RingTiming')) {
          // Deliberately unsorted key responses: [90, 20, 40, 100, 30]
          // Unsorted middle index [2] is 40, true sorted median is 40 ->
          // use [90, 20, 100, 30, 40] where unsorted index [2] is 100, true sorted median is 40!
          return okShell(
            [
              '01-01 12:00:00.100  1000  1000 I RingTiming: key 1 1000000000 22',
              '01-01 12:00:00.190  1000  1000 I RingTiming: draw 1 1090000000 0',
              '01-01 12:00:00.200  1000  1000 I RingTiming: key 2 2000000000 22',
              '01-01 12:00:00.220  1000  1000 I RingTiming: draw 2 2020000000 0',
              '01-01 12:00:00.300  1000  1000 I RingTiming: key 3 3000000000 21',
              '01-01 12:00:00.400  1000  1000 I RingTiming: draw 3 3100000000 0',
              '01-01 12:00:00.500  1000  1000 I RingTiming: key 4 4000000000 20',
              '01-01 12:00:00.530  1000  1000 I RingTiming: draw 4 4030000000 0',
              '01-01 12:00:00.600  1000  1000 I RingTiming: key 5 5000000000 19',
              '01-01 12:00:00.640  1000  1000 I RingTiming: draw 5 5040000000 0',
            ].join('\n'),
          )
        }
        return baseOptions.session.shell(command)
      },
    }

    const report = await runDeviceSuite({
      ...baseOptions,
      session: multiSampleSession,
      flows: ['navigation'],
    })

    const keyResult = report.results.find((r) => r.metric === 'key_response')!
    expect(keyResult.pairs[0]?.base?.samples).toEqual([90, 20, 100, 30, 40])
    expect(keyResult.comparisons[0]?.baseValue).toBe(40)
    expect(validateDeviceResult(keyResult).ok).toBe(true)
  })

  it('records stopSample failures in restoration errors instead of swallowing them', async () => {
    const { baseOptions } = createFakeHarness()
    const failingSamplerSession: DeviceSession = {
      ...baseOptions.session,
      async stopSample() {
        throw new Error('sampler socket reset')
      },
    }

    const report = await runDeviceSuite({
      ...baseOptions,
      session: failingSamplerSession,
      flows: ['app_start'],
    })

    expect(report.restoration.verified).toBe(false)
    expect(report.restoration.errors).toContain('stopSample: Error')
  })

  it('allows busy in-use inside an already-open keeper session (manageSession: false) while failing when manageSession: true', async () => {
    const busyHarness = createFakeHarness()
    const busySession: DeviceSession = {
      ...busyHarness.baseOptions.session,
      async checkInUse() {
        return { state: 'busy', reason: 'keeper session active' }
      },
    }

    const keeperReport = await runDeviceSuite({
      ...busyHarness.baseOptions,
      session: busySession,
      manageSession: false,
      flows: ['app_start'],
    })
    expect(keeperReport.preflight.ok).toBe(true)
    expect(keeperReport.overallVerdict).toBe('passed')

    const managedReport = await runDeviceSuite({
      ...busyHarness.baseOptions,
      session: busySession,
      manageSession: true,
      flows: ['app_start'],
    })
    expect(managedReport.preflight.ok).toBe(false)
    expect(managedReport.overallVerdict).toBe('not_run')
  })

  it('opens configured relays before preflight probes clipUrl and does not re-open them in Phase 2', async () => {
    const { baseOptions, commands } = createFakeHarness()
    const order: string[] = []
    const trackedSession: DeviceSession = {
      ...baseOptions.session,
      async relay(devicePort, hostPort) {
        order.push(`relay:${devicePort}:${hostPort}`)
        return baseOptions.session.relay!(devicePort, hostPort)
      },
    }

    const report = await runDeviceSuite({
      ...baseOptions,
      session: trackedSession,
      manageSession: false,
      flows: ['app_start'],
      mediaProbe: async (clipUrl) => {
        order.push(`probe:${clipUrl}`)
        return {
          reachable: true,
          speedMBps: 20,
          bytesRead: 4 * 1024 * 1024,
          durationMs: 200,
        }
      },
    })

    expect(report.preflight.ok).toBe(true)
    expect(report.overallVerdict).toBe('passed')
    expect(order).toEqual([
      'relay:5182:5182',
      'relay:5181:5181',
      `probe:${baseOptions.clipUrl}`,
    ])
    expect(commands.filter((c) => c.startsWith('devq:relay:'))).toEqual([
      'devq:relay:5182:5182',
      'devq:relay:5181:5181',
    ])
  })

  it('confirms the lab profile picker once per launch before navigation or play_to_picture on TV and phone', async () => {
    const tvHarness = createFakeHarness()
    const tvReport = await runDeviceSuite({
      ...tvHarness.baseOptions,
      manageSession: false,
      flows: ['app_start', 'navigation', 'play_to_picture'],
    })
    expect(tvReport.overallVerdict).toBe('passed')

    // In each slot, DPAD_CENTER (23) runs before navigation resets gfxinfo,
    // and play_to_picture does not press an extra 23 before logcat -c.
    const slot1Start = tvHarness.commands.indexOf('devq:begin:1')
    const slot1End = tvHarness.commands.indexOf('devq:end:1')
    const slot1Cmds = tvHarness.commands.slice(slot1Start, slot1End)
    const gfxResetIdx = slot1Cmds.findIndex(
      (c) => c.includes('dumpsys gfxinfo') && c.includes('reset'),
    )
    expect(gfxResetIdx).toBeGreaterThan(0)
    expect(slot1Cmds[gfxResetIdx - 1]).toBe('shell:input keyevent 23')

    // When navigation is skipped, play_to_picture itself confirms the profile picker first.
    const playOnlyHarness = createFakeHarness()
    const playOnlyReport = await runDeviceSuite({
      ...playOnlyHarness.baseOptions,
      manageSession: false,
      flows: ['app_start', 'play_to_picture'],
    })
    expect(playOnlyReport.overallVerdict).toBe('passed')
    const pStart = playOnlyHarness.commands.indexOf('devq:begin:1')
    const pEnd = playOnlyHarness.commands.indexOf('devq:end:1')
    const pCmds = playOnlyHarness.commands.slice(pStart, pEnd)
    const logcatClearIdx = pCmds.indexOf('shell:logcat -c')
    expect(logcatClearIdx).toBeGreaterThan(0)
    expect(pCmds[logcatClearIdx - 1]).toBe('shell:input keyevent 23')
  })
})

describe('multi-device suite: Redmi touch, TCL player-only, Fire Stick separation and noise guard (#5896)', () => {
  const calibratedFloors = {
    status: 'calibrated' as const,
    floors: {
      app_start_usable: 0,
      key_response: 0,
      touch_response: 0,
      late_frames: 0,
      late_frame_rate: 0,
      watch_to_frame: 0,
      watch_to_ready: 0,
      watch_to_motion: 0,
      stalls: 0,
      stall_time: 0,
      dropped_frames: 0,
      switch_time: 0,
      seek_time: 0,
      memory: 0,
    },
    calibratedAt: '2026-12-31',
    note: 'Test calibration fixture',
  }

  function redmiSession(baseOptions: SuiteRunOptions): DeviceSession {
    return {
      ...baseOptions.session,
      device: 'redmi',
      async shell(command: string) {
        if (command.includes('ro.product.model')) {
          return okShell('model=2201116TG\nrelease=16\nsdk=36\nfireos=\n')
        }
        if (command.includes('logcat -d') && command.includes('TouchTiming')) {
          return okShell(
            [
              '01-01 12:00:00.100  1000  1000 I TouchTiming: down 1 1000000000 324 2250',
              '01-01 12:00:00.125  1000  1000 I TouchTiming: draw 1 1024000000 0',
            ].join('\n'),
          )
        }
        return baseOptions.session.shell(command)
      },
    }
  }

  it('drives redmi by touch, records touch_response instead of key_response, and skips TV HDMI-CEC preflight', async () => {
    const { baseOptions, commands } = createFakeHarness()
    const report = await runDeviceSuite({
      ...baseOptions,
      session: redmiSession(baseOptions),
      noiseCalibration: {
        ...calibratedFloors,
        deviceId: 'redmi',
        model: '2201116TG',
      },
    })

    expect(report.preflight.ok).toBe(true)
    expect(report.preflight.facts.hdmiCecOff).toBeNull()
    expect(report.preflight.facts.skippedChecks).toEqual(['hdmi_cec'])
    expect(report.device.id).toBe('redmi')
    expect(report.device.historyKey).toBe('redmi/2201116TG')
    expect(report.overallVerdict).toBe('passed')

    const metrics = new Set(report.results.map((r) => r.metric))
    expect(metrics.has('touch_response')).toBe(true)
    expect(metrics.has('key_response')).toBe(false)
    expect(
      report.results
        .filter((r) => r.metric === 'touch_response')
        .map((r) => r.flow),
    ).toEqual(['navigation', 'back'])

    expect(report.excludedMetrics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          metric: 'key_response',
          status: 'unsupported',
        }),
      ]),
    )

    const shellCmds = commands.filter((c) => c.startsWith('shell:'))
    expect(shellCmds.some((c) => c.includes('input tap'))).toBe(true)
    expect(shellCmds.some((c) => c.includes('input swipe'))).toBe(true)
    expect(
      shellCmds.some((c) => /input keyevent (19|20|21|22|23)\b/.test(c)),
    ).toBe(false)
    expect(shellCmds.some((c) => c.includes('hdmi_control'))).toBe(false)

    // The profile and not the tab, the button and not the shelf, the other
    // source and not the heading nor the one in play.
    for (const tap of [
      '541 672',
      '540 1358',
      '1003 986',
      '1900 850',
      '1960 378',
    ])
      expect(shellCmds).toContain(`shell:input tap ${tap}`)
    // The time to read the screen stays out of what is measured.
    for (const [mark, tap] of [
      ['play_start', '540 1358'],
      ['switch_start', '1960 378'],
    ]) {
      const at = shellCmds.indexOf(`shell:log -t SUITE_MARK ${mark}`)
      expect(shellCmds[at + 1]).toBe(`shell:input tap ${tap}`)
    }
    // The film plays again before the pick, and only after the last read.
    const pick = shellCmds.indexOf('shell:log -t SUITE_MARK switch_start')
    expect(shellCmds[pick - 1]).toBe('shell:input keyevent 126')
    expect(shellCmds[pick - 2]).toContain('uiautomator dump')

    for (const result of report.results) {
      expect(parseDeviceResult(JSON.stringify(result))).toEqual(result)
    }
  })

  it('stops a build when a screen is not the expected one, and keeps what came before (#5895)', async () => {
    const { baseOptions, commands } = createFakeHarness()
    const missed: string[] = []
    const report = await runDeviceSuite({
      ...baseOptions,
      session: {
        ...baseOptions.session,
        device: 'redmi',
        async shell(command: string) {
          if (command.includes('ro.product.model')) {
            return okShell('model=2201116TG\nrelease=16\nsdk=36\nfireos=\n')
          }
          return command.includes('uiautomator dump')
            ? okShell(node('Tenho um código de Sessão', '[44,1002][1036,1174]'))
            : baseOptions.session.shell(command)
        },
      },
      noiseCalibration: {
        ...calibratedFloors,
        deviceId: 'redmi',
        model: '2201116TG',
      },
      onMissed: (flow, lines) => missed.push(`${flow}: ${lines.join()}`),
    })

    expect(missed[0]).toBe('navigation: not on the screen: profile')
    expect(commands.some((c) => c.includes('input tap'))).toBe(false)
    const reasons = (flow: string) =>
      report.results
        .filter((r) => r.flow === flow)
        .flatMap((r) => r.pairs.map((pair) => pair.base?.missingReason))
    expect(new Set(reasons('app_start'))).toEqual(new Set([undefined]))
    expect(new Set(reasons('play_to_picture'))).toEqual(
      new Set(['screen_not_found']),
    )
    expect(report.overallVerdict).toBe('inconclusive')
  })

  it('sees one slow frame per tap among the frames of an animation, and late frames of every step (#5895)', async () => {
    const measured = async (tapMs: number) => {
      const { baseOptions } = createFakeHarness()
      let atMs = 1_000
      let rows: string[] = []
      const frame = (input: number, ms: number) => {
        atMs += 20
        const at = atMs * 1e6
        rows.push(`0,${at},${input},${at},${at},${at + ms * 1e6},`)
        // The device forgets all but the last 120.
        rows = rows.slice(-120)
      }
      const report = await runDeviceSuite({
        ...baseOptions,
        session: {
          ...baseOptions.session,
          device: 'redmi',
          async shell(command: string) {
            if (command.includes('ro.product.model')) {
              return okShell('model=2201116TG\nrelease=13\nsdk=33\nfireos=\n')
            }
            if (command.startsWith('logcat -d')) return okShell('')
            if (command.startsWith('input')) {
              frame(-7, tapMs)
              for (let i = 0; i < 90; i++) frame(0, 4)
            }
            if (command.includes('framestats')) {
              return okShell(
                [
                  '---PROFILEDATA---',
                  'Flags,IntendedVsync,InputEventId,HandleInputStart,SyncStart,FrameCompleted,',
                  ...rows,
                  '---PROFILEDATA---',
                ].join('\n'),
              )
            }
            return baseOptions.session.shell(command)
          },
        },
        flows: ['navigation'],
        noiseCalibration: {
          ...calibratedFloors,
          deviceId: 'redmi',
          model: '2201116TG',
        },
      })
      const samples = (metric: string) =>
        report.results.find((r) => r.metric === metric)!.pairs[0]!.base!.samples
      return {
        response: samples('touch_response'),
        late: samples('late_frames'),
      }
    }

    expect(await measured(6)).toEqual({
      response: [6, 6, 6, 6, 6],
      late: [0],
    })
    expect(await measured(56)).toEqual({
      response: [56, 56, 56, 56, 56],
      late: [5],
    })
  })

  it('runs tcl in player-only mode without screen capture and excludes unsupported metrics with clear reasons', async () => {
    const { baseOptions, commands } = createFakeHarness()
    const tclSession: DeviceSession = {
      ...baseOptions.session,
      device: 'tcl',
      async shell(command: string) {
        if (command.includes('ro.product.model')) {
          return okShell('model=BeyondTV6\nrelease=11\nsdk=30\nfireos=\n')
        }
        return baseOptions.session.shell(command)
      },
    }

    // Pass all 6 canonical flows to prove TCL excludes UI/screen-capture flows cleanly.
    const report = await runDeviceSuite({
      ...baseOptions,
      session: tclSession,
      flows: FLOWS,
      noiseCalibration: {
        ...calibratedFloors,
        deviceId: 'tcl',
        model: 'BeyondTV6',
      },
    })

    expect(report.preflight.ok).toBe(true)
    expect(report.device.id).toBe('tcl')
    expect(report.device.historyKey).toBe('tcl/BeyondTV6')
    expect(report.provisionalNoiseFloors).toEqual([
      { flow: 'play_to_picture', metric: 'watch_to_frame', floorMs: 1300 },
    ])
    expect(report.overallVerdict).toBe('passed')

    const coveredFlows = new Set(report.results.map((r) => r.flow))
    expect(coveredFlows).toEqual(
      new Set(['play_to_picture', 'seek', 'source_switch']),
    )
    const coveredMetrics = new Set(report.results.map((r) => r.metric))
    expect(coveredMetrics).toEqual(
      new Set([
        'watch_to_frame',
        'watch_to_ready',
        'watch_to_motion',
        'stalls',
        'stall_time',
        'memory',
        'seek_time',
        'switch_time',
      ]),
    )

    // Every screen-capture / UI metric is explicitly excluded, never fake 0 and never failing.
    const excludedNames = report.excludedMetrics.map((m) => m.metric)
    expect(excludedNames).toEqual(
      expect.arrayContaining([
        'app_start_usable',
        'key_response',
        'touch_response',
        'late_frames',
        'late_frame_rate',
        'dropped_frames',
      ]),
    )
    for (const excluded of report.excludedMetrics) {
      expect(excluded.status).toBe('unsupported')
      expect(excluded.reason.length).toBeGreaterThan(10)
    }

    // Strictly zero screen capture or gfxinfo or frame sampler commands on TCL.
    expect(commands.some((c) => /screenrecord|screencap|gfxinfo/.test(c))).toBe(
      false,
    )
    expect(commands.some((c) => c.startsWith('devq:sample:start'))).toBe(false)
    for (const result of report.results) {
      expect(result.verdict).toBe('passed')
      expect(parseDeviceResult(JSON.stringify(result))).toEqual(result)
    }
  })

  it('keeps firestick and firestick2 strictly separate in model identity and historyKey', async () => {
    const h1 = createFakeHarness()
    const h2 = createFakeHarness()

    const firstStickSession: DeviceSession = {
      ...h1.baseOptions.session,
      device: 'firestick',
      async shell(command: string) {
        if (command.includes('ro.product.model')) {
          return okShell('model=AFTSS\nrelease=9\nsdk=28\nfireos=7.7.1.8\n')
        }
        return h1.baseOptions.session.shell(command)
      },
    }

    const r1 = await runDeviceSuite({
      ...h1.baseOptions,
      session: firstStickSession,
      flows: ['app_start'],
      noiseCalibration: {
        ...calibratedFloors,
        deviceId: 'firestick',
        model: 'AFTSS',
      },
    })
    const r2 = await runDeviceSuite({
      ...h2.baseOptions,
      flows: ['app_start'],
    })

    expect(r1.provisionalNoiseFloors).toEqual([])
    expect(r1.device.id).toBe('firestick')
    expect(r1.device.model).toBe('AFTSS')
    expect(r1.device.historyKey).toBe('firestick/AFTSS')

    expect(r2.device.id).toBe('firestick2')
    expect(r2.device.model).toBe('AFTMM')
    expect(r2.device.historyKey).toBe('firestick2/AFTMM')

    expect(r1.device.historyKey).not.toBe(r2.device.historyKey)
    expect(r1.results[0]?.device.historyKey).toBe('firestick/AFTSS')
    expect(r2.results[0]?.device.historyKey).toBe('firestick2/AFTMM')
  })

  it('reports Redmi pilot floors only for selected flows, even when Back measures touch too', async () => {
    const run = async (flows: NonNullable<SuiteRunOptions['flows']>) => {
      const { baseOptions } = createFakeHarness({ candidateSlowdownMs: 3500 })
      return runDeviceSuite({
        ...baseOptions,
        session: redmiSession(baseOptions),
        noiseCalibration: undefined,
        flows,
      })
    }

    const report = await run(FLOWS)
    expect(report.provisionalNoiseFloors).toEqual([
      { flow: 'app_start', metric: 'app_start_usable', floorMs: 100 },
      { flow: 'navigation', metric: 'touch_response', floorMs: 100 },
      { flow: 'play_to_picture', metric: 'watch_to_frame', floorMs: 1100 },
    ])
    expect(report.noiseCalibration.floors).toEqual({})
    expect(report.gating).toBe(false)
    expect(resolveCliExitCode(report)).toBe(0)
    expect((await run(['back'])).provisionalNoiseFloors).toEqual([])
  })

  it('prevents an uncalibrated device from failing/gating even when candidate has a large slowdown', async () => {
    const { baseOptions } = createFakeHarness({ candidateSlowdownMs: 500 })

    // Omit noiseCalibration so the default profile's uncalibrated gate applies.
    const report = await runDeviceSuite({
      ...baseOptions,
      noiseCalibration: undefined,
      flows: ['app_start', 'play_to_picture'],
    })

    expect(report.provisionalNoiseFloors).toEqual([
      {
        flow: 'app_start',
        metric: 'app_start_usable',
        floorMs: 50,
        exploratory: true,
        sameBuildMaxMs: 43,
      },
    ])
    expect(report.noiseCalibration.floors).toEqual({})
    expect(resolveCliExitCode(report)).toBe(0)
    expect(report.gating).toBe(false)
    expect(report.noiseCalibration.status).toBe('uncalibrated')
    expect(report.overallVerdict).toBe('inconclusive')
    expect(report.overallVerdict).not.toBe('regressed')

    for (const result of report.results) {
      expect(result.gating).toBe(false)
      expect(result.verdict).toBe('inconclusive')
      expect(result.reason).toBe('uncalibrated_device_noise')
      expect(result.noise).not.toBeNull()
      expect(result.comparisons).toHaveLength(3)
      expect(parseDeviceResult(JSON.stringify(result))).toEqual(result)
    }
  })

  it('does not install or fail when tcl is asked to run only unsupported screen/UI flows', async () => {
    const { baseOptions, installs } = createFakeHarness()
    const tclSession: DeviceSession = {
      ...baseOptions.session,
      device: 'tcl',
      async shell(command: string) {
        if (command.includes('ro.product.model')) {
          return okShell('model=BeyondTV6\nrelease=11\nsdk=30\nfireos=\n')
        }
        return baseOptions.session.shell(command)
      },
    }

    const report = await runDeviceSuite({
      ...baseOptions,
      session: tclSession,
      flows: ['navigation', 'back'],
      noiseCalibration: {
        ...calibratedFloors,
        deviceId: 'tcl',
        model: 'BeyondTV6',
      },
    })

    expect(report.preflight.ok).toBe(true)
    expect(report.overallVerdict).toBe('not_run')
    expect(report.results).toEqual([])
    expect(installs).toEqual([])
    expect(report.excludedMetrics.map((m) => m.metric)).toEqual(
      expect.arrayContaining([
        'app_start_usable',
        'key_response',
        'touch_response',
        'late_frames',
        'late_frame_rate',
      ]),
    )
  })

  it('captures playback stats from dumpsys media.metrics + SUITE_MARK and uses Qualidade -> Fonte keys for source_switch on TCL (#5895)', async () => {
    const { baseOptions, commands } = createFakeHarness()
    let flowPhase: 'play' | 'switch' = 'play'
    const tclSession: DeviceSession = {
      ...baseOptions.session,
      device: 'tcl',
      async shell(command: string) {
        if (command.includes('ro.product.model')) {
          return okShell('model=BeyondTV6\nrelease=11\nsdk=30\nfireos=\n')
        }
        if (command.includes('SUITE_MARK play_start')) {
          flowPhase = 'play'
          commands.push(`shell:${command}`)
          return okShell('')
        }
        if (command.includes('input keyevent 22; input keyevent 22;')) {
          flowPhase = 'switch'
          commands.push(`shell:${command}`)
          return okShell('')
        }
        if (command.includes('dumpsys media.metrics')) {
          commands.push(`shell:${command}`)
          return okShell(
            `{media.codec, 1735650000300000000, (10192, 4321, ${LAB_PACKAGE}), [android.media.mediacodec.mode:video] [android.media.mediacodec.first-render-time-us:12346890000] [android.media.mediacodec.frames-released:148] [android.media.mediacodec.frames-dropped:1] [android.media.mediacodec.freeze-count:0] [android.media.mediacodec.freeze-max-duration-ms:0]}\n`,
          )
        }
        if (command.includes('logcat -d')) {
          commands.push(`shell:${command}`)
          if (flowPhase === 'play') {
            // Real build logcat: SUITE_MARK + no droppedFrames + no FinderOpening duration
            return okShell(
              '   12345.678  4321  4321 I SUITE_MARK: play_start\n',
            )
          }
          return okShell(SWITCH_LOG)
        }
        return baseOptions.session.shell(command)
      },
    }

    const report = await runDeviceSuite({
      ...baseOptions,
      session: tclSession,
      flows: ['play_to_picture', 'source_switch'],
      noiseCalibration: {
        ...calibratedFloors,
        deviceId: 'tcl',
        model: 'BeyondTV6',
      },
    })

    expect(report.preflight.ok).toBe(true)
    const byMetric = new Map(report.results.map((r) => [r.metric, r]))
    expect(byMetric.get('watch_to_frame')?.pairs[0]?.base?.samples).toEqual([
      null,
    ])
    expect(byMetric.has('dropped_frames')).toBe(false)
    expect(byMetric.get('stalls')?.pairs[0]?.base?.samples).toEqual([0])
    expect(byMetric.get('stall_time')?.pairs[0]?.base?.samples).toEqual([0])
    expect(byMetric.get('switch_time')?.pairs[0]?.base?.samples).toEqual([4269])
    expect(
      commands.some((c) => c.includes('log -t SUITE_MARK play_start')),
    ).toBe(true)
    expect(commands.some((c) => c.includes('dumpsys media.metrics'))).toBe(true)
    expect(
      commands.some((c) =>
        c.includes(
          'input keyevent 22; input keyevent 22; input keyevent 22; input keyevent 22; input keyevent 23',
        ),
      ),
    ).toBe(true)
  })

  it('marks the switch right before the last key, polls for file_change and gives up cleanly (#5895)', async () => {
    const { baseOptions, commands } = createFakeHarness()
    const switchPolls: number[] = []
    let slotIndex = 0
    let marked = false
    const missed: { flow: string; lines: readonly string[] }[] = []

    const session: DeviceSession = {
      ...baseOptions.session,
      device: 'tcl',
      async begin() {
        slotIndex++
        switchPolls.push(0)
        marked = false
        return baseOptions.session.begin()
      },
      async shell(command: string) {
        if (command.includes('ro.product.model')) {
          return okShell('model=BeyondTV6\nrelease=11\nsdk=30\nfireos=\n')
        }
        if (command === 'log -t SUITE_MARK switch_start') marked = true
        if (command === 'logcat -d -v monotonic' && marked) {
          const polls = ++switchPolls[slotIndex - 1]!
          // Slot 2 never changes files; its opening is not a switch time.
          return okShell(
            slotIndex === 2
              ? SWITCH_LOG.replace(/^.*file_change.*$/m, '')
              : polls < 6
                ? SWITCH_LOG.split('\n')[0]!
                : SWITCH_LOG,
          )
        }
        return baseOptions.session.shell(command)
      },
    }

    const report = await runDeviceSuite({
      ...baseOptions,
      session,
      flows: ['source_switch'],
      onMissed: (flow, lines) => missed.push({ flow, lines }),
      noiseCalibration: {
        ...calibratedFloors,
        deviceId: 'tcl',
        model: 'BeyondTV6',
      },
    })

    const switched = report.results.find((r) => r.metric === 'switch_time')!
    expect(switched.pairs[0]?.base?.samples).toEqual([4269])
    expect(switched.pairs[0]?.candidate).toMatchObject({
      samples: [null],
      missingReason: 'metric_not_observed',
    })
    expect(switchPolls).toEqual([6, 25, 6, 6, 6, 6])
    // The miss keeps the player's own lines, so its cause can be read.
    expect(missed).toHaveLength(1)
    expect(missed[0]!.flow).toBe('source_switch')
    expect(missed[0]!.lines.length).toBeGreaterThan(0)
    expect(
      missed[0]!.lines.every((l) => /FinderOpening|SUITE_MARK/.test(l)),
    ).toBe(true)

    // The playing source is the last row, so the other one is above it.
    const mark = commands.indexOf('shell:log -t SUITE_MARK switch_start')
    expect(commands.slice(mark - 1, mark + 2)).toEqual([
      'shell:input keyevent 19',
      'shell:log -t SUITE_MARK switch_start',
      'shell:input keyevent 23',
    ])
  })

  it('starts every slot from cleared app data, signed in before the measure (#5895)', async () => {
    const { baseOptions, commands } = createFakeHarness()
    await runDeviceSuite({
      ...baseOptions,
      flows: ['source_switch'],
    })

    const slots = [1, 2, 3, 4, 5, 6].map((slot) => {
      const begin = commands.indexOf(`devq:begin:${slot}`)
      const previousEnd =
        slot === 1 ? 0 : commands.indexOf(`devq:end:${slot - 1}`)
      return commands
        .slice(previousEnd, begin)
        .filter((c) => /clear:|force-stop|am start/.test(c))
        .map((c) => /clear|force-stop|am start/.exec(c)![0])
    })
    for (const slot of slots) {
      expect(slot).toEqual([
        'force-stop',
        'clear',
        'am start',
        'force-stop',
        'am start',
      ])
    }
  })

  it('closes the ports it opened when the keeper owns the session, also after a failed preflight (#5895)', async () => {
    for (const minLinkMBps of [5, 1_000]) {
      const { baseOptions, commands } = createFakeHarness()
      const report = await runDeviceSuite({
        ...baseOptions,
        manageSession: false,
        minLinkMBps,
        session: {
          ...baseOptions.session,
          async removeRelays() {
            commands.push('removeRelays')
            return okShell('')
          },
        },
      })
      expect(report.preflight.ok).toBe(minLinkMBps === 5)
      expect(commands.at(-1)).toBe('removeRelays')
      expect(commands).not.toContain('devq:close')
    }
  })

  it.each([
    [
      'missing render',
      ['watch 2000', 'ready 2000 100', 'moving 2000 300'],
      null,
    ],
    ['missing intent', ['frame 2000 340'], null],
    ['stale render', ['watch 2000', 'frame 1000 520'], null],
    [
      'conflicting duplicates',
      ['watch 2000', 'frame 2000 310', 'frame 2000 520'],
      null,
    ],
    ['two intents', ['watch 2000', 'watch 3000', 'frame 2000 520'], null],
    [
      'reordered duplicates',
      ['frame 2000 520', 'watch 2000', 'frame 2000 520'],
      520,
    ],
  ] as const)(
    'keeps the first frame evidence isolated for %s',
    async (_, events, expected) => {
      const { baseOptions } = createFakeHarness()
      const report = await runDeviceSuite({
        ...baseOptions,
        session: {
          ...baseOptions.session,
          async shell(command) {
            if (!command.startsWith('logcat -d'))
              return baseOptions.session.shell(command)
            return okShell(
              [
                'I FinderLab: watch 1000',
                'I FinderLab: frame 1000 777',
                'I SUITE_MARK: play_start',
                'I FinderOpening: step link, opened, duration 280',
                ...events.map((event) => `I FinderLab: ${event}`),
              ].join('\n'),
            )
          },
        },
        flows: ['play_to_picture'],
      })
      const frame = report.results.find((r) => r.metric === 'watch_to_frame')
      expect(frame?.pairs[0]?.base?.samples).toEqual([expected])
      expect(frame?.verdict).toBe(expected === null ? 'inconclusive' : 'passed')
    },
  )

  it.each(['none', 'clear', 'marker', 'launch', 'poll', 'read'])(
    'accepts a complete Watch log only from a successful capture (failed step: %s)',
    async (failed) => {
      let marked = false
      let reads = 0
      const { baseOptions } = createFakeHarness()
      const report = await runDeviceSuite({
        ...baseOptions,
        session: {
          ...baseOptions.session,
          async shell(command) {
            const launch = marked
            marked = command === 'log -t SUITE_MARK play_start'
            if (marked) reads = 0
            if (
              (failed === 'clear' && command === 'logcat -c') ||
              (failed === 'marker' && marked) ||
              (failed === 'launch' && launch)
            )
              return { exitCode: 1, stdout: '', stderr: 'failed' }
            if (!command.startsWith('logcat -d'))
              return baseOptions.session.shell(command)
            reads++
            const step = reads === 1 ? 'poll' : 'read'
            const complete = okShell(
              [
                'I SUITE_MARK: play_start',
                'I FinderLab: watch 2000',
                'I FinderLab: ready 2000 310',
                'I FinderLab: frame 2000 520',
                'I FinderLab: moving 2000 870',
              ].join('\n'),
            )
            return step === failed ? { ...complete, exitCode: 1 } : complete
          },
        },
        flows: ['play_to_picture'],
      })
      expect(
        Object.fromEntries(
          report.results.map((r) => [r.metric, r.pairs[0]?.base?.samples]),
        ),
      ).toMatchObject({
        watch_to_frame: [failed === 'none' ? 520 : null],
        watch_to_ready: [failed === 'none' ? 310 : null],
        watch_to_motion: [failed === 'none' ? 870 : null],
      })
    },
  )

  it('measures a picture that comes after the playback window (#5895)', async () => {
    const { baseOptions } = createFakeHarness()
    const late = [
      '   100.000  4321  4321 I SUITE_MARK: play_start',
      '   100.100  4321  4321 I FinderOpening: step source, automatic, format direct',
      'I FinderLab: watch 5000',
      'I FinderLab: frame 5000 8500',
    ]
    let reads = 0
    const report = await runDeviceSuite({
      ...baseOptions,
      session: {
        ...baseOptions.session,
        device: 'tcl',
        async shell(command: string) {
          if (command.includes('ro.product.model')) {
            return okShell('model=BeyondTV6\nrelease=11\nsdk=30\nfireos=\n')
          }
          if (command.includes('SUITE_MARK play_start')) reads = 0
          if (command.startsWith('logcat -d')) {
            return okShell(late.slice(0, ++reads < 5 ? 3 : 4).join('\n'))
          }
          return baseOptions.session.shell(command)
        },
      },
      flows: ['play_to_picture'],
      noiseCalibration: {
        ...calibratedFloors,
        deviceId: 'tcl',
        model: 'BeyondTV6',
      },
    })
    const opened = report.results.find((r) => r.metric === 'watch_to_frame')!
    expect(opened.pairs.map((pair) => pair.candidate?.samples)).toEqual([
      [8_500],
      [8_500],
      [8_500],
    ])
  })

  it('waits for a slow device to settle, and leaves out a slot where it does not (#5895)', async () => {
    const run = async (slowAnswers: number) => {
      const { baseOptions, commands } = createFakeHarness()
      let answers = 0
      const report = await runDeviceSuite({
        ...baseOptions,
        session: {
          ...baseOptions.session,
          async shell(command: string) {
            if (command === 'true' && ++answers <= slowAnswers) {
              await baseOptions.clock!.sleep(5_000)
            }
            return baseOptions.session.shell(command)
          },
        },
        flows: ['app_start'],
      })
      const first = commands.indexOf('devq:begin:1')
      return { report, before: commands.slice(0, first), commands }
    }

    const slow = await run(4)
    expect(slow.report.schedule[0]?.status).toBe('measured')
    expect(slow.before.filter((c) => c === 'shell:true')).toHaveLength(7)

    // 22 slow answers fill the two minutes.
    const stuck = await run(22)
    expect(stuck.report.schedule.map((slot) => slot.status)).toEqual([
      'spoiled',
      ...Array.from({ length: 5 }, () => 'measured'),
    ])
    expect(stuck.report.results[0]?.pairs[0]?.base).toMatchObject({
      samples: [null],
      missingReason: 'device_not_settled',
    })
  })

  it('stops without measuring when the app data cannot be cleared (#5895)', async () => {
    const { baseOptions, commands } = createFakeHarness()
    const report = await runDeviceSuite({
      ...baseOptions,
      session: {
        ...baseOptions.session,
        async clearAppData() {
          return { exitCode: 1, stdout: '', stderr: 'device offline' }
        },
      },
    })

    expect(report.results[0]?.reason).toBe('clear_app_data_failed')
    expect(commands.some((c) => c.startsWith('devq:begin'))).toBe(false)
  })

  it('judges tcl without a temperature but still requires one on a device that gives it (#5895)', async () => {
    const judged = async (device: 'tcl' | 'firestick') => {
      const { baseOptions } = createFakeHarness()
      return runDeviceSuite({
        ...baseOptions,
        session: {
          ...baseOptions.session,
          device,
          async shell(command: string) {
            if (command.includes('/sys/class/thermal')) return okShell('')
            if (device === 'tcl' && command.includes('ro.product.model')) {
              return okShell('model=BeyondTV6\nrelease=11\nsdk=30\nfireos=\n')
            }
            return baseOptions.session.shell(command)
          },
        },
        flows: ['seek'],
        noiseCalibration: {
          ...calibratedFloors,
          deviceId: device,
          model: device === 'tcl' ? 'BeyondTV6' : 'AFTMM',
        },
      })
    }

    const tcl = await judged('tcl')
    expect(tcl.overallVerdict).toBe('passed')
    expect(tcl.results[0]?.pairs[0]?.base?.temperatureC).toBeNull()
    expect(parseDeviceResult(JSON.stringify(tcl.results[0]))).toEqual(
      tcl.results[0],
    )

    const stick = await judged('firestick')
    expect(stick.results[0]?.reason).toBe('missing_temperature')
  })

  it('polls logcat -v monotonic during seek until step seek, landed arrives and times out cleanly after max attempts (#5895)', async () => {
    const { baseOptions } = createFakeHarness()
    const seekPollsPerSlot: number[] = []
    let pollsInCurrentSlot = 0
    let slotIndex = 0
    const seekSleepMs: number[] = []
    let inSeekFlow = false

    const clock: Clock = {
      nowMs: () => baseOptions.clock!.nowMs(),
      async sleep(ms: number) {
        if (inSeekFlow) seekSleepMs.push(ms)
        await baseOptions.clock!.sleep(ms)
      },
    }

    const session: DeviceSession = {
      ...baseOptions.session,
      device: 'tcl',
      async begin() {
        slotIndex++
        pollsInCurrentSlot = 0
        return baseOptions.session.begin()
      },
      async shell(command: string) {
        if (command.includes('ro.product.model')) {
          return okShell('model=BeyondTV6\nrelease=11\nsdk=30\nfireos=\n')
        }
        if (command === 'input keyevent 22') {
          inSeekFlow = true
          return okShell('')
        }
        if (command === 'logcat -d -v monotonic' && inSeekFlow) {
          pollsInCurrentSlot++
          // Slot 2 simulates a seek that never lands (times out after 5 polls).
          // All other slots land on the 3rd poll (~1350ms slow seek).
          if (slotIndex !== 2 && pollsInCurrentSlot === 3) {
            inSeekFlow = false
            seekPollsPerSlot.push(pollsInCurrentSlot)
            return okShell(
              '   12350.400  4321  4321 I FinderOpening: step seek, landed, position 120, duration 1350\n',
            )
          }
          if (slotIndex === 2 && pollsInCurrentSlot === 5) {
            inSeekFlow = false
            seekPollsPerSlot.push(pollsInCurrentSlot)
          }
          return okShell(
            '   12349.100  4321  4321 I FinderOpening: step seek, started\n',
          )
        }
        return baseOptions.session.shell(command)
      },
    }

    const report = await runDeviceSuite({
      ...baseOptions,
      session,
      clock,
      flows: ['seek'],
      noiseCalibration: {
        ...calibratedFloors,
        deviceId: 'tcl',
        model: 'BeyondTV6',
      },
    })

    const seekResult = report.results.find((r) => r.metric === 'seek_time')!
    // Slot 1 (pair 1 base) landed on poll 3 with 1350ms.
    expect(seekResult.pairs[0]?.base?.samples).toEqual([1350])
    // Slot 2 (pair 1 candidate) timed out after 5 polls without hanging.
    expect(seekResult.pairs[0]?.candidate?.samples).toEqual([null])
    expect(seekResult.pairs[0]?.candidate?.missingReason).toBe(
      'metric_not_observed',
    )
    expect(seekPollsPerSlot).toEqual([3, 5, 3, 3, 3, 3])
    expect(
      seekSleepMs.filter((ms) => ms === 800).length,
    ).toBeGreaterThanOrEqual(20)
  })

  it('waits 2500ms after launch before profile confirmation and 1500ms after profile confirmation by default (#5895)', async () => {
    const { baseOptions } = createFakeHarness()
    const sleepsAfter: { command: string; ms: number }[] = []
    let lastCommand = ''

    const clock: Clock = {
      nowMs: () => baseOptions.clock!.nowMs(),
      async sleep(ms: number) {
        sleepsAfter.push({ command: lastCommand, ms })
        await baseOptions.clock!.sleep(ms)
      },
    }

    const trackedSession: DeviceSession = {
      ...baseOptions.session,
      async shell(command: string) {
        lastCommand = command
        return baseOptions.session.shell(command)
      },
    }

    const report = await runDeviceSuite({
      ...baseOptions,
      session: trackedSession,
      clock,
      flows: ['app_start', 'navigation'],
    })

    expect(report.overallVerdict).toBe('passed')
    const afterStart = sleepsAfter.filter((s) =>
      s.command.includes('am start -W -n'),
    )
    const afterProfile = sleepsAfter.filter(
      (s) => s.command === 'input keyevent 23',
    )
    expect(afterStart.length).toBeGreaterThan(0)
    // Each slot: the sign-in opening, which is not measured, then the launch.
    expect(afterStart.map((s) => s.ms)).toEqual(
      Array.from({ length: 6 }, () => [6_000, 2_500]).flat(),
    )
    expect(afterProfile.length).toBeGreaterThan(0)
    expect(afterProfile.every((s) => s.ms === 1_500)).toBe(true)
  })

  it('closes the player and backfills media.metrics (stalls, stall_time only) after playback flows when mid-playback metrics are empty (#5895)', async () => {
    const { baseOptions, commands } = createFakeHarness()
    let playerClosedInSlot = false
    let flowPhase: 'play' | 'seek' | 'switch' = 'play'

    const tclSession: DeviceSession = {
      ...baseOptions.session,
      device: 'tcl',
      async begin() {
        playerClosedInSlot = false
        flowPhase = 'play'
        return baseOptions.session.begin()
      },
      async shell(command: string) {
        if (command.includes('ro.product.model')) {
          return okShell('model=BeyondTV6\nrelease=11\nsdk=30\nfireos=\n')
        }
        if (command.includes('SUITE_MARK play_start')) {
          flowPhase = 'play'
          commands.push(`shell:${command}`)
          return okShell('')
        }
        if (command === 'input keyevent 22') {
          flowPhase = 'seek'
          commands.push(`shell:${command}`)
          return okShell('')
        }
        if (command.includes('input keyevent 22; input keyevent 22;')) {
          flowPhase = 'switch'
          commands.push(`shell:${command}`)
          return okShell('')
        }
        if (command === 'input keyevent 4') {
          playerClosedInSlot = true
          commands.push(`shell:${command}`)
          return okShell('')
        }
        if (command.includes('dumpsys media.metrics')) {
          commands.push(`shell:${command}`)
          if (!playerClosedInSlot) {
            // Android does not flush codec metrics while playback is still active.
            return okShell('')
          }
          return okShell(
            `{media.codec, 1735650000300000000, (10192, 4321, ${LAB_PACKAGE}), [android.media.mediacodec.mode:video] [android.media.mediacodec.first-render-time-us:12346890000] [android.media.mediacodec.frames-released:148] [android.media.mediacodec.frames-dropped:2] [android.media.mediacodec.freeze-count:1] [android.media.mediacodec.freeze-max-duration-ms:180]}\n`,
          )
        }
        if (command.includes('logcat -d')) {
          commands.push(`shell:${command}`)
          if (flowPhase === 'play') {
            return okShell(
              '   12345.678  4321  4321 I SUITE_MARK: play_start\n',
            )
          }
          if (flowPhase === 'seek') {
            return okShell(
              '   12350.000  4321  4321 I FinderOpening: step seek, landed, position 120, duration 1350\n',
            )
          }
          return okShell(SWITCH_LOG)
        }
        return baseOptions.session.shell(command)
      },
    }

    const report = await runDeviceSuite({
      ...baseOptions,
      session: tclSession,
      flows: ['play_to_picture', 'seek', 'source_switch'],
      noiseCalibration: {
        ...calibratedFloors,
        deviceId: 'tcl',
        model: 'BeyondTV6',
      },
    })

    expect(report.preflight.ok).toBe(true)
    const byMetric = new Map(report.results.map((r) => [r.metric, r]))
    expect(byMetric.get('watch_to_frame')?.pairs[0]?.base?.samples).toEqual([
      null,
    ])
    expect(byMetric.has('dropped_frames')).toBe(false)
    expect(byMetric.get('stalls')?.pairs[0]?.base?.samples).toEqual([1])
    expect(byMetric.get('stall_time')?.pairs[0]?.base?.samples).toEqual([180])
    expect(byMetric.get('seek_time')?.pairs[0]?.base?.samples).toEqual([1350])
    expect(byMetric.get('switch_time')?.pairs[0]?.base?.samples).toEqual([4269])

    // Verify KEYCODE_BACK ran before the post-close dumpsys media.metrics inside slot 1.
    const slot1Start = commands.indexOf('devq:begin:1')
    const slot1End = commands.indexOf('devq:end:1')
    const slot1Cmds = commands.slice(slot1Start, slot1End)
    const backIdx = slot1Cmds.lastIndexOf('shell:input keyevent 4')
    const lastMetricsIdx = slot1Cmds.lastIndexOf('shell:dumpsys media.metrics')
    expect(backIdx).toBeGreaterThan(-1)
    expect(lastMetricsIdx).toBeGreaterThan(backIdx)
  })
})

it('starts every build with fresh fixture progress even without a reinstall', async () => {
  const { baseOptions, commands } = createFakeHarness()
  await runDeviceSuite({
    ...baseOptions,
    resetFixture: async () => {
      commands.push('fresh Casa')
    },
  })
  expect(
    commands.filter(
      (line) => line === 'fresh Casa' || line.startsWith('devq:begin:'),
    ),
  ).toEqual(
    [1, 2, 3, 4, 5, 6].flatMap((n) => ['fresh Casa', 'devq:begin:' + n]),
  )
})

it('refuses unbound or mismatched calibration before installing either build', async () => {
  for (const identity of [
    {},
    { deviceId: 'firestick', model: 'AFTMM' },
    { deviceId: 'firestick2', model: 'AFTSS' },
  ] as const) {
    const { baseOptions, installs } = createFakeHarness()
    const report = await runDeviceSuite({
      ...baseOptions,
      noiseCalibration: {
        status: 'calibrated',
        floors: { app_start_usable: 0 },
        note: 'test',
        ...identity,
      },
    })
    expect(report.preflight.ok).toBe(false)
    expect(report.gating).toBe(false)
    expect(installs).toEqual([])
  }
})

it('does not measure slots after quick failed readiness commands', async () => {
  const { baseOptions, commands } = createFakeHarness()
  const report = await runDeviceSuite({
    ...baseOptions,
    flows: ['app_start'],
    session: {
      ...baseOptions.session,
      async shell(command) {
        return command === 'true'
          ? { exitCode: 7, stdout: '', stderr: 'private' }
          : baseOptions.session.shell(command)
      },
    },
  })
  expect(commands.some((command) => command.startsWith('devq:begin'))).toBe(
    false,
  )
  expect(report.results[0]?.pairs[0]?.base?.missingReason).toBe(
    'device_not_settled_exit_7',
  )
})

it('reports an unavailable optional sampler without exposing command output', async () => {
  const { baseOptions, commands } = createFakeHarness()
  const report = await runDeviceSuite({
    ...baseOptions,
    flows: ['app_start'],
    session: {
      ...baseOptions.session,
      async startSample() {
        return { exitCode: 8, stdout: '', stderr: 'private' }
      },
    },
  })
  expect(report.schedule[0]).toMatchObject({ samplingError: 'start_exit_8' })
  expect(commands).not.toContain('devq:sample:stop')
  expect(report.overallVerdict).toBe('passed')
})

it('cannot calibrate an unknown model even when the profile repeats it', async () => {
  const { baseOptions, installs } = createFakeHarness()
  const report = await runDeviceSuite({
    ...baseOptions,
    session: {
      ...baseOptions.session,
      async shell(command) {
        if (command.includes('ro.product.model'))
          return okShell('model=unknown\nrelease=7.1.2\nsdk=25\n')
        return baseOptions.session.shell(command)
      },
    },
    noiseCalibration: { ...baseOptions.noiseCalibration!, model: 'unknown' },
  })
  expect(report.preflight.issues.map((issue) => issue.check)).toContain(
    'noise_calibration',
  )
  expect(report.gating).toBe(false)
  expect(installs).toEqual([])
})
