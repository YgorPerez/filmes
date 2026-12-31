import { describe, expect, it } from 'vite-plus/test'
import type { LabApkInspection } from '../lab-apk-check.ts'
import type { DeviceSession, ShellResult } from './devq.ts'
import {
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
    expect(outcome.issues.map((i) => i.check)).toEqual(
      expect.arrayContaining(['connection', 'link_speed']),
    )
  })
})
