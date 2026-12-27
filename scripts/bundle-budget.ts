// Bundle-size ratchet gate (#1753, map #1725).
//
// Scans `frontend/.output/public/assets/` right after `pnpm build`, measuring
// raw and gzipped bytes for total JS, the entry JS chunk and the largest
// single JS chunk, gzipped bytes for total CSS, and the JS chunk count, then
// enforces a strict monotonic ratchet against `.github/bundle-budget.json`.
// CSS counts only gzipped: Tailwind's output is repetitive and compresses
// well, so its raw size says little about what the browser downloads, while
// raw JS still costs parse time on the phone.
//
// The page of a TV's own browser and the Cast receiver (`tv-page-*`, #4020)
// have ceilings of their own: nobody who uses the site downloads them, so they
// are in none of the site's numbers.
//
// - Fails if any metric exceeds `ceiling * 1.03` (3% noise margin).
// - Fails if any non-tiny metric drops below `ceiling * 0.90` without
//   tightening `.github/bundle-budget.json`.
// - Fails if the loading screen's chunk reaches the player's (#3777): it is
//   read first, and would run the player's code before its own exists.
// - Appends a markdown diff table to `$GITHUB_STEP_SUMMARY` when set.
//
// Runs on plain Node 24 (erasable TypeScript, zero external dependencies):
//   node scripts/bundle-budget.ts [--assets <dir>] [--budget <file>] [--print-json]
import {
  appendFileSync,
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { gzipSync } from 'node:zlib'

export const BUDGET_FILE = '.github/bundle-budget.json'
export const DEFAULT_ASSETS_DIR = 'frontend/.output/public/assets'

/** Allowed noise margin above the ceiling (3%). */
export const MAX_GROWTH_RATIO = 1.03
/** Drop threshold below the ceiling that requires tightening (10%). */
export const TIGHTEN_RATIO = 0.9
/** Ceilings at or below these thresholds are considered tiny and skip the
 * tighten check so small values do not churn on minor edits. */
export const MIN_TIGHTEN_BYTES = 1024
export const MIN_TIGHTEN_COUNT = 5

export type BundleMetrics = {
  totalJsRaw: number
  totalJsGzip: number
  totalCssGzip: number
  entryJsRaw: number
  entryJsGzip: number
  largestJsRaw: number
  largestJsGzip: number
  jsChunkCount: number
  tvPageJsRaw: number
  tvPageJsGzip: number
  tvPageCssGzip: number
}

export type MetricKey = keyof BundleMetrics

type MetricSpec = {
  key: MetricKey
  label: string
  kind: 'bytes' | 'count'
}

export const METRICS: readonly MetricSpec[] = [
  { key: 'totalJsRaw', label: 'Total JS (raw)', kind: 'bytes' },
  { key: 'totalJsGzip', label: 'Total JS (gzip)', kind: 'bytes' },
  { key: 'totalCssGzip', label: 'Total CSS (gzip)', kind: 'bytes' },
  { key: 'entryJsRaw', label: 'Entry JS (raw)', kind: 'bytes' },
  { key: 'entryJsGzip', label: 'Entry JS (gzip)', kind: 'bytes' },
  { key: 'largestJsRaw', label: 'Largest JS chunk (raw)', kind: 'bytes' },
  { key: 'largestJsGzip', label: 'Largest JS chunk (gzip)', kind: 'bytes' },
  { key: 'jsChunkCount', label: 'JS chunk count', kind: 'count' },
  { key: 'tvPageJsRaw', label: "TV's page JS (raw)", kind: 'bytes' },
  { key: 'tvPageJsGzip', label: "TV's page JS (gzip)", kind: 'bytes' },
  { key: 'tvPageCssGzip', label: "TV's page CSS (gzip)", kind: 'bytes' },
]

type AssetInfo = {
  name: string
  raw: number
  gzip: number
}

function walkAssets(dir: string, out: AssetInfo[] = []): AssetInfo[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    const stat = statSync(full)
    if (stat.isDirectory()) {
      walkAssets(full, out)
      continue
    }
    if (!name.endsWith('.js') && !name.endsWith('.css')) continue
    const buf = readFileSync(full)
    out.push({ name, raw: buf.length, gzip: gzipSync(buf).length })
  }
  return out
}

/** Finds the client entry JS filename from TanStack Start's server manifest
 * when present next to `public/assets/`, or falls back to `main-`/`index-`. */
function findEntryChunk(
  assetsDir: string,
  jsFiles: readonly AssetInfo[],
): AssetInfo | null {
  const serverDir = resolve(assetsDir, '..', '..', 'server')
  if (existsSync(serverDir)) {
    for (const name of readdirSync(serverDir)) {
      if (!name.startsWith('_tanstack-start-manifest_v-')) continue
      const text = readFileSync(join(serverDir, name), 'utf8')
      const match = text.match(/src:\s*["']\/assets\/([^"']+\.js)["']/)
      if (match) {
        const found = jsFiles.find((f) => f.name === match[1])
        if (found) return found
      }
    }
  }
  const byName = jsFiles.find((f) =>
    /^(?:main|index|entry)-[A-Za-z0-9_-]+\.js$/.test(f.name),
  )
  if (byName) return byName
  return jsFiles.reduce<AssetInfo | null>(
    (largest, file) => (!largest || file.raw > largest.raw ? file : largest),
    null,
  )
}

/** Built by `frontend/vite.tv.config.ts`. */
const ofTvPage = ({ name }: AssetInfo) => name.startsWith('tv-page-')

export function measureBundle(assetsDir: string): BundleMetrics {
  const assets = walkAssets(assetsDir)
  const site = assets.filter((f) => !ofTvPage(f))
  const jsFiles = site.filter((f) => f.name.endsWith('.js'))
  const cssFiles = site.filter((f) => f.name.endsWith('.css'))
  const tvPage = assets.filter(ofTvPage)
  const tvPageJs = tvPage.filter((f) => f.name.endsWith('.js'))
  const tvPageCss = tvPage.filter((f) => f.name.endsWith('.css'))

  const sumRaw = (files: readonly AssetInfo[]) =>
    files.reduce((sum, f) => sum + f.raw, 0)
  const sumGzip = (files: readonly AssetInfo[]) =>
    files.reduce((sum, f) => sum + f.gzip, 0)

  const entry = findEntryChunk(assetsDir, jsFiles)
  const largest = jsFiles.reduce<AssetInfo | null>(
    (max, f) => (!max || f.raw > max.raw ? f : max),
    null,
  )

  return {
    totalJsRaw: sumRaw(jsFiles),
    totalJsGzip: sumGzip(jsFiles),
    totalCssGzip: sumGzip(cssFiles),
    entryJsRaw: entry?.raw ?? 0,
    entryJsGzip: entry?.gzip ?? 0,
    largestJsRaw: largest?.raw ?? 0,
    largestJsGzip: largest?.gzip ?? 0,
    jsChunkCount: jsFiles.length,
    tvPageJsRaw: sumRaw(tvPageJs),
    tvPageJsGzip: sumGzip(tvPageJs),
    tvPageCssGzip: sumGzip(tvPageCss),
  }
}

export type MetricFinding = {
  key: MetricKey
  label: string
  ceiling: number
  current: number
}

export type BundleVerdict = {
  passes: boolean
  regressions: MetricFinding[]
  needsTighten: MetricFinding[]
}

export function judgeBundle(
  measured: BundleMetrics,
  ceiling: BundleMetrics,
): BundleVerdict {
  const regressions: MetricFinding[] = []
  const needsTighten: MetricFinding[] = []

  for (const { key, label, kind } of METRICS) {
    const cap = ceiling[key]
    const current = measured[key]
    const maxAllowed = cap * MAX_GROWTH_RATIO
    if (current > maxAllowed) {
      regressions.push({ key, label, ceiling: cap, current })
      continue
    }
    const minForTighten =
      kind === 'bytes' ? MIN_TIGHTEN_BYTES : MIN_TIGHTEN_COUNT
    if (cap > minForTighten && current < cap * TIGHTEN_RATIO) {
      needsTighten.push({ key, label, ceiling: cap, current })
    }
  }

  return {
    passes: regressions.length === 0 && needsTighten.length === 0,
    regressions,
    needsTighten,
  }
}

const KB = 1000
const MB = 1_000_000

function formatValue(value: number, kind: 'bytes' | 'count'): string {
  if (kind === 'count') return String(value)
  const abs = Math.abs(value)
  if (abs >= MB) return `${(value / MB).toFixed(2)} MB`
  if (abs >= KB) return `${(value / KB).toFixed(1)} kB`
  return `${value} B`
}

function formatDelta(
  current: number,
  ceiling: number,
  kind: 'bytes' | 'count',
): string {
  const delta = current - ceiling
  if (delta === 0) return '—'
  const arrow = delta > 0 ? '▲' : '▼'
  const pct = ceiling > 0 ? ` (${((delta / ceiling) * 100).toFixed(1)}%)` : ''
  return `${arrow} ${formatValue(Math.abs(delta), kind)}${pct}`
}

export function formatBundleReport(
  measured: BundleMetrics,
  ceiling: BundleMetrics,
  verdict: BundleVerdict,
): string {
  const regressionKeys = new Set(verdict.regressions.map((r) => r.key))
  const tightenKeys = new Set(verdict.needsTighten.map((t) => t.key))

  const lines: string[] = [
    '### Bundle size budget',
    '',
    '| Metric | Ceiling | Current | Delta | Status |',
    '| --- | ---: | ---: | ---: | --- |',
  ]

  for (const { key, label, kind } of METRICS) {
    const cap = ceiling[key]
    const curr = measured[key]
    const status = regressionKeys.has(key)
      ? 'FAIL (>+3%)'
      : tightenKeys.has(key)
        ? 'TIGHTEN (<-10%)'
        : 'OK'
    lines.push(
      `| ${label} | ${formatValue(cap, kind)} | ${formatValue(curr, kind)} | ${formatDelta(curr, cap, kind)} | ${status} |`,
    )
  }

  lines.push('')
  if (verdict.regressions.length > 0) {
    lines.push(
      `Bundle regressed above the 3% margin on ${verdict.regressions.map((r) => r.label).join(', ')}. Reduce the bundle or justify raising \`${BUDGET_FILE}\`.`,
    )
  }
  if (verdict.needsTighten.length > 0) {
    lines.push(
      `Bundle improved by more than 10% on ${verdict.needsTighten.map((t) => t.label).join(', ')}. Tighten \`${BUDGET_FILE}\` to lock in the gain.`,
    )
  }
  if (verdict.passes) {
    lines.push('All bundle metrics are within the ratchet ceiling.')
  }

  return lines.join('\n')
}

const chunkOf = (file: string) => file.replace(/-[\w-]{8}\.js$/, '')

/** The chunks from `start` to `end` through static imports, or `undefined`
 * when `start` never reaches it. */
export function importPath(
  assetsDir: string,
  start: string,
  end: string,
): string[] | undefined {
  const files = readdirSync(assetsDir).filter((file) => file.endsWith('.js'))
  const from = files.find((file) => chunkOf(file) === start)
  const paths = from ? [[from]] : []
  const seen = new Set(paths.flat())
  for (const path of paths) {
    const last = path.at(-1)!
    if (chunkOf(last) === end) return path.map(chunkOf)
    const code = readFileSync(join(assetsDir, last), 'utf8')
    for (const [, file] of code.matchAll(
      /(?:from|import)\s*["']\.\/([^"']+\.js)["']/g,
    ))
      if (file && files.includes(file) && !seen.has(file)) {
        seen.add(file)
        paths.push([...path, file])
      }
  }
  return undefined
}

export function runBundleBudget({
  assetsDir,
  budgetPath,
  summaryPath,
}: {
  assetsDir: string
  budgetPath: string
  summaryPath?: string
}): number {
  if (!existsSync(assetsDir)) {
    console.error(
      `[bundle-budget] ${assetsDir} not found — run pnpm build first.`,
    )
    return 2
  }
  const measured = measureBundle(assetsDir)
  if (measured.jsChunkCount === 0) {
    console.error(`[bundle-budget] no JS chunks found under ${assetsDir}.`)
    return 2
  }
  const ceiling: BundleMetrics = JSON.parse(
    readFileSync(budgetPath, 'utf8'),
  ).ceiling
  const verdict = judgeBundle(measured, ceiling)
  const report = formatBundleReport(measured, ceiling, verdict)
  console.log(report)
  if (summaryPath) appendFileSync(summaryPath, `${report}\n\n`)
  const loop = importPath(assetsDir, 'player-loading-screen', 'finder-player')
  if (loop) {
    console.error(
      `[bundle-budget] the loading screen runs before the player it imports: ${loop.join(' > ')}.`,
    )
    return 1
  }
  return verdict.passes ? 0 : 1
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      assets: { type: 'string', default: DEFAULT_ASSETS_DIR },
      budget: { type: 'string', default: BUDGET_FILE },
      'print-json': { type: 'boolean', default: false },
    },
  })
  const root = resolve(import.meta.dirname, '..')
  const assetsDir = resolve(root, values.assets)
  if (values['print-json']) {
    const measured = measureBundle(assetsDir)
    console.log(JSON.stringify(measured, null, 2))
    process.exit(0)
  }
  process.exit(
    runBundleBudget({
      assetsDir,
      budgetPath: resolve(root, values.budget),
      summaryPath: process.env.GITHUB_STEP_SUMMARY,
    }),
  )
}
