import {
  createHousehold,
  makeEngine,
  recommendSession,
  recordFeedback,
} from '@filmes/engine'
import { expect, it, vi } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { groupReviewYears, groupYearInReviewPage } from './group-year-in-review'

const AS_BRUNO = { owner: 'bruno' }
const DECEMBER = { FILMES_HOJE: '2026-12-02' }

// groupYearInReviewPage:
it('names a Casa’s members and tells its year, with the chosen film’s poster', async () => {
  const fixture = useFixture()
  const engine = makeEngine({ ...fixture.vars, ...DECEMBER })
  try {
    const { household } = await fixture.ok(
      createHousehold({ name: 'Casa do Vôlei', members: ['quim'] }),
      undefined,
      AS_BRUNO,
    )
    const opened = await fixture.ok(
      recommendSession({ attendees: [], household, count: 3 }),
      undefined,
      AS_BRUNO,
    )
    const film = opened.films[0]!.id
    await fixture.ok(
      recordFeedback({ session: opened.session.id, film }),
      undefined,
      AS_BRUNO,
    )

    const page = await groupYearInReviewPage(
      engine,
      { household },
      2026,
      'bruno',
    )
    if (page === null || page === 'unknown' || 'soon' in page)
      throw new Error(JSON.stringify(page))

    expect(page.people).toEqual([
      { slug: 'bruno', name: 'Bruno' },
      { slug: 'quim', name: 'Quim' },
    ])
    expect(page.review.household).toEqual({
      slug: household,
      name: 'Casa do Vôlei',
    })
    expect(page.review.chosen.map((c) => c.film)).toEqual([film])
    expect(Object.keys(page.covers)).toContain(film)
    expect(
      await groupReviewYears(engine, { people: ['bruno', 'quim'] }, 'bruno'),
    ).toEqual([2026])
  } finally {
    await engine.dispose()
  }
})

it('says unknown for a Casa she is not in and a group without her', async () => {
  const fixture = useFixture()
  const engine = makeEngine({ ...fixture.vars, ...DECEMBER })
  try {
    expect(
      await groupYearInReviewPage(engine, { household: 'nada' }, 2026, 'bruno'),
    ).toBe('unknown')
    expect(
      await groupYearInReviewPage(
        engine,
        { people: ['iara', 'quim'] },
        2026,
        'bruno',
      ),
    ).toBe('unknown')
    // A year not offered yet is the page that says when it opens (#927).
    expect(
      await groupYearInReviewPage(
        engine,
        { people: ['bruno', 'iara'] },
        2027,
        'bruno',
      ),
    ).toEqual({
      soon: true,
      household: null,
      people: [
        { slug: 'bruno', name: 'Bruno' },
        { slug: 'iara', name: 'Iara' },
      ],
    })
    expect(
      await groupYearInReviewPage(
        engine,
        { household: 'casa-do-bruno' },
        2027,
        'bruno',
      ),
    ).toMatchObject({ soon: true, household: expect.any(String) })
    expect(
      await groupReviewYears(engine, { people: ['iara', 'quim'] }, 'bruno'),
    ).toEqual([])
  } finally {
    await engine.dispose()
  }
})

it('is null, and no years, when the engine cannot run', async () => {
  const fixture = useFixture()
  const engine = makeEngine({
    ...fixture.vars,
    ...DECEMBER,
    FILMES_BANCO: `${fixture.root}/none.sqlite`,
  })
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    expect(
      await groupYearInReviewPage(engine, { people: ['bruno'] }, 2026, 'bruno'),
    ).toBeNull()
    expect(
      await groupReviewYears(engine, { people: ['bruno'] }, 'bruno'),
    ).toEqual([])
    expect(log).toHaveBeenCalledWith(
      expect.stringMatching(/^engine: missing_database: /),
    )
  } finally {
    log.mockRestore()
    await engine.dispose()
  }
})
