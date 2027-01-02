import { describe, expect, it } from 'vite-plus/test'
import {
  buildHistoryKey,
  DEVICE_IDS,
  DEVICE_PARITY_MATRIX,
  DEVICE_PROFILES,
  formatParityMatrixMarkdown,
  getDeviceProfile,
  getNoiseFloor,
  isDeviceId,
  isMetricCalibrated,
  sameDeviceHistory,
  type DeviceNoiseCalibration,
} from './devices.ts'
import { FLOWS, METRIC_UNITS, type DeviceMetric } from './schema.ts'

describe('multi-device profiles, separate histories and parity matrix (#5896)', () => {
  it('defines explicit profiles for firestick2, firestick, redmi and tcl and rejects unknown ids', () => {
    expect(DEVICE_IDS).toEqual(['firestick2', 'firestick', 'redmi', 'tcl'])
    for (const id of DEVICE_IDS) {
      expect(isDeviceId(id)).toBe(true)
      const profile = getDeviceProfile(id)
      expect(profile.id).toBe(id)
      expect(profile.noiseCalibration.status).toBe('uncalibrated')
      expect(Object.keys(profile.noiseCalibration.floors)).toEqual([])
    }
    expect(isDeviceId('unknown-tv')).toBe(false)
    expect(() => getDeviceProfile('unknown-tv')).toThrow(/unknown device/i)
  })

  it('keeps firestick and firestick2 strictly separate in identity and history even with matching hardware strings', () => {
    const first = DEVICE_PROFILES.firestick
    const second = DEVICE_PROFILES.firestick2
    expect(first.historyKey).not.toBe(second.historyKey)

    const k1 = buildHistoryKey('firestick', 'AFTSS')
    const k2 = buildHistoryKey('firestick2', 'AFTMM')
    expect(k1).toBe('firestick/AFTSS')
    expect(k2).toBe('firestick2/AFTMM')
    expect(k1).not.toBe(k2)

    // Even if two sticks ever reported the same ro.product.model string, they never merge.
    expect(buildHistoryKey('firestick', 'AFTSS')).not.toBe(
      buildHistoryKey('firestick2', 'AFTSS'),
    )
    expect(
      sameDeviceHistory(
        {
          id: 'firestick',
          model: 'AFTSS',
          os: 'Fire OS 7.7.1.8 (API 28)',
          historyKey: buildHistoryKey('firestick', 'AFTSS'),
        },
        {
          id: 'firestick2',
          model: 'AFTSS',
          os: 'Fire OS 7.7.1.8 (API 28)',
          historyKey: buildHistoryKey('firestick2', 'AFTSS'),
        },
      ),
    ).toBe(false)

    expect(
      sameDeviceHistory(
        {
          id: 'firestick2',
          model: 'AFTMM',
          os: 'Fire OS 6.7.0.2 (API 25)',
          historyKey: buildHistoryKey('firestick2', 'AFTMM'),
        },
        {
          id: 'firestick2',
          model: 'AFTMM',
          os: 'Fire OS 6.7.0.2 (API 25)',
          historyKey: buildHistoryKey('firestick2', 'AFTMM'),
        },
      ),
    ).toBe(true)

    // Different hardware models on legacy results without id also stay separate.
    expect(
      sameDeviceHistory(
        { model: 'AFTSS', os: 'Fire OS 7 (API 28)' },
        { model: 'AFTMM', os: 'Fire OS 6 (API 25)' },
      ),
    ).toBe(false)
  })

  it('configures redmi for touch input without TV HDMI-CEC and tcl for player-only without screen capture', () => {
    const redmi = DEVICE_PROFILES.redmi
    expect(redmi.inputMode).toBe('touch')
    expect(redmi.responseMetric).toBe('touch_response')
    expect(redmi.requiresHdmiCecIsolation).toBe(false)
    expect(redmi.supportedFlows).toEqual(FLOWS)
    expect(redmi.flowMetrics.navigation).toContain('touch_response')
    expect(redmi.flowMetrics.navigation).not.toContain('key_response')
    expect(redmi.flowMetrics.back).toContain('touch_response')
    expect(redmi.flowMetrics.back).not.toContain('key_response')

    const tcl = DEVICE_PROFILES.tcl
    expect(tcl.playerOnly).toBe(true)
    expect(tcl.allowScreenCapture).toBe(false)
    expect(tcl.requiresHdmiCecIsolation).toBe(false)
    expect(tcl.supportedFlows).toEqual([
      'play_to_picture',
      'seek',
      'source_switch',
    ])
    expect(tcl.flowMetrics.app_start).toEqual([])
    expect(tcl.flowMetrics.navigation).toEqual([])
    expect(tcl.flowMetrics.back).toEqual([])
    expect(tcl.flowMetrics.play_to_picture).toEqual([
      'watch_to_frame',
      'watch_to_ready',
      'watch_to_motion',
      'stalls',
      'stall_time',
      'memory',
    ])
  })

  it('requires a temperature on every device except tcl and firestick2, which give no reading (#5895)', () => {
    expect(
      DEVICE_IDS.filter((id) => !DEVICE_PROFILES[id].temperatureSupported),
    ).toEqual(['firestick2', 'tcl'])
  })

  it('marks dropped_frames as unsupported on tcl only, saying where it was looked for (#5895)', () => {
    const row = DEVICE_PARITY_MATRIX.find((r) => r.metric === 'dropped_frames')!
    expect(DEVICE_IDS.filter((id) => !row.devices[id].supported)).toEqual([
      'tcl',
    ])
    const cell = row.devices.tcl
    expect(cell.supported ? '' : cell.reason).toBe(
      'Neither logcat nor dumpsys media.metrics emits dropped-frame counts for the lab build during TCL suite runs (requests 548, 551 and 556).',
    )
  })

  it('evaluates per-metric noise calibration status and floors explicitly', () => {
    const uncalibrated = DEVICE_PROFILES.firestick2.noiseCalibration
    expect(isMetricCalibrated(uncalibrated, 'app_start_usable')).toBe(false)
    expect(getNoiseFloor(uncalibrated, 'app_start_usable')).toBeNull()

    const partial: DeviceNoiseCalibration = {
      status: 'calibrated',
      floors: { app_start_usable: 35, play_to_picture: 60 },
      calibratedAt: '2026-12-31',
      note: 'Measured across 6 same-build runs',
    }
    expect(isMetricCalibrated(partial, 'app_start_usable')).toBe(true)
    expect(getNoiseFloor(partial, 'app_start_usable')).toBe(35)
    expect(isMetricCalibrated(partial, 'seek_time')).toBe(false)
    expect(getNoiseFloor(partial, 'seek_time')).toBeNull()
  })

  it('exports a complete device parity matrix explaining every unsupported metric per device', () => {
    const allMetrics = Object.keys(METRIC_UNITS) as DeviceMetric[]
    expect(DEVICE_PARITY_MATRIX.map((row) => row.metric)).toEqual(allMetrics)

    for (const row of DEVICE_PARITY_MATRIX) {
      expect(row.unit).toBe(METRIC_UNITS[row.metric])
      for (const deviceId of DEVICE_IDS) {
        expect(row.devices[deviceId]).toBeDefined()
      }
    }

    const unsupportedCells = DEVICE_PARITY_MATRIX.flatMap((row) =>
      DEVICE_IDS.map((deviceId) => row.devices[deviceId]).filter(
        (cell) => !cell.supported,
      ),
    )
    expect(unsupportedCells.length).toBeGreaterThan(0)
    for (const cell of unsupportedCells) {
      expect(cell.reason.trim().length).toBeGreaterThan(10)
    }

    // TCL supports only player metrics.
    const tclSupported = DEVICE_PARITY_MATRIX.filter(
      (row) => row.devices.tcl.supported,
    ).map((row) => row.metric)
    expect(tclSupported).toEqual([
      'watch_to_frame',
      'watch_to_ready',
      'watch_to_motion',
      'stalls',
      'stall_time',
      'switch_time',
      'seek_time',
      'memory',
    ])

    const md = formatParityMatrixMarkdown()
    expect(md).toContain('| Metric |')
    expect(md).toContain('firestick2')
    expect(md).toContain('firestick')
    expect(md).toContain('redmi')
    expect(md).toContain('tcl')
    expect(md).toContain('touch_response')
    expect(md).toContain('player-only')
  })
})
