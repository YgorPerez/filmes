import { describe, expect, it } from 'vite-plus/test'
import { planForDiff, SLOW_ENGINE_TESTS } from './affected.ts'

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

  it("the finder's shared client runs the app's tests, which import it", () => {
    expect(planForDiff(['packages/finder/web-player.ts']).vitest).toEqual([
      'frontend',
    ])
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
    // The browser extension's tests run there too.
    expect(planForDiff(['packages/extension/src/manifest.ts']).vitest).toEqual([
      '.',
    ])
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

  it('stories run only when UI, styles, fonts, Storybook config, or full-plan files change', () => {
    for (const file of [
      'frontend/src/ui/home.tsx',
      'frontend/src/styles.css',
      'frontend/.storybook/preview.ts',
      'frontend/src/platform/storybook/start-stand-in.ts',
      'frontend/src/platform/storybook/stories.browser.test.tsx',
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
      'frontend/src/ui/home.test.tsx',
      'packages/finder/modules/finder-device/android/build.gradle',
    ])
      expect({ file, stories: planForDiff([file]).stories }).toEqual({
        file,
        stories: false,
      })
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
