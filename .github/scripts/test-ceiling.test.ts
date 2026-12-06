import { describe, expect, it } from 'vite-plus/test'
import { judgeDurations, readDurations } from './test-ceiling.ts'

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
  it('a file outside the list passes up to 5 s', () => {
    const { passes } = judgeDurations({
      durations: [{ file: 'frontend/src/a.test.ts', seconds: 4.9 }],
      ceiling: {},
    })
    expect(passes).toBe(true)
  })

  it('a file outside the list fails above 5 s, naming the file and its time', () => {
    const { passes, lines } = judgeDurations({
      durations: [{ file: 'frontend/src/a.test.ts', seconds: 7.31 }],
      ceiling: {},
    })
    expect(passes).toBe(false)
    expect(lines.join('\n')).toContain(
      '`frontend/src/a.test.ts`: 7.4 s, and the ceiling is 5 s',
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
        { file: 'packages/engine/test/evaluate.test.ts', seconds: 41 },
      ],
      ceiling,
    })
    expect(passes).toBe(false)
    expect(lines.join('\n')).toContain(
      '`packages/engine/test/evaluate.test.ts`: 41 s, and the ceiling is 40 s',
    )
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

  it('a listed file still above 5 s but faster asks to lower its time to the whole second', () => {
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
})
