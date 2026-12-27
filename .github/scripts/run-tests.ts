// Runs one test suite in CI and settles what failed (#2999, the owner's
// decision of 2026-12-22):
//
// - With up to 5 failing tests, each runs again alone, in a process of its
//   own (so an e2e gets a clean server), up to twice. More than 5 is a real
//   failure right away.
// - One that then passes is flaky and does not hold the run, unless the PR
//   changes the test's own file: whoever touched it fixes it there.
// - One that fails again also runs on the PR's base, when `--base` is given
//   (not an e2e, which would need the base's build).
//   Failing there too, it is not the PR's, and does not hold it.
//
// What it finds goes to `--out`, which `flaky-issues.ts` turns into issues.
// `--ran` says whether the suite ran to its end and which test files failed,
// for the PR's next run (`scripts/ci-record.ts`, #4261).
// A suite that breaks without naming a failing test (a crash, an unhandled
// error) stays red: there is nothing to run again.
//
//   node .github/scripts/run-tests.ts vitest --folder frontend \
//     [--name frontend] [--base origin/master] --out settled/frontend.json \
//     -- [the first run's own arguments]
//
// The suites are `vitest`, `e2e` (Playwright), `node` (the finder's
// `node --test`) and `kotlin` (Gradle). It imports only Node's own modules,
// so the nightly can take it from `master` into an older branch.
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { parseArgs, stripVTControlCharacters } from 'node:util'

export const MOST_FAILURES = 5
export const TRIES = 2

/** A failing test. `title` is `null` when the whole file failed. */
export type Failure = {
  /** From the repository's root. */
  file: string
  title: string | null
  /** Playwright's project; `null` in the other suites. */
  project: string | null
  /** Where the test starts, when the report says. */
  line: number | null
  error: string
}

/** How a test ran alone: `missing` when no test of that name ran. */
export type Again = 'passed' | 'failed' | 'missing'

export type Verdict =
  /** Failed, then passed alone. */
  | 'flaky'
  /** Flaky, in a file the PR changes: it holds the PR. */
  | 'flaky-in-this-change'
  /** Fails on the base too. */
  | 'broken-on-base'
  | 'real'

export type Outcome = Failure & { suite: string; verdict: Verdict }

const PASSES: ReadonlySet<Verdict> = new Set(['flaky', 'broken-on-base'])

const slash = (path: string) => path.replaceAll('\\', '/')
const escaped = (text: string) => text.replaceAll(/[$()*+.?[\\\]^{|}]/g, '\\$&')

/** `-t` for one Vitest test. The report joins its names with a space, and
 * `-t` compares with them joined by ` > ` (#3101). */
export const vitestName = (title: string) =>
  `^${escaped(title).replaceAll(' ', '( >)? ')}$`

/** An error as an issue shows it: without colors or our machines' paths, and
 * short. */
export function shortError(text: string, root: string): string {
  const lines = stripVTControlCharacters(text)
    .replaceAll(`file://${root}/`, '')
    .replaceAll(`${root}/`, '')
    .split('\n')
    .filter((line) => !/node_modules/.test(line))
  return lines.slice(0, 20).join('\n').slice(0, 2000).trim()
}

type VitestReport = {
  testResults: {
    name: string
    status: string
    message?: string
    assertionResults: {
      fullName: string
      status: string
      failureMessages?: string[] | null
    }[]
  }[]
}

export function vitestFailures(report: VitestReport, root: string): Failure[] {
  return report.testResults.flatMap((result): Failure[] => {
    const file = slash(relative(root, result.name))
    const failed = result.assertionResults.filter((a) => a.status === 'failed')
    const common = { file, project: null, line: null }
    if (failed.length === 0)
      return result.status === 'failed'
        ? [
            {
              ...common,
              title: null,
              error: shortError(result.message ?? '', root),
            },
          ]
        : []
    // The same test in two Vitest projects (two stores, two widths) runs
    // again in both.
    const byName = new Map(failed.map((a) => [a.fullName, a]))
    return [...byName.values()].map((a): Failure => ({
      ...common,
      title: a.fullName,
      error: shortError(a.failureMessages?.[0] ?? '', root),
    }))
  })
}

type PlaywrightSuite = {
  title: string
  suites?: PlaywrightSuite[]
  specs?: {
    title: string
    file: string
    line: number
    tests: {
      projectName: string
      status: string
      results: { errors?: { message?: string }[] }[]
    }[]
  }[]
}
type PlaywrightReport = {
  suites: PlaywrightSuite[]
  errors?: { message?: string }[]
}

export function playwrightFailures(
  report: PlaywrightReport,
  root: string,
): Failure[] {
  const inside = (suite: PlaywrightSuite): Failure[] => [
    ...(suite.specs ?? []).flatMap((spec) =>
      spec.tests
        .filter((test) => test.status === 'unexpected')
        .map((test) => ({
          file: `frontend/e2e/${slash(spec.file)}`,
          title: spec.title,
          project: test.projectName,
          line: spec.line,
          error: shortError(
            test.results.at(-1)?.errors?.[0]?.message ?? '',
            root,
          ),
        })),
    ),
    ...(suite.suites ?? []).flatMap(inside),
  ]
  return report.suites.flatMap(inside)
}

const unescapeXml = (text: string) =>
  text
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&#10;', '\n')
    .replaceAll('&amp;', '&')

/** The test cases of a JUnit report, Gradle's or Node's. */
export function junitCases(xml: string) {
  return [
    ...xml.matchAll(/<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g),
  ].map(([, attributes = '', body = '']) => {
    const attribute = (name: string) =>
      unescapeXml(
        new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attributes)?.[1] ?? '',
      )
    const failure = /<(?:failure|error)\b[^>]*>([\s\S]*?)<\/(?:failure|error)>/
    return {
      name: attribute('name'),
      classname: attribute('classname'),
      seconds: attribute('time') ? Number(attribute('time')) : null,
      file: attribute('file'),
      failed: /<(?:failure|error)\b/.test(body),
      skipped: /<skipped\b/.test(body),
      error: unescapeXml(failure.exec(body)?.[1] ?? ''),
    }
  })
}

/** Fork completion order and timings vary. Keep duplicate cases in both comparisons. */
export function kotlinReport(cases: ReturnType<typeof junitCases>) {
  const tests = cases
    .map(({ classname, name, failed, skipped, seconds }) => ({
      classname,
      name,
      result: failed ? 'failed' : skipped ? 'skipped' : 'passed',
      seconds,
    }))
    .sort((a, b) => {
      for (const key of ['classname', 'name', 'result'] as const) {
        if (a[key] < b[key]) return -1
        if (a[key] > b[key]) return 1
      }
      return 0
    })
  const hash = (rows: string[][]) =>
    createHash('sha256').update(JSON.stringify(rows)).digest('hex')
  return {
    identitiesHash: hash(tests.map((t) => [t.classname, t.name])),
    resultsHash: hash(tests.map((t) => [t.classname, t.name, t.result])),
    tests,
  }
}

/** What to do about each failure, from how it ran alone and on the base. */
export async function settle({
  suite,
  failures,
  changed,
  again,
  onBase,
}: {
  suite: string
  failures: Failure[]
  /** The files the PR changes. */
  changed: ReadonlySet<string>
  again: (failure: Failure, attempt: number) => Promise<Again>
  /** `null` without a base to compare with. */
  onBase: ((failure: Failure, attempt: number) => Promise<Again>) | null
}): Promise<Outcome[]> {
  const outcome = (failure: Failure, verdict: Verdict) => ({
    ...failure,
    suite,
    verdict,
  })
  if (failures.length > MOST_FAILURES)
    return failures.map((failure) => outcome(failure, 'real'))
  const outcomes: Outcome[] = []
  for (const failure of failures) {
    let passed = false
    for (let attempt = 1; attempt <= TRIES && !passed; attempt++)
      passed = (await again(failure, attempt)) === 'passed'
    if (passed) {
      outcomes.push(
        outcome(
          failure,
          changed.has(failure.file) ? 'flaky-in-this-change' : 'flaky',
        ),
      )
      continue
    }
    let broken = onBase !== null
    for (let attempt = 1; attempt <= TRIES && broken; attempt++)
      broken = (await onBase!(failure, attempt)) === 'failed'
    outcomes.push(outcome(failure, broken ? 'broken-on-base' : 'real'))
  }
  return outcomes
}

export const holds = (outcomes: readonly Outcome[]) =>
  outcomes.some(({ verdict }) => !PASSES.has(verdict))

const SAID: Record<Verdict, string> = {
  flaky:
    'passed alone, so it is flaky. It gets an issue and does not hold this run',
  'flaky-in-this-change':
    'passed alone, so it is flaky, and this PR changes its file: make it steady here',
  'broken-on-base':
    'fails on the base branch too. It gets an issue and does not hold this run',
  real: 'fails',
}

const nameOf = ({ file, title, project }: Failure) =>
  `\`${file}\`${title === null ? '' : ` › ${title}`}${project ? ` (${project})` : ''}`

export function report(suite: string, outcomes: readonly Outcome[]): string {
  return [
    `### Failing tests of ${suite}`,
    '',
    ...(outcomes.length > MOST_FAILURES
      ? [
          `More than ${MOST_FAILURES} tests failed, so none ran again: this is a real failure.`,
          '',
        ]
      : []),
    ...outcomes.map((o) => `- ${nameOf(o)}: ${SAID[o.verdict]}.`),
  ].join('\n')
}

/** Runs a command, showing its output, and gives it back too. */
async function run(
  command: string,
  args: readonly string[],
  cwd: string,
  env: Record<string, string> = {},
): Promise<{ code: number; output: string }> {
  console.log(`$ ${command} ${args.join(' ')}`)
  const child = spawn(command, args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  const keep = (to: NodeJS.WriteStream) => (data: Buffer) => {
    to.write(data)
    output = (output + String(data)).slice(-200_000)
  }
  child.stdout.on('data', keep(process.stdout))
  child.stderr.on('data', keep(process.stderr))
  const code = await new Promise<number>((done) => {
    child.on('error', () => done(127))
    child.on('close', (status) => done(status ?? 1))
  })
  return { code, output: stripVTControlCharacters(output) }
}

/** What a run gave: `broken` when something besides a test failed. */
type Ran = { code: number; failures: Failure[]; broken: boolean }

type Suite = {
  /** The first run, whole. */
  first: () => Promise<Ran>
  /** One test alone, in the checkout at `root`. */
  alone: (failure: Failure, attempt: number, root: string) => Promise<Again>
  /** Nothing runs on the base: it would need a build of its own. */
  headOnly?: true
  /** Readies a checkout of the base. */
  prepare?: (root: string) => Promise<void>
}

type Options = { root: string; folder: string; args: readonly string[] }

const readJson = <T>(file: string): T | null => {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T
  } catch {
    return null
  }
}

let kept: string | undefined
/** A new folder of this run's, which leaves with the process. */
function scratch() {
  if (!kept) {
    const folder = mkdtempSync(join(tmpdir(), 'run-tests-'))
    process.on('exit', () => rmSync(folder, { recursive: true, force: true }))
    kept = folder
  }
  return mkdtempSync(join(kept, 'part-'))
}

function vitest({ root, folder, args }: Options): Suite {
  // `--config` names the suite, and `--project` the part of it that failed,
  // so a test alone needs them too.
  const config = args.filter((arg) => /^--(config|project)=/.test(arg))
  const start = async (at: string, extra: readonly string[], file: string) => {
    const { code, output } = await run(
      'pnpm',
      [
        'exec',
        'vp',
        'test',
        'run',
        ...extra,
        '--reporter=default',
        '--reporter=json',
        `--outputFile.json=${file}`,
      ],
      join(at, folder),
    )
    return {
      code,
      // The JSON report does not carry them.
      unhandled: /^\s*Errors\s+\d+ errors?/m.test(output),
      report: readJson<VitestReport>(file),
    }
  }
  return {
    async first() {
      const file = join(root, folder, 'coverage/test-durations.json')
      rmSync(file, { force: true })
      const { code, unhandled, report } = await start(root, args, file)
      return {
        code,
        failures: report ? vitestFailures(report, root) : [],
        broken: unhandled || !report,
      }
    },
    async alone({ file, title }, _attempt, at) {
      if (!existsSync(join(at, file))) return 'missing'
      const local = slash(relative(join(at, folder), join(at, file)))
      const { code, unhandled, report } = await start(
        at,
        [
          local,
          ...config,
          ...(title === null ? [] : ['-t', vitestName(title)]),
        ],
        join(scratch(), 'report.json'),
      )
      if (!report) return 'failed'
      const ran = report.testResults
        .flatMap((result) => result.assertionResults)
        .filter((a) => a.status === 'passed' || a.status === 'failed')
      const fails = vitestFailures(report, at).length > 0
      if (ran.length === 0 && !fails) return 'missing'
      return code === 0 && !fails && !unhandled ? 'passed' : 'failed'
    },
  }
}

function e2e({ root, args }: Options): Suite {
  const folder = join(root, 'frontend')
  const start = async (
    extra: readonly string[],
    env: Record<string, string> = {},
  ) => {
    const file = join(scratch(), 'report.json')
    const { code } = await run(
      'pnpm',
      [
        'exec',
        'playwright',
        'test',
        '--retries=0',
        '--reporter=list,json',
        ...extra,
      ],
      folder,
      { ...env, PLAYWRIGHT_JSON_OUTPUT_FILE: file },
    )
    return { code, report: readJson<PlaywrightReport>(file) }
  }
  return {
    headOnly: true,
    async first() {
      const { code, report } = await start(args)
      return {
        code,
        failures: report ? playwrightFailures(report, root) : [],
        broken: !report || (report.errors?.length ?? 0) > 0,
      }
    },
    async alone({ file, title, project, line }, attempt) {
      const spec = file.slice('frontend/e2e/'.length)
      const { code, report } = await start(
        [
          `${spec}:${line}`,
          '--project',
          project!,
          '-g',
          escaped(title!),
          '--workers=1',
          '--trace=on',
          // The first run's folder keeps its screenshots.
          `--output=test-results/again-${spec}-${line}-${project}-${attempt}`,
        ],
        // Only this file's server.
        { E2E_SPECS: spec },
      )
      return code === 0 && report ? 'passed' : 'failed'
    },
  }
}

/** The finder's own tests: `node --test`, with a JUnit report. */
export function nodeTest({
  root,
  folder,
}: Pick<Options, 'root' | 'folder'>): Suite {
  const start = async (args: readonly string[], options: string) => {
    const file = join(scratch(), 'report.xml')
    const { code } = await run('pnpm', args, join(root, folder), {
      NODE_OPTIONS: `--test-reporter=spec --test-reporter-destination=stdout --test-reporter=junit --test-reporter-destination=${file} ${options}`,
    })
    const xml = existsSync(file) ? readFileSync(file, 'utf8') : null
    return { code, cases: xml === null ? null : junitCases(xml) }
  }
  return {
    async first() {
      const { code, cases } = await start(['run', 'test'], '')
      return {
        code,
        failures: (cases ?? [])
          .filter((test) => test.failed)
          .map((test) => ({
            file: slash(relative(root, resolve(root, folder, test.file))),
            title: test.name,
            project: null,
            line: null,
            error: shortError(test.error, root),
          })),
        broken: cases === null,
      }
    },
    async alone({ file, title }, _attempt, at) {
      if (!existsSync(join(at, file))) return 'missing'
      const report = join(scratch(), 'report.xml')
      const { code } = await run(
        'node',
        [
          '--test',
          `--test-name-pattern=^${escaped(title!)}$`,
          '--test-reporter=junit',
          `--test-reporter-destination=${report}`,
          join(at, file),
        ],
        join(at, folder),
      )
      const ran = existsSync(report)
        ? junitCases(readFileSync(report, 'utf8')).filter((t) => !t.skipped)
        : []
      if (ran.length === 0) return 'missing'
      return code === 0 ? 'passed' : 'failed'
    },
  }
}

const FINDER = 'packages/finder'
const KOTLIN_RESULTS = `${FINDER}/modules/finder-device/android/build/test-results/testDebugUnitTest`
const KOTLIN_TESTS = [
  // The torrent engine needs Go and the NDK, and no test loads it.
  '-PfinderNoEngine',
  ':finder-device:testDebugUnitTest',
  // Gradle does not see the golden files the tests read, so a result from its
  // cache may be an old one's.
  '--rerun',
]

function kotlin({ root }: Options): Suite {
  const cases = (at: string) => {
    const folder = join(at, KOTLIN_RESULTS)
    if (!existsSync(folder)) return []
    return readdirSync(folder)
      .filter((name) => name.endsWith('.xml'))
      .flatMap((name) => junitCases(readFileSync(join(folder, name), 'utf8')))
  }
  const clean = (at: string) =>
    rmSync(join(at, KOTLIN_RESULTS), { recursive: true, force: true })
  const sources = spawnSync('git', ['ls-files', '--', FINDER], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  }).stdout.split('\n')
  const sourceOf = (classname: string) => {
    const name = classname.split('.').at(-1)!.split('$')[0]
    return sources.find((path) => path.endsWith(`/${name}.kt`)) ?? classname
  }
  const gradle = (at: string, ...args: string[]) =>
    run('./gradlew', args, join(at, FINDER, 'android'))
  return {
    async first() {
      clean(root)
      const timing = process.env.KOTLIN_TIMING_FILE
      const start = performance.now()
      const prebuilt = await run(
        'pnpm',
        ['run', 'prebuild'],
        join(root, FINDER),
      )
      if (prebuilt.code !== 0)
        return { code: prebuilt.code, failures: [], broken: true }
      const gradleStart = performance.now()
      const { code } = await gradle(
        root,
        ...(timing ? ['--profile'] : []),
        '--init-script',
        join(root, FINDER, 'kotlin-forks.gradle'),
        ...KOTLIN_TESTS,
      )
      const end = performance.now()
      const ran = cases(root)
      // A retry deletes the XML and runs only the failed case.
      if (timing) {
        const report = kotlinReport(ran)
        writeFileSync(
          timing,
          JSON.stringify(
            {
              prebuildMs: Math.round(gradleStart - start),
              gradleMs: Math.round(end - gradleStart),
              exitCode: code,
              ...report,
            },
            null,
            2,
          ),
        )
        console.log(
          `Kotlin identities: ${report.identitiesHash}, results: ${report.resultsHash}`,
        )
      }
      console.log(`${ran.length} Kotlin tests ran.`)
      return {
        code,
        failures: ran
          .filter((test) => test.failed)
          .map((test) => ({
            file: sourceOf(test.classname),
            title: `${test.classname}.${test.name}`,
            project: null,
            line: null,
            error: shortError(test.error, root),
          })),
        broken: false,
      }
    },
    async alone({ title }, _attempt, at) {
      clean(at)
      const { code } = await gradle(at, ...KOTLIN_TESTS, '--tests', title!)
      if (cases(at).length === 0) return 'missing'
      return code === 0 ? 'passed' : 'failed'
    },
    async prepare(at) {
      await run('pnpm', ['run', 'prebuild'], join(at, FINDER))
    },
  }
}

const SUITES = { vitest, e2e, node: nodeTest, kotlin }

/** A checkout of `ref`, made on the first use. */
function baseCheckout(root: string, ref: string, suite: Suite) {
  let ready: Promise<string> | undefined
  const make = async () => {
    const at = join(scratch(), 'base')
    await run('git', ['worktree', 'add', '--detach', at, ref], root)
    await run('pnpm', ['install', '--frozen-lockfile'], at)
    await suite.prepare?.(at)
    return at
  }
  return {
    get: () => (ready ??= make()),
    async remove() {
      if (ready)
        await run('git', ['worktree', 'remove', '--force', await ready], root)
    },
  }
}

export function changedFiles(root: string, base: string): Set<string> {
  const diff = spawnSync(
    'git',
    ['diff', '--name-only', '--no-renames', `${base}...HEAD`],
    { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
  )
  if (diff.status !== 0) throw new Error(`git diff failed: ${diff.stderr}`)
  return new Set(diff.stdout.split('\n').filter(Boolean))
}

/** Runs the suite and gives the exit code. */
export async function runSuite({
  name,
  suite,
  root,
  base,
  out,
  ran,
}: {
  name: string
  suite: Suite
  root: string
  base: string | undefined
  out: string | undefined
  ran?: string | undefined
}): Promise<number> {
  const { code, failures, broken } = await suite.first()
  if (ran) {
    mkdirSync(dirname(ran), { recursive: true })
    writeFileSync(
      ran,
      JSON.stringify({
        suite: name,
        // One that broke without naming a test did not say what it tested.
        finished: code === 0 || (failures.length > 0 && !broken),
        // A flaky one too: it runs again next time.
        failed: [...new Set(failures.map(({ file }) => file))],
      }),
    )
  }
  if (code === 0) return 0
  if (failures.length === 0) return code
  const checkout =
    base && !suite.headOnly ? baseCheckout(root, base, suite) : null
  let outcomes: Outcome[]
  try {
    outcomes = await settle({
      suite: name,
      failures,
      changed: base ? changedFiles(root, base) : new Set(),
      again: (failure, attempt) => suite.alone(failure, attempt, root),
      onBase: checkout
        ? async (failure, attempt) =>
            suite.alone(failure, attempt, await checkout.get())
        : null,
    })
  } finally {
    await checkout?.remove()
  }
  const said = report(name, outcomes)
  console.log(`\n${said}`)
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${said}\n\n`)
  if (out) {
    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(out, JSON.stringify(outcomes, null, 2))
  }
  if (holds(outcomes)) return 1
  if (broken) {
    console.log('Something besides these tests failed: see the first run.')
    return code
  }
  return 0
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      folder: { type: 'string', default: '.' },
      name: { type: 'string' },
      base: { type: 'string' },
      out: { type: 'string' },
      ran: { type: 'string' },
    },
  })
  const [kind = '', ...args] = positionals
  if (!(kind in SUITES))
    throw new Error(
      `usage: run-tests.ts <${Object.keys(SUITES).join('|')}> [--folder <folder>] [--name <name>] [--base <ref>] [--out <file>] [--ran <file>] -- [arguments]`,
    )
  const root = resolve(import.meta.dirname, '../..')
  process.exit(
    await runSuite({
      name: values.name ?? kind,
      suite: SUITES[kind as keyof typeof SUITES]({
        root,
        folder: values.folder,
        args,
      }),
      root,
      base: values.base || undefined,
      out: values.out && resolve(values.out),
      ran: values.ran && resolve(values.ran),
    }),
  )
}
