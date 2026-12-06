// The per-file test ceiling (map #713, ticket #714). A test file that takes
// long holds the suite and times out on a busy machine, so each file has a
// ceiling:
//
// - A file outside the list (`.github/test-ceiling.json`) has 5 s.
// - A listed file has its own time, measured when it came in. The list only
//   goes down: whoever makes a file faster lowers its time or takes it out.
//   Raising one is like raising the suppression ceiling, and needs the owner
//   (`.github/scripts/suppressions.ts` lists the change to the reviewer).
//
// The full suite (`pnpm check`) calls it after Vitest, with the JSON report
// each suite writes to `coverage/test-durations.json`:
//   node .github/scripts/test-ceiling.ts <report.json>...
import { appendFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export type Duration = { file: string; seconds: number }
export type Ceiling = Record<string, number>

export const CEILING_FILE = '.github/test-ceiling.json'
/** The ceiling of a file outside the list, in seconds. */
export const DEFAULT_CEILING = 5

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
}: {
  durations: Duration[]
  ceiling: Ceiling
}) {
  const limit = (file: string) => ceiling[file] ?? DEFAULT_CEILING
  const above = durations.filter((d) => d.seconds > limit(d.file))
  const measured = new Map(durations.map((d) => [d.file, d.seconds]))
  const lower: string[] = []
  for (const [file, listed] of Object.entries(ceiling)) {
    const seconds = measured.get(file)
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
      `Make the file faster or split it. A file outside \`${CEILING_FILE}\` has ${DEFAULT_CEILING} s; raising a listed time needs the owner.`,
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
  return { passes: above.length === 0, lines: output }
}

/** The command: reads the reports and the list from `root`, prints the
 * verdict (and appends it to `summary`, GitHub's step summary, when given)
 * and gives the exit code. */
export function runCeiling({
  reports,
  root,
  summary,
}: {
  reports: string[]
  root: string
  summary?: string
}): number {
  if (reports.length === 0) {
    console.error(
      'Usage: node .github/scripts/test-ceiling.ts <report.json>...',
    )
    return 2
  }
  const durations = reports.flatMap((path) =>
    readDurations(JSON.parse(readFileSync(path, 'utf8')), root),
  )
  const { passes, lines } = judgeDurations({
    durations,
    ceiling: JSON.parse(readFileSync(join(root, CEILING_FILE), 'utf8')).ceiling,
  })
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
    }),
  )
