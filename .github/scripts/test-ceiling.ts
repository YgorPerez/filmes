// The per-file test ceiling (map #713, ticket #714). A test file that takes
// long holds the suite and times out on a busy machine, so each file has a
// ceiling:
//
// - A file outside the list (`.github/test-ceiling.json`) has 20 s.
// - A listed file has its own time, measured when it came in. The list only
//   goes down: whoever makes a file faster lowers its time or takes it out.
//   Raising one is like raising the suppression ceiling, and needs the owner
//   (`.github/scripts/suppressions.ts` lists the change to the reviewer).
// - A runner can double a file's time from one run to the next, so every
//   ceiling has 10% of slack, and the files above it run again, alone: only
//   a file above it both times fails (#1190, the owner's decision of
//   2026-12-09).
//
// The full suite calls it after Vitest, with the JSON report each suite
// writes to `coverage/test-durations.json`, once per half of `pnpm check`
// (`check:app`, `check:engine`: CI runs each in its own job, #1192). The
// list is read only for the packages whose report came, so the engine's
// half does not say to take the frontend's files out:
//   node .github/scripts/test-ceiling.ts <report.json>...
import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'

export type Duration = { file: string; seconds: number }
export type Ceiling = Record<string, number>

export const CEILING_FILE = '.github/test-ceiling.json'
/** The ceiling of a file outside the list, in seconds. */
export const DEFAULT_CEILING = 20
/** How far above its ceiling a file may go: a runner's noise. */
export const SLACK = 1.1

/** The part of Vitest's JSON report this reads. */
type Report = {
  testResults: { name: string; startTime: number; endTime: number }[]
}

/** Each test file of the report with its time, its path relative to `root`
 * and with `/`. A file outside `root` (another clone's) is left out. */
export function readDurations(report: Report, root: string): Duration[] {
  const slash = (path: string) => path.replaceAll('\\', '/')
  const base = `${slash(root).replace(/\/$/, '')}/`
  return report.testResults
    .filter((r) => slash(r.name).startsWith(base))
    .map((r) => ({
      file: slash(r.name).slice(base.length),
      seconds: (r.endTime - r.startTime) / 1000,
    }))
}

/** A time as the report writes it: rounded up to a tenth. */
const shown = (seconds: number) => `${Math.ceil(seconds * 10) / 10} s`

/** The verdict and the report. */
export function judgeDurations({
  durations,
  ceiling,
  shard = false,
}: {
  durations: Duration[]
  ceiling: Ceiling
  /** The run had only part of the files: one that did not run is another
   * part's. */
  shard?: boolean
}) {
  const limit = (file: string) => ceiling[file] ?? DEFAULT_CEILING
  const above = durations.filter((d) => d.seconds > limit(d.file) * SLACK)
  const measured = new Map(durations.map((d) => [d.file, d.seconds]))
  const lower: string[] = []
  for (const [file, listed] of Object.entries(ceiling)) {
    const seconds = measured.get(file)
    if (seconds === undefined && shard) continue
    if (seconds === undefined || seconds <= DEFAULT_CEILING)
      lower.push(`take \`${file}\` out of the list`)
    else if (Math.ceil(seconds) < listed)
      lower.push(`lower \`${file}\` to ${Math.ceil(seconds)}`)
  }
  const output: string[] = []
  if (above.length > 0)
    output.push(
      '### Test files above the ceiling',
      '',
      `Make the file faster or split it. A file outside \`${CEILING_FILE}\` has ${DEFAULT_CEILING} s, and every ceiling has 10% of slack; raising a listed time needs the owner.`,
      '',
      ...above.map(
        (d) =>
          `- \`${d.file}\`: ${shown(d.seconds)}, and the ceiling is ${limit(d.file)} s`,
      ),
      '',
    )
  if (lower.length > 0)
    output.push(
      `Some listed files are faster than their ceiling: in \`${CEILING_FILE}\`, ${lower.join(', ')}.`,
    )
  if (output.length === 0) output.push('Every test file is within its ceiling.')
  return { passes: above.length === 0, lines: output, above }
}

/** The packages with a suite of their own, the longest path first; a file
 * of none of them is the root's. */
const PACKAGES = ['packages/mcp-server', 'packages/engine', 'frontend']
/** The package a path from the root is in; `''` is the root's. */
const packageOf = (path: string) =>
  PACKAGES.find((p) => path.startsWith(`${p}/`)) ?? ''

/** The listed files of the packages whose reports came. */
export function ceilingOf(
  ceiling: Ceiling,
  reports: string[],
  root: string,
): Ceiling {
  const packages = new Set(
    reports.map((path) => packageOf(relative(root, resolve(path)))),
  )
  return Object.fromEntries(
    Object.entries(ceiling).filter(([file]) => packages.has(packageOf(file))),
  )
}
const REPORT = ['--reporter=json']
const OUTPUT = '--outputFile.json='

/** Runs `files` again, each package's alone, and gives their times; a file
 * that fails or gives no time is left out, and so keeps its first verdict. */
export function rerunFiles(files: string[], root: string): Duration[] {
  const groups = new Map<string, string[]>()
  for (const file of files) {
    const pkg = packageOf(file)
    const local = pkg === '' ? file : file.slice(pkg.length + 1)
    groups.set(pkg, [...(groups.get(pkg) ?? []), local])
  }
  const out = mkdtempSync(join(tmpdir(), 'test-ceiling-'))
  try {
    return [...groups].flatMap(([pkg, locals], index) => {
      const report = join(out, `${index}.json`)
      spawnSync(
        'pnpm',
        [
          'exec',
          'vp',
          'test',
          'run',
          ...locals,
          ...REPORT,
          `${OUTPUT}${report}`,
        ],
        { cwd: join(root, pkg), stdio: 'ignore' },
      )
      try {
        return readDurations(JSON.parse(readFileSync(report, 'utf8')), root)
      } catch {
        return []
      }
    })
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
}

/** The first run's times, with each file that ran again at its slowest
 * second time: a file fails only when it is above the ceiling both times. */
export function withRerun(first: Duration[], again: Duration[]): Duration[] {
  const second = new Map<string, number>()
  for (const d of again)
    second.set(d.file, Math.max(second.get(d.file) ?? 0, d.seconds))
  return first.map((d) =>
    second.has(d.file)
      ? { file: d.file, seconds: Math.min(d.seconds, second.get(d.file)!) }
      : d,
  )
}

/** The command: reads the reports and the list from `root`, prints the
 * verdict (and appends it to `summary`, GitHub's step summary, when given)
 * and gives the exit code. */
export function runCeiling({
  reports,
  root,
  summary,
  shard,
  rerun = rerunFiles,
}: {
  reports: string[]
  root: string
  summary?: string
  shard?: boolean
  rerun?: (files: string[], root: string) => Duration[]
}): number {
  if (reports.length === 0) {
    console.error(
      'Usage: node .github/scripts/test-ceiling.ts <report.json>...',
    )
    return 2
  }
  const first = reports.flatMap((path) =>
    readDurations(JSON.parse(readFileSync(path, 'utf8')), root),
  )
  const ceiling = ceilingOf(
    JSON.parse(readFileSync(join(root, CEILING_FILE), 'utf8')).ceiling,
    reports,
    root,
  )
  const slow = [
    ...new Set(
      judgeDurations({ durations: first, ceiling }).above.map((d) => d.file),
    ),
  ]
  const durations =
    slow.length === 0 ? first : withRerun(first, rerun(slow, root))
  const { passes, lines } = judgeDurations({ durations, ceiling, shard })
  if (slow.length > 0)
    lines.push(
      '',
      `Ran again, alone, for being above the ceiling the first time: ${slow.map((f) => `\`${f}\``).join(', ')}.`,
    )
  const report = lines.join('\n')
  console.log(report)
  if (summary) appendFileSync(summary, `${report}\n`)
  return passes ? 0 : 1
}

if (import.meta.main)
  process.exit(
    runCeiling({
      reports: process.argv.slice(2),
      root: join(import.meta.dirname, '..', '..'),
      summary: process.env.GITHUB_STEP_SUMMARY,
      shard: Boolean(process.env.TEST_SHARD),
    }),
  )
