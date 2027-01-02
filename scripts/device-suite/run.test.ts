import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'
import {
  createHttpMediaProbe,
  loadNoiseCalibration,
  parseCliArgs,
  resolveCliExitCode,
} from './run.ts'
import { DEVICE_IDS, FLOWS } from './index.ts'

describe('device-suite CLI parser and HTTP clip link-speed probe', () => {
  it('parses CLI flags for a full suite run and rejects invalid flows or missing args', () => {
    const parsed = parseCliArgs([
      '--device',
      'firestick2',
      '--request-id',
      '42',
      '--base-apk',
      'base.apk',
      '--candidate-apk',
      'cand.apk',
      '--base-id',
      'finder-1.4.0',
      '--candidate-id',
      'finder-1.4.1',
      '--base-commit',
      '62f1cd6fe7072475bebcc2a48eb5ebea27947f18',
      '--candidate-commit',
      '9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b',
      '--clip-url',
      'http://192.168.1.10:5181/clip.mp4',
      '--min-link-mbps',
      '8',
      '--flows',
      'app_start,play_to_picture',
      '--fresh-fixture',
      '--controls',
      '--manage-session',
      '--relay',
      '5182:5182,5181:5181',
      '--max-minutes',
      '15',
      '--out',
      'result.json',
    ])

    expect(parsed.device).toBe('firestick2')
    expect(parsed.requestId).toBe(42)
    expect(parsed.flows).toEqual(['app_start', 'play_to_picture'])
    expect(parsed.includeControls).toBe(true)
    expect(parsed.freshFixture).toBe(true)
    expect(parsed.manageSession).toBe(true)
    expect(parsed.minLinkMBps).toBe(8)
    expect(parsed.relayPorts).toEqual([
      { devicePort: 5182, hostPort: 5182 },
      { devicePort: 5181, hostPort: 5181 },
    ])
    expect(parsed.maxMinutes).toBe(15)
    expect(parsed.outPath).toBe('result.json')

    expect(() =>
      parseCliArgs(['--device', 'firestick2', '--flows', 'bogus_flow']),
    ).toThrow(/unknown flow/i)
  })

  it('measures clip throughput and reports safe probe failures offline', async () => {
    const payload = new Uint8Array(256 * 1024)
    const probe = createHttpMediaProbe({
      maxProbeBytes: payload.length,
      fetch: async () => new Response(payload),
    })
    const ok = await probe('https://clip.invalid')
    expect(ok.bytesRead).toBe(payload.length)
    expect(ok.speedMBps).toBeGreaterThan(0)
    for (const error of [
      Object.assign(new Error('private'), { name: 'private', code: 'private' }),
      null,
    ]) {
      const failed = createHttpMediaProbe({
        fetch: async () => {
          throw error
        },
      })
      expect(await failed('https://clip.invalid')).toEqual({
        reachable: false,
        speedMBps: null,
        error: error ? 'Error' : 'unknown',
      })
    }
  })

  it('accepts --device redmi|tcl|firestick|firestick2, defaults TCL to player-only flows, and rejects unknown devices', () => {
    const baseArgs = [
      '--base-apk',
      'base.apk',
      '--candidate-apk',
      'cand.apk',
      '--base-id',
      'finder-1.4.0',
      '--candidate-id',
      'finder-1.4.1',
      '--clip-url',
      'http://192.168.1.10:5181/clip.mp4',
    ]

    for (const device of DEVICE_IDS) {
      const parsed = parseCliArgs(['--device', device, ...baseArgs])
      expect(parsed.device).toBe(device)
      const expectedFlows =
        device === 'tcl' ? ['play_to_picture', 'seek', 'source_switch'] : FLOWS
      expect(parsed.flows).toEqual(expectedFlows)
    }

    expect(() => parseCliArgs(['--device', 'pixel', ...baseArgs])).toThrow(
      /unknown device/i,
    )
  })

  it('never fails exit code on uncalibrated devices and loads optional --noise-profile files', () => {
    expect(
      resolveCliExitCode({
        gating: false,
        overallVerdict: 'inconclusive',
        preflight: { ok: true },
      }),
    ).toBe(0)
    expect(
      resolveCliExitCode({
        gating: false,
        overallVerdict: 'not_run',
        preflight: { ok: false },
      }),
    ).toBe(2)
    expect(
      resolveCliExitCode({
        gating: true,
        overallVerdict: 'passed',
        preflight: { ok: true },
      }),
    ).toBe(0)
    expect(
      resolveCliExitCode({
        gating: true,
        overallVerdict: 'regressed',
        preflight: { ok: true },
      }),
    ).toBe(1)
    expect(
      resolveCliExitCode({
        gating: true,
        overallVerdict: 'inconclusive',
        preflight: { ok: true },
      }),
    ).toBe(2)

    const dir = tempFolder('device-suite-noise')
    const file = join(dir, 'noise.json')
    writeFileSync(
      file,
      JSON.stringify({
        status: 'calibrated',
        deviceId: 'redmi',
        model: '2201116TG',
        floors: { app_start_usable: 35, touch_response: 12 },
        calibratedAt: '2026-12-31',
        note: 'Redmi pilot calibration',
      }),
    )
    const parsedArgs = parseCliArgs([
      '--device',
      'redmi',
      '--noise-profile',
      file,
      '--base-apk',
      'base.apk',
      '--candidate-apk',
      'cand.apk',
      '--base-id',
      'finder-1.4.0',
      '--candidate-id',
      'finder-1.4.1',
      '--clip-url',
      'http://192.168.1.10:5181/clip.mp4',
    ])
    expect(parsedArgs.noiseProfilePath).toBe(file)

    const loaded = loadNoiseCalibration(file)
    expect(loaded).toMatchObject({ deviceId: 'redmi', model: '2201116TG' })
    for (const identity of [
      {},
      { deviceId: 'redmi', model: 'unknown' },
      { model: '2201116TG' },
    ]) {
      writeFileSync(
        file,
        JSON.stringify({ status: 'calibrated', floors: {}, ...identity }),
      )
      expect(() => loadNoiseCalibration(file)).toThrow(/identity/)
    }
    expect(loaded.status).toBe('calibrated')
    expect(loaded.floors).toEqual({
      app_start_usable: 35,
      touch_response: 12,
    })

    const invalidFile = join(dir, 'bad.json')
    writeFileSync(
      invalidFile,
      JSON.stringify({ status: 'calibrated', floors: { bogus: 10 } }),
    )
    expect(() => loadNoiseCalibration(invalidFile)).toThrow(/unknown metric/i)
  })
})
