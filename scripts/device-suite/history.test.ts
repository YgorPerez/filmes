import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'
import {
  appendHistoryResult,
  appendHistoryRun,
  DeviceHistoryError,
  loadHistory,
  parseHistoryCliArgs,
} from './history.ts'
import {
  judgeDeviceRun,
  parseDeviceResult,
  RESULT_SCHEMA_VERSION,
  type BuildRun,
  type DeviceMeasurementInput,
  type DeviceRunResult,
  type SuiteRunReport,
} from './index.ts'

function run(
  samples: readonly (number | null)[],
  temperatureC: number | null = 42,
): BuildRun {
  return { samples, temperatureC }
}

function makeResult(
  overrides: Partial<DeviceMeasurementInput> = {},
): DeviceRunResult {
  return judgeDeviceRun({
    schemaVersion: RESULT_SCHEMA_VERSION,
    device: { model: 'firestick2', os: 'Fire OS 7.6.7.1 (API 28)' },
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
    flow: 'app_start',
    metric: 'app_start_usable',
    unit: 'ms',
    status: 'completed',
    pairs: [
      {
        pair: 1,
        order: ['base', 'candidate'],
        base: run([2100]),
        candidate: run([2120]),
      },
      {
        pair: 2,
        order: ['candidate', 'base'],
        base: run([2150]),
        candidate: run([2140]),
      },
      {
        pair: 3,
        order: ['base', 'candidate'],
        base: run([2130]),
        candidate: run([2110]),
      },
    ],
    ...overrides,
  })
}

describe('device history storage', () => {
  it('stores and loads a #5893 result organized by device model, date, and run in its fixed JSON format', () => {
    const dir = tempFolder('device-history')
    const result = makeResult()

    const saved = appendHistoryResult(dir, result, {
      date: '2026-12-30',
      runId: 'daily-01',
    })

    expect(saved.date).toBe('2026-12-30')
    expect(saved.runId).toBe('daily-01')
    expect(saved.relativePath).toBe(
      'firestick2/2026-12-30/daily-01/app_start__app_start_usable.json',
    )
    expect(saved.result).toEqual(result)

    const diskPath = join(dir, saved.relativePath)
    expect(existsSync(diskPath)).toBe(true)
    // File on disk must be a standalone valid #5893 result JSON without wrapper keys.
    const raw = readFileSync(diskPath, 'utf8')
    expect(parseDeviceResult(raw)).toEqual(result)

    const loaded = loadHistory(dir)
    expect(loaded).toEqual([saved])
  })

  it('rejects recordings, binary attachments, and privacy violations on write without leaving partial files', () => {
    const dir = tempFolder('device-history-reject-write')
    const valid = makeResult()

    for (const extra of [
      { recording: 'capture.mp4' },
      { recordings: ['screen.mp4'] },
      { screenshot: 'frame.png' },
      { attachments: [{ name: 'clip.mkv', data: 'AAAA' }] },
      { binary: new Uint8Array([0, 1, 2]) },
      { video: 'run.webm' },
    ]) {
      expect(() =>
        appendHistoryResult(
          dir,
          { ...valid, ...extra } as unknown as DeviceRunResult,
          { date: '2026-12-30', runId: 'daily-01' },
        ),
      ).toThrow(DeviceHistoryError)
    }

    // Privacy violation in metadata or result fields must be rejected.
    expect(() =>
      appendHistoryResult(dir, valid, {
        date: '2026-12-30',
        runId: 'run-alice@example.org',
      }),
    ).toThrow(DeviceHistoryError)

    expect(() =>
      appendHistoryResult(
        dir,
        {
          ...valid,
          reason: 'failed on tt0133093',
        },
        { date: '2026-12-30', runId: 'daily-01' },
      ),
    ).toThrow(DeviceHistoryError)

    // Invalid calendar dates or path traversal runIds must be rejected.
    expect(() =>
      appendHistoryResult(dir, valid, {
        date: '2026-02-30',
        runId: 'daily-01',
      }),
    ).toThrow(DeviceHistoryError)

    expect(() =>
      appendHistoryResult(dir, valid, {
        date: '2026-12-30',
        runId: '../escape',
      }),
    ).toThrow(DeviceHistoryError)

    expect(loadHistory(dir)).toEqual([])
  })

  it('rejects recordings, binary files, privacy tampering, and cross-model misplacement on read', () => {
    const dir = tempFolder('device-history-reject-read')
    const valid = makeResult()
    appendHistoryResult(dir, valid, { date: '2026-12-30', runId: 'daily-01' })

    // Drop a recording file into the run folder -> loadHistory must reject it.
    const recordingPath = join(
      dir,
      'firestick2',
      '2026-12-30',
      'daily-01',
      'capture.mp4',
    )
    writeFileSync(
      recordingPath,
      Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70]),
    )
    expect(() => loadHistory(dir)).toThrow(/recording|binary|only .*\.json/i)

    // Clean folder with a cross-model file misplaced under `firestick/` while JSON says `firestick2`.
    const dirCross = tempFolder('device-history-cross-model')
    const misplacedDir = join(dirCross, 'firestick', '2026-12-30', 'daily-01')
    mkdirSync(misplacedDir, { recursive: true })
    writeFileSync(
      join(misplacedDir, 'app_start__app_start_usable.json'),
      JSON.stringify(valid),
      'utf8',
    )
    expect(() => loadHistory(dirCross)).toThrow(/model mismatch|firestick/i)

    // Clean folder with a tampered result containing an account email.
    const dirTampered = tempFolder('device-history-tampered')
    const tamperedDir = join(
      dirTampered,
      'firestick2',
      '2026-12-30',
      'daily-01',
    )
    mkdirSync(tamperedDir, { recursive: true })
    writeFileSync(
      join(tamperedDir, 'app_start__app_start_usable.json'),
      JSON.stringify({ ...valid, reason: 'owner alice@example.org' }),
      'utf8',
    )
    expect(() => loadHistory(dirTampered)).toThrow(DeviceHistoryError)

    // Clean folder with binary NUL bytes inside a .json file.
    const dirBinary = tempFolder('device-history-binary-json')
    const binaryDir = join(dirBinary, 'firestick2', '2026-12-30', 'daily-01')
    mkdirSync(binaryDir, { recursive: true })
    writeFileSync(
      join(binaryDir, 'app_start__app_start_usable.json'),
      Buffer.from([0x7b, 0x00, 0x7d]),
    )
    expect(() => loadHistory(dirBinary)).toThrow(DeviceHistoryError)
  })

  it('appends a full SuiteRunReport atomically, strips non-result wrapper fields, rejects recordings on the report, and filters strictly by exact device model', () => {
    const dir = tempFolder('device-history-run')
    const fs1 = makeResult({
      device: { model: 'firestick', os: 'Fire OS 6.7.0.2 (API 25)' },
    })
    const fs2Start = makeResult({
      device: { model: 'firestick2', os: 'Fire OS 7.6.7.1 (API 28)' },
    })
    const fs2Play = makeResult({
      device: { model: 'firestick2', os: 'Fire OS 7.6.7.1 (API 28)' },
      flow: 'play_to_picture',
      metric: 'play_to_picture',
      unit: 'ms',
    })

    const fakeReport = {
      schemaVersion: RESULT_SCHEMA_VERSION,
      suiteId: 'firestick-device-suite-v1',
      device: {
        model: 'firestick2',
        os: 'Fire OS 7.6.7.1 (API 28)',
        apiLevel: 28,
      },
      builds: fs2Start.builds,
      preflight: { ok: true, issues: [], facts: {} },
      schedule: [],
      timings: { prepareMs: 10, measureMs: 20, restoreMs: 5, totalMs: 35 },
      restoration: { executed: true, verified: true, errors: [] },
      overallVerdict: 'passed',
      results: [fs2Start, fs2Play],
    } as unknown as SuiteRunReport

    // Reject a report that tries to smuggle recordings.
    expect(() =>
      appendHistoryRun(
        dir,
        {
          ...fakeReport,
          recordings: ['clip.mp4'],
        } as unknown as SuiteRunReport,
        { date: '2026-12-30', runId: 'daily-01' },
      ),
    ).toThrow(DeviceHistoryError)

    // Atomic validation: if one result in the batch is invalid, nothing is written.
    expect(() =>
      appendHistoryRun(
        dir,
        [fs1, { ...fs2Play, reason: 'http://192.168.1.2/clip.mp4' }],
        { date: '2026-12-30', runId: 'daily-01' },
      ),
    ).toThrow(DeviceHistoryError)
    expect(loadHistory(dir)).toEqual([])

    const savedRun = appendHistoryRun(dir, fakeReport, {
      date: '2026-12-30',
      runId: 'daily-01',
    })
    expect(savedRun).toHaveLength(2)
    appendHistoryResult(dir, fs1, { date: '2026-12-30', runId: 'daily-01' })

    expect(loadHistory(dir)).toHaveLength(3)
    expect(
      loadHistory(dir, { historyKey: 'firestick' }).map(
        (e) => e.result.device.model,
      ),
    ).toEqual(['firestick'])
    expect(
      loadHistory(dir, { historyKey: 'firestick2' }).map(
        (e) => e.result.device.model,
      ),
    ).toEqual(['firestick2', 'firestick2'])
  })

  it('rejects slug collisions between distinct device models and filename flow/metric mismatches', () => {
    const dir = tempFolder('device-history-collision')
    appendHistoryResult(
      dir,
      makeResult({ device: { model: 'FireStick 2', os: 'Fire OS 7.6.7.1' } }),
      { date: '2026-12-30', runId: 'daily-01' },
    )
    expect(() =>
      appendHistoryResult(
        dir,
        makeResult({ device: { model: 'firestick-2', os: 'Fire OS 7.6.7.1' } }),
        { date: '2026-12-31', runId: 'daily-01' },
      ),
    ).toThrow(/collision/i)

    const dirMismatch = tempFolder('device-history-filename-mismatch')
    const valid = makeResult()
    const runDir = join(dirMismatch, 'firestick2', '2026-12-30', 'daily-01')
    mkdirSync(runDir, { recursive: true })
    writeFileSync(
      join(runDir, 'seek__seek_time.json'),
      JSON.stringify(valid),
      'utf8',
    )
    expect(() => loadHistory(dirMismatch)).toThrow(/filename flow\/metric/i)

    const parsed = parseHistoryCliArgs([
      '--history',
      'queue/history',
      '--append',
      'report.json',
      '--date',
      '2026-12-31',
      '--run-id',
      'daily-01',
    ])
    expect(parsed).toEqual({
      historyDir: 'queue/history',
      appendPath: 'report.json',
      date: '2026-12-31',
      runId: 'daily-01',
    })
  })

  it('keeps the two Fire Sticks apart when the runner reports the same or an unknown hardware model', () => {
    const dir = tempFolder('device-history-same-hardware')
    const meta = { date: '2026-12-30', runId: 'daily-01' }
    const first = makeResult({
      device: {
        id: 'firestick',
        model: 'AFTSS',
        os: 'Fire OS 7.7.1.8',
        historyKey: 'firestick/AFTSS',
      },
    })
    const second = makeResult({
      device: {
        id: 'firestick2',
        model: 'AFTSS',
        os: 'Fire OS 7.7.1.8',
        historyKey: 'firestick2/AFTSS',
      },
    })
    const unreachable = (id: 'firestick' | 'firestick2') =>
      makeResult({
        device: { id, model: 'unknown', os: 'unknown', historyKey: id },
        status: 'not_run',
        statusReason: 'preflight_failed_connection',
        pairs: [],
      })

    appendHistoryRun(
      dir,
      [first, second, unreachable('firestick'), unreachable('firestick2')],
      meta,
    )

    expect(
      loadHistory(dir).map((entry) => [entry.historyKey, entry.relativePath]),
    ).toEqual([
      [
        'firestick',
        'firestick/2026-12-30/daily-01/app_start__app_start_usable.json',
      ],
      [
        'firestick/AFTSS',
        'firestick-aftss/2026-12-30/daily-01/app_start__app_start_usable.json',
      ],
      [
        'firestick2',
        'firestick2/2026-12-30/daily-01/app_start__app_start_usable.json',
      ],
      [
        'firestick2/AFTSS',
        'firestick2-aftss/2026-12-30/daily-01/app_start__app_start_usable.json',
      ],
    ])
    expect(
      loadHistory(dir, { historyKey: 'firestick2/AFTSS' }).map(
        (entry) => entry.result,
      ),
    ).toEqual([second])
  })

  it('refuses a history key that hides the hardware model and a device nothing identifies', () => {
    const dir = tempFolder('device-history-identity')
    const meta = { date: '2026-12-30', runId: 'daily-01' }

    expect(() =>
      appendHistoryResult(
        dir,
        makeResult({
          device: {
            id: 'firestick2',
            model: 'AFTMM',
            os: 'Fire OS 6.7.0.2',
            historyKey: 'firestick2/AFTSS',
          },
        }),
        meta,
      ),
    ).toThrow(/historyKey/)
    expect(() =>
      appendHistoryResult(
        dir,
        makeResult({ device: { model: 'unknown', os: 'unknown' } }),
        meta,
      ),
    ).toThrow(/identif/)
    expect(loadHistory(dir)).toEqual([])
  })

  it('never overwrites a stored result: the same content is a no-op and different content is refused', () => {
    const dir = tempFolder('device-history-append-only')
    const meta = { date: '2026-12-30', runId: 'daily-01' }
    const stored = makeResult()
    const saved = appendHistoryResult(dir, stored, meta)

    expect(appendHistoryResult(dir, stored, meta)).toEqual(saved)

    const seek = makeResult({ flow: 'seek', metric: 'seek_time' })
    const changed = makeResult({
      status: 'not_run',
      statusReason: 'device_busy',
      pairs: [],
    })
    expect(() => appendHistoryRun(dir, [seek, changed], meta)).toThrow(
      /already stored/,
    )
    expect(loadHistory(dir)).toEqual([saved])
  })
})
