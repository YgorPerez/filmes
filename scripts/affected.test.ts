import { readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import {
  E2E_BY_AREA,
  planForDiff,
  SLOW_ENGINE_TESTS,
  SMOKE_E2E,
} from './affected.ts'

describe('planForDiff', () => {
  it('runs the engine for a SQLite budget edit alone', () => {
    expect(planForDiff(['.github/query-budget.json']).vitest).toEqual([
      'packages/engine',
    ])
  })

  it('an app file runs only the app Vitest', () => {
    expect(planForDiff(['frontend/src/ui/home.tsx'])).toMatchObject({
      full: null,
      vitest: ['frontend'],
    })
  })

  it('the engine package also runs the app and the MCP server, which import it', () => {
    expect(planForDiff(['packages/engine/src/index.ts']).vitest).toEqual([
      'frontend',
      'packages/engine',
      'packages/mcp-server',
    ])
  })

  it('the MCP server runs only its own tests', () => {
    expect(
      planForDiff(['packages/mcp-server/src/tools/recommend.ts']),
    ).toMatchObject({
      vitest: ['packages/mcp-server'],
    })
  })

  it("config/ and the fixture data run the engine's and the MCP server's tests", () => {
    for (const file of [
      'config/weights.toml',
      'tests/fixture/dados/people/ana.md',
    ])
      expect({ file, ...planForDiff([file]) }).toMatchObject({
        file,
        vitest: ['packages/engine', 'packages/mcp-server'],
      })
  })

  it("Markdown a package's tests read is data: it runs that package's tests", () => {
    expect(
      planForDiff(['packages/mcp-server/test/fixture/note.md']),
    ).toMatchObject({
      vitest: ['packages/mcp-server'],
    })
  })

  it("the engine's fixture also runs the engine's and the MCP server's tests", () => {
    // The MCP server's tests run the engine on the same fixture.
    expect(planForDiff(['tests/fixture/catalogo/filmes.csv'])).toMatchObject({
      vitest: ['packages/engine', 'packages/mcp-server'],
    })
  })

  it('the root scripts and the CI scripts run the root Vitest', () => {
    expect(
      planForDiff(['scripts/verify-push.ts', '.github/scripts/x.ts']).vitest,
    ).toEqual(['.'])
  })

  it('text runs nothing', () => {
    expect(
      planForDiff(['README.md', 'docs/x.md', '.claude/x.md']),
    ).toMatchObject({ vitest: [] })
  })

  it('the lockfile, a config or the CI runs everything, and says why', () => {
    for (const file of [
      'pnpm-lock.yaml',
      'frontend/package.json',
      'packages/engine/tsconfig.json',
      'vite.config.ts',
      '.github/workflows/pr.yml',
    ]) {
      const plan = planForDiff(['frontend/src/ui/home.tsx', file])
      expect(plan.full).toContain(file)
      expect(plan).toMatchObject({
        vitest: ['frontend', 'packages/engine', 'packages/mcp-server', '.'],
      })
    }
  })

  it('docs-only diffs skip e2e and stories; non-docs diffs include the smoke specs', () => {
    expect(planForDiff(['README.md'])).toMatchObject({
      e2e: [],
      stories: false,
    })
    expect(planForDiff([]).e2e).toEqual([])
    expect(planForDiff(['scripts/verify-push.ts']).e2e).toEqual([
      'login.e2e.ts',
      'perf-budget.e2e.ts',
    ])
  })

  it('stories run only when UI, styles, fonts, Storybook config, or full-plan files change', () => {
    for (const file of [
      'frontend/src/ui/home.tsx',
      'frontend/src/styles.css',
      'frontend/.storybook/preview.ts',
      'frontend/src/platform/storybook/start-stand-in.ts',
      'frontend/lint/stories.ts',
      'packages/finder/cinema.tsx',
      'packages/finder/ui/button.tsx',
      'packages/finder/app/_layout.tsx',
      'packages/finder/app/(abas)/explorar.tsx',
      'packages/finder/title-card.stories.tsx',
      'packages/finder/global.css',
      'pnpm-lock.yaml',
    ])
      expect({ file, stories: planForDiff([file]).stories }).toEqual({
        file,
        stories: true,
      })

    for (const file of [
      'README.md',
      'packages/engine/src/recommendation/rank.ts',
      'packages/mcp-server/src/tools/recommend.ts',
      'frontend/src/platform/billboard.ts',
      'frontend/src/routes/importar/index.tsx',
      'frontend/e2e/home.e2e.ts',
      'scripts/affected.ts',
      'packages/finder/home.test.ts',
      'packages/finder/modules/finder-device/android/build.gradle',
    ])
      expect({ file, stories: planForDiff([file]).stories }).toEqual({
        file,
        stories: false,
      })
  })

  it("an app area runs the smoke specs and that area's e2e specs", () => {
    expect(planForDiff(['frontend/src/routes/importar/index.tsx']).e2e).toEqual(
      ['login.e2e.ts', 'perf-budget.e2e.ts', 'imports.e2e.ts'],
    )
    expect(planForDiff(['frontend/src/platform/billboard.ts']).e2e).toEqual([
      'login.e2e.ts',
      'perf-budget.e2e.ts',
      'billboard.e2e.ts',
      'evening.e2e.ts',
    ])
  })

  it('an app file no area claims runs only the smoke specs', () => {
    expect(planForDiff(['frontend/src/ui/base.css']).e2e).toEqual([
      'login.e2e.ts',
      'perf-budget.e2e.ts',
    ])
  })

  it('an engine area runs the e2e specs of the screens over it', () => {
    expect(planForDiff(['packages/engine/src/export/imdb.ts']).e2e).toEqual([
      'login.e2e.ts',
      'perf-budget.e2e.ts',
      'export.e2e.ts',
    ])
  })

  it('the MCP server runs the MCP e2e spec', () => {
    expect(
      planForDiff(['packages/mcp-server/src/tools/recommend.ts']).e2e,
    ).toEqual(['login.e2e.ts', 'perf-budget.e2e.ts', 'mcp.e2e.ts'])
  })

  it('a changed e2e spec runs itself', () => {
    expect(planForDiff(['frontend/e2e/owners.e2e.ts']).e2e).toEqual([
      'login.e2e.ts',
      'perf-budget.e2e.ts',
      'owners.e2e.ts',
    ])
  })

  it('the e2e harness, the engine core, the config or the fixture run every e2e spec', () => {
    for (const file of [
      'frontend/e2e/support.ts',
      'frontend/e2e/fake-google.ts',
      'frontend/src/routes/__root.tsx',
      'packages/engine/src/runtime/makeEngine.ts',
      'config/weights.toml',
      'tests/fixture/catalogo/filmes.csv',
    ])
      expect({ file, e2e: planForDiff([file]).e2e }).toEqual({
        file,
        e2e: 'all',
      })
  })

  it('a full plan runs every e2e spec', () => {
    expect(planForDiff(['pnpm-lock.yaml']).e2e).toBe('all')
  })

  it('the slow engine tests stay out of a diff that touches neither the evaluation nor the load', () => {
    for (const file of [
      'frontend/src/ui/home.tsx',
      'packages/engine/src/index.ts',
      'packages/engine/src/runtime/makeEngine.ts',
      'packages/engine/src/recommendation/rank.ts',
      'packages/engine/test/evaluation/metrics.test.ts',
      'packages/mcp-server/src/tools/evaluate.ts',
      'README.md',
    ])
      expect({ file, skip: planForDiff([file]).skip }).toEqual({
        file,
        skip: SLOW_ENGINE_TESTS,
      })
  })

  it('the evaluation, the load, the config, the fixture or the slow tests themselves run them', () => {
    for (const file of [
      'packages/engine/src/evaluation/evaluate.ts',
      'packages/engine/src/rebuild/steps/index.ts',
      'packages/engine/src/rebuild/schema/01_catalog.sql',
      'config/weights.toml',
      'tests/fixture/catalogo/filmes.csv',
      'packages/engine/test/fixture.ts',
      'packages/engine/test/global-setup.ts',
      ...SLOW_ENGINE_TESTS,
    ])
      expect({
        file,
        skip: planForDiff(['frontend/src/ui/home.tsx', file]).skip,
      }).toEqual({ file, skip: [] })
  })

  it('a full plan leaves the slow engine tests out too, unless the diff touches what they prove', () => {
    expect(planForDiff(['pnpm-lock.yaml']).skip).toEqual(SLOW_ENGINE_TESTS)
    expect(
      planForDiff([
        'packages/engine/src/rebuild/rebuild.ts',
        '.github/workflows/pr.yml',
      ]),
    ).toMatchObject({ vitest: expect.arrayContaining(['.']), skip: [] })
  })
})

describe('E2E_BY_AREA', () => {
  const e2eDir = join(resolve(import.meta.dirname, '..'), 'frontend/e2e')
  const specsOnDisk = readdirSync(e2eDir)
    .filter((file) => file.endsWith('.e2e.ts'))
    .sort()
  const mappedSpecs = new Set([
    ...SMOKE_E2E,
    ...E2E_BY_AREA.flatMap(([, specs]) => specs),
  ])

  it('maps every frontend/e2e/*.e2e.ts spec', () => {
    const unmapped = specsOnDisk.filter((spec) => !mappedSpecs.has(spec))
    expect(unmapped).toEqual([])
  })

  it('references only specs that exist in frontend/e2e/', () => {
    const onDisk = new Set(specsOnDisk)
    const missing = [...mappedSpecs].filter((spec) => !onDisk.has(spec))
    expect(missing).toEqual([])
  })
})
