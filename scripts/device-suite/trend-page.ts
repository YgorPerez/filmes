// Series aggregation and self-contained private HTML trend page for the fixed
// device suite (#5891, #5899).
//
// How to generate and open the private trend page from the private queue repo:
//   1. Append each run's `#5893` results (never recordings):
//      node scripts/device-suite/history.ts \
//        --history <queue-repo>/history \
//        --append report.json --date 2026-12-31 --run-id daily-01
//   2. Generate the offline, self-contained HTML page:
//      node scripts/device-suite/trend-page.ts \
//        --history <queue-repo>/history \
//        --out <queue-repo>/history-report.html
//   3. Open `<queue-repo>/history-report.html` locally in a browser. No public
//      server or external network requests are used.

import { failureKind } from './failure-kind.ts'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { loadHistory, type HistoryEntry } from './history.ts'
import {
  DEVICE_IDS,
  type DeviceFlow,
  type DeviceId,
  type DeviceMetric,
  type MetricUnit,
  type Verdict,
} from './schema.ts'
import { median } from './verdict.ts'

export type MetricSpread = {
  readonly median: number | null
  readonly min: number | null
  readonly max: number | null
  readonly range: number | null
  readonly q1: number | null
  readonly q3: number | null
  readonly iqr: number | null
  readonly mad: number | null
}

export type InformativeTarget = {
  readonly id: string
  readonly source: string
  readonly label: string
  readonly metric: DeviceMetric
  readonly flow?: DeviceFlow
  /** Devices the target was written for; absent means every device. */
  readonly devices?: readonly DeviceId[]
  readonly threshold: number
  readonly unit: MetricUnit
  readonly comparator: 'lt' | 'lte'
  readonly note: string
  readonly affectsVerdict: false
}

export type InformativeTargetEvaluation = {
  readonly targetId: string
  readonly source: string
  readonly label: string
  readonly threshold: number
  readonly unit: MetricUnit
  readonly comparator: 'lt' | 'lte'
  readonly note: string
  readonly observedValue: number | null
  readonly status: 'within_target' | 'above_target' | 'no_data'
  readonly affectsVerdict: false
}

export type VerdictCounts = {
  readonly passed: number
  readonly regressed: number
  readonly inconclusive: number
  readonly not_run: number
}

export type VersionRunSummary = {
  readonly date: string
  readonly runId: string
  readonly relativePath: string
  readonly baseVersion: string
  readonly candidateVersion: string
  readonly commit?: string
  readonly verdict: Verdict
  readonly reason: string
  readonly sampleCount: number
  readonly median: number | null
  readonly noise: number | null
  readonly exceedingPairs: number
  readonly missingCount: number
}

export type VersionMetricPoint = {
  readonly historyKey: string
  readonly version: string
  readonly buildIds: readonly string[]
  readonly commits: readonly string[]
  readonly dates: readonly string[]
  readonly firstDate: string
  readonly lastDate: string
  readonly runCount: number
  readonly measuredRunCount: number
  readonly sampleCount: number
  readonly spread: MetricSpread
  readonly verdicts: VerdictCounts
  readonly regressionCount: number
  readonly missingRunCount: number
  readonly openReasons: readonly string[]
  readonly runs: readonly VersionRunSummary[]
  readonly informativeTargets: readonly InformativeTargetEvaluation[]
}

export type MetricSeries = {
  /** Lab device and hardware model (`deviceHistoryKey`) that owns every point in this series; never mixed. */
  readonly historyKey: string
  readonly flow: DeviceFlow
  readonly metric: DeviceMetric
  readonly unit: MetricUnit
  readonly points: readonly VersionMetricPoint[]
  readonly totalRuns: number
  readonly totalSamples: number
  readonly regressionCount: number
  readonly notRunCount: number
  readonly inconclusiveCount: number
  readonly missingRunCount: number
  readonly missingDates: readonly string[]
  readonly informativeTargets: readonly InformativeTarget[]
}

export type DeviceModelReport = {
  readonly historyKey: string
  readonly osVersions: readonly string[]
  readonly totalRuns: number
  readonly regressionCount: number
  readonly missingRunCount: number
  readonly missingDates: readonly string[]
  readonly series: readonly MetricSeries[]
}

export type DeviceHistoryReport = {
  readonly totalEntries: number
  readonly models: readonly DeviceModelReport[]
  readonly informativeTargets: readonly InformativeTarget[]
}

export type BuildHistoryReportOptions = {
  readonly informativeTargets?: readonly InformativeTarget[]
  readonly expectedDates?: readonly string[]
}

const FIRE_TV_DEVICES: readonly DeviceId[] = ['firestick2', 'firestick']

/** Informative reference targets from #5891 (Amazon Fire TV KPIs).
 * These are always labelled apart from paired regression verdicts and never
 * change a run's verdict. */
export const DEFAULT_INFORMATIVE_TARGETS: readonly InformativeTarget[] = [
  {
    id: 'amazon-fire-tv-cold-first-frame',
    source: 'Amazon Fire TV KPI',
    label: 'Primeiro quadro a frio (< 2.000 ms)',
    metric: 'app_start_usable',
    flow: 'app_start',
    devices: FIRE_TV_DEVICES,
    threshold: 2_000,
    unit: 'ms',
    comparator: 'lt',
    note: 'Pede 50 repetições. Só informa: nunca muda o veredicto pareado.',
    affectsVerdict: false,
  },
  {
    id: 'amazon-fire-tv-cold-ready',
    source: 'Amazon Fire TV KPI',
    label: 'Pronto para usar a frio (< 10.000 ms)',
    metric: 'app_start_usable',
    flow: 'app_start',
    devices: FIRE_TV_DEVICES,
    threshold: 10_000,
    unit: 'ms',
    comparator: 'lt',
    note: 'Pede 10 repetições. Só informa: nunca muda o veredicto pareado.',
    affectsVerdict: false,
  },
]

function roundStat(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000
}

function linearQuantile(sorted: readonly number[], p: number): number {
  if (sorted.length === 1) return sorted[0]!
  const position = p * (sorted.length - 1)
  const lower = Math.floor(position)
  const upper = Math.ceil(position)
  if (lower === upper) return sorted[lower]!
  const weight = position - lower
  return sorted[lower]! + weight * (sorted[upper]! - sorted[lower]!)
}

/** Compute robust and range spread statistics from numeric samples.
 * Empty input returns `null` for every statistic (missing is never `0`). */
export function computeSpread(samples: readonly number[]): MetricSpread {
  if (samples.length === 0) {
    return {
      median: null,
      min: null,
      max: null,
      range: null,
      q1: null,
      q3: null,
      iqr: null,
      mad: null,
    }
  }
  const sorted = [...samples].sort((a, b) => a - b)
  const min = sorted[0]!
  const max = sorted[sorted.length - 1]!
  const med = median(sorted)
  const q1 = linearQuantile(sorted, 0.25)
  const q3 = linearQuantile(sorted, 0.75)
  const deviations = sorted.map((value) => Math.abs(value - med))
  const mad = median(deviations)

  return {
    median: roundStat(med),
    min: roundStat(min),
    max: roundStat(max),
    range: roundStat(max - min),
    q1: roundStat(q1),
    q3: roundStat(q3),
    iqr: roundStat(q3 - q1),
    mad: roundStat(mad),
  }
}

function parseUtcDateMs(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number)
  return Date.UTC(y!, m! - 1, d!)
}

function formatUtcDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

function computeMissingDates(
  observedDates: readonly string[],
  expectedDates?: readonly string[],
): string[] {
  const observedSet = new Set(observedDates)
  if (expectedDates && expectedDates.length > 0) {
    return [...new Set(expectedDates)]
      .filter((date) => !observedSet.has(date))
      .sort()
  }
  if (observedSet.size < 2) return []
  const sorted = [...observedSet].sort()
  const startMs = parseUtcDateMs(sorted[0]!)
  const endMs = parseUtcDateMs(sorted[sorted.length - 1]!)
  const dayMs = 86_400_000
  const missing: string[] = []
  for (let current = startMs + dayMs; current < endMs; current += dayMs) {
    const iso = formatUtcDate(current)
    if (!observedSet.has(iso)) missing.push(iso)
  }
  return missing
}

function extractCandidateSamples(entry: HistoryEntry): number[] {
  const values: number[] = []
  for (const pair of entry.result.pairs) {
    if (!pair.candidate) continue
    for (const sample of pair.candidate.samples) {
      if (sample !== null) values.push(sample)
    }
  }
  return values
}

function evaluateInformativeTarget(
  target: InformativeTarget,
  observedValue: number | null,
): InformativeTargetEvaluation {
  let status: InformativeTargetEvaluation['status']
  if (observedValue === null) {
    status = 'no_data'
  } else if (target.comparator === 'lt') {
    status = observedValue < target.threshold ? 'within_target' : 'above_target'
  } else {
    status =
      observedValue <= target.threshold ? 'within_target' : 'above_target'
  }
  return {
    targetId: target.id,
    source: target.source,
    label: target.label,
    threshold: target.threshold,
    unit: target.unit,
    comparator: target.comparator,
    note: target.note,
    observedValue,
    status,
    affectsVerdict: false,
  }
}

/** A run is missing when it left planned data out. A complete run that stays
 * `inconclusive` only because the device has no noise calibration was measured. */
function isMissingRun(entry: HistoryEntry): boolean {
  return entry.result.verdict === 'not_run' || entry.result.missing.length > 0
}

function targetAppliesTo(target: InformativeTarget, historyKey: string) {
  if (target.devices === undefined) return true
  const deviceId = DEVICE_IDS.find(
    (id) => historyKey === id || historyKey.startsWith(`${id}/`),
  )
  return deviceId !== undefined && target.devices.includes(deviceId)
}

function buildVersionPoint(
  historyKey: string,
  version: string,
  entries: readonly HistoryEntry[],
  targets: readonly InformativeTarget[],
): VersionMetricPoint {
  const sortedEntries = [...entries].sort(
    (a, b) => a.date.localeCompare(b.date) || a.runId.localeCompare(b.runId),
  )

  const allSamples: number[] = []
  const buildIds = new Set<string>()
  const commits = new Set<string>()
  const dates = new Set<string>()
  const openReasons = new Set<string>()
  const runs: VersionRunSummary[] = []

  let passed = 0
  let regressed = 0
  let inconclusive = 0
  let notRun = 0
  let measuredRunCount = 0
  let missingRunCount = 0

  for (const entry of sortedEntries) {
    if (entry.historyKey !== historyKey) {
      throw new Error(
        `Refusing to mix device models "${historyKey}" and "${entry.historyKey}" in one point`,
      )
    }
    const samples = extractCandidateSamples(entry)
    if (samples.length > 0) measuredRunCount++
    if (isMissingRun(entry)) missingRunCount++
    allSamples.push(...samples)

    const candidate = entry.result.builds.candidate
    const base = entry.result.builds.base
    buildIds.add(candidate.id)
    if (candidate.commit) commits.add(candidate.commit)
    dates.add(entry.date)

    if (entry.result.verdict === 'passed') passed++
    else if (entry.result.verdict === 'regressed') regressed++
    else if (entry.result.verdict === 'inconclusive') {
      inconclusive++
      openReasons.add(entry.result.reason)
    } else {
      notRun++
      openReasons.add(entry.result.reason)
    }

    runs.push({
      date: entry.date,
      runId: entry.runId,
      relativePath: entry.relativePath,
      baseVersion: base.version ?? base.id,
      candidateVersion: candidate.version ?? candidate.id,
      ...(candidate.commit ? { commit: candidate.commit } : {}),
      verdict: entry.result.verdict,
      reason: entry.result.reason,
      sampleCount: samples.length,
      median: samples.length > 0 ? roundStat(median(samples)) : null,
      noise: entry.result.noise,
      exceedingPairs: entry.result.exceedingPairs,
      missingCount: entry.result.missing.length,
    })
  }

  const sortedDates = [...dates].sort()
  const spread = computeSpread(allSamples)

  return {
    historyKey,
    version,
    buildIds: [...buildIds].sort(),
    commits: [...commits].sort(),
    dates: sortedDates,
    firstDate: sortedDates[0]!,
    lastDate: sortedDates[sortedDates.length - 1]!,
    runCount: sortedEntries.length,
    measuredRunCount,
    sampleCount: allSamples.length,
    spread,
    verdicts: {
      passed,
      regressed,
      inconclusive,
      not_run: notRun,
    },
    regressionCount: regressed,
    missingRunCount,
    openReasons: [...openReasons].sort(),
    runs,
    informativeTargets: targets.map((target) =>
      evaluateInformativeTarget(target, spread.median),
    ),
  }
}

function buildMetricSeries(
  historyKey: string,
  flow: DeviceFlow,
  metric: DeviceMetric,
  entries: readonly HistoryEntry[],
  allTargets: readonly InformativeTarget[],
  expectedDates?: readonly string[],
): MetricSeries {
  const matchingTargets = allTargets.filter(
    (target) =>
      targetAppliesTo(target, historyKey) &&
      target.metric === metric &&
      (target.flow === undefined || target.flow === flow),
  )

  const byVersion = new Map<string, HistoryEntry[]>()
  for (const entry of entries) {
    if (entry.historyKey !== historyKey) {
      throw new Error(
        `Refusing to mix device models "${historyKey}" and "${entry.historyKey}" in one series`,
      )
    }
    const version =
      entry.result.builds.candidate.version ?? entry.result.builds.candidate.id
    const bucket = byVersion.get(version)
    if (bucket) bucket.push(entry)
    else byVersion.set(version, [entry])
  }

  const points = [...byVersion.entries()]
    .map(([version, versionEntries]) =>
      buildVersionPoint(historyKey, version, versionEntries, matchingTargets),
    )
    .sort((a, b) => {
      const aFirst = a.runs[0]!
      const bFirst = b.runs[0]!
      return (
        aFirst.date.localeCompare(bFirst.date) ||
        aFirst.runId.localeCompare(bFirst.runId) ||
        a.version.localeCompare(b.version)
      )
    })

  const observedDates = entries.map((entry) => entry.date)
  const missingDates = computeMissingDates(observedDates, expectedDates)

  let totalSamples = 0
  let regressionCount = 0
  let notRunCount = 0
  let inconclusiveCount = 0
  let missingRunCount = 0
  for (const point of points) {
    totalSamples += point.sampleCount
    regressionCount += point.regressionCount
    notRunCount += point.verdicts.not_run
    inconclusiveCount += point.verdicts.inconclusive
    missingRunCount += point.missingRunCount
  }

  return {
    historyKey,
    flow,
    metric,
    unit: entries[0]!.result.unit,
    points,
    totalRuns: entries.length,
    totalSamples,
    regressionCount,
    notRunCount,
    inconclusiveCount,
    missingRunCount,
    missingDates,
    informativeTargets: matchingTargets,
  }
}

/** Aggregate loaded history entries strictly per history key and metric.
 * Results from different device models are never joined into one series. */
export function buildHistoryReport(
  entries: readonly HistoryEntry[],
  options: BuildHistoryReportOptions = {},
): DeviceHistoryReport {
  const targets = options.informativeTargets ?? DEFAULT_INFORMATIVE_TARGETS
  const byModel = new Map<string, HistoryEntry[]>()

  for (const entry of entries) {
    const model = entry.historyKey
    const bucket = byModel.get(model)
    if (bucket) bucket.push(entry)
    else byModel.set(model, [entry])
  }

  const models: DeviceModelReport[] = [...byModel.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([historyKey, modelEntries]) => {
      const osVersions = [
        ...new Set(modelEntries.map((entry) => entry.result.device.os)),
      ].sort()
      const byMetric = new Map<
        string,
        { flow: DeviceFlow; metric: DeviceMetric; items: HistoryEntry[] }
      >()
      for (const entry of modelEntries) {
        const key = `${entry.result.flow}::${entry.result.metric}`
        const group = byMetric.get(key)
        if (group) group.items.push(entry)
        else
          byMetric.set(key, {
            flow: entry.result.flow,
            metric: entry.result.metric,
            items: [entry],
          })
      }

      const series = [...byMetric.values()]
        .sort(
          (a, b) =>
            a.flow.localeCompare(b.flow) || a.metric.localeCompare(b.metric),
        )
        .map(({ flow, metric, items }) =>
          buildMetricSeries(
            historyKey,
            flow,
            metric,
            items,
            targets,
            options.expectedDates,
          ),
        )

      const modelDates = modelEntries.map((entry) => entry.date)
      return {
        historyKey,
        osVersions,
        totalRuns: modelEntries.length,
        regressionCount: modelEntries.filter(
          (entry) => entry.result.verdict === 'regressed',
        ).length,
        missingRunCount: modelEntries.filter(isMissingRun).length,
        missingDates: computeMissingDates(modelDates, options.expectedDates),
        series,
      }
    })

  return {
    totalEntries: entries.length,
    models,
    informativeTargets: targets,
  }
}

export type RenderReportHtmlOptions = {
  readonly title?: string
  readonly generatedAt?: string
}

export type GenerateReportPageOptions = {
  readonly historyDir: string
  readonly outPath: string
  readonly title?: string
  readonly generatedAt?: string
  readonly expectedDates?: readonly string[]
  readonly informativeTargets?: readonly InformativeTarget[]
}

export type ReportCliArgs = {
  readonly historyDir: string
  readonly outPath: string
  readonly title?: string
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function formatNumber(value: number | null, unit?: MetricUnit): string {
  if (value === null) return '—'
  const formatted = Number.isInteger(value)
    ? String(value)
    : Number(value.toFixed(2)).toString()
  return unit ? `${formatted} ${unit}` : formatted
}

function renderSeriesSvg(series: MetricSeries): string {
  const width = 680
  const height = 240
  const padLeft = 64
  const padRight = 24
  const padTop = 20
  const padBottom = 46
  const plotW = width - padLeft - padRight
  const plotH = height - padTop - padBottom

  const observedValues: number[] = []
  for (const point of series.points) {
    if (point.spread.min !== null) observedValues.push(point.spread.min)
    if (point.spread.max !== null) observedValues.push(point.spread.max)
    if (point.spread.median !== null) observedValues.push(point.spread.median)
  }

  const targetValues = series.informativeTargets.map((t) => t.threshold)
  const scaleCandidates =
    observedValues.length > 0 ? observedValues : targetValues
  let yMin = scaleCandidates.length > 0 ? Math.min(...scaleCandidates) : 0
  let yMax = scaleCandidates.length > 0 ? Math.max(...scaleCandidates) : 100

  // Include informative target thresholds when they are within a reasonable
  // range of observed values so reference lines appear clearly on the chart.
  for (const threshold of targetValues) {
    if (observedValues.length === 0 || threshold <= Math.max(yMax * 1.6, 1)) {
      yMax = Math.max(yMax, threshold)
    }
    if (threshold < yMin) yMin = Math.min(yMin, threshold)
  }

  if (yMin === yMax) {
    const pad = yMax === 0 ? 10 : Math.abs(yMax) * 0.2
    yMin = Math.max(0, yMin - pad)
    yMax += pad
  } else {
    const span = yMax - yMin
    yMin = Math.max(0, yMin - span * 0.1)
    yMax += span * 0.1
  }

  const xFor = (index: number): number => {
    if (series.points.length <= 1) return padLeft + plotW / 2
    return padLeft + (index / (series.points.length - 1)) * plotW
  }
  const yFor = (value: number): number => {
    const ratio = (value - yMin) / (yMax - yMin)
    return padTop + plotH - ratio * plotH
  }

  const gridLines: string[] = []
  for (let step = 0; step <= 4; step++) {
    const value = yMin + ((yMax - yMin) * step) / 4
    const y = yFor(value)
    gridLines.push(
      `<line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${width - padRight}" y2="${y.toFixed(1)}" class="grid-line" />` +
        `<text x="${padLeft - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" class="axis-label">${escapeHtml(formatNumber(Math.round(value * 100) / 100))}</text>`,
    )
  }

  // Informative target reference lines (dashed, labelled apart from verdicts).
  const targetLines: string[] = []
  for (const target of series.informativeTargets) {
    if (target.threshold < yMin || target.threshold > yMax) continue
    const y = yFor(target.threshold)
    targetLines.push(
      `<g data-role="informative-target" data-target-id="${escapeHtml(target.id)}">` +
        `<line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${width - padRight}" y2="${y.toFixed(1)}" class="target-line" />` +
        `<text x="${width - padRight}" y="${(y - 5).toFixed(1)}" text-anchor="end" class="target-label">Só informa: ${escapeHtml(target.label)}</text>` +
        `</g>`,
    )
  }

  // Split polyline segments whenever a version point has no numeric median
  // (missing runs are never joined or plotted as 0).
  const segments: string[][] = []
  let current: string[] = []
  series.points.forEach((point, index) => {
    if (point.spread.median === null) {
      if (current.length >= 2) segments.push(current)
      current = []
      return
    }
    current.push(
      `${xFor(index).toFixed(1)},${yFor(point.spread.median).toFixed(1)}`,
    )
  })
  if (current.length >= 2) segments.push(current)

  const polylines = segments.map(
    (coords) =>
      `<polyline class="trend-line" data-history-key="${escapeHtml(series.historyKey)}" data-flow="${escapeHtml(series.flow)}" data-metric="${escapeHtml(series.metric)}" points="${coords.join(' ')}" />`,
  )

  const whiskers: string[] = []
  const markers: string[] = []
  const xLabels: string[] = []

  series.points.forEach((point, index) => {
    const x = xFor(index)
    xLabels.push(
      `<text x="${x.toFixed(1)}" y="${height - 16}" text-anchor="middle" class="axis-label">${escapeHtml(point.version)}</text>`,
    )

    if (
      point.spread.min !== null &&
      point.spread.max !== null &&
      point.spread.median !== null
    ) {
      const yMinPx = yFor(point.spread.min)
      const yMaxPx = yFor(point.spread.max)
      whiskers.push(
        `<line class="spread-whisker" x1="${x.toFixed(1)}" y1="${yMinPx.toFixed(1)}" x2="${x.toFixed(1)}" y2="${yMaxPx.toFixed(1)}" />` +
          `<line class="spread-cap" x1="${(x - 5).toFixed(1)}" y1="${yMinPx.toFixed(1)}" x2="${(x + 5).toFixed(1)}" y2="${yMinPx.toFixed(1)}" />` +
          `<line class="spread-cap" x1="${(x - 5).toFixed(1)}" y1="${yMaxPx.toFixed(1)}" x2="${(x + 5).toFixed(1)}" y2="${yMaxPx.toFixed(1)}" />`,
      )
      const yMed = yFor(point.spread.median)
      const pointVerdict =
        point.regressionCount > 0
          ? 'regressed'
          : point.verdicts.passed > 0
            ? 'passed'
            : 'inconclusive'
      markers.push(
        `<circle class="point-marker point-${pointVerdict}" data-history-key="${escapeHtml(series.historyKey)}" data-version="${escapeHtml(point.version)}" data-verdict="${pointVerdict}" cx="${x.toFixed(1)}" cy="${yMed.toFixed(1)}" r="5" />`,
      )
    } else {
      const yGap = padTop + plotH / 2
      markers.push(
        `<circle class="point-marker point-missing" data-history-key="${escapeHtml(series.historyKey)}" data-version="${escapeHtml(point.version)}" data-missing-run="true" cx="${x.toFixed(1)}" cy="${yGap.toFixed(1)}" r="5" />`,
      )
    }
  })

  return (
    `<svg class="trend-chart" role="img" aria-label="${escapeHtml(`${series.historyKey} ${series.flow} ${series.metric} (${series.unit})`)}" ` +
    `data-history-key="${escapeHtml(series.historyKey)}" data-flow="${escapeHtml(series.flow)}" data-metric="${escapeHtml(series.metric)}" viewBox="0 0 ${width} ${height}">` +
    gridLines.join('') +
    targetLines.join('') +
    whiskers.join('') +
    polylines.join('') +
    markers.join('') +
    xLabels.join('') +
    `</svg>`
  )
}

function renderVerdictBadges(point: VersionMetricPoint): string {
  const badges: string[] = []
  if (point.verdicts.passed > 0) {
    badges.push(
      `<span class="badge badge-passed" data-verdict="passed">passou: ${point.verdicts.passed}</span>`,
    )
  }
  if (point.verdicts.regressed > 0) {
    badges.push(
      `<span class="badge badge-regressed" data-verdict="regressed">piorou: ${point.verdicts.regressed}</span>`,
    )
  }
  if (point.verdicts.inconclusive > 0) {
    badges.push(
      `<span class="badge badge-missing" data-verdict="inconclusive">inconclusivo: ${point.verdicts.inconclusive}</span>`,
    )
  }
  if (point.verdicts.not_run > 0) {
    badges.push(
      `<span class="badge badge-missing" data-verdict="not_run" data-missing-run="true">não rodou: ${point.verdicts.not_run}</span>`,
    )
  }
  const reasons =
    point.openReasons.length > 0
      ? `<div class="muted">Motivos: ${escapeHtml(point.openReasons.join(', '))}</div>`
      : ''
  return `${badges.join(' ')}${reasons}`
}

function renderInformativeTargetCell(point: VersionMetricPoint): string {
  if (point.informativeTargets.length === 0) {
    return '<span class="muted">Nenhuma</span>'
  }
  return point.informativeTargets
    .map((item) => {
      const label =
        item.status === 'within_target'
          ? 'dentro da meta'
          : item.status === 'above_target'
            ? 'acima da meta'
            : 'sem dados'
      return (
        `<div class="target-eval target-${item.status}" data-role="informative-target" data-target-id="${escapeHtml(item.targetId)}">` +
        `<strong>${escapeHtml(item.source)}</strong>: ${escapeHtml(item.label)} — ` +
        `<span>${label}</span> <span class="muted">(só informa)</span>` +
        `</div>`
      )
    })
    .join('')
}

const playbackLabels: Partial<Record<DeviceMetric, string>> = {
  play_to_picture: 'Estimativa histórica de prontidão ou do codec',
  watch_to_frame: 'Assistir até o primeiro quadro renderizado',
  watch_to_ready: 'Assistir até o player ficar pronto',
  watch_to_motion: 'Assistir até a imagem se mover',
}

function renderSeriesCard(series: MetricSeries): string {
  const missingDatesHtml =
    series.missingDates.length > 0
      ? `<div class="missing-dates" data-missing-dates="true">Dias sem rodada: ${escapeHtml(series.missingDates.join(', '))}</div>`
      : ''

  const rows = series.points
    .map((point) => {
      const spreadText =
        point.spread.median === null
          ? '<span class="muted" data-missing-run="true">Sem amostras</span>'
          : `<div><strong>${escapeHtml(formatNumber(point.spread.median, series.unit))}</strong></div>` +
            `<div class="muted">mín–máx: ${escapeHtml(formatNumber(point.spread.min))}–${escapeHtml(formatNumber(point.spread.max))} | IQR: ${escapeHtml(formatNumber(point.spread.iqr))} | MAD: ${escapeHtml(formatNumber(point.spread.mad))}</div>`
      const incompleteText =
        point.missingRunCount > 0
          ? `<div class="muted" data-missing-run="true">incompletas: ${point.missingRunCount}</div>`
          : ''
      const dateSpan =
        point.firstDate === point.lastDate
          ? point.firstDate
          : `${point.firstDate} .. ${point.lastDate}`
      return (
        `<tr data-history-key="${escapeHtml(series.historyKey)}" data-version="${escapeHtml(point.version)}">` +
        `<td><strong>${escapeHtml(point.version)}</strong><div class="muted">${escapeHtml(dateSpan)}</div></td>` +
        `<td>${point.sampleCount} amostras<div class="muted">${point.measuredRunCount}/${point.runCount} rodadas medidas</div>${incompleteText}</td>` +
        `<td>${spreadText}</td>` +
        `<td data-column="verdicts">${renderVerdictBadges(point)}</td>` +
        `<td data-column="informative-targets">${renderInformativeTargetCell(point)}</td>` +
        `</tr>`
      )
    })
    .join('')

  return (
    `<article class="series-card" data-history-key="${escapeHtml(series.historyKey)}" data-flow="${escapeHtml(series.flow)}" data-metric="${escapeHtml(series.metric)}">` +
    `<header class="series-header">` +
    `<div><h3>${escapeHtml(series.flow)} / ${escapeHtml(playbackLabels[series.metric] ?? series.metric)} <span class="unit">(${escapeHtml(series.unit)})</span></h3>` +
    `<p class="muted">Aparelho: ${escapeHtml(series.historyKey)} · ${series.totalSamples} amostras · ${series.regressionCount} pioras · ${series.missingRunCount} rodadas incompletas</p></div>` +
    `</header>` +
    renderSeriesSvg(series) +
    missingDatesHtml +
    `<table><thead><tr>` +
    `<th>Versão</th>` +
    `<th>Amostras</th>` +
    `<th>Mediana e dispersão</th>` +
    `<th data-column="verdicts">Veredicto pareado</th>` +
    `<th data-column="informative-targets">Metas informativas (fora do veredicto)</th>` +
    `</tr></thead><tbody>${rows}</tbody></table>` +
    `</article>`
  )
}

function renderDeviceModelSection(model: DeviceModelReport): string {
  const missingDatesNote =
    model.missingDates.length > 0
      ? ` · Dias sem rodada: ${escapeHtml(model.missingDates.join(', '))}`
      : ''
  return (
    `<section class="device-model-section" data-history-key="${escapeHtml(model.historyKey)}">` +
    `<header class="model-header">` +
    `<h2>Aparelho: ${escapeHtml(model.historyKey)}</h2>` +
    `<p class="muted">Sistema: ${escapeHtml(model.osVersions.join(', ') || 'desconhecido')} · Resultados: ${model.totalRuns} · Pioras: ${model.regressionCount} · Rodadas incompletas: ${model.missingRunCount}${missingDatesNote}</p>` +
    `</header>` +
    `<div class="series-grid">${model.series.map(renderSeriesCard).join('')}</div>` +
    `</section>`
  )
}

/** Render a self-contained, offline HTML trend report from aggregated history.
 * Never loads external assets and never joins different device models in one
 * series or SVG polyline. */
export function renderHistoryReportHtml(
  report: DeviceHistoryReport,
  options: RenderReportHtmlOptions = {},
): string {
  const title = options.title ?? 'Histórico da suíte de aparelhos'
  const generatedAt = options.generatedAt ?? new Date().toISOString()

  const targetsList = report.informativeTargets
    .map(
      (target) =>
        `<li data-role="informative-target" data-target-id="${escapeHtml(target.id)}">` +
        `<strong>${escapeHtml(target.source)}</strong> — ${escapeHtml(target.label)} ` +
        `<code>(${escapeHtml(target.flow ?? '*')}/${escapeHtml(target.metric)})</code>: ` +
        `${escapeHtml(target.note)}` +
        `</li>`,
    )
    .join('')

  const bodyContent =
    report.models.length === 0
      ? '<section class="empty-state"><p>Nenhum resultado da suíte de aparelhos ainda.</p></section>'
      : report.models.map(renderDeviceModelSection).join('')

  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>
    :root {
      --bg: #0f1115;
      --surface: #171a21;
      --border: #2a303c;
      --text: #e6e9ef;
      --muted: #98a2b3;
      --accent: #60a5fa;
      --passed: #34d399;
      --regressed: #f87171;
      --missing: #fbbf24;
      --target: #a78bfa;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px;
      background: var(--bg);
      color: var(--text);
      font: 14px/1.5 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    header.page-header {
      margin-bottom: 20px;
      padding-bottom: 16px;
      border-bottom: 1px solid var(--border);
    }
    h1, h2, h3 { margin: 0 0 6px; }
    .muted { color: var(--muted); font-size: 12px; }
    .informative-targets-panel {
      background: var(--surface);
      border: 1px dashed var(--target);
      border-radius: 8px;
      padding: 14px 16px;
      margin-bottom: 24px;
    }
    .informative-targets-panel ul { margin: 8px 0 0; padding-left: 20px; }
    .device-model-section {
      margin-bottom: 32px;
      padding: 16px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 10px;
    }
    .series-grid {
      display: grid;
      gap: 20px;
      margin-top: 16px;
    }
    .series-card {
      padding: 14px;
      border: 1px solid var(--border);
      border-radius: 8px;
      background: var(--bg);
    }
    .trend-chart {
      width: 100%;
      max-width: 720px;
      height: auto;
      display: block;
      margin: 10px 0 12px;
    }
    .grid-line { stroke: var(--border); stroke-width: 1; }
    .axis-label { fill: var(--muted); font-size: 11px; }
    .target-line { stroke: var(--target); stroke-width: 1.5; stroke-dasharray: 6 4; }
    .target-label { fill: var(--target); font-size: 11px; }
    .trend-line { fill: none; stroke: var(--accent); stroke-width: 2.5; }
    .spread-whisker, .spread-cap { stroke: var(--muted); stroke-width: 1.5; }
    .point-passed { fill: var(--passed); stroke: var(--bg); stroke-width: 1.5; }
    .point-regressed { fill: var(--regressed); stroke: var(--bg); stroke-width: 1.5; }
    .point-inconclusive { fill: var(--missing); stroke: var(--bg); stroke-width: 1.5; }
    .point-missing { fill: none; stroke: var(--missing); stroke-width: 2; stroke-dasharray: 3 2; }
    .missing-dates {
      margin: 6px 0 12px;
      padding: 6px 10px;
      border-left: 3px solid var(--missing);
      background: #231e14;
      font-size: 12px;
    }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td {
      text-align: left;
      padding: 8px 10px;
      border-top: 1px solid var(--border);
      vertical-align: top;
    }
    th { color: var(--muted); font-weight: 600; font-size: 12px; }
    .badge {
      display: inline-block;
      padding: 2px 7px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
      margin-right: 4px;
    }
    .badge-passed { background: #123326; color: var(--passed); }
    .badge-regressed { background: #3b181b; color: var(--regressed); }
    .badge-missing { background: #332712; color: var(--missing); }
    .target-eval { font-size: 12px; margin-bottom: 4px; }
    .target-above_target span { color: var(--missing); }
    .target-within_target span { color: var(--passed); }
  </style>
</head>
<body>
  <header class="page-header">
    <h1>${escapeHtml(title)}</h1>
    <p class="muted">Página privada do repositório da fila · Abre sem rede e sem gravações · Uma linha por modelo de aparelho · Resultados: ${report.totalEntries} · Gerada em: ${escapeHtml(generatedAt)}</p>
  </header>
  <aside class="informative-targets-panel" data-section="informative-targets">
    <strong>Metas informativas, à parte do veredicto</strong>
    <p class="muted">O veredicto pareado compara as duas versões no mesmo aparelho, em ordem alternada, contra o ruído medido. As metas abaixo nunca o mudam.</p>
    <ul>${targetsList}</ul>
  </aside>
  <main>${bodyContent}</main>
</body>
</html>
`
}

/** Load validated history from `historyDir`, build per-model series, and write
 * the self-contained private HTML report to `outPath`. */
export function generateHistoryReportPage(
  options: GenerateReportPageOptions,
): DeviceHistoryReport {
  const entries = loadHistory(options.historyDir)
  const report = buildHistoryReport(entries, {
    ...(options.expectedDates ? { expectedDates: options.expectedDates } : {}),
    ...(options.informativeTargets
      ? { informativeTargets: options.informativeTargets }
      : {}),
  })
  const html = renderHistoryReportHtml(report, {
    ...(options.title ? { title: options.title } : {}),
    ...(options.generatedAt ? { generatedAt: options.generatedAt } : {}),
  })
  mkdirSync(dirname(options.outPath), { recursive: true })
  writeFileSync(options.outPath, html, 'utf8')
  return report
}

/** Parse CLI arguments for `scripts/device-suite/trend-page.ts`. */
export function parseReportCliArgs(argv: readonly string[]): ReportCliArgs {
  const values = new Map<string, string>()
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (!arg.startsWith('--')) continue
    const eq = arg.indexOf('=')
    if (eq > 0) {
      values.set(arg.slice(2, eq), arg.slice(eq + 1))
      continue
    }
    const key = arg.slice(2)
    const next = argv[i + 1]
    if (next === undefined || next.startsWith('--')) {
      throw new Error(`Missing value for --${key}`)
    }
    values.set(key, next)
    i++
  }

  const historyDir = values.get('history') ?? ''
  const outPath = values.get('out') ?? ''
  const missing = [!historyDir && '--history', !outPath && '--out'].filter(
    Boolean,
  )
  if (missing.length > 0) {
    throw new Error(`Missing required option(s): ${missing.join(', ')}`)
  }
  const title = values.get('title')
  return {
    historyDir,
    outPath,
    ...(title ? { title } : {}),
  }
}

if (import.meta.main) {
  try {
    const args = parseReportCliArgs(process.argv.slice(2))
    const report = generateHistoryReportPage({
      historyDir: resolve(args.historyDir),
      outPath: resolve(args.outPath),
      ...(args.title ? { title: args.title } : {}),
    })
    console.log(
      JSON.stringify(
        {
          outPath: resolve(args.outPath),
          models: report.models.map((m) => m.historyKey),
          totalEntries: report.totalEntries,
        },
        null,
        2,
      ),
    )
  } catch (error) {
    const message = failureKind(error)
    console.error(`device-suite trend-page: ${message}`)
    process.exitCode = 2
  }
}
