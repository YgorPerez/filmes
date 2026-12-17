import { describe, expect, it } from 'vite-plus/test'
import {
  type CodeHealth,
  codeHealthReport,
  codeHealthTargets,
  type DoctorJson,
  type HealthJson,
  readCodeHealth,
  regressions,
  renamedFiles,
} from './code-health.ts'

const emptyHealth = (
  overrides: Partial<{
    functions: number
    penalties: Record<string, number>
    functions_over_60_loc_per_k: number
    p95_fan_in: number
    file_scores: { path: string; fan_in: number }[]
    findings: { path: string; name: string; crap?: number }[]
  }> = {},
): HealthJson => ({
  summary: { functions_analyzed: overrides.functions ?? 1000 },
  health_score: {
    penalties: {
      coupling: 0,
      unit_size: 0,
      hotspots: 0,
      duplication: 0,
      ...overrides.penalties,
    },
  },
  vital_signs: {
    functions_over_60_loc_per_k: overrides.functions_over_60_loc_per_k ?? 10,
    p95_fan_in: overrides.p95_fan_in ?? 12,
  },
  file_scores: overrides.file_scores ?? [],
  findings: overrides.findings ?? [],
})

const makeHealth = (
  health: HealthJson = emptyHealth(),
  deadCode: Record<string, unknown> = {},
  doctor?: DoctorJson,
): CodeHealth => readCodeHealth({ health, deadCode, doctor })

describe('codeHealthTargets', () => {
  it('skips docs-only and tests-only diffs', () => {
    expect(
      codeHealthTargets([
        'README.md',
        'docs/adr/0001.md',
        'frontend/src/ui/home.test.tsx',
        'frontend/src/ui/home.stories.tsx',
        'frontend/e2e/home.e2e.ts',
        'packages/engine/test/rebuild.test.ts',
        'tests/fixture/catalogo/filmes.csv',
      ]),
    ).toEqual({
      frontend: false,
      engine: false,
      skip: 'only docs or tests changed',
    })
  })

  it('targets only frontend when only frontend source changed', () => {
    expect(codeHealthTargets(['frontend/src/ui/home.tsx'])).toEqual({
      frontend: true,
      engine: false,
      skip: undefined,
    })
  })

  it('targets only engine when only engine source changed', () => {
    expect(
      codeHealthTargets(['packages/engine/src/recommendation/rank.ts']),
    ).toEqual({
      frontend: false,
      engine: true,
      skip: undefined,
    })
  })

  it('targets both when root config or both packages changed', () => {
    expect(codeHealthTargets(['pnpm-lock.yaml'])).toEqual({
      frontend: true,
      engine: true,
      skip: undefined,
    })
    expect(
      codeHealthTargets([
        'frontend/src/ui/home.tsx',
        'packages/engine/src/index.ts',
      ]),
    ).toEqual({
      frontend: true,
      engine: true,
      skip: undefined,
    })
  })

  it('skips when only unrelated scripts or mcp-server changed', () => {
    expect(codeHealthTargets(['scripts/affected.ts'])).toEqual({
      frontend: false,
      engine: false,
      skip: 'nothing in frontend or packages/engine changed',
    })
  })
})

describe('regressions', () => {
  it('returns empty when nothing got worse', () => {
    const base = makeHealth()
    const head = makeHealth()
    expect(regressions(base, head)).toEqual([])
  })

  it('flags newly coupled files above base fan-in limit', () => {
    const base = makeHealth(
      emptyHealth({
        p95_fan_in: 12,
        file_scores: [{ path: 'src/ui/a.tsx', fan_in: 12 }],
      }),
    )
    const head = makeHealth(
      emptyHealth({
        p95_fan_in: 12,
        file_scores: [{ path: 'src/ui/a.tsx', fan_in: 13 }],
      }),
    )
    expect(regressions(base, head)).toEqual([
      expect.stringContaining('coupling: `src/ui/a.tsx`'),
    ])
  })

  it('reads fan-in from the production graph, where tests do not import', () => {
    const read = (fan_in: number, production: number) =>
      readCodeHealth({
        health: emptyHealth({
          p95_fan_in: 12,
          file_scores: [{ path: 'src/platform/engine.ts', fan_in }],
        }),
        coupling: emptyHealth({
          p95_fan_in: 12,
          file_scores: [{ path: 'src/platform/engine.ts', fan_in: production }],
        }),
        deadCode: {},
      })
    // Ten test files now import it; the shipped importers stay at 11.
    expect(regressions(read(11, 11), read(21, 11))).toEqual([])
    expect(regressions(read(11, 11), read(12, 13))).toEqual([
      expect.stringContaining('coupling: `src/platform/engine.ts`'),
    ])
  })

  it('tracks moves within a package but flags newly high fan-in after a move', () => {
    const moves = renamedFiles(
      'R089\0frontend/a.ts\0frontend/b.ts\0R100\0other/c.ts\0frontend/c.ts\0',
      'frontend',
    )
    const file = (path: string, fan_in: number) =>
      makeHealth(emptyHealth({ file_scores: [{ path, fan_in }] }))
    const head = file('b.ts', 13)
    expect(regressions(file('a.ts', 13), head, moves)).toEqual([])
    expect(regressions(file('a.ts', 12), head, moves)).toHaveLength(1)
    expect(regressions(file('a.ts', 13), file('b.ts', 14), moves)).toHaveLength(
      1,
    )
    expect(moves.size).toBe(1)
  })

  it('distinguishes a smaller denominator from possible long-function growth', () => {
    const from = (functions: number, rate: number) =>
      makeHealth(emptyHealth({ functions, functions_over_60_loc_per_k: rate }))
    const base = from(18648, 15.1)
    expect(regressions(base, from(16729, 16.7))).toEqual([])
    expect(regressions(base, from(16729, 16.9))).toHaveLength(1)
  })

  it('flags higher functions_over_60_loc_per_k and non-covered penalties', () => {
    const base = makeHealth(
      emptyHealth({
        functions_over_60_loc_per_k: 10,
        penalties: { duplication: 0, hotspots: 0 },
      }),
    )
    const head = makeHealth(
      emptyHealth({
        functions_over_60_loc_per_k: 11,
        penalties: { duplication: 1.5, hotspots: 5 },
      }),
    )
    const found = regressions(base, head)
    expect(found).toHaveLength(2)
    expect(found[0]).toContain('size: functions over 60 lines')
    expect(found[1]).toContain('`duplication` penalty')
  })

  it('flags new dead-code findings regardless of line movement', () => {
    const base = makeHealth(emptyHealth(), {
      unused_exports: [
        { path: 'src/a.ts', export_name: 'old', line: 10, col: 0 },
      ],
    })
    const head = makeHealth(emptyHealth(), {
      unused_exports: [
        { path: 'src/a.ts', export_name: 'old', line: 25, col: 0 },
        { path: 'src/b.ts', export_name: 'added', line: 3, col: 0 },
      ],
    })
    const found = regressions(base, head)
    expect(found).toHaveLength(1)
    expect(found[0]).toContain('`src/b.ts` `added`')
    expect(found[0]).not.toContain('old')
  })

  it('flags increased React Doctor rule counts', () => {
    const base = makeHealth(emptyHealth(), {}, { diagnostics: [] })
    const head = makeHealth(
      emptyHealth(),
      {},
      {
        diagnostics: [
          {
            filePath: 'src/ui/home.tsx',
            plugin: 'react',
            rule: 'no-effect-fetch',
          },
        ],
      },
    )
    expect(regressions(base, head)).toEqual([
      expect.stringContaining('React Doctor `react/no-effect-fetch`: 0 to 1'),
    ])
  })

  it('flags increased CRAP findings', () => {
    const base = makeHealth(emptyHealth({ findings: [] }))
    const head = makeHealth(
      emptyHealth({
        findings: [{ path: 'src/ui/big.tsx', name: 'Big', crap: 120 }],
      }),
    )
    expect(regressions(base, head)).toEqual([
      expect.stringContaining('CRAP: functions at or over the limit'),
    ])
  })
})

describe('codeHealthReport', () => {
  it('passes only when there are no regressions', () => {
    expect(codeHealthReport([]).passed).toBe(true)
    const result = codeHealthReport(['dead code: 1 new finding'])
    expect(result.passed).toBe(false)
    expect(result.report).toContain('dead code: 1 new finding')
  })
})
