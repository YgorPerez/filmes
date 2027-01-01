import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'
import {
  appendHistoryResult,
  DeviceHistoryError,
  loadHistory,
} from './history.ts'
import {
  DEVICE_PROFILES,
  judgeDeviceRun,
  RESULT_SCHEMA_VERSION,
  type BuildRun,
  type DeviceMeasurementInput,
  type DeviceNoiseCalibration,
  type DeviceRunResult,
} from './index.ts'
import {
  buildHistoryReport,
  computeSpread,
  DEFAULT_INFORMATIVE_TARGETS,
  generateHistoryReportPage,
  parseReportCliArgs,
  renderHistoryReportHtml,
} from './trend-page.ts'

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
        base: run([1800]),
        candidate: run([1810]),
      },
      {
        pair: 2,
        order: ['candidate', 'base'],
        base: run([1820]),
        candidate: run([1825]),
      },
      {
        pair: 3,
        order: ['base', 'candidate'],
        base: run([1810]),
        candidate: run([1805]),
      },
    ],
    ...overrides,
  })
}

describe('device history aggregation and statistics', () => {
  it('computes median, min, max, range, IQR, and MAD from numeric samples and nulls for empty input', () => {
    expect(computeSpread([])).toEqual({
      median: null,
      min: null,
      max: null,
      range: null,
      q1: null,
      q3: null,
      iqr: null,
      mad: null,
    })

    expect(computeSpread([1800, 1900, 1850, 1950, 1820, 1880])).toEqual({
      median: 1865,
      min: 1800,
      max: 1950,
      range: 150,
      q1: 1827.5,
      q3: 1895,
      iqr: 67.5,
      mad: 40,
    })
  })

  it('never joins different device models (firestick vs firestick2) into one series', () => {
    const dir = tempFolder('device-report-models')

    appendHistoryResult(
      dir,
      makeResult({
        device: { model: 'firestick', os: 'Fire OS 6.7.0.2 (API 25)' },
        builds: {
          base: { id: 'finder-1.3.9', version: '1.3.9' },
          candidate: { id: 'finder-1.4.0', version: '1.4.0' },
        },
        pairs: [
          {
            pair: 1,
            order: ['base', 'candidate'],
            base: run([3400]),
            candidate: run([3410]),
          },
          {
            pair: 2,
            order: ['candidate', 'base'],
            base: run([3450]),
            candidate: run([3440]),
          },
          {
            pair: 3,
            order: ['base', 'candidate'],
            base: run([3420]),
            candidate: run([3430]),
          },
        ],
      }),
      { date: '2026-12-28', runId: 'daily-01' },
    )

    appendHistoryResult(
      dir,
      makeResult({
        device: { model: 'firestick2', os: 'Fire OS 7.6.7.1 (API 28)' },
        builds: {
          base: { id: 'finder-1.3.9', version: '1.3.9' },
          candidate: { id: 'finder-1.4.0', version: '1.4.0' },
        },
        pairs: [
          {
            pair: 1,
            order: ['base', 'candidate'],
            base: run([1800]),
            candidate: run([1810]),
          },
          {
            pair: 2,
            order: ['candidate', 'base'],
            base: run([1820]),
            candidate: run([1825]),
          },
          {
            pair: 3,
            order: ['base', 'candidate'],
            base: run([1810]),
            candidate: run([1805]),
          },
        ],
      }),
      { date: '2026-12-28', runId: 'daily-01' },
    )

    const report = buildHistoryReport(loadHistory(dir))
    expect(report.models.map((m) => m.historyKey)).toEqual([
      'firestick',
      'firestick2',
    ])

    const fs1Series = report.models[0]!.series
    const fs2Series = report.models[1]!.series
    expect(fs1Series).toHaveLength(1)
    expect(fs2Series).toHaveLength(1)
    expect(fs1Series[0]!.historyKey).toBe('firestick')
    expect(fs2Series[0]!.historyKey).toBe('firestick2')
    expect(fs1Series[0]!.points[0]!.spread.median).toBe(3430)
    expect(fs2Series[0]!.points[0]!.spread.median).toBe(1810)
  })

  it('tracks spread, sample count, regressions, missing runs, and missing calendar dates per model and version', () => {
    const dir = tempFolder('device-report-stats')

    // 2026-12-28: v1.4.0 passes with 6 candidate samples.
    appendHistoryResult(
      dir,
      makeResult({
        builds: {
          base: { id: 'finder-1.3.9', version: '1.3.9' },
          candidate: { id: 'finder-1.4.0', version: '1.4.0' },
        },
        pairs: [
          {
            pair: 1,
            order: ['base', 'candidate'],
            base: run([1800, 1810]),
            candidate: run([1800, 1900]),
          },
          {
            pair: 2,
            order: ['candidate', 'base'],
            base: run([1840, 1860]),
            candidate: run([1850, 1950]),
          },
          {
            pair: 3,
            order: ['base', 'candidate'],
            base: run([1815, 1825]),
            candidate: run([1820, 1880]),
          },
        ],
      }),
      { date: '2026-12-28', runId: 'daily-01' },
    )

    // 2026-12-29 intentionally skipped -> missing calendar date.

    // 2026-12-30: v1.4.1 has 1 regressed run + 1 not_run (missing run).
    appendHistoryResult(
      dir,
      makeResult({
        builds: {
          base: { id: 'finder-1.4.0', version: '1.4.0' },
          candidate: { id: 'finder-1.4.1', version: '1.4.1' },
        },
        pairs: [
          {
            pair: 1,
            order: ['base', 'candidate'],
            base: run([1800]),
            candidate: run([2200]),
          },
          {
            pair: 2,
            order: ['candidate', 'base'],
            base: run([1820]),
            candidate: run([2300]),
          },
          {
            pair: 3,
            order: ['base', 'candidate'],
            base: run([1810]),
            candidate: run([2250]),
          },
        ],
      }),
      { date: '2026-12-30', runId: 'daily-01' },
    )

    appendHistoryResult(
      dir,
      makeResult({
        builds: {
          base: { id: 'finder-1.4.0', version: '1.4.0' },
          candidate: { id: 'finder-1.4.1', version: '1.4.1' },
        },
        status: 'not_run',
        statusReason: 'human_activity_detected',
        pairs: [],
      }),
      { date: '2026-12-30', runId: 'daily-02' },
    )

    const report = buildHistoryReport(loadHistory(dir))
    expect(report.models).toHaveLength(1)
    const series = report.models[0]!.series[0]!

    expect(series.missingDates).toEqual(['2026-12-29'])
    expect(series.totalSamples).toBe(9)
    expect(series.regressionCount).toBe(1)
    expect(series.notRunCount).toBe(1)
    expect(series.inconclusiveCount).toBe(0)
    expect(series.missingRunCount).toBe(1)

    expect(series.points.map((p) => p.version)).toEqual(['1.4.0', '1.4.1'])
    const v140 = series.points[0]!
    expect(v140.sampleCount).toBe(6)
    expect(v140.runCount).toBe(1)
    expect(v140.measuredRunCount).toBe(1)
    expect(v140.spread).toEqual({
      median: 1865,
      min: 1800,
      max: 1950,
      range: 150,
      q1: 1827.5,
      q3: 1895,
      iqr: 67.5,
      mad: 40,
    })
    expect(v140.regressionCount).toBe(0)
    expect(v140.missingRunCount).toBe(0)

    const v141 = series.points[1]!
    expect(v141.sampleCount).toBe(3)
    expect(v141.runCount).toBe(2)
    expect(v141.measuredRunCount).toBe(1)
    expect(v141.regressionCount).toBe(1)
    expect(v141.missingRunCount).toBe(1)
    expect(v141.verdicts).toEqual({
      passed: 0,
      regressed: 1,
      inconclusive: 0,
      not_run: 1,
    })
    expect(v141.spread.median).toBe(2250)
    expect(v141.spread.min).toBe(2200)
    expect(v141.spread.max).toBe(2300)
    expect(v141.spread.range).toBe(100)
  })

  it('evaluates informative targets (Amazon Fire TV KPIs) separately from paired verdicts in both directions', () => {
    const dir = tempFolder('device-report-targets')

    // Passed vs base, yet slower than Amazon's 10,000 ms cold-ready KPI.
    appendHistoryResult(
      dir,
      makeResult({
        builds: {
          base: { id: 'finder-1.4.0', version: '1.4.0' },
          candidate: { id: 'finder-1.4.1', version: '1.4.1' },
        },
        pairs: [
          {
            pair: 1,
            order: ['base', 'candidate'],
            base: run([12000]),
            candidate: run([12020]),
          },
          {
            pair: 2,
            order: ['candidate', 'base'],
            base: run([12100]),
            candidate: run([12080]),
          },
          {
            pair: 3,
            order: ['base', 'candidate'],
            base: run([12050]),
            candidate: run([12040]),
          },
        ],
      }),
      { date: '2026-12-29', runId: 'daily-01' },
    )

    // Regressed vs base, yet faster than Amazon's 2,000 ms cold-first-frame KPI.
    appendHistoryResult(
      dir,
      makeResult({
        builds: {
          base: { id: 'finder-1.4.1', version: '1.4.1' },
          candidate: { id: 'finder-1.4.2', version: '1.4.2' },
        },
        pairs: [
          {
            pair: 1,
            order: ['base', 'candidate'],
            base: run([1100]),
            candidate: run([1500]),
          },
          {
            pair: 2,
            order: ['candidate', 'base'],
            base: run([1120]),
            candidate: run([1520]),
          },
          {
            pair: 3,
            order: ['base', 'candidate'],
            base: run([1110]),
            candidate: run([1510]),
          },
        ],
      }),
      { date: '2026-12-30', runId: 'daily-01' },
    )

    expect(
      DEFAULT_INFORMATIVE_TARGETS.map((t) => ({
        id: t.id,
        threshold: t.threshold,
        affectsVerdict: t.affectsVerdict,
      })),
    ).toEqual([
      {
        id: 'amazon-fire-tv-cold-first-frame',
        threshold: 2000,
        affectsVerdict: false,
      },
      {
        id: 'amazon-fire-tv-cold-ready',
        threshold: 10000,
        affectsVerdict: false,
      },
    ])

    const report = buildHistoryReport(loadHistory(dir))
    const series = report.models[0]!.series[0]!
    const slowPass = series.points[0]!
    const fastRegression = series.points[1]!

    // Slow pass: verdict stays passed; both Amazon KPIs show above_target and affectsVerdict: false.
    expect(slowPass.verdicts.passed).toBe(1)
    expect(slowPass.regressionCount).toBe(0)
    expect(slowPass.informativeTargets).toEqual([
      expect.objectContaining({
        targetId: 'amazon-fire-tv-cold-first-frame',
        status: 'above_target',
        affectsVerdict: false,
      }),
      expect.objectContaining({
        targetId: 'amazon-fire-tv-cold-ready',
        status: 'above_target',
        affectsVerdict: false,
      }),
    ])

    // Fast regression: verdict stays regressed; both Amazon KPIs show within_target and affectsVerdict: false.
    expect(fastRegression.verdicts.regressed).toBe(1)
    expect(fastRegression.regressionCount).toBe(1)
    expect(fastRegression.informativeTargets).toEqual([
      expect.objectContaining({
        targetId: 'amazon-fire-tv-cold-first-frame',
        status: 'within_target',
        affectsVerdict: false,
      }),
      expect.objectContaining({
        targetId: 'amazon-fire-tv-cold-ready',
        status: 'within_target',
        affectsVerdict: false,
      }),
    ])
  })
})

describe('device identity, calibration and targets in the trend', () => {
  function measuredOn(
    device: DeviceMeasurementInput['device'],
    calibration?: DeviceNoiseCalibration,
  ): DeviceRunResult {
    const { schemaVersion, builds, flow, metric, unit, status, pairs } =
      makeResult()
    return judgeDeviceRun(
      { schemaVersion, device, builds, flow, metric, unit, status, pairs },
      calibration ? { calibration } : {},
    )
  }

  it('identifies legacy estimates separately from Watch to rendered frame', () => {
    const dir = tempFolder('device-trend-render')
    for (const metric of ['play_to_picture', 'watch_to_frame'] as const) {
      appendHistoryResult(
        dir,
        makeResult({ flow: 'play_to_picture', metric }),
        {
          date: '2026-12-28',
          runId: 'lab-01',
        },
      )
    }
    const report = buildHistoryReport(loadHistory(dir))
    expect(report.models[0]?.series.map((s) => s.totalSamples)).toEqual([3, 3])
    const html = renderHistoryReportHtml(report)
    expect(html).toContain('Estimativa histórica de prontidão ou do codec')
    expect(html).toContain('Assistir até o primeiro quadro renderizado')
  })

  it('draws one line per stick when both report the same hardware model', () => {
    const dir = tempFolder('device-trend-same-hardware')
    for (const id of ['firestick', 'firestick2'] as const) {
      for (const [date, version] of [
        ['2026-12-28', '1.4.0'],
        ['2026-12-29', '1.4.1'],
      ] as const) {
        appendHistoryResult(
          dir,
          makeResult({
            device: {
              id,
              model: 'AFTSS',
              os: 'Fire OS 7.7.1.8',
              historyKey: `${id}/AFTSS`,
            },
            builds: {
              base: { id: 'finder-1.3.9', version: '1.3.9' },
              candidate: { id: `finder-${version}`, version },
            },
          }),
          { date, runId: 'daily-01' },
        )
      }
    }

    const report = buildHistoryReport(loadHistory(dir))
    expect(report.models.map((model) => model.historyKey)).toEqual([
      'firestick/AFTSS',
      'firestick2/AFTSS',
    ])
    expect(report.models.map((model) => model.series[0]!.totalSamples)).toEqual(
      [6, 6],
    )
    const html = renderHistoryReportHtml(report)
    expect(
      [...html.matchAll(/<polyline\b[^>]*data-history-key="([^"]+)"/g)].map(
        (match) => match[1],
      ),
    ).toEqual(['firestick/AFTSS', 'firestick2/AFTSS'])
  })

  it('counts a fully measured run without noise calibration as measured, not as missing', () => {
    const dir = tempFolder('device-trend-uncalibrated')
    appendHistoryResult(
      dir,
      measuredOn(
        {
          id: 'firestick2',
          model: 'AFTMM',
          os: 'Fire OS 6.7.0.2',
          historyKey: 'firestick2/AFTMM',
        },
        DEVICE_PROFILES.firestick2.noiseCalibration,
      ),
      { date: '2026-12-30', runId: 'daily-01' },
    )

    const report = buildHistoryReport(loadHistory(dir))
    const series = report.models[0]!.series[0]!
    expect(series.inconclusiveCount).toBe(1)
    expect(series.missingRunCount).toBe(0)
    expect(series.points[0]!.missingRunCount).toBe(0)
    expect(report.models[0]!.missingRunCount).toBe(0)

    const html = renderHistoryReportHtml(report)
    expect(html).toContain('uncalibrated_device_noise')
    expect(html).not.toContain('data-missing-run="true"')
  })

  it('compares only the Fire TV sticks with the Amazon Fire TV targets', () => {
    const dir = tempFolder('device-trend-target-devices')
    for (const device of [
      { id: 'firestick2', model: 'AFTMM', os: 'Fire OS 6.7.0.2' },
      { id: 'redmi', model: '2201116TG', os: 'Android 16' },
    ] as const) {
      appendHistoryResult(dir, measuredOn(device), {
        date: '2026-12-30',
        runId: 'daily-01',
      })
    }

    const report = buildHistoryReport(loadHistory(dir))
    expect(
      report.models.map((model) => [
        model.historyKey,
        model.series[0]!.informativeTargets.map((target) => target.id),
      ]),
    ).toEqual([
      [
        'firestick2/AFTMM',
        ['amazon-fire-tv-cold-first-frame', 'amazon-fire-tv-cold-ready'],
      ],
      ['redmi/2201116TG', []],
    ])
  })
})

describe('private static HTML trend page', () => {
  it('renders separate sections and polylines per device model, never joining firestick and firestick2 in one line', () => {
    const dir = tempFolder('device-html-models')

    for (const [model, os, baseMs, candMs] of [
      ['firestick', 'Fire OS 6.7.0.2 (API 25)', 3400, 3420],
      ['firestick2', 'Fire OS 7.6.7.1 (API 28)', 1800, 1820],
    ] as const) {
      appendHistoryResult(
        dir,
        makeResult({
          device: { model, os },
          builds: {
            base: { id: 'finder-1.3.9', version: '1.3.9' },
            candidate: { id: 'finder-1.4.0', version: '1.4.0' },
          },
          pairs: [
            {
              pair: 1,
              order: ['base', 'candidate'],
              base: run([baseMs]),
              candidate: run([baseMs + 10]),
            },
            {
              pair: 2,
              order: ['candidate', 'base'],
              base: run([baseMs + 20]),
              candidate: run([baseMs + 15]),
            },
            {
              pair: 3,
              order: ['base', 'candidate'],
              base: run([baseMs + 10]),
              candidate: run([baseMs + 5]),
            },
          ],
        }),
        { date: '2026-12-28', runId: 'daily-01' },
      )
      appendHistoryResult(
        dir,
        makeResult({
          device: { model, os },
          builds: {
            base: { id: 'finder-1.4.0', version: '1.4.0' },
            candidate: { id: 'finder-1.4.1', version: '1.4.1' },
          },
          pairs: [
            {
              pair: 1,
              order: ['base', 'candidate'],
              base: run([candMs]),
              candidate: run([candMs + 10]),
            },
            {
              pair: 2,
              order: ['candidate', 'base'],
              base: run([candMs + 20]),
              candidate: run([candMs + 15]),
            },
            {
              pair: 3,
              order: ['base', 'candidate'],
              base: run([candMs + 10]),
              candidate: run([candMs + 5]),
            },
          ],
        }),
        { date: '2026-12-29', runId: 'daily-01' },
      )
    }

    const html = renderHistoryReportHtml(buildHistoryReport(loadHistory(dir)), {
      generatedAt: '2026-12-31T00:00:00Z',
    })

    // Self-contained offline page: no external script/stylesheet/http(s) assets.
    expect(html).not.toMatch(/https?:\/\//i)
    expect(html).not.toMatch(/<script\b/i)

    // Separate sections and separate SVGs per model.
    expect(html).toContain('data-history-key="firestick"')
    expect(html).toContain('data-history-key="firestick2"')

    const svgModels = [
      ...html.matchAll(/<svg\b[^>]*data-history-key="([^"]+)"/g),
    ].map((m) => m[1])
    expect(svgModels).toEqual(['firestick', 'firestick2'])

    const polylineModels = [
      ...html.matchAll(/<polyline\b[^>]*data-history-key="([^"]+)"/g),
    ].map((m) => m[1])
    expect(polylineModels).toEqual(['firestick', 'firestick2'])
  })

  it('renders spread, sample count, regressions, missing runs/dates, and splits polylines over missing gaps', () => {
    const dir = tempFolder('device-html-details')

    // v1.4.0 on Dec 28: passed
    appendHistoryResult(
      dir,
      makeResult({
        builds: {
          base: { id: 'finder-1.3.9', version: '1.3.9' },
          candidate: { id: 'finder-1.4.0', version: '1.4.0' },
        },
        pairs: [
          {
            pair: 1,
            order: ['base', 'candidate'],
            base: run([1800]),
            candidate: run([1800, 1900]),
          },
          {
            pair: 2,
            order: ['candidate', 'base'],
            base: run([1820]),
            candidate: run([1850, 1950]),
          },
          {
            pair: 3,
            order: ['base', 'candidate'],
            base: run([1810]),
            candidate: run([1820, 1880]),
          },
        ],
      }),
      { date: '2026-12-28', runId: 'daily-01' },
    )

    // v1.4.1 on Dec 29: not_run only -> median is null, must break polyline and mark missing run.
    appendHistoryResult(
      dir,
      makeResult({
        builds: {
          base: { id: 'finder-1.4.0', version: '1.4.0' },
          candidate: { id: 'finder-1.4.1', version: '1.4.1' },
        },
        status: 'not_run',
        statusReason: 'human_activity_detected',
        pairs: [],
      }),
      { date: '2026-12-29', runId: 'daily-01' },
    )

    // Dec 30 skipped -> missing calendar date.

    // v1.4.2 on Dec 31: regressed at 1510 ms (fast vs Amazon KPIs, yet regressed vs base).
    appendHistoryResult(
      dir,
      makeResult({
        builds: {
          base: { id: 'finder-1.4.1', version: '1.4.1' },
          candidate: { id: 'finder-1.4.2', version: '1.4.2' },
        },
        pairs: [
          {
            pair: 1,
            order: ['base', 'candidate'],
            base: run([1100]),
            candidate: run([1500]),
          },
          {
            pair: 2,
            order: ['candidate', 'base'],
            base: run([1120]),
            candidate: run([1520]),
          },
          {
            pair: 3,
            order: ['base', 'candidate'],
            base: run([1110]),
            candidate: run([1510]),
          },
        ],
      }),
      { date: '2026-12-31', runId: 'daily-01' },
    )

    const html = renderHistoryReportHtml(buildHistoryReport(loadHistory(dir)), {
      generatedAt: '2026-12-31T04:00:00Z',
    })

    // Spread stats, sample count, regressions, missing run, missing calendar date.
    expect(html).toContain('1800')
    expect(html).toContain('1950')
    expect(html).toContain('IQR')
    expect(html).toContain('MAD')
    expect(html).toContain('data-missing-run="true"')
    expect(html).toContain('incompletas: 1')
    expect(html).toContain('2026-12-30')
    expect(html).toContain('data-verdict="regressed"')

    // Because v1.4.1 in the middle has median = null, v1.4.0 and v1.4.2 must NOT be connected by one polyline.
    expect(html).not.toMatch(/<polyline\b[^>]*class="trend-line"/)

    // Informative targets panel and chart lines rendered apart from paired verdicts.
    expect(html).toContain('data-section="informative-targets"')
    expect(html).toContain('Amazon Fire TV KPI')
    expect(html).toContain('Primeiro quadro a frio')
    expect(html).toContain('Pronto para usar a frio')
    expect(html).toContain('data-role="informative-target"')
    expect(html).toContain('data-column="verdicts"')
    expect(html).toContain('data-column="informative-targets"')
  })

  it('generates the HTML file from a history directory, rejects recordings, and parses CLI args', () => {
    const dir = tempFolder('device-html-generate')
    const historyDir = join(dir, 'history')
    const outPath = join(dir, 'report', 'index.html')

    appendHistoryResult(historyDir, makeResult(), {
      date: '2026-12-30',
      runId: 'daily-01',
    })

    const report = generateHistoryReportPage({
      historyDir,
      outPath,
      title: 'Private Fire Stick History',
      generatedAt: '2026-12-31T04:00:00Z',
    })
    expect(report.totalEntries).toBe(1)
    expect(existsSync(outPath)).toBe(true)
    const html = readFileSync(outPath, 'utf8')
    expect(html).toContain('Private Fire Stick History')
    expect(html).toContain('firestick2')

    // Adding a recording into the history directory causes generation to fail cleanly.
    writeFileSync(
      join(historyDir, 'firestick2', '2026-12-30', 'daily-01', 'screen.mp4'),
      Buffer.from([0, 1, 2, 3]),
    )
    expect(() => generateHistoryReportPage({ historyDir, outPath })).toThrow(
      DeviceHistoryError,
    )

    expect(
      parseReportCliArgs([
        '--history',
        'queue/history',
        '--out',
        'queue/report.html',
        '--title',
        'Device Suite Trends',
      ]),
    ).toEqual({
      historyDir: 'queue/history',
      outPath: 'queue/report.html',
      title: 'Device Suite Trends',
    })
  })

  it('handles empty history, escapes HTML in title, counts inconclusive runs as missing, and splits multi-segment polylines around gaps', () => {
    const emptyHtml = renderHistoryReportHtml(buildHistoryReport([]), {
      title: '<script>alert("x")</script>',
      generatedAt: '2026-12-31T04:00:00Z',
    })
    expect(emptyHtml).toContain(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;',
    )
    expect(emptyHtml).not.toContain('<script>')
    expect(emptyHtml).toContain('Nenhum resultado da suíte de aparelhos ainda.')

    const dir = tempFolder('device-html-segments')
    const versions = [
      { v: '1.4.0', date: '2026-12-26', mode: 'pass' },
      { v: '1.4.1', date: '2026-12-27', mode: 'pass' },
      { v: '1.4.2', date: '2026-12-28', mode: 'not_run' },
      { v: '1.4.3', date: '2026-12-29', mode: 'inconclusive' },
      { v: '1.4.4', date: '2026-12-30', mode: 'pass' },
    ] as const

    for (const item of versions) {
      if (item.mode === 'not_run') {
        appendHistoryResult(
          dir,
          makeResult({
            builds: {
              base: { id: 'finder-base', version: '1.3.0' },
              candidate: { id: `finder-${item.v}`, version: item.v },
            },
            status: 'not_run',
            statusReason: 'device_busy',
            pairs: [],
          }),
          { date: item.date, runId: 'daily-01' },
        )
      } else if (item.mode === 'inconclusive') {
        appendHistoryResult(
          dir,
          makeResult({
            builds: {
              base: { id: 'finder-base', version: '1.3.0' },
              candidate: { id: `finder-${item.v}`, version: item.v },
            },
            pairs: [
              {
                pair: 1,
                order: ['base', 'candidate'],
                base: run([1800], null),
                candidate: run([1820], null),
              },
              {
                pair: 2,
                order: ['candidate', 'base'],
                base: run([1810], 42),
                candidate: run([1830], 42),
              },
              {
                pair: 3,
                order: ['base', 'candidate'],
                base: run([1805], 42),
                candidate: run([1815], 42),
              },
            ],
          }),
          { date: item.date, runId: 'daily-01' },
        )
      } else {
        appendHistoryResult(
          dir,
          makeResult({
            builds: {
              base: { id: 'finder-base', version: '1.3.0' },
              candidate: { id: `finder-${item.v}`, version: item.v },
            },
          }),
          { date: item.date, runId: 'daily-01' },
        )
      }
    }

    const report = buildHistoryReport(loadHistory(dir))
    const series = report.models[0]!.series[0]!
    expect(series.notRunCount).toBe(1)
    expect(series.inconclusiveCount).toBe(1)
    expect(series.missingRunCount).toBe(2)

    const html = renderHistoryReportHtml(report, {
      generatedAt: '2026-12-31T04:00:00Z',
    })
    const polylines = [...html.matchAll(/<polyline\b[^>]*class="trend-line"/g)]
    // Two separate segments: (1.4.0..1.4.1) and (1.4.3..1.4.4), split across 1.4.2 (not_run).
    expect(polylines).toHaveLength(2)
    expect(html).toContain('data-verdict="inconclusive"')
    expect(html).toContain('missing_temperature')
  })
})
