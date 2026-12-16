// The suppression gate, from pesquisa-relacionamentos (its ADR 0017), which
// took it from the Festival dos Macacos, with a ceiling. A lint, type, React Compiler or coverage
// suppression does not get in on its own:
//
// - The ceiling (`.github/suppression-ceiling.json`) says how many of each
//   directive the tree may have. Over it, this fails. The
//   ceiling only goes down: whoever removes a suppression lowers the number.
// - Every new directive says why, in the tool's format: after the `--` in
//   Oxlint, React Doctor and fallow, after the directive itself in
//   TypeScript, and in a comment on the same line for `'use no memo'`. With
//   no reason, it always fails.
// - New suppressions with a reason and changed auditor configuration are
//   listed in the report, so the PR reviewer sees them; they do not block.
//
// Runs in `pr.yml` on every PR, in the push hook
// (`scripts/verify-push.ts`), and by hand:
//   node .github/scripts/suppressions.ts --base origin/master [--target HEAD]
import { spawnSync } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

export type Finding = {
  file: string
  line: number
  name: string
  text: string
}
export type Count = Record<string, number>

export const CEILING_FILE = '.github/suppression-ceiling.json'

/** Each directive, how it starts, and what counts as a reason after it. */
const DIRECTIVES = (
  [
    ['oxlint-disable', /oxlint-disable(?:-next-line|-line)?/, /\s--\s*\S/],
    ['eslint-disable', /eslint-disable(?:-next-line|-line)?/, /\s--\s*\S/],
    [
      'react-doctor-disable',
      /react-doctor-disable(?:-next-line|-line)?/,
      /\s--\s*\S/,
    ],
    ['@ts-expect-error', /@ts-expect-error/, /\S/],
    ['@ts-ignore', /@ts-ignore/, /\S/],
    ['@ts-nocheck', /@ts-nocheck/, /\S/],
    ['@effect-diagnostics', /@effect-diagnostics/, /\s--?\s+\S/],
    ['fallow-ignore', /fallow-ignore\S*/, /\s--\s*\S/],
    ['coverage ignore', /(?:v8|c8|istanbul) ignore/, /\s--\s*\S/],
  ] satisfies [string, RegExp, RegExp][]
).map(([name, directive, reason]) => ({
  name,
  // Only one that opens a comment counts: text quoting the directive
  // mid-sentence turns nothing off.
  pattern: new RegExp(
    String.raw`(?:\/\/|\/\*|^\s*\*)\s*${directive.source}(.*)`,
  ),
  reason,
}))
/** `'use no memo'` takes a component out of the React Compiler. */
const NO_MEMO = /^\s*['"]use no memo['"];?(.*)$/

export function findDirective(
  line: string,
): { name: string; hasReason: boolean } | null {
  const memo = line.match(NO_MEMO)
  if (memo)
    return {
      name: 'use no memo',
      hasReason: /\/[/*]\s*\S/.test(memo[1] ?? ''),
    }
  for (const { name, pattern, reason } of DIRECTIVES) {
    const found = line.match(pattern)
    if (found) return { name, hasReason: reason.test(found[1] ?? '') }
  }
  return null
}

/** Where a directive is code. Documentation quotes directives without
 * applying any, vendored and generated files are not written here, and the
 * auditor and its test quote them on purpose. */
const CODE = /\.(?:[cm]?[jt]sx?|css)$/
const IGNORED = [
  /^\.agents\//,
  /^\.claude\//,
  /^\.repos\//,
  /routeTree\.gen\.ts$/,
  /^\.github\/scripts\/suppressions(?:\.test)?\.ts$/,
]
const isCode = (file: string) =>
  CODE.test(file) && !IGNORED.some((r) => r.test(file))

/** The auditors' configuration. A change to it is listed in the report. In
 * `package.json`, only the lines of the scripts that audit. */
const CONFIGURATION: { file: RegExp; line?: RegExp }[] = [
  { file: /(?:^|\/)vite\.config\.ts$/ },
  { file: /(?:^|\/)vitest\.[^/]*config\.ts$/ },
  { file: /^frontend\/doctor\.config\.ts$/ },
  { file: /(?:^|\/)\.fallowrc[^/]*$/ },
  { file: /(?:^|\/)tsconfig[^/]*\.json$/ },
  { file: /^frontend\/lint\/(?![^/]+\.test\.ts$)[^/]+\.ts$/ },
  { file: /^\.github\/suppression-ceiling\.json$/ },
  // The per-file test ceiling (`.github/scripts/test-ceiling.ts`).
  { file: /^\.github\/test-ceiling\.json$/ },
  // The LOC ratchet over the shipped code (`scripts/code-budget.ts`).
  { file: /^\.github\/code-budget\.json$/ },
  // The SQLite query/opens budget (`packages/engine/test/query-budget.test.ts`).
  { file: /^\.github\/query-budget\.json$/ },
  {
    file: /(?:^|\/)package\.json$/,
    line: /fallow|react-doctor|"check"|"lint"|"doctor"|coverage/,
  },
]

/** Ratchet-down budget files: only ceiling increases or removals are flagged
 * as auditor configuration changes; lowering a ceiling is normal progress. */
const BUDGET_FILES = [
  /^\.github\/bundle-budget\.json$/,
  /^\.github\/network-budget\.json$/,
]

const BUDGET_METRIC = /^\s*"([^"]+)":\s*(\d+(?:\.\d+)?)\b/

type BudgetEntry = { value: number; line: string }

/** Picks out lines from one hunk of a budget JSON file that raise or remove
 * a numeric ceiling. A deleted file flags all of its removed lines. */
function budgetRegressions(hunkLines: string[], deleted: boolean): string[] {
  if (deleted) return hunkLines
  const removed = new Map<string, BudgetEntry[]>()
  const added = new Map<string, BudgetEntry[]>()
  for (const text of hunkLines) {
    const match = text.slice(1).match(BUDGET_METRIC)
    if (!match) continue
    const key = match[1]!
    const entry: BudgetEntry = { value: Number(match[2]), line: text }
    const bucket = text.startsWith('-') ? removed : added
    bucket.set(key, [...(bucket.get(key) ?? []), entry])
  }
  const flagged: string[] = []
  for (const [key, oldEntries] of removed) {
    const newEntries = added.get(key) ?? []
    for (let i = 0; i < oldEntries.length; i++) {
      const oldEntry = oldEntries[i]!
      const newEntry = newEntries[i]
      if (!newEntry) flagged.push(oldEntry.line)
      else if (newEntry.value > oldEntry.value)
        flagged.push(oldEntry.line, newEntry.line)
    }
  }
  return flagged
}

/** The suppressions the diff (`git diff --unified=0`) adds, and each auditor
 * configuration it changes, with the lines that changed in it. */
export function readDiff(diff: string) {
  const withoutReason: Finding[] = []
  const withReason: Finding[] = []
  const configuration = new Map<string, string[]>()
  let file: string | null = null
  let fromFile: string | null = null
  let line = 0
  // Between `diff --git` and the first `@@`: only there are `---` and `+++`
  // the header. After it, they are a line starting with `--` or `++`.
  let inHeader = false
  let budgetHunk: string[] = []
  const ruleFor = (path: string) => CONFIGURATION.find((r) => r.file.test(path))
  const isBudget = (path: string) => BUDGET_FILES.some((r) => r.test(path))
  const flushBudgetHunk = () => {
    if (budgetHunk.length === 0) return
    const changed = file ?? fromFile ?? ''
    if (isBudget(changed)) {
      const flagged = budgetRegressions(budgetHunk, file === null)
      if (flagged.length > 0)
        configuration.set(changed, [
          ...(configuration.get(changed) ?? []),
          ...flagged,
        ])
    }
    budgetHunk = []
  }

  for (const text of diff.split('\n')) {
    if (text.startsWith('diff --git ')) {
      flushBudgetHunk()
      inHeader = true
      file = null
      fromFile = null
      continue
    }
    if (inHeader && text.startsWith('--- ')) {
      fromFile = text === '--- /dev/null' ? null : text.slice('--- a/'.length)
      continue
    }
    if (inHeader && text.startsWith('+++ ')) {
      file = text === '+++ /dev/null' ? null : text.slice('+++ b/'.length)
      continue
    }
    const hunk = text.match(/^@@ -\d+(?:,\d+)? \+(\d+)/)
    if (hunk) {
      flushBudgetHunk()
      inHeader = false
      line = Number(hunk[1])
      continue
    }
    if (inHeader) continue
    // Deleting a configuration also changes it.
    const changed = file ?? fromFile ?? ''
    const rule = ruleFor(changed)
    if (rule && /^[+-]/.test(text) && (rule.line?.test(text) ?? true))
      configuration.set(changed, [...(configuration.get(changed) ?? []), text])
    else if (isBudget(changed) && /^[+-]/.test(text)) budgetHunk.push(text)
    if (!text.startsWith('+')) continue
    const current = line++
    if (!file || !isCode(file)) continue
    const found = findDirective(text.slice(1))
    if (!found) continue
    ;(found.hasReason ? withReason : withoutReason).push({
      file,
      line: current,
      name: found.name,
      text: text.slice(1).trim(),
    })
  }
  flushBudgetHunk()
  return { withoutReason, withReason, configuration }
}

/** How many of each directive the tree has, from the output of
 * `git grep -n -E <directives> <commit>` (`<commit>:<file>:<line>:<text>`). */
export function countInGrep(output: string): Count {
  const count: Count = {}
  for (const line of output.split('\n')) {
    const found = line.match(/^[^:]+:([^:]+):\d+:(.*)$/)
    if (!found || !isCode(found[1] ?? '')) continue
    const directive = findDirective(found[2] ?? '')
    if (directive) count[directive.name] = (count[directive.name] ?? 0) + 1
  }
  return count
}

const QUERY_BUDGET = '.github/query-budget.json'

export function raisedQueryCeilings(
  before: Record<string, Count>,
  after: Record<string, Count>,
) {
  const raises: string[] = []
  for (const [operation, metrics] of Object.entries(after)) {
    for (const [metric, value] of Object.entries(metrics)) {
      const prior = before[operation]?.[metric]
      if (prior !== undefined && value > prior)
        raises.push(`${operation}.${metric}: ${prior} → ${value}`)
    }
  }
  return raises
}

/** The verdict and the report. */
export function judge({
  withoutReason,
  withReason,
  configuration,
  count,
  ceiling,
}: ReturnType<typeof readDiff> & {
  count: Count
  ceiling: Count
}) {
  const names = [...new Set([...Object.keys(count), ...Object.keys(ceiling)])]
  const above = names.filter((n) => (count[n] ?? 0) > (ceiling[n] ?? 0))
  const below = names.filter((n) => (count[n] ?? 0) < (ceiling[n] ?? 0))
  const output: string[] = []
  const list = (findings: Finding[]) => {
    for (const s of findings)
      output.push(`- \`${s.file}:${s.line}\` ${s.name}: \`${s.text}\``)
    output.push('')
  }
  if (above.length > 0) {
    output.push(
      '### Above the ceiling',
      '',
      `Remove the new suppression, or raise the ceiling in \`${CEILING_FILE}\` on purpose.`,
      '',
      ...above.map(
        (n) =>
          `- ${n}: ${count[n] ?? 0}, and the ceiling is ${ceiling[n] ?? 0}`,
      ),
      '',
    )
  }
  if (withoutReason.length > 0) {
    output.push(
      '### Suppressions without a reason',
      '',
      'Say why next to the directive.',
      '',
    )
    list(withoutReason)
  }
  if (withReason.length > 0) {
    output.push('### New suppressions', '')
    list(withReason)
  }
  if (configuration.size > 0) {
    output.push('### Auditor configuration changed', '')
    for (const [c, lines] of configuration)
      output.push(`- \`${c}\``, '', '```diff', ...lines, '```')
    output.push('')
  }
  if (below.length > 0)
    output.push(
      '',
      `The tree has fewer suppressions than the ceiling: lower in \`${CEILING_FILE}\` ${below
        .map((n) => `${n} to ${count[n] ?? 0}`)
        .join(', ')}.`,
    )
  if (output.length === 0)
    output.push(
      'No new suppression, the tree is at the ceiling, and no auditor configuration changed.',
    )
  const passes = above.length === 0 && withoutReason.length === 0
  return { passes, lines: output }
}

/** The `git grep` pattern that finds every candidate directive. */
const CANDIDATES =
  'oxlint-disable|eslint-disable|react-doctor-disable|@ts-expect-error|@ts-ignore|@ts-nocheck|@effect-diagnostics|fallow-ignore|(v8|c8|istanbul) ignore|use no memo'

if (import.meta.main) {
  const { values: options, positionals } = parseArgs({
    allowPositionals: true,
    options: { base: { type: 'string' }, target: { type: 'string' } },
  })
  const base = options.base ?? positionals[0] ?? 'origin/master'
  const target = options.target ?? 'HEAD'
  const run = (args: string[]) =>
    spawnSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  const git = (...args: string[]) => {
    const r = run(args)
    // `git grep` exits with 1 when it finds nothing.
    if (r.status !== 0 && !(args[0] === 'grep' && r.status === 1)) {
      console.error(`git ${args.join(' ')}: ${r.stderr.trim()}`)
      process.exit(1)
    }
    return r.stdout
  }
  const baseSha = git('rev-parse', '--verify', `${base}^{commit}`).trim()
  const targetSha = git('rev-parse', '--verify', `${target}^{commit}`).trim()
  const root = git('rev-parse', '--show-toplevel').trim()
  const diff = readDiff(
    git(
      'diff',
      '--unified=0',
      '--no-color',
      '--no-ext-diff',
      '--src-prefix=a/',
      '--dst-prefix=b/',
      `${baseSha}...${targetSha}`,
    ),
  )
  // The ceiling comes from the target.
  const ceiling: Count = JSON.parse(
    target === 'HEAD'
      ? readFileSync(join(root, CEILING_FILE), 'utf8')
      : git('show', `${targetSha}:${CEILING_FILE}`),
  ).ceiling
  const { passes, lines } = judge({
    ...diff,
    count: countInGrep(git('grep', '-n', '-E', CANDIDATES, targetSha)),
    ceiling,
  })
  if (diff.configuration.has(QUERY_BUDGET)) {
    const from = git('merge-base', baseSha, targetSha).trim()
    const budget = (ref: string): Record<string, Count> =>
      run(['cat-file', '-e', `${ref}:${QUERY_BUDGET}`]).status === 0
        ? JSON.parse(git('show', `${ref}:${QUERY_BUDGET}`))
        : {}
    const raises = raisedQueryCeilings(budget(from), budget(targetSha))
    if (raises.length)
      lines.push(
        '### Raised SQLite query ceilings',
        '',
        ...raises.map((line) => '- ' + line),
      )
  }
  const report = lines.join('\n')
  console.log(report)
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${report}\n`)
  process.exit(passes ? 0 : 1)
}
