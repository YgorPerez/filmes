import { describe, expect, it } from 'vite-plus/test'
import config from '../vite.config.ts'
import {
  AREAS,
  type CodeBudget,
  countLines,
  isBudgetFile,
  judgeBudget,
  measureTree,
} from './code-budget.ts'

it('measures LOC at 80 columns without wider overrides', () => {
  const { fmt } = config
  expect(fmt?.printWidth).toBe(80)
  for (const { options } of fmt?.overrides ?? [])
    expect(options?.printWidth ?? 80).toBeLessThanOrEqual(80)
})

describe('isBudgetFile', () => {
  it('includes tracked source, test, story, css and sql files in the four areas', () => {
    for (const file of [
      'frontend/src/ui/home.tsx',
      'frontend/src/ui/home.stories.tsx',
      'frontend/src/ui/home.test.tsx',
      'frontend/src/styles.css',
      'frontend/src/platform/service-worker.js',
      'packages/engine/src/index.ts',
      'packages/engine/src/rebuild/schema/10_catalogo.sql',
      'packages/engine/test/rebuild.test.ts',
      'packages/mcp-server/src/tools/recommend.ts',
      'packages/mcp-server/test/recommend.test.ts',
    ])
      expect(isBudgetFile(file)).toBe(true)
  })

  it('excludes generated routeTree.gen.ts, non-code assets, and files outside the four areas', () => {
    for (const file of [
      'frontend/src/routeTree.gen.ts',
      'frontend/src/ui/favicon.svg',
      'frontend/src/ui/app-icon-192.png',
      'packages/engine/test/golden/x.jsonl.gz',
      'packages/engine/test/evaluation/__snapshots__/evaluate.test.ts.snap',
      'packages/mcp-server/package.json',
      'scripts/code-budget.ts',
      'README.md',
    ])
      expect(isBudgetFile(file)).toBe(false)
  })
})

describe('countLines', () => {
  it('counts lines like wc -l and handles empty or no-trailing-newline files', () => {
    expect(countLines('')).toBe(0)
    expect(countLines('one')).toBe(1)
    expect(countLines('one\n')).toBe(1)
    expect(countLines('one\ntwo\n')).toBe(2)
    expect(countLines('one\ntwo')).toBe(2)
  })
})

describe('measureTree', () => {
  it('aggregates files and LOC per area and total', () => {
    const measured = measureTree([
      { path: 'frontend/src/ui/a.tsx', content: 'a\nb\nc\n' },
      {
        path: 'frontend/src/routeTree.gen.ts',
        content: 'ignored\n'.repeat(50),
      },
      { path: 'packages/engine/src/index.ts', content: 'export {}\n' },
      { path: 'packages/engine/test/a.test.ts', content: '1\n2\n' },
      { path: 'packages/mcp-server/src/a.ts', content: '1\n2\n3\n4\n' },
      { path: 'README.md', content: 'docs\n' },
    ])
    expect(measured.areas['frontend/src']).toEqual({ files: 1, loc: 3 })
    expect(measured.areas['packages/engine/src']).toEqual({ files: 1, loc: 1 })
    expect(measured.areas['packages/engine/test']).toEqual({ files: 1, loc: 2 })
    expect(measured.areas['packages/mcp-server']).toEqual({ files: 1, loc: 4 })
    expect(measured.total).toEqual({ files: 4, loc: 10 })
  })
})

describe('judgeBudget', () => {
  const baseline: CodeBudget = {
    areas: {
      'frontend/src': { files: 100, loc: 10000 },
      'packages/engine/src': { files: 100, loc: 10000 },
      'packages/engine/test': { files: 100, loc: 10000 },
      'packages/mcp-server': { files: 100, loc: 10000 },
    },
    total: { files: 400, loc: 40000 },
  }

  it('passes when at baseline or within +2% / -10% band', () => {
    const within: CodeBudget = {
      areas: {
        'frontend/src': { files: 102, loc: 10200 },
        'packages/engine/src': { files: 90, loc: 9000 },
        'packages/engine/test': { files: 100, loc: 10000 },
        'packages/mcp-server': { files: 100, loc: 10000 },
      },
      total: { files: 392, loc: 39200 },
    }
    const result = judgeBudget({ actual: within, ceiling: baseline })
    expect(result.passes).toBe(true)
    expect(result.over).toEqual([])
    expect(result.tighten).toEqual([])
  })

  it('fails when files or LOC exceed ceiling by more than 2%', () => {
    const grown: CodeBudget = {
      ...baseline,
      areas: {
        ...baseline.areas,
        'frontend/src': { files: 103, loc: 10201 },
      },
      total: { files: 403, loc: 40201 },
    }
    const result = judgeBudget({ actual: grown, ceiling: baseline })
    expect(result.passes).toBe(false)
    expect(result.over).toHaveLength(2)
    expect(result.report).toContain('frontend/src')
    expect(result.report).toContain('above ceiling')
  })

  it('fails when files or LOC drop more than 10% below ceiling without tightening', () => {
    const shrunk: CodeBudget = {
      ...baseline,
      areas: {
        ...baseline.areas,
        'packages/engine/test': { files: 89, loc: 8999 },
      },
      total: { files: 389, loc: 38999 },
    }
    const result = judgeBudget({ actual: shrunk, ceiling: baseline })
    expect(result.passes).toBe(false)
    expect(result.tighten).toHaveLength(2)
    expect(result.report).toContain('.github/code-budget.json')
    expect(result.report).toContain('packages/engine/test')
  })

  it('covers all four areas', () => {
    expect(AREAS).toEqual([
      'frontend/src',
      'packages/engine/src',
      'packages/engine/test',
      'packages/mcp-server',
    ])
  })
})
