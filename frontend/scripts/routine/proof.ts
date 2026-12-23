// Whether a test failed before the fix and passes after it (#2933): the fix's tests run twice in the sandbox, over
// the commit it started from and over the fix. The agent's own word for it is not asked.

import { mkdirSync, rmSync } from 'node:fs'
import { basename, join } from 'node:path'
import { isTest, runnerOf, type Change } from './gate.ts'
import { discard, runInSandbox, type Sandbox } from './sandbox.ts'
import { inTurn, type Repository } from './workspace.ts'

const MINUTE = 60_000
const RESULTS = '/tmp/results'
/** Runs with every fix of what the site serves: no e2e runs again until it is
 * merged. */
const SMOKE = 'login.e2e.ts'

type Results = Map<string, 'passed' | 'failed'>

type Ran = { results: Results; said: string }

type Runner = {
  cwd: string
  command: readonly string[]
  env?: Record<string, string>
  /** Prints the results the command wrote. */
  read: readonly string[]
  parse: (text: string) => [string, boolean][]
}

type Suite = {
  title: string
  suites?: Suite[]
  specs?: { title: string; ok: boolean; tests: { projectName: string }[] }[]
}

const vitest = (text: string): [string, boolean][] => {
  const { testResults } = JSON.parse(text) as {
    testResults: {
      name: string
      assertionResults: { fullName: string; status: string }[]
    }[]
  }
  return testResults.flatMap(({ name, assertionResults }) =>
    assertionResults
      .filter(({ status }) => status === 'passed' || status === 'failed')
      .map(({ fullName, status }): [string, boolean] => [
        `${basename(name)}: ${fullName}`,
        status === 'passed',
      ]),
  )
}

const playwright = (text: string): [string, boolean][] => {
  const inside = (suite: Suite): [string, boolean][] => [
    ...(suite.specs ?? []).map(({ title, ok, tests }): [string, boolean] => [
      `${suite.title}: ${title} (${tests.map((t) => t.projectName).join()})`,
      ok,
    ]),
    ...(suite.suites ?? []).flatMap(inside),
  ]
  return (JSON.parse(text) as { suites: Suite[] }).suites.flatMap(inside)
}

const junit = (text: string): [string, boolean][] =>
  [
    ...text.matchAll(/<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g),
  ].flatMap(([, attributes = '', body = '']) => {
    if (body.includes('<skipped')) return []
    const name = /\bname="([^"]*)"/.exec(attributes)?.[1] ?? ''
    return [[name, !/<(failure|error)\b/.test(body)]]
  })

const cat = ['cat', RESULTS]

/** The folder of the package a Vitest file is in. */
const packageOf = (path: string) =>
  /^(frontend|packages\/[^/]+)\//.exec(path)?.[1] ?? '.'

const kotlinRunner = (kotlin: readonly string[]): Runner => ({
  cwd: 'packages/finder',
  command: [
    'bash',
    '-c',
    'pnpm run prebuild && cd android && exec ./gradlew --offline --no-daemon -PfinderNoEngine :finder-device:testDebugUnitTest "$@"',
    'gradle',
    ...kotlin.flatMap((name) => ['--tests', `*.${name}`]),
  ],
  env: { JAVA_HOME: '/usr/lib/jvm/java-21-openjdk-amd64' },
  read: [
    'bash',
    '-c',
    `cat modules/finder-device/android/build/test-results/testDebugUnitTest/TEST-*.xml`,
  ],
  parse: junit,
})

/** What runs these files, one entry for each command. */
function runnersFor(paths: readonly string[]): Runner[] {
  const of = (kind: string) => paths.filter((path) => runnerOf(path) === kind)
  const runners: Runner[] = []
  const unit = Map.groupBy(of('vitest'), packageOf)
  for (const [folder, files] of unit)
    runners.push({
      cwd: folder,
      command: [
        'pnpm',
        'exec',
        'vp',
        'test',
        'run',
        ...files.map((file) => file.slice(folder.length + 1)),
        '--reporter=default',
        '--reporter=json',
        `--outputFile=${RESULTS}`,
      ],
      read: cat,
      parse: vitest,
    })
  if (of('node').length > 0)
    runners.push({
      cwd: '.',
      command: [
        'node',
        '--test',
        '--test-reporter=spec',
        '--test-reporter-destination=stdout',
        '--test-reporter=junit',
        `--test-reporter-destination=${RESULTS}`,
        ...of('node'),
      ],
      read: cat,
      parse: junit,
    })
  const e2e = of('e2e').map((file) => basename(file))
  if (e2e.length > 0)
    runners.push({
      cwd: 'frontend',
      command: ['pnpm', 'exec', 'playwright', 'test', '--reporter=list,json'],
      env: {
        E2E_SPECS: e2e.join(' '),
        PLAYWRIGHT_JSON_OUTPUT_NAME: RESULTS,
      },
      read: cat,
      parse: playwright,
    })
  const kotlin = of('kotlin').map((file) => basename(file, '.kt'))
  if (kotlin.length > 0) runners.push(kotlinRunner(kotlin))
  return runners
}

/** One runner's results and the end of what it said. */
async function ran(
  sandbox: Sandbox,
  { cwd, command, env, read, parse }: Runner,
) {
  rmSync(join(sandbox.layer, 'tmp', 'results'), { force: true })
  const ended = await runInSandbox(sandbox, {
    cwd,
    command,
    ...(env && { env }),
    timeoutMs: 25 * MINUTE,
  })
  const said = `${ended.output}\n${ended.errors}`.slice(-4000)
  // Stopped for its time: what it had written is not the whole.
  if (ended.code === null) return { said, results: [] }
  const written = await runInSandbox(sandbox, {
    cwd,
    command: read,
    timeoutMs: MINUTE,
  })
  try {
    return { said, results: written.code === 0 ? parse(written.output) : [] }
  } catch {
    // A run that broke left no results: nothing is proven by it.
    return { said, results: [] }
  }
}

async function resultsOf(sandbox: Sandbox, runners: readonly Runner[]) {
  const all = await inTurn(runners, (runner) => ran(sandbox, runner))
  const results: Results = new Map()
  for (const [name, passed] of all.flatMap((one) => one.results))
    // Two of one name: the failure is what counts.
    if (results.get(name) !== 'failed')
      results.set(name, passed ? 'passed' : 'failed')
  return { results, said: all.map(({ said }) => said).join('') }
}

/** The runtime version of the app, which changes with its native code: an
 * APK of another one takes no update from the site. */
async function runtimeOf(sandbox: Sandbox) {
  const { output, code, errors } = await runInSandbox(sandbox, {
    cwd: 'packages/finder',
    command: [
      'pnpm',
      'exec',
      'expo-updates',
      'runtimeversion:resolve',
      '--platform',
      'android',
    ],
    timeoutMs: 5 * MINUTE,
  })
  if (code !== 0) throw new Error(`runtime version: ${errors.slice(-500)}`)
  return (JSON.parse(output) as { runtimeVersion: string }).runtimeVersion
}

export type Proof = {
  /** The tests that failed before and pass after. */
  tests: string[]
  problems: string[]
  /** The fix changes the app's native code, so it needs an APK. */
  native: boolean
}

/** What the results of the two sides do not prove. */
function resultProblems(
  is: Ran,
  was: Ran,
  { served, tests }: { served: boolean; tests: string[] },
) {
  const problems: string[] = []
  if ([...is.results.values()].includes('failed'))
    problems.push(`a test fails with the fix:\n${is.said}`)
  if (served && ![...is.results.keys()].some((name) => name.startsWith(SMOKE)))
    problems.push(`${SMOKE} did not run with the fix:\n${is.said}`)
  if (tests.length === 0)
    problems.push(
      `no test failed before the fix and passes after it. Before:\n${was.said}`,
    )
  return problems
}

/** Runs the tests of `fix` before and after it. `folder` is emptied. */
export async function prove(
  workspace: Repository,
  folder: string,
  { base, fix, changes }: { base: string; fix: string; changes: Change[] },
): Promise<Proof> {
  discard(folder)
  const at = async (name: string, paths: readonly string[]) => {
    const layer = join(folder, name)
    mkdirSync(layer, { recursive: true })
    const sandbox = { checkout: workspace.checkout, layer }
    await workspace.place(fix, paths, sandbox)
    return sandbox
  }
  const kept = changes.filter(({ status }) => status !== 'D')
  const paths = kept.map(({ path }) => path)
  const [before, after] = await Promise.all([
    at('before', paths.filter(isTest)),
    at('after', paths),
  ])
  const gone = changes.filter(({ status }) => status === 'D')
  if (gone.length > 0)
    await runInSandbox(after, {
      command: ['rm', '-f', '--', ...gone.map(({ path }) => path)],
      timeoutMs: MINUTE,
    })
  if ((await workspace.git('rev-parse', 'HEAD')) !== base)
    throw new Error('the clone is not at the commit the fix started from')
  const runners = runnersFor(paths)
  const sides = [before, after]
  const served = paths.some((path) => !path.startsWith('packages/finder/'))
  const withSmoke = runnersFor([
    ...new Set([...paths, `frontend/e2e/${SMOKE}`]),
  ])
  const [was, is] = (await inTurn(sides, (side) =>
    resultsOf(side, side === after && served ? withSmoke : runners),
  )) as [Ran, Ran]
  const tests = [...is.results]
    .filter(
      ([name, now]) => now === 'passed' && was.results.get(name) === 'failed',
    )
    .map(([name]) => name)
  const problems = resultProblems(is, was, { served, tests })
  const check = await runInSandbox(after, {
    command: ['pnpm', 'exec', 'vp', 'check'],
    timeoutMs: 15 * MINUTE,
  })
  if (check.code !== 0)
    problems.push(
      `\`vp check\` fails:\n${`${check.output}\n${check.errors}`.slice(-4000)}`,
    )
  const app = paths.some((path) => path.startsWith('packages/finder/'))
  const runtimes = new Set(app ? await inTurn(sides, runtimeOf) : [])
  return { tests, problems, native: runtimes.size > 1 }
}
