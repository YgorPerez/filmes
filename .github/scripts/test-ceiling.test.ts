import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import {
  ceilingOf,
  judgeDurations,
  readDurations,
  runCeiling,
  withRerun,
} from './test-ceiling.ts'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'

describe('readDurations', () => {
  it('gives each file of a Vitest JSON report its time, relative to the root', () => {
    const report = {
      testResults: [
        {
          name: '/repo/packages/engine/test/evaluate.test.ts',
          startTime: 1_000,
          endTime: 13_250,
        },
        {
          name: 'C:\\repo\\frontend\\src\\ui\\cover.test.tsx',
          startTime: 2_000,
          endTime: 2_400,
        },
      ],
    }
    expect(readDurations(report, '/repo')).toEqual([
      { file: 'packages/engine/test/evaluate.test.ts', seconds: 12.25 },
    ])
    expect(readDurations(report, 'C:\\repo')).toEqual([
      { file: 'frontend/src/ui/cover.test.tsx', seconds: 0.4 },
    ])
  })
})

describe('judgeDurations', () => {
  it('a file outside the list passes up to 20 s', () => {
    const { passes } = judgeDurations({
      durations: [{ file: 'frontend/src/a.test.ts', seconds: 19.9 }],
      ceiling: {},
    })
    expect(passes).toBe(true)
  })

  it('a file outside the list fails above 20 s, naming the file and its time', () => {
    const { passes, lines } = judgeDurations({
      durations: [{ file: 'frontend/src/a.test.ts', seconds: 22.31 }],
      ceiling: {},
    })
    expect(passes).toBe(false)
    expect(lines.join('\n')).toContain(
      '`frontend/src/a.test.ts`: 22.4 s, and the ceiling is 20 s',
    )
  })

  it('a listed file passes up to its own time and fails above it', () => {
    const ceiling = { 'packages/engine/test/evaluate.test.ts': 40 }
    expect(
      judgeDurations({
        durations: [
          { file: 'packages/engine/test/evaluate.test.ts', seconds: 39.5 },
        ],
        ceiling,
      }).passes,
    ).toBe(true)
    const { passes, lines } = judgeDurations({
      durations: [
        { file: 'packages/engine/test/evaluate.test.ts', seconds: 45 },
      ],
      ceiling,
    })
    expect(passes).toBe(false)
    expect(lines.join('\n')).toContain(
      '`packages/engine/test/evaluate.test.ts`: 45 s, and the ceiling is 40 s',
    )
  })

  it('every ceiling has 10% of slack (#1190)', () => {
    const judge = (seconds: number) =>
      judgeDurations({
        durations: [{ file: 'frontend/src/a.test.ts', seconds }],
        ceiling: {},
      }).passes
    expect(judge(22)).toBe(true)
    expect(judge(22.1)).toBe(false)
  })

  it('a listed file that got faster passes and asks to lower its time', () => {
    const { passes, lines } = judgeDurations({
      durations: [
        { file: 'packages/engine/test/evaluate.test.ts', seconds: 3 },
      ],
      ceiling: { 'packages/engine/test/evaluate.test.ts': 40 },
    })
    expect(passes).toBe(true)
    expect(lines.join('\n')).toContain(
      'take `packages/engine/test/evaluate.test.ts` out of the list',
    )
  })

  it('a listed file still above 20 s but faster asks to lower its time to the whole second', () => {
    const { lines } = judgeDurations({
      durations: [
        { file: 'packages/mcp-server/test/admin.test.ts', seconds: 21.2 },
      ],
      ceiling: { 'packages/mcp-server/test/admin.test.ts': 30 },
    })
    expect(lines.join('\n')).toContain(
      'lower `packages/mcp-server/test/admin.test.ts` to 22',
    )
  })

  it('a listed file the suite no longer runs asks to take it out', () => {
    const { passes, lines } = judgeDurations({
      durations: [],
      ceiling: { 'packages/engine/test/gone.test.ts': 9 },
    })
    expect(passes).toBe(true)
    expect(lines.join('\n')).toContain(
      'take `packages/engine/test/gone.test.ts` out of the list',
    )
  })

  it('half of a suite does not ask for the other half’s files to leave the list', () => {
    const { lines } = judgeDurations({
      durations: [{ file: 'frontend/src/a.test.ts', seconds: 3 }],
      ceiling: { 'frontend/src/a.test.ts': 40, 'frontend/src/b.test.ts': 40 },
      shard: true,
    })
    expect(lines.join('\n')).toContain('take `frontend/src/a.test.ts` out')
    expect(lines.join('\n')).not.toContain('b.test.ts')
  })
})

describe('ceilingOf', () => {
  const ceiling = {
    'packages/engine/test/rebuild.test.ts': 45,
    'packages/mcp-server/test/person.test.ts': 14,
    'frontend/src/ui/person.test.tsx': 36,
    'scripts/verify-push.test.ts': 18,
  }

  it('the engine’s report alone reads only the engine’s listed files (#1192)', () => {
    expect(
      ceilingOf(
        ceiling,
        ['/repo/packages/engine/coverage/test-durations.json'],
        '/repo',
      ),
    ).toEqual({ 'packages/engine/test/rebuild.test.ts': 45 })
  })

  it('the root’s report is the root scripts’, not every package’s', () => {
    expect(
      ceilingOf(
        ceiling,
        [
          '/repo/coverage/test-durations.json',
          '/repo/frontend/coverage/test-durations.json',
        ],
        '/repo',
      ),
    ).toEqual({
      'frontend/src/ui/person.test.tsx': 36,
      'scripts/verify-push.test.ts': 18,
    })
  })
})

describe('runCeiling', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  /** A clone with the list and one report of a file that took `seconds`. */
  function clone(seconds: number) {
    const root = tempFolder('ceiling')
    mkdirSync(join(root, '.github'))
    writeFileSync(join(root, '.github/test-ceiling.json'), '{"ceiling":{}}')
    const report = join(root, 'report.json')
    const name = join(root, 'a.test.ts')
    writeFileSync(
      report,
      JSON.stringify({
        testResults: [{ name, startTime: 0, endTime: seconds * 1000 }],
      }),
    )
    return { root, report }
  }

  it('without a report, says how to call it and exits with 2', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(runCeiling({ reports: [], root: '/repo' })).toBe(2)
    expect(error).toHaveBeenCalledWith(expect.stringContaining('Usage'))
  })

  it('exits with 0 when every file is within its ceiling', () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const { root, report } = clone(1)
    expect(runCeiling({ reports: [report], root })).toBe(0)
  })

  it('exits with 1 above the ceiling, and writes the step summary', () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const { root, report } = clone(23)
    const summary = join(root, 'summary.md')
    const rerun = () => [{ file: 'a.test.ts', seconds: 23.2 }]
    expect(runCeiling({ reports: [report], root, summary, rerun })).toBe(1)
    const written = readFileSync(summary, 'utf8')
    expect(written).toContain('`a.test.ts`: 23 s')
    expect(written).toContain('Ran again, alone')
  })

  it('a file above the ceiling once and within it alone passes (#1190)', () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const { root, report } = clone(25)
    const asked: string[][] = []
    const rerun = (files: string[]) => {
      asked.push(files)
      return [{ file: 'a.test.ts', seconds: 12 }]
    }
    expect(runCeiling({ reports: [report], root, rerun })).toBe(0)
    expect(asked).toEqual([['a.test.ts']])
  })

  it('a file that gives no time the second time keeps its first verdict', () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const { root, report } = clone(25)
    expect(runCeiling({ reports: [report], root, rerun: () => [] })).toBe(1)
  })
})

describe('withRerun', () => {
  it('takes the slowest of a file’s second runs, and never above the first', () => {
    const first = [
      { file: 'a.test.ts', seconds: 9 },
      { file: 'b.test.ts', seconds: 1 },
    ]
    // The engine runs a file once per store.
    const again = [
      { file: 'a.test.ts', seconds: 2 },
      { file: 'a.test.ts', seconds: 4 },
    ]
    expect(withRerun(first, again)).toEqual([
      { file: 'a.test.ts', seconds: 4 },
      { file: 'b.test.ts', seconds: 1 },
    ])
  })
})
