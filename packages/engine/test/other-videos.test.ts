// The videos a title has on TMDB besides its trailer (#3838).

import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import { filmPage, otherVideos } from '../src/index.ts'
import { useFixture, type Fixture } from './fixture.ts'
import { OFFLINE, RECORDED, recordingsCopy } from './sources/support.ts'

/** As Horas Lentas: a teaser, a fan's trailer, one on Vimeo and two trailers. */
const HORAS_LENTAS = 'tt9000104'
/** Sal & Ferrugem: a featurette and the trailer. */
const SAL_FERRUGEM = 'tt9000105'
/** Vila Serena, a Série de TV: a trailer in each language. */
const VILA_SERENA = 'tt9050701'

type Video = readonly [
  key: string,
  type: string,
  language: string,
  more?: Record<string, unknown>,
]

/** The recordings with `videos` as the ones of Sal & Ferrugem. */
const recorded = (fixture: Fixture, videos: ReadonlyArray<Video>) => {
  const dir = recordingsCopy(fixture)
  writeFileSync(
    join(dir, 'tmdb', 'videos-9105.json'),
    JSON.stringify({
      id: 9105,
      results: videos.map(([key, type, language, more]) => ({
        key,
        type,
        name: `Vídeo ${key}`,
        iso_639_1: language,
        iso_3166_1: language === 'pt' ? 'BR' : 'US',
        site: 'YouTube',
        official: true,
        ...more,
      })),
    }),
  )
  return { ...RECORDED, FILMES_GRAVACOES: dir }
}

test("a film's other videos leave out its trailer, a fan's and the ones off YouTube", async () => {
  const fixture = useFixture()
  const page = await fixture.ok(filmPage({ id: HORAS_LENTAS }), RECORDED)
  expect(page.trailer).toBe('https://www.youtube.com/watch?v=hOrAsPtBr01')
  expect(page.otherVideos).toBe(true)
  expect(
    await fixture.ok(otherVideos({ film: HORAS_LENTAS }), RECORDED),
  ).toEqual({
    film: HORAS_LENTAS,
    videos: [
      {
        link: 'https://www.youtube.com/watch?v=hOrAsTeAsE1',
        name: 'As Horas Lentas | Teaser',
        type: 'teaser',
        language: 'pt',
      },
      {
        link: 'https://www.youtube.com/watch?v=hOrAsEnUs01',
        name: 'The Slow Hours | Official Trailer',
        type: 'trailer',
        language: 'en',
      },
    ],
    attributions: [expect.objectContaining({ source: 'TMDB' })],
  })
})

test('a series has its other videos too', async () => {
  const fixture = useFixture()
  const page = await fixture.ok(filmPage({ id: VILA_SERENA }), RECORDED)
  expect(page.trailer).toBe('https://www.youtube.com/watch?v=vIlAsErEnA1')
  const { videos } = await fixture.ok(
    otherVideos({ film: VILA_SERENA }),
    RECORDED,
  )
  expect(videos.map(({ name }) => name)).toEqual([
    'Serene Village | Official Trailer',
  ])
})

test('the Portuguese ones come first, each language by type, every video once', async () => {
  const fixture = useFixture()
  const vars = recorded(fixture, [
    ['english0001', 'Behind the Scenes', 'en'],
    ['english0002', 'Teaser', 'en'],
    ['mainTrail01', 'Trailer', 'pt'],
    ['portugal001', 'Clip', 'pt', { iso_3166_1: 'PT' }],
    ['spanish0001', 'Trailer', 'es'],
    ['portugues02', 'Teaser', 'pt'],
    ['english0002', 'Teaser', 'en'],
    ['english0003', 'Something New', 'en'],
    ['nameless001', 'Teaser', 'pt', { name: ' ' }],
    ['bad key', 'Teaser', 'pt'],
    ['english0004', 'Trailer', 'en'],
  ])
  const { videos } = await fixture.ok(otherVideos({ film: SAL_FERRUGEM }), vars)
  expect(videos.map(({ link, type }) => [link.slice(-11), type])).toEqual([
    ['portugues02', 'teaser'],
    ['portugal001', 'clip'],
    ['english0004', 'trailer'],
    ['english0002', 'teaser'],
    ['english0001', 'behindTheScenes'],
    ['english0003', 'other'],
  ])
})

test('a title with only its trailer, or that TMDB does not answer for, has none', async () => {
  const fixture = useFixture()
  const vars = recorded(fixture, [['mainTrail01', 'Trailer', 'pt']])
  const page = await fixture.ok(filmPage({ id: SAL_FERRUGEM }), vars)
  expect(page.trailer).toContain('mainTrail01')
  expect(page).not.toHaveProperty('otherVideos')
  const none = { film: SAL_FERRUGEM, videos: [], attributions: [] }
  expect(await fixture.ok(otherVideos({ film: SAL_FERRUGEM }), vars)).toEqual(
    none,
  )

  const offline = useFixture()
  expect(
    await offline.ok(otherVideos({ film: SAL_FERRUGEM }), OFFLINE),
  ).toEqual(none)
})

test('a title out of the Catálogo is unknown', async () => {
  const fixture = useFixture()
  const outside = await fixture.run(otherVideos({ film: 'tt0000000' }))
  expect(outside).toMatchObject({
    exitCode: 1,
    output: { error: { code: 'unknown_target' } },
  })
})
