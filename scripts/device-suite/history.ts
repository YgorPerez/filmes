// History storage for fixed device suite `#5893` results (#5891, #5899).
// Stores each result in its exact `#5893` JSON format inside the private queue
// repository, organized by `<modelSlug>/<YYYY-MM-DD>/<runId>/<flow>__<metric>.json`,
// strictly rejecting recordings, binary attachments, schema errors, and privacy
// violations on both write and read.
//
// CLI usage (to record a run into the private queue repo):
//   node scripts/device-suite/history.ts \
//     --history <queue-repo>/history \
//     --append <result-or-report.json> \
//     --date 2026-12-31 \
//     --run-id daily-01

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { dirname, extname, join, relative, resolve, sep } from 'node:path'
import { findForbiddenContent } from './privacy.ts'
import type { SuiteRunReport } from './runner.ts'
import {
  DeviceResultValidationError,
  parseDeviceResult,
  validateDeviceResult,
  type DeviceRunResult,
} from './schema.ts'

export type HistoryMeta = {
  readonly date: string
  readonly runId: string
}

export type HistoryEntry = {
  readonly date: string
  readonly runId: string
  readonly relativePath: string
  readonly result: DeviceRunResult
}

export type LoadHistoryOptions = {
  readonly deviceModel?: string
}

export class DeviceHistoryError extends Error {
  readonly issues: readonly string[]

  constructor(issues: readonly string[]) {
    super(`Invalid device history: ${issues.join('; ')}`)
    this.name = 'DeviceHistoryError'
    this.issues = issues
  }
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const RUN_ID_RE = /^[A-Za-z0-9._-]{1,80}$/
const RESULT_FILE_RE = /^([a-z0-9_]+)__([a-z0-9_]+)\.json$/

const RECORDING_FIELD_NAMES = new Set([
  'recording',
  'recordings',
  'video',
  'videos',
  'screenshot',
  'screenshots',
  'capture',
  'captures',
  'attachment',
  'attachments',
  'artifact',
  'artifacts',
  'media',
  'blob',
  'binary',
  'audio',
  'frames',
  'logcat',
])

const FORBIDDEN_BINARY_EXTENSIONS = new Set([
  '.mp4',
  '.mkv',
  '.webm',
  '.mov',
  '.avi',
  '.m4v',
  '.h264',
  '.h265',
  '.ts',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.bmp',
  '.wav',
  '.mp3',
  '.aac',
  '.ogg',
  '.flac',
  '.zip',
  '.tar',
  '.gz',
  '.7z',
  '.bin',
  '.raw',
  '.yuv',
  '.apk',
])

function isValidIsoDate(date: string): boolean {
  const match = DATE_RE.exec(date)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const parsed = new Date(Date.UTC(year, month - 1, day))
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  )
}

/** Deterministic filesystem-safe folder slug for a device model. */
export function slugifyDeviceModel(model: string): string {
  const trimmed = model.trim()
  if (!trimmed) {
    throw new DeviceHistoryError(['device.model must be a non-empty string'])
  }
  const forbidden = findForbiddenContent(trimmed)
  if (forbidden) {
    throw new DeviceHistoryError([
      `device.model contains forbidden ${forbidden}`,
    ])
  }
  const slug = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (!slug || slug === '.' || slug === '..') {
    throw new DeviceHistoryError([
      `device.model "${model}" cannot form a safe folder name`,
    ])
  }
  return slug
}

function scanForForbiddenAttachments(
  value: unknown,
  path: string,
  issues: string[],
) {
  if (value === null || value === undefined) return
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
    issues.push(`${path} contains forbidden binary data`)
    return
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      scanForForbiddenAttachments(value[i], `${path}[${i}]`, issues)
    }
    return
  }
  if (typeof value === 'object') {
    for (const [key, nested] of Object.entries(
      value as Record<string, unknown>,
    )) {
      if (RECORDING_FIELD_NAMES.has(key.toLowerCase())) {
        issues.push(
          `${path}.${key} is a forbidden recording or binary attachment field`,
        )
        continue
      }
      scanForForbiddenAttachments(nested, `${path}.${key}`, issues)
    }
  }
}

function validateMeta(meta: HistoryMeta, issues: string[]) {
  if (!isValidIsoDate(meta.date)) {
    issues.push(`date "${meta.date}" must be a valid YYYY-MM-DD calendar date`)
  }
  if (
    !RUN_ID_RE.test(meta.runId) ||
    meta.runId === '.' ||
    meta.runId === '..'
  ) {
    issues.push(
      `runId "${meta.runId}" must contain only ASCII letters, digits, ".", "_", or "-"`,
    )
  } else {
    const forbidden = findForbiddenContent(meta.runId)
    if (forbidden) {
      issues.push(`runId contains forbidden ${forbidden}`)
    }
  }
}

function toPosixPath(pathValue: string): string {
  return pathValue.split(sep).join('/')
}

function validateResultForWrite(
  result: unknown,
  label: string,
  issues: string[],
): result is DeviceRunResult {
  const before = issues.length
  scanForForbiddenAttachments(result, label, issues)
  const check = validateDeviceResult(result)
  if (!check.ok) {
    for (const issue of check.issues) {
      issues.push(`${label}: ${issue}`)
    }
  }
  return issues.length === before
}

function checkNoModelSlugCollision(
  historyDir: string,
  modelSlug: string,
  expectedModel: string,
) {
  const modelDir = join(historyDir, modelSlug)
  if (!existsSync(modelDir)) return
  const existing = readdirSync(modelDir, {
    recursive: true,
    withFileTypes: true,
  })
  for (const dirent of existing) {
    if (!dirent.isFile() || !dirent.name.endsWith('.json')) continue
    const raw = readFileSync(join(dirent.parentPath, dirent.name), 'utf8')
    let parsed: DeviceRunResult
    try {
      parsed = parseDeviceResult(raw)
    } catch {
      continue
    }
    if (parsed.device.model !== expectedModel) {
      throw new DeviceHistoryError([
        `device model collision in folder "${modelSlug}": existing "${parsed.device.model}" differs from "${expectedModel}"`,
      ])
    }
    return
  }
}

/** Append a single `#5893` result into the history directory. */
export function appendHistoryResult(
  historyDir: string,
  result: DeviceRunResult,
  meta: HistoryMeta,
): HistoryEntry {
  const issues: string[] = []
  validateMeta(meta, issues)
  validateResultForWrite(result, 'result', issues)
  if (issues.length > 0) throw new DeviceHistoryError(issues)

  const modelSlug = slugifyDeviceModel(result.device.model)
  checkNoModelSlugCollision(historyDir, modelSlug, result.device.model)

  const fileName = `${result.flow}__${result.metric}.json`
  const relativePath = `${modelSlug}/${meta.date}/${meta.runId}/${fileName}`
  const fullPath = join(historyDir, modelSlug, meta.date, meta.runId, fileName)

  mkdirSync(dirname(fullPath), { recursive: true })
  writeFileSync(fullPath, `${JSON.stringify(result, null, 2)}\n`, 'utf8')

  return {
    date: meta.date,
    runId: meta.runId,
    relativePath,
    result,
  }
}

/** Append all `#5893` results from a batch or `SuiteRunReport` atomically.
 * Wrapper fields from a `SuiteRunReport` are not written; each file on disk
 * stays in the exact `#5893` format, and any recording/attachment field causes
 * the entire write to be rejected before touching disk. */
export function appendHistoryRun(
  historyDir: string,
  resultsOrReport: readonly DeviceRunResult[] | SuiteRunReport,
  meta: HistoryMeta,
): HistoryEntry[] {
  const issues: string[] = []
  validateMeta(meta, issues)

  let list: readonly unknown[]
  if (Array.isArray(resultsOrReport)) {
    list = resultsOrReport
  } else if (
    typeof resultsOrReport === 'object' &&
    resultsOrReport !== null &&
    Array.isArray((resultsOrReport as { results?: unknown }).results)
  ) {
    scanForForbiddenAttachments(resultsOrReport, 'report', issues)
    list = (resultsOrReport as { results: readonly unknown[] }).results
  } else {
    throw new DeviceHistoryError([
      'expected an array of #5893 results or a SuiteRunReport with a results array',
    ])
  }

  if (list.length === 0) {
    issues.push('cannot append an empty run with zero results')
  }

  const validated: DeviceRunResult[] = []
  const seenFiles = new Set<string>()
  for (let i = 0; i < list.length; i++) {
    const item = list[i]
    if (validateResultForWrite(item, `results[${i}]`, issues)) {
      const slug = slugifyDeviceModel(item.device.model)
      const key = `${slug}/${item.flow}__${item.metric}`
      if (seenFiles.has(key)) {
        issues.push(
          `duplicate result for ${item.device.model} ${item.flow}/${item.metric} in one run`,
        )
      } else {
        seenFiles.add(key)
        validated.push(item)
      }
    }
  }

  if (issues.length > 0) throw new DeviceHistoryError(issues)

  for (const item of validated) {
    const slug = slugifyDeviceModel(item.device.model)
    checkNoModelSlugCollision(historyDir, slug, item.device.model)
  }

  return validated.map((item) => appendHistoryResult(historyDir, item, meta))
}

function compareEntries(a: HistoryEntry, b: HistoryEntry): number {
  return (
    a.result.device.model.localeCompare(b.result.device.model) ||
    a.date.localeCompare(b.date) ||
    a.runId.localeCompare(b.runId) ||
    a.result.flow.localeCompare(b.result.flow) ||
    a.result.metric.localeCompare(b.result.metric)
  )
}

/** Load and re-validate every `#5893` result stored in `historyDir`. */
export function loadHistory(
  historyDir: string,
  options: LoadHistoryOptions = {},
): HistoryEntry[] {
  if (!existsSync(historyDir)) return []

  const entries: HistoryEntry[] = []
  const issues: string[] = []
  const modelBySlug = new Map<string, string>()

  const dirents = readdirSync(historyDir, {
    recursive: true,
    withFileTypes: true,
  })

  for (const dirent of dirents) {
    if (!dirent.isFile()) continue
    const fullPath = join(dirent.parentPath, dirent.name)
    const rel = toPosixPath(relative(historyDir, fullPath))
    const ext = extname(dirent.name).toLowerCase()

    if (FORBIDDEN_BINARY_EXTENSIONS.has(ext)) {
      issues.push(
        `forbidden recording or binary file "${rel}" is not allowed in device history`,
      )
      continue
    }

    const segments = rel.split('/')
    if (segments.length !== 4) {
      issues.push(
        `unexpected history path "${rel}": expected <model>/<YYYY-MM-DD>/<runId>/<flow>__<metric>.json`,
      )
      continue
    }
    const [modelSlug, date, runId, fileName] = segments as [
      string,
      string,
      string,
      string,
    ]

    const metaIssues: string[] = []
    validateMeta({ date, runId }, metaIssues)
    if (metaIssues.length > 0) {
      issues.push(`${rel}: ${metaIssues.join(', ')}`)
      continue
    }

    const fileMatch = RESULT_FILE_RE.exec(fileName)
    if (!fileMatch) {
      issues.push(
        `unexpected file "${rel}": only <flow>__<metric>.json result files are allowed`,
      )
      continue
    }
    const fileFlow = fileMatch[1]!
    const fileMetric = fileMatch[2]!

    const buffer = readFileSync(fullPath)
    if (buffer.includes(0)) {
      issues.push(`${rel}: contains forbidden binary NUL bytes`)
      continue
    }

    let result: DeviceRunResult
    try {
      result = parseDeviceResult(buffer.toString('utf8'))
    } catch (error) {
      if (error instanceof DeviceResultValidationError) {
        issues.push(`${rel}: ${error.issues.join(', ')}`)
      } else {
        issues.push(
          `${rel}: ${error instanceof Error ? error.message : 'invalid JSON'}`,
        )
      }
      continue
    }

    const expectedSlug = slugifyDeviceModel(result.device.model)
    if (modelSlug !== expectedSlug) {
      issues.push(
        `${rel}: model mismatch — folder "${modelSlug}" does not match result device.model "${result.device.model}" ("${expectedSlug}")`,
      )
      continue
    }

    const priorModel = modelBySlug.get(modelSlug)
    if (priorModel !== undefined && priorModel !== result.device.model) {
      issues.push(
        `${rel}: model mismatch — folder "${modelSlug}" mixes "${priorModel}" and "${result.device.model}"`,
      )
      continue
    }
    modelBySlug.set(modelSlug, result.device.model)

    if (fileFlow !== result.flow || fileMetric !== result.metric) {
      issues.push(
        `${rel}: filename flow/metric (${fileFlow}/${fileMetric}) does not match JSON (${result.flow}/${result.metric})`,
      )
      continue
    }

    if (
      options.deviceModel !== undefined &&
      result.device.model !== options.deviceModel
    ) {
      continue
    }

    entries.push({
      date,
      runId,
      relativePath: rel,
      result,
    })
  }

  if (issues.length > 0) throw new DeviceHistoryError(issues)
  return entries.sort(compareEntries)
}

export type HistoryCliArgs = {
  readonly historyDir: string
  readonly appendPath: string
  readonly date: string
  readonly runId: string
}

/** Parse CLI arguments for `scripts/device-suite/history.ts`. */
export function parseHistoryCliArgs(argv: readonly string[]): HistoryCliArgs {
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
  const appendPath = values.get('append') ?? ''
  const date = values.get('date') ?? ''
  const runId = values.get('run-id') ?? ''
  const missing = [
    !historyDir && '--history',
    !appendPath && '--append',
    !date && '--date',
    !runId && '--run-id',
  ].filter(Boolean)
  if (missing.length > 0) {
    throw new Error(`Missing required option(s): ${missing.join(', ')}`)
  }
  return { historyDir, appendPath, date, runId }
}

if (import.meta.main) {
  try {
    const args = parseHistoryCliArgs(process.argv.slice(2))
    const raw = readFileSync(resolve(args.appendPath), 'utf8')
    const parsed: unknown = JSON.parse(raw)
    const meta: HistoryMeta = { date: args.date, runId: args.runId }
    const saved =
      Array.isArray(parsed) ||
      (typeof parsed === 'object' &&
        parsed !== null &&
        'results' in parsed &&
        Array.isArray((parsed as { results?: unknown }).results))
        ? appendHistoryRun(
            resolve(args.historyDir),
            parsed as readonly DeviceRunResult[] | SuiteRunReport,
            meta,
          )
        : [
            appendHistoryResult(
              resolve(args.historyDir),
              parsed as DeviceRunResult,
              meta,
            ),
          ]
    console.log(
      JSON.stringify(
        {
          stored: saved.length,
          paths: saved.map((entry) => entry.relativePath),
        },
        null,
        2,
      ),
    )
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`device-suite history: ${message}`)
    process.exitCode = 2
  }
}
