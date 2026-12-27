import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vite-plus/test'

import { tempFolder } from '../../packages/engine/test/temp-folder.ts'
import {
  holds,
  junitCases,
  kotlinReport,
  nodeTest,
  playwrightFailures,
  runSuite,
  settle,
  shortError,
  vitestFailures,
  vitestName,
  type Again,
  type Failure,
} from './run-tests.ts'

const failure = (title: string, file = 'a.test.ts'): Failure => ({
  file,
  title,
  project: null,
  line: null,
  error: '',
})

/** Answers each test's runs in order. */
const answers = (runs: Record<string, Again[]>) => {
  const asked: string[] = []
  return {
    asked,
    run: async ({ title }: Failure) => {
      asked.push(title!)
      return runs[title!]!.shift()!
    },
  }
}

const settled = async (
  failures: Failure[],
  alone: Record<string, Again[]>,
  base: Record<string, Again[]> | null = null,
  changed: string[] = [],
) => {
  const again = answers(alone)
  const outcomes = await settle({
    suite: 's',
    failures,
    changed: new Set(changed),
    again: again.run,
    onBase: base && answers(base).run,
  })
  return {
    verdicts: outcomes.map(({ verdict }) => verdict),
    holds: holds(outcomes),
    asked: again.asked,
  }
}

describe('settle', () => {
  it('a test that passes alone is flaky and does not hold the run', async () => {
    expect(await settled([failure('t')], { t: ['passed'] })).toEqual({
      verdicts: ['flaky'],
      holds: false,
      asked: ['t'],
    })
  })

  it('gives it two tries', async () => {
    expect(await settled([failure('t')], { t: ['failed', 'passed'] })).toEqual({
      verdicts: ['flaky'],
      holds: false,
      asked: ['t', 't'],
    })
    expect(
      await settled([failure('t')], { t: ['failed', 'failed'] }),
    ).toMatchObject({ verdicts: ['real'], holds: true })
  })

  it('a flaky test in a file the PR changes holds it', async () => {
    expect(
      await settled([failure('t')], { t: ['passed'] }, {}, ['a.test.ts']),
    ).toMatchObject({ verdicts: ['flaky-in-this-change'], holds: true })
  })

  it('a test that fails on the base too does not hold the PR', async () => {
    const alone = () => ({ t: ['failed', 'failed'] satisfies Again[] })
    expect(
      await settled([failure('t')], alone(), { t: ['failed', 'failed'] }),
    ).toMatchObject({ verdicts: ['broken-on-base'], holds: false })
    expect(
      await settled([failure('t')], alone(), { t: ['failed', 'passed'] }),
    ).toMatchObject({ verdicts: ['real'], holds: true })
    // The PR brought it.
    expect(
      await settled([failure('t')], alone(), { t: ['missing'] }),
    ).toMatchObject({ verdicts: ['real'], holds: true })
  })

  it('one real failure holds the run, whatever the others are', async () => {
    expect(
      await settled([failure('f'), failure('r')], {
        f: ['passed'],
        r: ['failed', 'failed'],
      }),
    ).toMatchObject({ verdicts: ['flaky', 'real'], holds: true })
  })

  it('more than five failures are real, with nothing run again', async () => {
    const six = Array.from({ length: 6 }, (_, i) => failure(String(i)))
    const result = await settled(six, {})
    expect(result.holds).toBe(true)
    expect(result.asked).toEqual([])
  })
})

describe('what a run leaves for the next one (`--ran`)', () => {
  const ran = async (first: {
    code: number
    failures: Failure[]
    broken: boolean
  }) => {
    const root = tempFolder('run-tests-')
    const file = join(root, 'ran/a.json')
    await runSuite({
      name: 'frontend',
      suite: {
        first: async () => first,
        alone: async () => 'passed',
        headOnly: true,
      },
      root,
      base: undefined,
      out: undefined,
      ran: file,
    })
    return JSON.parse(readFileSync(file, 'utf8'))
  }

  it('names each failed file once, a flaky one too', async () => {
    const failures = [failure('one'), failure('two')]
    expect(await ran({ code: 1, failures, broken: false })).toEqual({
      suite: 'frontend',
      finished: true,
      failed: ['a.test.ts'],
    })
    expect(await ran({ code: 0, failures: [], broken: false })).toMatchObject({
      finished: true,
      failed: [],
    })
  })

  it('did not finish when something besides a test broke', async () => {
    expect(await ran({ code: 1, failures: [], broken: false })).toMatchObject({
      finished: false,
    })
    expect(
      await ran({ code: 1, failures: [failure('one')], broken: true }),
    ).toMatchObject({ finished: false, failed: ['a.test.ts'] })
  })
})

describe('a `node --test` alone', () => {
  /** A checkout whose `app/a.test.ts` is this. */
  const checkout = (source: string | null) => {
    const root = tempFolder('run-tests-')
    mkdirSync(join(root, 'app'))
    if (source !== null) writeFileSync(join(root, 'app/a.test.ts'), source)
    return root
  }
  const passes = `import { test } from 'node:test'\ntest('one', () => {})\n`
  const crashes = `import './not-there'\n${passes}`

  it('is the test of the checkout it is asked for, not the change’s', async () => {
    const root = checkout(crashes)
    const { alone } = nodeTest({ root, folder: 'app' })
    // What the report names when the file itself breaks.
    const broken = failure('a.test.ts', 'app/a.test.ts')
    expect(await alone(broken, 1, root)).toBe('failed')
    expect(await alone(broken, 1, checkout(crashes))).toBe('failed')
    expect(await alone(broken, 1, checkout(passes))).not.toBe('failed')
    expect(await alone(broken, 1, checkout(null))).toBe('missing')
    const one = failure('one', 'app/a.test.ts')
    expect(await alone(one, 1, checkout(passes))).toBe('passed')
  })
})

describe('the reports', () => {
  it("Vitest's: a failing test once, and a file that does not load", () => {
    const failed = {
      fullName: 'outer (x) fails',
      status: 'failed',
      failureMessages: ['Error: no\n    at /r/a.test.ts:2:1'],
    }
    expect(
      vitestFailures(
        {
          testResults: [
            {
              name: '/r/a.test.ts',
              status: 'failed',
              assertionResults: [failed],
            },
            {
              name: '/r/b.test.ts',
              status: 'failed',
              message: 'Cannot find module',
              assertionResults: [],
            },
            {
              name: '/r/c.test.ts',
              status: 'passed',
              assertionResults: [{ fullName: 'ok', status: 'passed' }],
            },
          ],
        },
        '/r',
      ),
    ).toEqual([
      {
        ...failure('outer (x) fails'),
        error: 'Error: no\n    at a.test.ts:2:1',
      },
      {
        ...failure('b', 'b.test.ts'),
        title: null,
        error: 'Cannot find module',
      },
    ])
  })

  it("Vitest's name finds the nested test again, and only it (#3101)", () => {
    const name = new RegExp(vitestName('ui/a.stories.tsx Phone (x) opens'))
    expect(name.test('ui/a.stories.tsx > Phone (x) opens')).toBe(true)
    expect(name.test('ui/a.stories.tsx > Phone (x) > opens')).toBe(true)
    expect(name.test('ui/a.stories.tsx > Phone (x) opens late')).toBe(false)
  })

  it("Playwright's: each project's failure, in nested groups", () => {
    const test = (projectName: string, status: string) => ({
      projectName,
      status,
      results: [{ errors: [{ message: 'boom' }] }],
    })
    expect(
      playwrightFailures(
        {
          suites: [
            {
              title: 'x.e2e.ts',
              suites: [
                {
                  title: 'group',
                  specs: [
                    {
                      title: 'opens',
                      file: 'x.e2e.ts',
                      line: 9,
                      tests: [
                        test('mobile', 'expected'),
                        test('desktop', 'unexpected'),
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
        '/r',
      ),
    ).toEqual([
      {
        file: 'frontend/e2e/x.e2e.ts',
        title: 'opens',
        project: 'desktop',
        line: 9,
        error: 'boom',
      },
    ])
  })

  it('compares Kotlin results across forks without counting timing or hiding skipped cases', () => {
    const cases = junitCases(`<testsuite>
      <testcase classname="B" name="same" time="0.125"><failure>private detail</failure></testcase>
      <testcase classname="A" name="same" time="0"/>
      <testcase classname="A" name="ignored"><skipped/></testcase>
    </testsuite>`)
    const report = kotlinReport(cases)
    expect(report.tests).toEqual([
      { classname: 'A', name: 'ignored', result: 'skipped', seconds: null },
      { classname: 'A', name: 'same', result: 'passed', seconds: 0 },
      { classname: 'B', name: 'same', result: 'failed', seconds: 0.125 },
    ])
    const reordered = kotlinReport(
      cases.toReversed().map((test) => ({ ...test, seconds: 1 })),
    )
    expect(reordered.resultsHash).toBe(report.resultsHash)
    const fixed = kotlinReport(
      cases.map((test) => ({ ...test, failed: false })),
    )
    expect(fixed.resultsHash).not.toBe(report.resultsHash)
    expect(fixed.identitiesHash).toBe(report.identitiesHash)
    expect(kotlinReport(cases.slice(1)).identitiesHash).not.toBe(
      report.identitiesHash,
    )
  })

  it("JUnit's: what passed, failed and was skipped", () => {
    const xml = `<testsuite><testcase name="a &lt; b" classname="p.T" time="1"/>
      <testcase name="c" classname="p.T"><failure message="m">p.Error: x &amp; y
at p.T</failure></testcase>
      <testcase name="d" classname="p.T"><skipped/></testcase></testsuite>`
    expect(
      junitCases(xml).map(({ name, failed, skipped, error }) => [
        name,
        failed,
        skipped,
        error,
      ]),
    ).toEqual([
      ['a < b', false, false, ''],
      ['c', true, false, 'p.Error: x & y\nat p.T'],
      ['d', false, true, ''],
    ])
  })

  it('an error is short, without colors or the frames of node_modules', () => {
    expect(
      shortError(
        '\u001B[31mno\u001B[39m\n at file:///r/a.ts:1\n at /r/node_modules/x.js',
        '/r',
      ),
    ).toBe('no\n at a.ts:1')
  })
})
