// The title page of a Série de TV (#529): the film page (#472) with the
// show's seasons and episodes, and the viewer's place in it.
import { expect, test } from 'vite-plus/test'
import { filmPage, markEpisodes } from '../src/index.ts'
import { useFixture } from './fixture.ts'

const VILA = 'tt9050701'
const ESTACAO = 'tt9050703'

test('a show’s page has its year range and its seasons, specials left out', async () => {
  const fixture = useFixture()

  const page = await fixture.ok(filmPage({ id: VILA }))

  expect(page).toMatchObject({
    id: VILA,
    kind: 'show',
    title: 'Vila Serena',
    year: 2019,
    endYear: 2022,
  })
  expect(page.seasons.map((s) => s.number)).toEqual([1, 2, 3])
  expect(page.seasons[0]).toEqual({
    number: 1,
    episodes: [
      {
        episode: 'tt9050711',
        season: 1,
        number: 1,
        code: 'T1E1',
        title: 'Chegada',
        year: 2019,
        runtime: 44,
      },
      {
        episode: 'tt9050712',
        season: 1,
        number: 2,
        code: 'T1E2',
        title: 'A Maré Volta',
        year: 2019,
        runtime: 46,
      },
    ],
  })
})

test('a show with no IMDb runtime says its episodes’ median', async () => {
  const fixture = useFixture()

  const page = await fixture.ok(filmPage({ id: ESTACAO }))

  expect(page).toMatchObject({ runtime: 30, duration: '30min', endYear: null })
})

test('a film’s page is a film, with no seasons', async () => {
  const fixture = useFixture()

  const page = await fixture.ok(filmPage({ id: 'tt9000101' }))

  expect(page).toMatchObject({ kind: 'film', endYear: null, seasons: [] })
})

test('the viewer’s progress: what she watched and the next episode', async () => {
  const fixture = useFixture()

  const page = await fixture.ok(filmPage({ id: ESTACAO, viewer: 'vera' }))

  expect(page.viewer?.progress).toEqual({
    watched: ['tt9050731', 'tt9050732'],
    last: 'T1E2',
    next: {
      episode: 'tt9050733',
      season: 2,
      number: 1,
      code: 'T2E1',
      title: 'Linha Nova',
    },
  })
})

test('a show she has not started begins at T1E1; a finished one has no next', async () => {
  const fixture = useFixture()

  const fresh = await fixture.ok(filmPage({ id: VILA, viewer: 'vera' }))
  expect(fresh.viewer?.progress).toMatchObject({
    watched: [],
    last: null,
    next: { code: 'T1E1' },
  })

  await fixture.ok(
    markEpisodes({ person: 'vera', show: ESTACAO, upTo: 'tt9050733' }),
  )
  const done = await fixture.ok(filmPage({ id: ESTACAO, viewer: 'vera' }))
  expect(done.viewer?.progress).toMatchObject({ last: 'T2E1', next: null })
})

test('a film’s viewer has no progress', async () => {
  const fixture = useFixture()

  const page = await fixture.ok(filmPage({ id: 'tt9000101', viewer: 'vera' }))

  expect(page.viewer?.progress).toBeNull()
})
