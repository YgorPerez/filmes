import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vite-plus/test'
import {
  formatBundleReport,
  importPath,
  judgeBundle,
  measureBundle,
  runBundleBudget,
  type BundleMetrics,
} from './bundle-budget.ts'
import { tempFolder } from '../packages/engine/test/temp-folder.ts'

function withTempDir(run: (dir: string) => void) {
  run(tempFolder('bundle-budget-test'))
}

describe('measureBundle', () => {
  it('measures raw and gzip bytes for JS, CSS, entry chunk, largest chunk, and count', () => {
    withTempDir((dir) => {
      const assets = join(dir, 'public', 'assets')
      const server = join(dir, 'server')
      mkdirSync(assets, { recursive: true })
      mkdirSync(server, { recursive: true })

      const entryContent = 'console.log("entry");'.repeat(100)
      const largeContent = 'export const x = "big chunk payload";'.repeat(200)
      const smallContent = 'export const y = 1;'
      const cssContent = 'body { color: red; margin: 0; }'.repeat(50)

      writeFileSync(join(assets, 'index-abc123.js'), entryContent)
      writeFileSync(join(assets, 'route-def456.js'), largeContent)
      writeFileSync(join(assets, 'tiny-ghi789.js'), smallContent)
      writeFileSync(join(assets, 'styles-jkl012.css'), cssContent)
      // The TV's page is counted apart (#4020).
      writeFileSync(join(assets, 'tv-page-mno345.js'), largeContent.repeat(2))
      writeFileSync(join(assets, 'tv-page-pqr678.css'), cssContent)
      // Non-JS/CSS files are ignored.
      writeFileSync(join(assets, 'font-xyz.woff2'), 'binary-font-data')
      writeFileSync(
        join(server, '_tanstack-start-manifest_v-123.mjs'),
        'scripts: [{ attrs: { type: "module", src: "/assets/index-abc123.js" } }]',
      )

      const metrics = measureBundle(assets)
      const entryBuf = Buffer.from(entryContent)
      const largeBuf = Buffer.from(largeContent)
      const smallBuf = Buffer.from(smallContent)
      const cssBuf = Buffer.from(cssContent)

      expect(metrics).toEqual({
        totalJsRaw: entryBuf.length + largeBuf.length + smallBuf.length,
        totalJsGzip:
          gzipSync(entryBuf).length +
          gzipSync(largeBuf).length +
          gzipSync(smallBuf).length,
        totalCssGzip: gzipSync(cssBuf).length,
        entryJsRaw: entryBuf.length,
        entryJsGzip: gzipSync(entryBuf).length,
        largestJsRaw: largeBuf.length,
        largestJsGzip: gzipSync(largeBuf).length,
        jsChunkCount: 3,
        tvPageJsRaw: largeBuf.length * 2,
        tvPageJsGzip: gzipSync(largeContent.repeat(2)).length,
        tvPageCssGzip: gzipSync(cssBuf).length,
      })
    })
  })

  it('falls back to main-/index- filename when no server manifest exists', () => {
    withTempDir((dir) => {
      const assets = join(dir, 'assets')
      mkdirSync(assets, { recursive: true })
      writeFileSync(join(assets, 'main-111.js'), 'const main = 1;')
      writeFileSync(join(assets, 'other-222.js'), 'const other = 2;'.repeat(50))

      const metrics = measureBundle(assets)
      expect(metrics.entryJsRaw).toBe(Buffer.byteLength('const main = 1;'))
      expect(metrics.largestJsRaw).toBe(
        Buffer.byteLength('const other = 2;'.repeat(50)),
      )
      expect(metrics.jsChunkCount).toBe(2)
    })
  })
})

const BASELINE: BundleMetrics = {
  totalJsRaw: 1_000_000,
  totalJsGzip: 300_000,
  totalCssGzip: 20_000,
  entryJsRaw: 200_000,
  entryJsGzip: 60_000,
  largestJsRaw: 200_000,
  largestJsGzip: 60_000,
  jsChunkCount: 40,
  tvPageJsRaw: 60_000,
  tvPageJsGzip: 24_000,
  tvPageCssGzip: 1_300,
}

describe('judgeBundle', () => {
  it('passes when all metrics are within the 3% growth margin and above the 10% tighten floor', () => {
    const measured: BundleMetrics = {
      ...BASELINE,
      totalJsRaw: 1_025_000, // +2.5%
      totalCssGzip: 18_400, // -8%
      jsChunkCount: 41, // +2.5%
    }
    const verdict = judgeBundle(measured, BASELINE)
    expect(verdict.passes).toBe(true)
    expect(verdict.regressions).toEqual([])
    expect(verdict.needsTighten).toEqual([])
  })

  it('fails when any metric exceeds ceiling * 1.03', () => {
    const measured: BundleMetrics = {
      ...BASELINE,
      entryJsGzip: 62_000, // +3.33%
    }
    const verdict = judgeBundle(measured, BASELINE)
    expect(verdict.passes).toBe(false)
    expect(verdict.regressions).toHaveLength(1)
    expect(verdict.regressions[0]?.key).toBe('entryJsGzip')
  })

  it('fails when a metric drops more than 10% below ceiling without tightening', () => {
    const measured: BundleMetrics = {
      ...BASELINE,
      totalJsGzip: 260_000, // -13.3%
    }
    const verdict = judgeBundle(measured, BASELINE)
    expect(verdict.passes).toBe(false)
    expect(verdict.needsTighten).toHaveLength(1)
    expect(verdict.needsTighten[0]?.key).toBe('totalJsGzip')
  })

  it('does not require tightening when ceiling is already tiny or zero', () => {
    const tinyCeiling: BundleMetrics = {
      ...BASELINE,
      totalCssGzip: 200,
      jsChunkCount: 3,
    }
    const measured: BundleMetrics = {
      ...BASELINE,
      totalCssGzip: 0,
      jsChunkCount: 1,
    }
    const verdict = judgeBundle(measured, tinyCeiling)
    expect(verdict.passes).toBe(true)
    expect(verdict.needsTighten).toEqual([])
  })
})

describe('formatBundleReport & runBundleBudget', () => {
  it('renders a markdown table and appends it to GITHUB_STEP_SUMMARY', () => {
    withTempDir((dir) => {
      const assets = join(dir, 'assets')
      mkdirSync(assets, { recursive: true })
      const js = 'export const a = 1;'.repeat(200)
      writeFileSync(join(assets, 'index-aaa.js'), js)
      const measured = measureBundle(assets)
      const budgetPath = join(dir, 'bundle-budget.json')
      writeFileSync(
        budgetPath,
        JSON.stringify({ readme: 'test', ceiling: measured }, null, 2),
      )
      const summaryPath = join(dir, 'summary.md')

      const code = runBundleBudget({
        assetsDir: assets,
        budgetPath,
        summaryPath,
      })

      expect(code).toBe(0)
      const summary = readFileSync(summaryPath, 'utf8')
      expect(summary).toContain('### Bundle size budget')
      expect(summary).toContain(
        '| Metric | Ceiling | Current | Delta | Status |',
      )
      expect(summary).toContain('Total JS (gzip)')
    })
  })

  it('includes regression and tighten guidance in the markdown report', () => {
    const measured: BundleMetrics = {
      ...BASELINE,
      entryJsRaw: 220_000,
      totalCssGzip: 16_000,
    }
    const verdict = judgeBundle(measured, BASELINE)
    const report = formatBundleReport(measured, BASELINE, verdict)
    expect(report).toContain('FAIL')
    expect(report).toContain('TIGHTEN')
    expect(report).toContain('.github/bundle-budget.json')
  })
})

describe('importPath', () => {
  const chunks = (dir: string, words: string) => {
    writeFileSync(
      join(dir, 'loading-aaaaaaaa.js'),
      'import{a}from"./words-bbbbbbbb.js";',
    )
    writeFileSync(join(dir, 'words-bbbbbbbb.js'), words)
    writeFileSync(join(dir, 'player-cccccccc.js'), 'export const b=1;')
  }

  it('names the chunks between two that import each other', () => {
    withTempDir((dir) => {
      chunks(dir, 'import{b}from"./player-cccccccc.js";')
      expect(importPath(dir, 'loading', 'player')).toEqual([
        'loading',
        'words',
        'player',
      ])
    })
  })

  it('ignores a chunk that is only loaded later', () => {
    withTempDir((dir) => {
      chunks(dir, 'const b=()=>import("./player-cccccccc.js");')
      expect(importPath(dir, 'loading', 'player')).toBeUndefined()
    })
  })
})
