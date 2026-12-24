// How much a PR grows the shipped code, for its report (#3000). Counts the
// lines of tracked source, CSS and SQL files in the three code areas, without
// tests, stories, fixtures, test helper folders or the generated
// `frontend/src/routeTree.gen.ts`, at the merge base and at HEAD. A notice:
// it never fails a PR (the owner's decision of 2026-12-22).
//
// Runs on plain Node 24 (erasable TypeScript syntax only):
//   node scripts/code-size.ts [base] [--report <file>]
// `base` defaults to `origin/master`.

import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'

export const AREAS = [
  'frontend/src',
  'packages/engine/src',
  'packages/mcp-server',
] as const

export type Area = (typeof AREAS)[number]
export type Metric = { loc: number }
export type CodeSize = {
  areas: Record<Area, Metric>
  total: Metric
}

const CODE_EXT = /\.(?:[cm]?[jt]sx?|css|sql)$/
const EXCLUDED = [
  /^frontend\/src\/routeTree\.gen\.ts$/,
  // Tests, stories and fixtures, and the folders that only serve them.
  /\.(?:test|stories|fixture)\.[^/]+$/,
  /(?:^|\/)test\//,
  /^frontend\/src\/platform\/storybook\//,
]

export function areaOf(file: string): Area | null {
  for (const area of AREAS) if (file.startsWith(`${area}/`)) return area
  return null
}

export function isShippedFile(file: string): boolean {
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
): CodeSize {
  const areas: Record<Area, Metric> = {
    'frontend/src': { loc: 0 },
    'packages/engine/src': { loc: 0 },
    'packages/mcp-server': { loc: 0 },
  }
  const total: Metric = { loc: 0 }
  for (const { path, content } of files) {
    if (!isShippedFile(path)) continue
    const area = areaOf(path)
    if (!area) continue
    const loc = countLines(content)
    areas[area].loc += loc
    total.loc += loc
  }
  return { areas, total }
}

const signed = (n: number) => (n > 0 ? `+${n}` : String(n))

/** The report's section; empty when no area changed size. */
export function sizeReport(base: CodeSize, head: CodeSize): string {
  const rows = [
    ...AREAS.map((area) => ({
      scope: `\`${area}\``,
      before: base.areas[area].loc,
      after: head.areas[area].loc,
    })),
    { scope: 'total', before: base.total.loc, after: head.total.loc },
  ].filter(({ before, after }) => before !== after)
  if (rows.length === 0) return ''
  return [
    '### Code size',
    '',
    '| Scope | Lines before | After | Change |',
    '| --- | ---: | ---: | ---: |',
    ...rows.map(
      ({ scope, before, after }) =>
        `| ${scope} | ${before} | ${after} | ${signed(after - before)} |`,
    ),
  ].join('\n')
}

/** The shipped code at a commit, read from git. */
export function measureCommit(root: string, commit: string): CodeSize {
  const git = (args: string[], input?: string) => {
    const result = spawnSync('git', args, {
      cwd: root,
      input,
      maxBuffer: 256 * 1024 * 1024,
    })
    if (result.status !== 0)
      throw new Error(`git ${args[0]} failed: ${String(result.stderr).trim()}`)
    return result.stdout
  }
  const paths = String(
    git(['ls-tree', '-r', '--name-only', commit, '--', ...AREAS]),
  )
    .split('\n')
    .filter(isShippedFile)
  // `<sha> blob <size>\n<content>\n` for each path, in order.
  const blobs = git(
    ['cat-file', '--batch'],
    paths.map((path) => `${commit}:${path}\n`).join(''),
  )
  let at = 0
  return measureTree(
    paths.map((path) => {
      const end = blobs.indexOf(10, at)
      const size = Number(blobs.toString('utf8', at, end).split(' ')[2])
      const content = blobs.toString('utf8', end + 1, end + 1 + size)
      at = end + 1 + size + 1
      return { path, content }
    }),
  )
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { report: { type: 'string' } },
  })
  const root = resolve(import.meta.dirname, '..')
  const base = positionals[0] ?? 'origin/master'
  const mergeBase = spawnSync('git', ['merge-base', base, 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
  }).stdout.trim()
  const report = sizeReport(
    measureCommit(root, mergeBase),
    measureCommit(root, 'HEAD'),
  )
  console.log(report || 'The shipped code did not change size.')
  if (values.report && report) writeFileSync(values.report, `${report}\n`)
}
