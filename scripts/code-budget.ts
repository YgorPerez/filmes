// LOC ratchet over the shipped code (map #1725, ticket #1755). Counts the
// lines of tracked source, CSS and SQL files in the three code areas, without
// tests, stories, fixtures, test helper folders or the generated
// `frontend/src/routeTree.gen.ts`, and holds them to the ceilings in
// `.github/code-budget.json`, set from the current size:
//
// - Fails if any area's or the total LOC exceeds its ceiling by more than 2%.
// - Fails if any area's or the total LOC drops more than 10% below its ceiling
//   without tightening `.github/code-budget.json`.
// - Raising a ceiling in `.github/code-budget.json` is flagged in
//   `.github/scripts/suppressions.ts`.
//
// A PR into a `spec/*` skips it (`pr.yml`); the PR of the spec into `master`
// runs it.
//
// Runs on plain Node 24 (erasable TypeScript syntax only):
//   node scripts/code-budget.ts [--print]

import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

export const BUDGET_FILE = '.github/code-budget.json'

export const AREAS = [
  'frontend/src',
  'packages/engine/src',
  'packages/mcp-server',
] as const

export type Area = (typeof AREAS)[number]
export type Metric = { loc: number }
export type CodeBudget = {
  areas: Record<Area, Metric>
  total: Metric
}

/** Allowed growth margin above ceiling (2%). */
export const GROWTH_MARGIN = 1.02
/** Drop threshold below ceiling (10%) that requires tightening the file. */
export const TIGHTEN_THRESHOLD = 0.9

const CODE_EXT = /\.(?:[cm]?[jt]sx?|css|sql)$/
const EXCLUDED = [
  /^frontend\/src\/routeTree\.gen\.ts$/,
  // Tests, stories and fixtures, and the folders that only serve them.
  /\.(?:test|stories|fixture)\.[^/]+$/,
  /(?:^|\/)test\//,
  /^frontend\/src\/platform\/storybook\//,
  // The screens' Web stories and their sample data (#2723).
  /^frontend\/src\/ui\/screens\//,
]

export function areaOf(file: string): Area | null {
  for (const area of AREAS) if (file.startsWith(`${area}/`)) return area
  return null
}

export function isBudgetFile(file: string): boolean {
  return (
    areaOf(file) !== null &&
    CODE_EXT.test(file) &&
    !EXCLUDED.some((pattern) => pattern.test(file))
  )
}

export function countLines(content: string): number {
  if (content.length === 0) return 0
  let lines = 0
  for (let i = 0; i < content.length; i++)
    if (content.charCodeAt(i) === 10) lines++
  return content.endsWith('\n') ? lines : lines + 1
}

export function measureTree(
  files: readonly { path: string; content: string }[],
): CodeBudget {
  const areas: Record<Area, Metric> = {
    'frontend/src': { loc: 0 },
    'packages/engine/src': { loc: 0 },
    'packages/mcp-server': { loc: 0 },
  }
  const total: Metric = { loc: 0 }
  for (const { path, content } of files) {
    if (!isBudgetFile(path)) continue
    const area = areaOf(path)
    if (!area) continue
    const loc = countLines(content)
    areas[area].loc += loc
    total.loc += loc
  }
  return { areas, total }
}

export type Breach = {
  scope: string
  actual: number
  ceiling: number
}

function checkMetric(
  scope: string,
  actual: Metric,
  ceiling: Metric,
  over: Breach[],
  tighten: Breach[],
) {
  const a = actual.loc
  const c = ceiling.loc
  if (a > c * GROWTH_MARGIN) over.push({ scope, actual: a, ceiling: c })
  else if (c > 0 && a < c * TIGHTEN_THRESHOLD)
    tighten.push({ scope, actual: a, ceiling: c })
}

const pct = (actual: number, ceiling: number) => {
  if (ceiling === 0) return '0.0%'
  const delta = ((actual - ceiling) / ceiling) * 100
  return `${delta >= 0 ? '+' : ''}${delta.toFixed(1)}%`
}

export function judgeBudget({
  actual,
  ceiling,
}: {
  actual: CodeBudget
  ceiling: CodeBudget
}) {
  const over: Breach[] = []
  const tighten: Breach[] = []
  for (const area of AREAS)
    checkMetric(area, actual.areas[area], ceiling.areas[area], over, tighten)
  checkMetric('total', actual.total, ceiling.total, over, tighten)

  const rows: string[] = [
    '### Code budget',
    '',
    '| Scope | LOC | Ceiling | Delta |',
    '| --- | ---: | ---: | ---: |',
    ...AREAS.map((area) => {
      const a = actual.areas[area]
      const c = ceiling.areas[area]
      return `| \`${area}\` | ${a.loc} | ${c.loc} | ${pct(a.loc, c.loc)} |`
    }),
    `| **total** | **${actual.total.loc}** | **${ceiling.total.loc}** | **${pct(actual.total.loc, ceiling.total.loc)}** |`,
  ]

  if (over.length > 0) {
    rows.push(
      '',
      '#### Above ceiling (> +2%)',
      '',
      ...over.map(
        (b) =>
          `- \`${b.scope}\` LOC: ${b.actual} is above ceiling ${b.ceiling} (${pct(b.actual, b.ceiling)}).`,
      ),
    )
  }
  if (tighten.length > 0) {
    rows.push(
      '',
      `#### Tighten \`${BUDGET_FILE}\` (> 10% below ceiling)`,
      '',
      ...tighten.map(
        (b) =>
          `- \`${b.scope}\` LOC: ${b.actual} is more than 10% below ceiling ${b.ceiling} (${pct(b.actual, b.ceiling)}). Lower it in \`${BUDGET_FILE}\`.`,
      ),
    )
  }

  return {
    passes: over.length === 0 && tighten.length === 0,
    over,
    tighten,
    report: rows.join('\n'),
  }
}

export function measureRepo(root: string): CodeBudget {
  const listed = spawnSync('git', ['ls-files', '--', ...AREAS], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  })
  if (listed.status !== 0)
    throw new Error(`git ls-files failed: ${listed.stderr.trim()}`)
  const entries = listed.stdout
    .split('\n')
    .filter((file) => file !== '' && isBudgetFile(file))
    .flatMap((path) => {
      const full = join(root, path)
      return existsSync(full)
        ? [{ path, content: readFileSync(full, 'utf8') }]
        : []
    })
  return measureTree(entries)
}

if (import.meta.main) {
  const root = resolve(import.meta.dirname, '..')
  const actual = measureRepo(root)
  if (process.argv.includes('--print')) {
    console.log(JSON.stringify(actual, null, 2))
    process.exit(0)
  }
  const ceiling = JSON.parse(
    readFileSync(join(root, BUDGET_FILE), 'utf8'),
  ) as CodeBudget
  const { passes, report } = judgeBudget({ actual, ceiling })
  console.log(report)
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${report}\n`)
  process.exit(passes ? 0 : 1)
}
