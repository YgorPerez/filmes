// Diff-based code-health comparison (map #1725, ticket #1755), adapted from
// `b2c-next` (its ADR-0044). Compares `fallow health`, `fallow dead-code`, and
// React Doctor between merge-base and HEAD, failing only when HEAD is worse.
//
// Plain `node` runs the scripts that import this, so it uses only erasable
// TypeScript syntax.

export const REVIEWED_LABEL = 'code-health-reviewed'

/** The part of `fallow health --format json` the comparison reads. */
export interface HealthJson {
  health_score: { penalties: Record<string, number> }
  vital_signs: { functions_over_60_loc_per_k: number; p95_fan_in: number }
  file_scores: { path: string; fan_in: number }[]
  findings: {
    path: string
    name: string
    crap?: number
  }[]
}

/** The part of `react-doctor --json` the comparison reads. */
export interface DoctorJson {
  diagnostics: { filePath: string; plugin: string; rule: string }[]
}

/** A package's code health, in the terms the comparison uses. */
export interface CodeHealth {
  penalties: Record<string, number>
  functionsOver60PerThousand: number
  /** The tree's fan-in limit, `max(p95, 10)`, which the coupling penalty
   * uses. */
  fanInLimit: number
  /** Each file's fan-in, test/storybook harnesses left out. */
  fanIns: Map<string, number>
  /** Each `fallow dead-code` finding, keyed without line/column position. */
  deadCode: Map<string, { count: number; description: string }>
  /** Each React Doctor rule, with the files it fires in and how often. */
  doctor: Map<string, Map<string, number>>
  /** Functions at or over the CRAP limit, by file and name. */
  overCrapLimit: Map<string, { count: number; crap: number }>
}

const DOCS_OR_TESTS = [
  /(\.md$|^docs\/|^\.claude\/|^\.agents\/)/,
  /\.(test|spec|stories)\.tsx?$/,
  /^frontend\/e2e\//,
  /^packages\/[^/]+\/test\//,
  /^tests\//,
]

const ROOT_CONFIG = [
  /^pnpm-(lock|workspace)\.yaml$/,
  /^package\.json$/,
  /^tsconfig[^/]*\.json$/,
  /^vite\.config\.ts$/,
  /^\.github\/workflows\//,
  /^scripts\/(check-)?code-health\.ts$/,
]

/** Which packages to measure for a diff, or `skip` when nothing needs measuring. */
export function codeHealthTargets(files: readonly string[]): {
  frontend: boolean
  engine: boolean
  skip?: string
} {
  const relevant = files.filter(
    (file) => !DOCS_OR_TESTS.some((pattern) => pattern.test(file)),
  )
  if (relevant.length === 0)
    return {
      frontend: false,
      engine: false,
      skip: 'only docs or tests changed',
    }
  const all = relevant.some((file) =>
    ROOT_CONFIG.some((pattern) => pattern.test(file)),
  )
  const frontend = all || relevant.some((file) => file.startsWith('frontend/'))
  const engine =
    all || relevant.some((file) => file.startsWith('packages/engine/'))
  if (!frontend && !engine)
    return {
      frontend: false,
      engine: false,
      skip: 'nothing in frontend or packages/engine changed',
    }
  return { frontend, engine, skip: undefined }
}

/** Penalties the explicit rules below already cover, and `hotspots`, which
 * reads git history: the base extracted with `git archive` has none. */
const COVERED_PENALTIES = new Set(['coupling', 'unit_size', 'hotspots'])

const TEST_HARNESS = /^(src\/platform\/storybook\/|test\/)/

const NOT_FINDINGS = new Set([
  'kind',
  'schema_version',
  'version',
  'elapsed_ms',
  'total_issues',
  'entry_points',
  'summary',
  'workspace_diagnostics',
  'next_steps',
  '_meta',
])

const POSITION = new Set([
  'finding_id',
  'line',
  'col',
  'span_start',
  'specifier_col',
  'actions',
])

function withoutPosition(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutPosition)
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !POSITION.has(key))
      .map(([key, inner]) => [key, withoutPosition(inner)]),
  )
}

function increment<K>(map: Map<K, number>, key: K) {
  map.set(key, (map.get(key) ?? 0) + 1)
}

const NAMING_FIELDS = [
  'path',
  'from_path',
  'to_path',
  'package_name',
  'export_name',
  'component_name',
  'prop_name',
  'member_name',
]

function describeFinding(category: string, item: unknown) {
  const fields: Record<string, unknown> =
    item !== null && typeof item === 'object' ? { ...item } : {}
  const names = NAMING_FIELDS.flatMap((field) =>
    typeof fields[field] === 'string' ? [`\`${fields[field]}\``] : [],
  )
  return `${category.replaceAll('_', ' ')}: ${names.length > 0 ? names.join(' ') : JSON.stringify(withoutPosition(item))}`
}

function readDeadCode(json: Record<string, unknown>) {
  const findings = new Map<string, { count: number; description: string }>()
  for (const [category, items] of Object.entries(json)) {
    if (NOT_FINDINGS.has(category) || !Array.isArray(items)) continue
    for (const item of items) {
      const key = `${category} ${JSON.stringify(withoutPosition(item))}`
      const finding = findings.get(key) ?? {
        count: 0,
        description: describeFinding(category, item),
      }
      findings.set(key, { ...finding, count: finding.count + 1 })
    }
  }
  return findings
}

function readOverCrapLimit(findings: HealthJson['findings']) {
  const functions = new Map<string, { count: number; crap: number }>()
  for (const { path, name, crap } of findings) {
    if (crap === undefined) continue
    const key = `\`${path}\` \`${name}\``
    const known = functions.get(key) ?? { count: 0, crap: 0 }
    functions.set(key, {
      count: known.count + 1,
      crap: Math.max(known.crap, crap),
    })
  }
  return functions
}

function readDoctor(json?: DoctorJson) {
  const rules = new Map<string, Map<string, number>>()
  for (const { filePath, plugin, rule } of json?.diagnostics ?? []) {
    const name = `${plugin}/${rule}`
    const files = rules.get(name) ?? new Map<string, number>()
    increment(files, filePath)
    rules.set(name, files)
  }
  return rules
}

export function readCodeHealth({
  health,
  deadCode,
  doctor,
}: {
  health: HealthJson
  deadCode: Record<string, unknown>
  doctor?: DoctorJson
}): CodeHealth {
  return {
    penalties: health.health_score.penalties,
    functionsOver60PerThousand: health.vital_signs.functions_over_60_loc_per_k,
    fanInLimit: Math.max(health.vital_signs.p95_fan_in, 10),
    fanIns: new Map(
      health.file_scores
        .filter(({ path }) => !TEST_HARNESS.test(path))
        .map(({ path, fan_in }) => [path, fan_in]),
    ),
    deadCode: readDeadCode(deadCode),
    doctor: readDoctor(doctor),
    overCrapLimit: readOverCrapLimit(health.findings),
  }
}

const total = (files: Map<string, number>) =>
  [...files.values()].reduce((sum, count) => sum + count, 0)

/** What got worse from `base` to `head`, one sentence each with the fix.
 * Empty when nothing did. */
export function regressions(base: CodeHealth, head: CodeHealth): string[] {
  const found: string[] = []

  const coupled = (tree: CodeHealth) =>
    [...tree.fanIns]
      .filter(([, fanIn]) => fanIn > base.fanInLimit)
      .map(([file]) => file)
      .sort()
  const coupledAtBase = new Set(coupled(base))
  const coupledAtHead = coupled(head)
  const newlyCoupled = coupledAtHead.filter((file) => !coupledAtBase.has(file))
  if (newlyCoupled.length > 0)
    found.push(
      `coupling: ${newlyCoupled.map((file) => `\`${file}\``).join(', ')} now ${newlyCoupled.length === 1 ? 'has' : 'have'} a fan-in above max(p95, 10). Put what is new in a small module that only its users import, not in one that many files import.`,
    )
  else if (coupledAtHead.length > coupledAtBase.size)
    found.push(
      `coupling: the files above the fan-in limit went from ${coupledAtBase.size} to ${coupledAtHead.length}.`,
    )

  if (head.functionsOver60PerThousand > base.functionsOver60PerThousand)
    found.push(
      `size: functions over 60 lines went from ${base.functionsOver60PerThousand} to ${head.functionsOver60PerThousand} per thousand. Split the function that grew past 60 lines.`,
    )

  for (const [name, value] of Object.entries(head.penalties)) {
    const before = base.penalties[name] ?? 0
    if (value > before && !COVERED_PENALTIES.has(name))
      found.push(
        `the fallow \`${name}\` penalty went from ${before} to ${value}.`,
      )
  }

  const newDeadCode = [...head.deadCode].flatMap(
    ([key, { count, description }]) =>
      count > (base.deadCode.get(key)?.count ?? 0) ? [description] : [],
  )
  if (newDeadCode.length > 0)
    found.push(
      `dead code: ${newDeadCode.length} new \`fallow dead-code\` finding(s). Remove the export or the file, or use it:\n${newDeadCode.map((description) => `  - ${description}`).join('\n')}`,
    )

  for (const [rule, files] of head.doctor) {
    const before = base.doctor.get(rule) ?? new Map<string, number>()
    if (total(files) <= total(before)) continue
    const grewIn = [...files].flatMap(([file, count]) =>
      count > (before.get(file) ?? 0) ? [`\`${file}\``] : [],
    )
    found.push(
      `React Doctor \`${rule}\`: ${total(before)} to ${total(files)}${grewIn.length > 0 ? `, more in ${grewIn.join(', ')}` : ''}.`,
    )
  }

  const crapCount = (tree: CodeHealth) =>
    [...tree.overCrapLimit.values()].reduce((sum, { count }) => sum + count, 0)
  if (crapCount(head) > crapCount(base)) {
    const newlyOver = [...head.overCrapLimit].flatMap(
      ([key, { count, crap }]) =>
        count > (base.overCrapLimit.get(key)?.count ?? 0)
          ? [`  - ${key} (CRAP ${crap})`]
          : [],
    )
    found.push(
      `CRAP: functions at or over the limit went from ${crapCount(base)} to ${crapCount(head)}. CRAP grows with complexity and falls with test coverage: cover the function with tests, or split it:\n${newlyOver.join('\n')}`,
    )
  }

  return found
}

/** The report the job prints and posts, and whether it passes. A person's
 * label lets a regression through; nothing else does. */
export function codeHealthReport({
  found,
  labels,
}: {
  found: string[]
  labels: readonly string[]
}) {
  if (found.length === 0)
    return {
      passed: true,
      report:
        '### Code health\n\nNothing got worse than at the merge base: fallow health, fallow dead-code and React Doctor.',
    }
  const reviewed = labels.includes(REVIEWED_LABEL)
  const list = found.map((sentence) => `- ${sentence}`).join('\n')
  return {
    passed: reviewed,
    report: reviewed
      ? `### Code health\n\nWorse than at the merge base, and a person accepted it with the \`${REVIEWED_LABEL}\` label:\n\n${list}`
      : `### Code health\n\nWorse than at the merge base:\n\n${list}\n\nFix these, or, if the regression is deliberate, a person adds the \`${REVIEWED_LABEL}\` label. No agent adds it.`,
  }
}
