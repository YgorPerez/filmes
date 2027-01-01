import { describe, expect, it } from 'vite-plus/test'
import {
  buildSuiteRequest,
  createDevqSession,
  DEVQ_EXIT,
  LAB_ACTIVITY,
  type CommandRunner,
} from './devq.ts'
import { LAB_PACKAGE } from '../lab-apk-check.ts'

describe('devq fixed-suite request mark and session adapter', () => {
  it('marks fixed-suite devq requests with suite: true so they are distinguished from free-form requests (#5900)', () => {
    const req = buildSuiteRequest({
      device: 'firestick2',
      requester: 'filmes, fixed device suite',
      purpose: 'paired Fire Stick device suite comparison',
      baseApkPath: 'base.apk',
      candidateApkPath: 'candidate.apk',
      baseId: 'finder-1.4.0',
      candidateId: 'finder-1.4.1',
      clipUrl: 'http://127.0.0.1:5181/clip.mp4',
      ticket: 'filmes#5894',
      minLinkMBps: 5,
      minutes: 10,
    })

    expect(req.suite).toBe(true)
    expect('fixed_suite' in req).toBe(false)
    expect(req.emulation).toBe(false)
    expect(req.only_this_device).toBe(true)
    expect(req.quiet).toBe(true)
    expect(req.urgency).toBe('normal')
    expect(req.apps).toEqual([LAB_PACKAGE])
    expect(req.min_mb_per_s).toBe(5)
    expect(req.ticket).toBe('filmes#5894')
    expect(req.script).toMatch(/^scripts\/device-suite\/run\.ts /)
    expect(req.script).toContain('--device firestick2')
    expect(req.script).toContain('--relay 5182:5182,5181:5181')
    expect(req.script).not.toContain('--max-minutes')
  })

  it('passes the time limit and idle urgency on for daily suite runs (#5898)', () => {
    const req = buildSuiteRequest({
      device: 'redmi',
      requester: 'filmes, daily device suite',
      purpose: 'daily run',
      baseApkPath: 'base.apk',
      candidateApkPath: 'candidate.apk',
      baseId: 'finder-1.4.0',
      candidateId: 'master-9a8b7c6d5',
      clipUrl: 'http://127.0.0.1:5181/clip.mp4',
      minutes: 15,
      maxMinutes: 15,
      urgency: 'idle',
    })
    expect(req.minutes).toBe(15)
    expect(req.urgency).toBe('idle')
    expect(req.script).toContain('--max-minutes 15')

    const tvPoolReq = buildSuiteRequest({
      device: 'tv',
      requester: 'filmes, daily device suite',
      purpose: 'daily run',
      baseApkPath: 'base.apk',
      candidateApkPath: 'candidate.apk',
      baseId: 'finder-1.4.0',
      candidateId: 'master-9a8b7c6d5',
      clipUrl: 'http://192.168.1.10:5181/clip.mp4',
      minutes: 15,
      maxMinutes: 15,
      urgency: 'idle',
    })
    expect(tvPoolReq.device).toBe('tv')
    expect(tvPoolReq.only_this_device).toBe(false)
    expect(tvPoolReq.suite).toBe(true)
    expect(tvPoolReq.emulation).toBe(false)
    expect(tvPoolReq.urgency).toBe('idle')
    expect(tvPoolReq.script).toContain('--device $DEVQ_DEVICE')
  })

  it('translates devq in-use, begin, end, exec, install, relay, clear, and close commands cleanly', async () => {
    const calls: string[][] = []
    const run: CommandRunner = async (file, args) => {
      calls.push([file, ...args])
      if (args[0] === 'in-use')
        return {
          exitCode: DEVQ_EXIT.HUMAN_IN_USE,
          stdout: '{"reason":"remote"}',
          stderr: '',
        }
      if (args[0] === 'session' && args[1] === 'begin') {
        return {
          exitCode: DEVQ_EXIT.SPOILED,
          stdout: 'spoiled by foreground app',
          stderr: '',
        }
      }
      if (
        args[0] === 'session' &&
        args[1] === 'sample' &&
        args[3] === '--stop'
      ) {
        return {
          exitCode: 0,
          stdout: JSON.stringify({
            frames: 120,
            late_frames: 2,
            relay_bytes: 4096,
          }),
          stderr: '',
        }
      }
      return { exitCode: 0, stdout: 'ok\n', stderr: '' }
    }

    const session = createDevqSession({
      device: 'firestick2',
      requestId: 42,
      runCommand: run,
    })

    expect(await session.checkInUse()).toEqual({
      state: 'human',
      reason: 'exit_5',
    })
    expect(await session.begin()).toEqual({
      ok: false,
      cause: 'spoiled',
      reason: 'exit_8',
    })
    await session.shell(`am start -W -n ${LAB_ACTIVITY}`)
    await session.installApk('/tmp/lab.apk')
    await session.relay?.(5182, 5182)
    await session.clearAppData(LAB_PACKAGE)
    const sample = await session.stopSample?.()
    expect(sample).toEqual({ frames: 120, lateFrames: 2, relayBytes: 4096 })
    await session.close?.()

    expect(calls).toEqual([
      ['devq', 'in-use', 'firestick2'],
      ['devq', 'session', 'begin', '42'],
      [
        'devq',
        'session',
        'exec',
        'firestick2',
        '--',
        'adb',
        'shell',
        `am start -W -n ${LAB_ACTIVITY}`,
      ],
      [
        'devq',
        'session',
        'exec',
        'firestick2',
        '--',
        'adb',
        'install',
        '--user',
        '0',
        '-r',
        '/tmp/lab.apk',
      ],
      ['devq', 'session', 'relay', 'firestick2', '5182', '5182'],
      ['devq', 'session', 'clear', 'firestick2', LAB_PACKAGE],
      ['devq', 'session', 'sample', 'firestick2', '--stop'],
      ['devq', 'session', 'close', 'firestick2'],
    ])
  })

  it('tailors devq suite requests for redmi (touch_response), tcl (player-only) and firestick (separate model)', () => {
    const common = {
      requester: 'filmes, fixed device suite',
      purpose: 'paired multi-device suite run',
      baseApkPath: 'base.apk',
      candidateApkPath: 'candidate.apk',
      baseId: 'finder-1.4.0',
      candidateId: 'finder-1.4.1',
      clipUrl: 'http://127.0.0.1:5181/clip.mp4',
    }

    const redmiReq = buildSuiteRequest({ ...common, device: 'redmi' })
    expect(redmiReq.suite).toBe(true)
    expect(redmiReq.device).toBe('redmi')
    expect(redmiReq.measure).toContain('touch_response')
    expect(redmiReq.measure).not.toContain('key_response')
    expect(redmiReq.script).toContain('--device redmi')

    // `devq` refuses two different APKs without the build under test.
    expect(
      buildSuiteRequest({
        ...common,
        device: 'redmi',
        candidateSha256: 'a'.repeat(64),
      }).build,
    ).toEqual({ apk_sha256: 'a'.repeat(64) })

    const tclReq = buildSuiteRequest({ ...common, device: 'tcl' })
    expect(tclReq.suite).toBe(true)
    expect(tclReq.device).toBe('tcl')
    expect(tclReq.setup).toContain('player-only')
    expect(tclReq.measure).toEqual([
      'watch_to_frame',
      'watch_to_ready',
      'watch_to_motion',
      'stalls',
      'stall_time',
      'memory',
      'seek_time',
      'switch_time',
    ])
    expect(tclReq.script).toContain('--device tcl')
    expect(tclReq.script).toContain(
      '--flows play_to_picture,seek,source_switch',
    )

    const firstStickReq = buildSuiteRequest({ ...common, device: 'firestick' })
    expect(firstStickReq.device).toBe('firestick')
    expect(firstStickReq.measure).toContain('key_response')
    expect(firstStickReq.measure).not.toContain('touch_response')
    expect(firstStickReq.script).toContain('--device firestick')
    expect(firstStickReq.script).toContain('--relay 5182:5182,5181:5181')

    expect(redmiReq.script).not.toContain('--relay')
    expect(tclReq.script).not.toContain('--relay')

    const customRelayReq = buildSuiteRequest({
      ...common,
      device: 'redmi',
      relayPorts: [{ devicePort: 5181, hostPort: 5181 }],
    })
    expect(customRelayReq.script).toContain('--relay 5181:5181')

    const noRelayFireStickReq = buildSuiteRequest({
      ...common,
      device: 'firestick2',
      relayPorts: [],
    })
    expect(noRelayFireStickReq.script).not.toContain('--relay')

    expect(() => buildSuiteRequest({ ...common, device: 'pixel-9' })).toThrow(
      /unknown device/i,
    )
  })

  it('falls back to adb reverse when a second devq session relay fails and removes reversed ports on close (#5895)', async () => {
    const calls: string[][] = []
    const run: CommandRunner = async (file, args) => {
      calls.push([file, ...args])
      if (args[0] === 'session' && args[1] === 'relay' && args[3] === '5181') {
        return {
          exitCode: 1,
          stdout: '',
          stderr: 'relay already active on session',
        }
      }
      return { exitCode: 0, stdout: 'ok\n', stderr: '' }
    }

    const session = createDevqSession({
      device: 'tcl',
      requestId: 545,
      runCommand: run,
    })

    expect((await session.relay?.(5182, 5182))?.exitCode).toBe(0)
    expect((await session.relay?.(5181, 5181))?.exitCode).toBe(0)
    expect((await session.close?.())?.exitCode).toBe(0)

    expect(calls).toEqual([
      ['devq', 'session', 'relay', 'tcl', '5182', '5182'],
      ['devq', 'session', 'relay', 'tcl', '5181', '5181'],
      [
        'devq',
        'session',
        'exec',
        'tcl',
        '--',
        'adb',
        'reverse',
        'tcp:5181',
        'tcp:5181',
      ],
      [
        'devq',
        'session',
        'exec',
        'tcl',
        '--',
        'adb',
        'reverse',
        '--remove',
        'tcp:5181',
      ],
      ['devq', 'session', 'close', 'tcl'],
    ])
  })

  it('throws cleanly when both devq session relay and adb reverse fallback fail (#5895)', async () => {
    const calls: string[][] = []
    const run: CommandRunner = async (file, args) => {
      calls.push([file, ...args])
      if (args[0] === 'session' && args[1] === 'relay') {
        return {
          exitCode: 1,
          stdout: '',
          stderr: 'relay limit reached',
        }
      }
      if (
        args[0] === 'session' &&
        args[1] === 'exec' &&
        args[5] === 'reverse'
      ) {
        return {
          exitCode: 1,
          stdout: '',
          stderr: 'adb: error: closed',
        }
      }
      return { exitCode: 0, stdout: 'ok\n', stderr: '' }
    }

    const session = createDevqSession({
      device: 'firestick2',
      requestId: 546,
      runCommand: run,
    })

    await expect(session.relay?.(5181, 5181)).rejects.toThrow(/exit 1.*exit 1/)

    await session.close?.()
    expect(calls).toEqual([
      ['devq', 'session', 'relay', 'firestick2', '5181', '5181'],
      [
        'devq',
        'session',
        'exec',
        'firestick2',
        '--',
        'adb',
        'reverse',
        'tcp:5181',
        'tcp:5181',
      ],
      ['devq', 'session', 'close', 'firestick2'],
    ])
  })
})

it('returns only exit codes for private queue output and failed sample stops', async () => {
  const session = createDevqSession({
    device: 'redmi',
    requestId: 42,
    runCommand: async () => ({
      exitCode: 7,
      stdout: 'private text',
      stderr: '',
    }),
  })
  expect(await session.checkInUse()).toEqual({
    state: 'unreachable',
    reason: 'exit_7',
  })
  await expect(session.stopSample!()).rejects.toMatchObject({ code: 7 })
})
