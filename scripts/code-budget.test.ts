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
  it('includes tracked shipped source, css and sql files in the three areas', () => {
    for (const file of [
      'frontend/src/ui/home.tsx',
      'frontend/src/styles.css',
      'frontend/src/platform/service-worker.js',
      'packages/engine/src/index.ts',
      'packages/engine/src/rebuild/schema/10_catalogo.sql',
      'packages/mcp-server/src/tools/recommend.ts',
    ])
      expect(isBudgetFile(file)).toBe(true)
  })

  it('excludes tests, stories, fixtures and test helper folders', () => {
    for (const file of [
      'frontend/src/ui/home.test.tsx',
      'frontend/src/ui/home.stories.tsx',
      'frontend/src/ui/billboard.fixture.ts',
      'frontend/src/platform/storybook/axe.ts',
      'frontend/test/finder.ts',
      'packages/engine/test/rebuild.test.ts',
      'packages/engine/test/fixture.ts',
      'packages/mcp-server/test/connect.ts',
      'packages/mcp-server/test/recommend.test.ts',
    ])
      expect(isBudgetFile(file)).toBe(false)
  })

  it('excludes generated routeTree.gen.ts, non-code assets, and files outside the three areas', () => {
    for (const file of [
      'frontend/src/routeTree.gen.ts',
      'frontend/src/ui/favicon.svg',
      'frontend/src/ui/app-icon-192.png',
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
  it('aggregates LOC per area and total, without tests', () => {
    const measured = measureTree([
      { path: 'frontend/src/ui/a.tsx', content: 'a\nb\nc\n' },
      { path: 'frontend/src/ui/a.test.tsx', content: 'ignored\n'.repeat(9) },
      {
        path: 'frontend/src/routeTree.gen.ts',
        content: 'ignored\n'.repeat(50),
      },
      { path: 'packages/engine/src/index.ts', content: 'export {}\n' },
      { path: 'packages/engine/test/a.test.ts', content: '1\n2\n' },
      { path: 'packages/mcp-server/src/a.ts', content: '1\n2\n3\n4\n' },
      { path: 'README.md', content: 'docs\n' },
    ])
    expect(measured.areas['frontend/src']).toEqual({ loc: 3 })
    expect(measured.areas['packages/engine/src']).toEqual({ loc: 1 })
    expect(measured.areas['packages/mcp-server']).toEqual({ loc: 4 })
    expect(measured.total).toEqual({ loc: 8 })
  })
})

describe('judgeBudget', () => {
  const baseline: CodeBudget = {
    areas: {
      'frontend/src': { loc: 10000 },
      'packages/engine/src': { loc: 10000 },
      'packages/mcp-server': { loc: 10000 },
    },
    total: { loc: 30000 },
  }

  it('passes when at baseline or within +2% / -10% band', () => {
    const within: CodeBudget = {
      areas: {
        'frontend/src': { loc: 10200 },
        'packages/engine/src': { loc: 9000 },
        'packages/mcp-server': { loc: 10000 },
      },
      total: { loc: 29200 },
    }
    const result = judgeBudget({ actual: within, ceiling: baseline })
    expect(result.passes).toBe(true)
    expect(result.over).toEqual([])
    expect(result.tighten).toEqual([])
  })

  it('fails when LOC exceeds ceiling by more than 2%', () => {
    const grown: CodeBudget = {
      ...baseline,
      areas: { ...baseline.areas, 'frontend/src': { loc: 10201 } },
    }
    const result = judgeBudget({ actual: grown, ceiling: baseline })
    expect(result.passes).toBe(false)
    expect(result.over).toEqual([
      { scope: 'frontend/src', actual: 10201, ceiling: 10000 },
    ])
    expect(result.report).toContain('above ceiling')
  })

  it('fails when LOC drops more than 10% below ceiling without tightening', () => {
    const shrunk: CodeBudget = {
      areas: { ...baseline.areas, 'packages/mcp-server': { loc: 8999 } },
      total: { loc: 28999 },
    }
    const result = judgeBudget({ actual: shrunk, ceiling: baseline })
    expect(result.passes).toBe(false)
    expect(result.tighten).toHaveLength(1)
    expect(result.report).toContain('.github/code-budget.json')
    expect(result.report).toContain('packages/mcp-server')
  })

  it('covers the three shipped areas', () => {
    expect(AREAS).toEqual([
      'frontend/src',
      'packages/engine/src',
      'packages/mcp-server',
    ])
  })
})
