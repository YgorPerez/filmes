import { makeEngine } from '@filmes/engine'
import { expect, it, vi } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { yearInReviewPage } from './year-in-review'

const withEngine = async <A>(
  fixture: ReturnType<typeof useFixture>,
  run: (engine: ReturnType<typeof makeEngine>) => Promise<A>,
) => {
  const engine = makeEngine(fixture.vars)
  try {
    return await run(engine)
  } finally {
    await engine.dispose()
  }
}

// yearInReviewPage:
it('gives her name, her Retrospectiva and the posters it tells', async () => {
  const page = await withEngine(useFixture(), (engine) =>
    yearInReviewPage(engine, 'bruno', 2025),
  )
  if (page === null || page === 'unknown' || 'soon' in page)
    throw new Error(JSON.stringify(page))
  expect(page.name).toBe('Bruno')
  expect(page.review).toMatchObject({ person: 'bruno', year: 2025 })
  expect(page.covers).toEqual({})
})

it('says unknown for a name of no one, and soon for a year not on offer', async () => {
  // The fixture's today is 2026-11-20: 2026 opens on December 1st. Its
  // page says so under her name, not a 404 (#927).
  expect(
    await withEngine(useFixture(), async (engine) => [
      await yearInReviewPage(engine, 'ninguem', 2025),
      await yearInReviewPage(engine, 'bruno', 2026),
    ]),
  ).toEqual(['unknown', { name: 'Bruno', soon: true }])
})

it('is null when the engine cannot run', async () => {
  const fixture = useFixture()
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const engine = makeEngine({
    ...fixture.vars,
    FILMES_BANCO: `${fixture.root}/none.sqlite`,
  })
  try {
    expect(await yearInReviewPage(engine, 'bruno', 2025)).toBeNull()
    expect(log).toHaveBeenCalledWith(
      expect.stringMatching(/^engine: missing_database: /),
    )
  } finally {
    log.mockRestore()
    await engine.dispose()
  }
})
