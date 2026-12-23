import { describe, expect, it } from 'vite-plus/test'
import config from '../vite.config.ts'
import {
  type CodeSize,
  countLines,
  isShippedFile,
  measureTree,
  sizeReport,
} from './code-size.ts'

it('measures LOC at 80 columns without wider overrides', () => {
  const { fmt } = config
  expect(fmt?.printWidth).toBe(80)
  for (const { options } of fmt?.overrides ?? [])
    expect(options?.printWidth ?? 80).toBeLessThanOrEqual(80)
})

describe('isShippedFile', () => {
  it('includes tracked shipped source, css and sql files in the three areas', () => {
    for (const file of [
      'frontend/src/ui/home.tsx',
      'frontend/src/styles.css',
      'frontend/src/platform/service-worker.js',
      'packages/engine/src/index.ts',
      'packages/engine/src/rebuild/schema/10_catalogo.sql',
      'packages/mcp-server/src/tools/recommend.ts',
    ])
      expect(isShippedFile(file)).toBe(true)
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
      expect(isShippedFile(file)).toBe(false)
  })

  it('excludes generated routeTree.gen.ts, non-code assets, and files outside the three areas', () => {
    for (const file of [
      'frontend/src/routeTree.gen.ts',
      'frontend/src/ui/favicon.svg',
      'frontend/src/ui/app-icon-192.png',
      'packages/mcp-server/package.json',
      'scripts/code-size.ts',
      'README.md',
    ])
      expect(isShippedFile(file)).toBe(false)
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

describe('sizeReport', () => {
  const size = (frontend: number, engine: number): CodeSize => ({
    areas: {
      'frontend/src': { loc: frontend },
      'packages/engine/src': { loc: engine },
      'packages/mcp-server': { loc: 5 },
    },
    total: { loc: frontend + engine + 5 },
  })

  it('shows what grew and what shrank, and leaves out the rest', () => {
    const report = sizeReport(size(100, 50), size(130, 50))
    expect(report).toContain('| `frontend/src` | 100 | 130 | +30 |')
    expect(report).toContain('| total | 155 | 185 | +30 |')
    expect(report).not.toContain('packages/engine/src')
    expect(sizeReport(size(100, 50), size(90, 50))).toContain('| -10 |')
  })

  it('says nothing when nothing changed size', () => {
    expect(sizeReport(size(1, 1), size(1, 1))).toBe('')
  })
})
