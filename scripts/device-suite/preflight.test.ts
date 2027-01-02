import { describe, expect, it } from 'vite-plus/test'
import type { LabApkInspection } from '../lab-apk-check.ts'
import type { DeviceSession, ShellResult } from './devq.ts'
import {
  createDeviceMediaProbe,
  parseWifiLinkSpeedMBps,
  runPreflight,
  type ApkInspector,
  type MediaProbe,
} from './preflight.ts'

function okShell(stdout: string): ShellResult {
  return { exitCode: 0, stdout, stderr: '' }
}

function makeFakeSession(
  overrides: {
    inUse?: DeviceSession['checkInUse']
    shell?: (command: string) => ShellResult
  } = {},
) {
  const mutatingCalls: string[] = []
  const shellCalls: string[] = []
  const session: DeviceSession = {
    device: 'firestick2',
    checkInUse: overrides.inUse ?? (async () => ({ state: 'free' })),
    async shell(command: string) {
      shellCalls.push(command)
      if (
        /\b(am start|am force-stop|pm clear|input keyevent|settings put)\b/.test(
          command,
        )
      ) {
        mutatingCalls.push(command)
      }
      if (overrides.shell) return overrides.shell(command)
      if (command.includes('ro.product.model')) {
        return okShell('model=AFTMM\nrelease=7.1.2\nsdk=25\nfireos=6.7.0.2\n')
      }
      if (command.includes('dumpsys power')) {
        return okShell('  Display Power: state=ON\n  mWakefulness=Awake\n')
      }
      if (command.includes('hdmi_control_enabled')) {
        return okShell('0\n')
      }
      if (command.includes('dumpsys hdmi_control')) {
        return okShell('mHdmiControlEnabled: false\n')
      }
      if (command.includes('df /data')) {
        return okShell(
          'Filesystem Size Used Free Blksize\n/data 5.2G 2.1G 3.1G 4096\n',
        )
      }
      return okShell('')
    },
    async installApk(apkPath: string) {
      mutatingCalls.push(`install ${apkPath}`)
      return okShell('Success')
    },
    async begin() {
      return { ok: true }
    },
    async end() {
      return { ok: true }
    },
    async clearAppData(pkg: string) {
      mutatingCalls.push(`clear ${pkg}`)
      return okShell('Success')
    },
  }
  return { session, shellCalls, mutatingCalls }
}

const passingApkInspector: ApkInspector = async (
  path,
): Promise<LabApkInspection> => ({
  status: 'pass',
  sha256: path.includes('base') ? 'a'.repeat(64) : 'b'.repeat(64),
  reasons: [],
})

const fastMediaProbe: MediaProbe = async () => ({
  reachable: true,
  speedMBps: 18.4,
  bytesRead: 4 * 1024 * 1024,
  durationMs: 217,
})

describe('preflight checks before device mutation', () => {
  it('passes on a ready API 25 Fire Stick and executes zero mutating commands', async () => {
    const { session, mutatingCalls } = makeFakeSession()
    const outcome = await runPreflight({
      session,
      baseApkPath: '/tmp/base.apk',
      candidateApkPath: '/tmp/candidate.apk',
      clipUrl: 'http://192.168.1.10:5181/clip.mp4',
      minLinkMBps: 5,
      minStorageMiB: 256,
      apkInspector: passingApkInspector,
      mediaProbe: fastMediaProbe,
    })

    expect(outcome.ok).toBe(true)
    expect(outcome.issues).toEqual([])
    expect(outcome.facts.device).toEqual({
      model: 'AFTMM',
      os: 'Fire OS 6.7.0.2 (API 25)',
      apiLevel: 25,
    })
    expect(outcome.facts.hdmiCecOff).toBe(true)
    expect(outcome.facts.screenState).toBe('on')
    expect(outcome.facts.storageFreeMiB).toBeGreaterThan(256)
    expect(outcome.facts.linkSpeedMBps).toBe(18.4)
    expect(outcome.facts.baseApkSha256).toBe('a'.repeat(64))
    expect(outcome.facts.candidateApkSha256).toBe('b'.repeat(64))
    expect(mutatingCalls).toEqual([])
  })

  it('names every missing or failing requirement at once before mutating device state', async () => {
    const { session, mutatingCalls } = makeFakeSession({
      shell(command) {
        if (command.includes('ro.product.model')) {
          return okShell('model=AFTMM\nrelease=7.1.2\nsdk=25\nfireos=6.7.0.2\n')
        }
        if (command.includes('dumpsys power')) {
          return okShell('unreadable power output')
        }
        if (command.includes('hdmi_control_enabled')) {
          return okShell('1\n')
        }
        if (command.includes('dumpsys hdmi_control')) {
          return okShell('mHdmiControlEnabled: true\n')
        }
        if (command.includes('df /data')) {
          return okShell(
            'Filesystem Size Used Free Blksize\n/data 5G 4.9G 90M 4096\n',
          )
        }
        return okShell('')
      },
    })

    const badApkInspector: ApkInspector = async (path) =>
      path.includes('base')
        ? {
            status: 'fail',
            sha256: 'c'.repeat(64),
            reasons: ['debuggable', 'takes updates'],
          }
        : { status: 'unverified', reason: 'missing ANDROID_HOME' }

    const slowMediaProbe: MediaProbe = async () => ({
      reachable: true,
      speedMBps: 1.2,
      bytesRead: 1024 * 1024,
      durationMs: 850,
    })

    const outcome = await runPreflight({
      session,
      baseApkPath: '/tmp/base.apk',
      candidateApkPath: '/tmp/candidate.apk',
      clipUrl: 'http://192.168.1.10:5181/clip.mp4',
      minLinkMBps: 5,
      minStorageMiB: 256,
      apkInspector: badApkInspector,
      mediaProbe: slowMediaProbe,
    })

    expect(outcome.ok).toBe(false)
    expect(mutatingCalls).toEqual([])
    const checks = outcome.issues.map((issue) => issue.check)
    expect(checks).toContain('base_apk')
    expect(checks).toContain('candidate_apk')
    expect(checks).toContain('link_speed')
    expect(checks).toContain('screen')
    expect(checks).toContain('hdmi_cec')
    expect(checks).toContain('storage')
  })

  it('aborts cleanly on unreachable clip server or human-in-use device', async () => {
    const { session, mutatingCalls } = makeFakeSession({
      inUse: async () => ({ state: 'human', reason: 'person pressed remote' }),
    })
    const outcome = await runPreflight({
      session,
      baseApkPath: '/tmp/base.apk',
      candidateApkPath: '/tmp/candidate.apk',
      clipUrl: 'http://192.168.1.10:5181/clip.mp4',
      minLinkMBps: 5,
      apkInspector: passingApkInspector,
      mediaProbe: async () => ({
        reachable: false,
        speedMBps: null,
        error: 'ECONNREFUSED',
      }),
    })

    expect(outcome.ok).toBe(false)
    expect(mutatingCalls).toEqual([])
    expect(JSON.stringify(outcome.issues)).not.toContain(
      'person pressed remote',
    )
    expect(outcome.issues.map((i) => i.check)).toEqual(
      expect.arrayContaining(['connection', 'link_speed']),
    )
  })

  it('allows busy in-use state when sessionAlreadyOpen is true (keeper session) while still failing on human activity or busy without an open session', async () => {
    const busyHarness = makeFakeSession({
      inUse: async () => ({
        state: 'busy',
        reason: 'active keeper session holds firestick2',
      }),
    })

    // Opening our own session (default): busy must fail preflight.
    const blocked = await runPreflight({
      session: busyHarness.session,
      baseApkPath: '/tmp/base.apk',
      candidateApkPath: '/tmp/candidate.apk',
      clipUrl: 'http://127.0.0.1:5181/clip.mp4',
      apkInspector: passingApkInspector,
      mediaProbe: fastMediaProbe,
    })
    expect(blocked.ok).toBe(false)
    expect(blocked.issues.map((i) => i.check)).toContain('connection')

    // Inside an already-open keeper session: busy is expected and preflight proceeds.
    const allowed = await runPreflight({
      session: busyHarness.session,
      baseApkPath: '/tmp/base.apk',
      candidateApkPath: '/tmp/candidate.apk',
      clipUrl: 'http://127.0.0.1:5181/clip.mp4',
      sessionAlreadyOpen: true,
      apkInspector: passingApkInspector,
      mediaProbe: fastMediaProbe,
    })
    expect(allowed.ok).toBe(true)
    expect(allowed.issues).toEqual([])
    expect(allowed.facts.device?.model).toBe('AFTMM')

    // Even inside an open keeper session, human activity must still fail preflight.
    const humanHarness = makeFakeSession({
      inUse: async () => ({ state: 'human', reason: 'person pressed remote' }),
    })
    const humanBlocked = await runPreflight({
      session: humanHarness.session,
      baseApkPath: '/tmp/base.apk',
      candidateApkPath: '/tmp/candidate.apk',
      clipUrl: 'http://127.0.0.1:5181/clip.mp4',
      sessionAlreadyOpen: true,
      apkInspector: passingApkInspector,
      mediaProbe: fastMediaProbe,
    })
    expect(humanBlocked.ok).toBe(false)
    expect(humanBlocked.issues.map((i) => i.check)).toContain('connection')
  })

  it('skips TV-only HDMI-CEC preflight on redmi while verifying phone screen, storage, connection, API and APKs', async () => {
    const { session, shellCalls, mutatingCalls } = makeFakeSession({
      shell(command) {
        if (command.includes('ro.product.model')) {
          return okShell('model=2201116TG\nrelease=16\nsdk=36\nfireos=\n')
        }
        if (command.includes('dumpsys power')) {
          return okShell('  Display Power: state=ON\n  mWakefulness=Awake\n')
        }
        if (command.includes('df /data')) {
          return okShell(
            'Filesystem 1K-blocks Used Available Use% Mounted on\n/dev/block/dm-0 60000000 20000000 40000000 34% /data\n',
          )
        }
        return okShell('')
      },
    })
    const redmiSession: DeviceSession = { ...session, device: 'redmi' }

    const outcome = await runPreflight({
      session: redmiSession,
      baseApkPath: '/tmp/base.apk',
      candidateApkPath: '/tmp/candidate.apk',
      clipUrl: 'http://192.168.1.10:5181/clip.mp4',
      apkInspector: passingApkInspector,
      mediaProbe: fastMediaProbe,
    })

    expect(outcome.ok).toBe(true)
    expect(outcome.facts.hdmiCecOff).toBeNull()
    expect(outcome.facts.skippedChecks).toEqual(['hdmi_cec'])
    expect(outcome.facts.device).toEqual({
      model: '2201116TG',
      os: 'Android 16 (API 36)',
      apiLevel: 36,
    })
    expect(shellCalls.some((c) => c.includes('hdmi_control'))).toBe(false)
    expect(mutatingCalls).toEqual([])
  })

  it('skips HDMI-CEC stick isolation on tcl and never invokes screen capture during preflight', async () => {
    const { session, shellCalls, mutatingCalls } = makeFakeSession({
      shell(command) {
        if (command.includes('ro.product.model')) {
          return okShell('model=BeyondTV6\nrelease=11\nsdk=30\nfireos=\n')
        }
        if (command.includes('dumpsys power')) {
          return okShell('  Display Power: state=ON\n  mWakefulness=Awake\n')
        }
        if (command.includes('df /data')) {
          return okShell(
            'Filesystem 1K-blocks Used Available Use% Mounted on\n/dev/block/dm-0 8000000 4000000 4000000 50% /data\n',
          )
        }
        return okShell('')
      },
    })
    const tclSession: DeviceSession = { ...session, device: 'tcl' }

    const outcome = await runPreflight({
      session: tclSession,
      baseApkPath: '/tmp/base.apk',
      candidateApkPath: '/tmp/candidate.apk',
      clipUrl: 'http://192.168.1.10:5181/clip.mp4',
      apkInspector: passingApkInspector,
      mediaProbe: fastMediaProbe,
    })

    expect(outcome.ok).toBe(true)
    expect(outcome.facts.hdmiCecOff).toBeNull()
    expect(outcome.facts.skippedChecks).toEqual(['hdmi_cec'])
    expect(shellCalls.some((c) => c.includes('hdmi_control'))).toBe(false)
    expect(shellCalls.some((c) => /screenrecord|screencap/.test(c))).toBe(false)
    expect(mutatingCalls).toEqual([])
  })

  it('probes clip link speed from the device side via curl and falls back to dumpsys wifi when curl is absent (#5894)', async () => {
    expect(parseWifiLinkSpeedMBps('Link speed: 150Mbps\n')).toBe(18.75)
    expect(parseWifiLinkSpeedMBps('mLinkSpeed=72\n')).toBe(9)
    expect(parseWifiLinkSpeedMBps('no link info')).toBeNull()

    const curlSession = makeFakeSession({
      shell(command) {
        if (command.startsWith('curl ')) {
          return okShell('206 4194304 0.200\n')
        }
        return okShell('')
      },
    })
    const curlProbe = createDeviceMediaProbe(curlSession.session)
    const curlOutcome = await curlProbe('http://192.168.1.10:5181/clip.mp4')
    expect(curlOutcome).toEqual({
      reachable: true,
      speedMBps: 20,
      bytesRead: 4 * 1024 * 1024,
      durationMs: 200,
    })

    const unreachableSession = makeFakeSession({
      shell(command) {
        if (command.startsWith('curl ')) {
          return { exitCode: 7, stdout: '', stderr: 'Failed to connect' }
        }
        return okShell('')
      },
    })
    const unreachableOutcome = await createDeviceMediaProbe(
      unreachableSession.session,
    )('http://192.168.1.10:5181/clip.mp4')
    expect(unreachableOutcome).toEqual({
      reachable: false,
      speedMBps: null,
      error: 'device_curl_exit_7',
    })

    const wifiFallbackSession = makeFakeSession({
      shell(command) {
        if (command.startsWith('curl ')) {
          return { exitCode: 127, stdout: '', stderr: 'curl: not found' }
        }
        if (command === 'dumpsys wifi') {
          return okShell('mWifiInfo SSID: lab, Link speed: 120Mbps\n')
        }
        return okShell('')
      },
    })
    const wifiOutcome = await createDeviceMediaProbe(
      wifiFallbackSession.session,
      { fallback: fastMediaProbe },
    )('http://192.168.1.10:5181/clip.mp4')
    expect(wifiOutcome.reachable).toBe(true)
    // 120 Mbps = 15 MB/s, bounded conservatively against host fallback (18.4 MB/s).
    expect(wifiOutcome.speedMBps).toBe(15)

    const badUrlOutcome = await curlProbe('ftp://192.168.1.10/clip.mp4')
    expect(badUrlOutcome).toEqual({
      reachable: false,
      speedMBps: null,
      error: 'unsupported_clip_url_protocol',
    })
  })
})
