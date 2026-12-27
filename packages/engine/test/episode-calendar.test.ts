import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import { useFixture } from './fixture.ts'
import {
  OFFLINE,
  RECORDED,
  recordFailure,
  recordingsCopy,
  releasesOfTheDay,
} from './sources/support.ts'
import {
  childBirthYearSet,
  setShowState,
  progress,
  seasonPreviews,
  markEpisodes,
  episodeCalendar,
} from '../src/index.ts'
import { episodeId, TITAN, TITAN_SEASONS, useAnime } from './anime-shows.ts'

const scene = async (
  anime: ReturnType<typeof useAnime>,
  seasons: readonly number[] = TITAN_SEASONS,
) => {
  const { add, fixture, recordings, update, vars } = anime
  add(TITAN, seasons)
  await update()
  const record = (date: string) =>
    writeFileSync(
      join(recordings, 'anime', 'calendar-2026-11.json'),
      JSON.stringify({
        calendar: [
          { simkl_id: 931899, date, has_time: true, episode: { episode: 1 } },
          {
            simkl_id: 931899,
            date: '2026-11-20T15:00:00Z',
            has_time: false,
            episode: { episode: 2 },
          },
        ],
        metadata: { 931899: { url: '/anime/931899/attack-on-titan' } },
      }),
    )
  record('2026-11-19T16:30:00Z')
  const read = (today = '2026-11-20') =>
    fixture.ok(episodeCalendar({ view: 'week' }), {
      ...vars,
      FILMES_SIMKL_CLIENT_ID: 'test',
      FILMES_HOJE: today,
    })
  return { read, record, fixture, recordings }
}

test('a Japanese Friday at 01:30 is Thursday in São Paulo, but a day alone stays in Japan', async () => {
  const { read } = await scene(useAnime())
  const { items } = await read()
  expect(items).toMatchObject([
    {
      show: TITAN,
      episode: episodeId(TITAN, 3, 13),
      date: '2026-11-19',
      time: '13:30',
      airsAt: '2026-11-19T16:30:00Z',
      source: 'simkl',
      url: 'https://simkl.com/anime/931899/attack-on-titan',
    },
    { date: '2026-11-21', time: null, airsAt: null },
  ])
})

test('a replacement moves one episode and a failed refresh leaves the last schedule', async () => {
  const { read, record, recordings } = await scene(useAnime())
  const first = (await read()).items[0]!
  record('2026-11-20T16:30:00Z')
  const moved = await read('2026-11-21')
  expect(moved.items).toEqual([
    { ...first, date: '2026-11-20', airsAt: '2026-11-20T16:30:00Z' },
    expect.anything(),
  ])
  recordFailure(recordings, 'anime', 'calendar-2026-11', { motivo: 'HTTP 503' })
  expect(await read('2026-11-22')).toEqual(moved)
})

test('the season is the Japanese quarter, and only the viewer sees her marks', async () => {
  const { fixture, read } = await scene(useAnime())
  await read()
  await fixture.ok(
    markEpisodes({
      person: 'bruno',
      show: TITAN,
      episodes: [episodeId(TITAN, 3, 13)],
    }),
  )
  const quarter = (viewer?: string) =>
    fixture.ok(
      episodeCalendar({
        view: 'season',
        ...(viewer && { viewer }),
        followed: true,
      }),
      { ...RECORDED, FILMES_SIMKL_CLIENT_ID: 'test' },
    )
  expect(await quarter('bruno')).toMatchObject({
    from: '2026-10-01',
    to: '2026-12-31',
    items: [
      { followed: true, watched: true },
      { followed: true, watched: false },
    ],
  })
  expect((await quarter('iara')).items).toEqual([])
  expect((await quarter()).items).toEqual([])
  await fixture.ok(childBirthYearSet({ person: 'teo', birthYear: 2016 }))
  expect(
    (
      await fixture.ok(episodeCalendar({ view: 'week', viewer: 'teo' }), {
        ...RECORDED,
        FILMES_SIMKL_CLIENT_ID: 'test',
      })
    ).items,
  ).toEqual([])
})

test('TMDB original dates include provisional episodes without another fetch', async () => {
  const fixture = useFixture()
  await fixture.ok(releasesOfTheDay(), RECORDED)
  const { items } = await fixture.ok(
    episodeCalendar({ view: 'week', kinds: ['show'] }),
    OFFLINE,
  )
  expect(items).toContainEqual(
    expect.objectContaining({
      episode: 'tt0006500102',
      source: 'tmdb',
      date: '2026-11-19',
      time: null,
      airsAt: null,
      followed: false,
      watched: false,
    }),
  )
})

test('the aligned season supplies all its dates without a second request', async () => {
  const fixture = useFixture()
  const dir = recordingsCopy(fixture)
  writeFileSync(
    join(dir, 'tmdb', 'temporada-9501-1-pt-BR.json'),
    JSON.stringify({
      episodes: [1, 2].map((number) => ({
        season_number: 1,
        episode_number: number,
        name: 'Chegada',
        air_date: '2019-05-0' + number,
      })),
    }),
  )
  await fixture.ok(seasonPreviews('tt9050701', 1), {
    ...RECORDED,
    FILMES_GRAVACOES: dir,
  })
  const { items } = await fixture.ok(
    episodeCalendar({ view: 'week', date: '2019-05-01' }),
    OFFLINE,
  )
  expect(items).toMatchObject([
    { episode: 'tt9050711', date: '2019-05-01', time: null },
    { episode: 'tt9050712', date: '2019-05-02', time: null },
  ])
})

test('a scheduled episode missing from the catalog keeps the show out of finished', async () => {
  const { fixture, read } = await scene(useAnime(), [25, 12, 13])
  const last = episodeId(TITAN, 3, 13)
  await fixture.ok(
    markEpisodes({ person: 'bruno', show: TITAN, episodes: [last] }),
  )
  const calendar = await read()
  expect(calendar.items[1]).toMatchObject({
    show: TITAN,
    episode: null,
    number: 2,
  })
  const result = await fixture.ok(progress({ person: 'bruno' }), {
    FILMES_SIMKL_CLIENT_ID: 'test',
  })
  expect(result.finished.map((show) => show.show)).not.toContain(TITAN)
})

test('pausing hides followed episodes, and disabling Simkl hides even cached rows', async () => {
  const { fixture, read } = await scene(useAnime())
  await read()
  await fixture.ok(
    markEpisodes({
      person: 'bruno',
      show: TITAN,
      episodes: [episodeId(TITAN, 3, 13)],
    }),
  )
  await fixture.ok(
    setShowState({ person: 'bruno', show: TITAN, state: 'paused' }),
  )
  const calendar = episodeCalendar({
    view: 'week',
    viewer: 'bruno',
    timeZone: 'Asia/Tokyo',
  })
  const vars = { ...RECORDED, FILMES_SIMKL_CLIENT_ID: 'test' }
  expect((await fixture.ok(calendar, vars)).items[0]).toMatchObject({
    date: '2026-11-20',
    time: '01:30',
    followed: false,
    watched: true,
  })
  expect(
    (await fixture.ok(calendar, { ...vars, FILMES_CONNECTIONS_OFF: 'simkl' }))
      .items,
  ).toEqual([])
})
