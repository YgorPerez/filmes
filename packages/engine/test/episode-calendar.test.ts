import { DatabaseSync } from 'node:sqlite'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import { AS_BRUNO, CASA } from './households/support.ts'
import { useFixture } from './fixture.ts'
import {
  OFFLINE,
  RECORDED,
  recordFailure,
  recordingsCopy,
  releasesOfTheDay,
} from './sources/support.ts'
import {
  filmPage,
  householdProgress,
  markHouseholdEpisodes,
  personStats,
  childBirthYearSet,
  setShowState,
  progress,
  seasonPreviews,
  markEpisodes,
  makeEngine,
  episodeCalendar,
  nameWatchedShows,
  dueNotifications,
  sendDueNotifications,
  subscribePush,
  setPushKinds,
  type Notification,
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

test('the calendar gives the two names of the show', async () => {
  const { fixture, read } = await scene(useAnime())
  {
    using db = new DatabaseSync(fixture.database)
    db.prepare(
      'UPDATE filmes SET titulo_br = ?, titulo_original = ? WHERE id = ?',
    ).run('Ataque dos Titãs', 'Shingeki no Kyojin', TITAN)
  }
  expect((await read()).items[0]).toMatchObject({
    title: 'Ataque dos Titãs',
    secondTitle: 'Shingeki no Kyojin',
  })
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
  writeFileSync(
    join(dir, 'tmdb', 'temporada-9501-1-pt-BR.json'),
    JSON.stringify({
      episodes: [1, 2].map((episode_number) => ({
        season_number: 1,
        episode_number,
        name: 'Chegada',
        air_date: null,
      })),
    }),
  )
  await fixture.ok(
    markEpisodes({ person: 'iara', show: 'tt9050701', upTo: 'tt9050711' }),
  )
  // A page does not wait for a season it already has. The daily job reads it again, and one that all aired only when
  // its answer expires.
  await fixture.ok(nameWatchedShows, {
    ...RECORDED,
    FILMES_GRAVACOES: dir,
    FILMES_HOJE: '2027-11-20',
  })
  expect(
    (
      await fixture.ok(
        episodeCalendar({ view: 'week', date: '2019-05-01' }),
        OFFLINE,
      )
    ).items,
  ).toEqual([])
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
  const vars = { ...RECORDED, FILMES_SIMKL_CLIENT_ID: 'test' }
  const page = await fixture.ok(filmPage({ id: TITAN, viewer: 'bruno' }), vars)
  expect(page.viewer?.progress).toMatchObject({ next: null, caughtUp: true })
  const stats = await fixture.ok(
    personStats({ person: 'bruno', period: 'all' }),
    vars,
  )
  expect(stats.shows.finished.map((show) => show.showId)).not.toContain(TITAN)
  await fixture.ok(
    markHouseholdEpisodes({ household: CASA, show: TITAN, upTo: last }),
    vars,
    AS_BRUNO,
  )
  const home = await fixture.ok(
    householdProgress({ household: CASA }),
    vars,
    AS_BRUNO,
  )
  expect(home.finished.map((show) => show.show)).not.toContain(TITAN)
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

test('a fresh November move beats a stale December archive, including legacy timestamps', async () => {
  const { fixture, recordings } = await scene(useAnime())
  const month = (part: number, date?: string) =>
    writeFileSync(
      join(recordings, 'anime', 'calendar-2026-' + part + '.json'),
      JSON.stringify({
        calendar: date
          ? [{ simkl_id: 931899, date, episode: { episode: 1 } }]
          : [],
        metadata: { 931899: { url: '/anime/931899/attack-on-titan' } },
      }),
    )
  const week = (today: string) =>
    fixture.ok(episodeCalendar({ view: 'week', date: '2026-11-30' }), {
      ...RECORDED,
      FILMES_GRAVACOES: recordings,
      FILMES_SIMKL_CLIENT_ID: 'test',
      FILMES_HOJE: today,
    })
  month(11)
  month(12, '2026-12-01T15:30:00Z')
  expect((await week('2026-11-20')).items).toMatchObject([
    { date: '2026-12-01', time: '12:30' },
  ])
  month(11, '2026-11-30T15:30:00Z')
  recordFailure(recordings, 'anime', 'calendar-2026-12', { motivo: 'HTTP 503' })
  expect((await week('2026-11-21')).items).toMatchObject([
    { date: '2026-11-30', time: '12:30' },
  ])
})

test.each([true, false])(
  'a move replaces the old week across separate reads, new week first = %s',
  async (newFirst) => {
    const { fixture, recordings } = await scene(useAnime())
    const month = (part: number) =>
      writeFileSync(
        join(recordings, 'anime', 'calendar-2026-' + part + '.json'),
        JSON.stringify({
          calendar: [
            {
              simkl_id: 931899,
              date: '2026-' + part + '-10T15:30:00Z',
              has_time: true,
              episode: { episode: 1 },
            },
          ],
          metadata: { 931899: { url: '/anime/931899/attack-on-titan' } },
        }),
      )
    const week = async (part: number, today = '2026-11-21') =>
      (
        await fixture.ok(
          episodeCalendar({ view: 'week', date: '2026-' + part + '-10' }),
          {
            ...RECORDED,
            FILMES_GRAVACOES: recordings,
            FILMES_SIMKL_CLIENT_ID: 'test',
            FILMES_HOJE: today,
          },
        )
      ).items
    month(11)
    const old = await week(11, '2026-11-20')
    expect(old).toHaveLength(1)
    recordFailure(recordings, 'anime', 'calendar-2026-11', {
      motivo: 'HTTP 503',
    })
    month(12)
    const first = await week(newFirst ? 12 : 11)
    expect(first).toMatchObject(newFirst ? [{ date: '2026-12-10' }] : old)
    expect(await week(12)).toMatchObject([
      { id: old[0]!.id, date: '2026-12-10' },
    ])
    expect(await week(11)).toEqual([])
    expect(await week(12)).toHaveLength(1)

    // A failed December refresh retains the move. Retry the same day with
    // a confirmed withdrawal, while November still cannot be refreshed.
    const failure = (part: number) =>
      join(recordings, 'anime', 'calendar-2026-' + part + '.falha.json')
    recordFailure(recordings, 'anime', 'calendar-2026-12', {
      motivo: 'HTTP 503',
    })
    const refresh = (part: number) => week(part, '2026-11-22')
    expect(await refresh(12)).toMatchObject([{ date: '2026-12-10' }])
    rmSync(failure(12))
    const withdraw = (part: number) =>
      writeFileSync(
        join(recordings, 'anime', 'calendar-2026-' + part + '.json'),
        JSON.stringify({ calendar: [], metadata: {} }),
      )
    withdraw(12)
    expect(await refresh(newFirst ? 12 : 11)).toEqual([])
    expect(await refresh(newFirst ? 11 : 12)).toEqual([])
    expect(await refresh(11)).toEqual([])
    expect(await week(12, '2026-11-23')).toEqual([])
    expect(await week(11, '2026-11-23')).toEqual([])

    // November recovers and explicitly lists the episode again. A later
    // empty December archive must not cancel the reinstated November date.
    rmSync(failure(11))
    expect(await week(11, '2026-11-23')).toEqual(old)
    expect(await week(12, '2026-11-24')).toEqual([])
    recordFailure(recordings, 'anime', 'calendar-2026-11', {
      motivo: 'HTTP 503',
    })
    expect(await week(11, '2026-11-24')).toEqual(old)
  },
)

test('a calendar refresh updates warmed completion reads on the same engine', async () => {
  const { fixture, recordings } = await scene(useAnime(), [25, 12, 13])
  await fixture.ok(
    markEpisodes({
      person: 'bruno',
      show: TITAN,
      episodes: [episodeId(TITAN, 3, 13)],
    }),
  )
  const engine = makeEngine({
    ...fixture.vars,
    ...RECORDED,
    FILMES_GRAVACOES: recordings,
    FILMES_SIMKL_CLIENT_ID: 'test',
  })
  const read = async () => {
    const page = await engine.run(filmPage({ id: TITAN, viewer: 'bruno' }))
    const stats = await engine.run(
      personStats({ person: 'bruno', period: 'all' }),
    )
    if (page.exitCode !== 0 || stats.exitCode !== 0)
      throw new Error('completion read failed')
    return {
      caughtUp: !!page.output.viewer?.progress?.caughtUp,
      finished: stats.output.shows.finished.some(
        (show) => show.showId === TITAN,
      ),
    }
  }
  try {
    expect(await read()).toEqual({ caughtUp: false, finished: true })
    expect((await engine.run(episodeCalendar({ view: 'week' }))).exitCode).toBe(
      0,
    )
    expect(await read()).toEqual({ caughtUp: true, finished: false })
  } finally {
    await engine.dispose()
  }
})

const subscriber = async (
  anime: ReturnType<typeof useAnime>,
  seasons: readonly number[] = TITAN_SEASONS,
  timeZone?: string,
) => {
  const { fixture, record } = await scene(anime, seasons)
  const endpoint = 'https://push/bruno'
  await fixture.ok(
    subscribePush('bruno', {
      endpoint,
      keys: { p256dh: 'key', auth: 'auth' },
      device: 'Chrome no Android',
      ...(timeZone && { timeZone }),
    }),
  )
  await fixture.ok(
    markEpisodes({
      person: 'bruno',
      show: TITAN,
      episodes: [episodeId(TITAN, 3, 12)],
    }),
  )
  const on = (day: string) => ({
    ...anime.vars,
    FILMES_SIMKL_CLIENT_ID: 'test',
    FILMES_HOJE: day,
  })
  const due = (day: string) => fixture.ok(dueNotifications('episode'), on(day))
  return { fixture, record, endpoint, on, due }
}

test('the noon run tells a follower once even when the episode moves', async () => {
  const { fixture, record, endpoint, on, due } = await subscriber(useAnime())
  const got: Notification[] = []
  await fixture.ok(
    sendDueNotifications((notice) => {
      got.push(notice)
      return Promise.resolve('sent')
    }),
    on('2026-11-19'),
  )
  expect(got.filter((notice) => notice.kind === 'episode')).toMatchObject([
    {
      person: 'bruno',
      show: TITAN,
      episode: episodeId(TITAN, 3, 13),
      season: 3,
      body: expect.stringContaining('Japão'),
    },
  ])
  expect(await due('2026-11-19')).toEqual([])
  record('2026-11-20T16:30:00Z')
  expect(await due('2026-11-20')).toEqual([])
  await fixture.ok(setPushKinds('bruno', endpoint, ['release']))
  expect(await due('2026-11-21')).toEqual([])
  await fixture.ok(setPushKinds('bruno', endpoint, null))
  expect(await due('2026-11-21')).toMatchObject([
    { body: expect.stringContaining('sem horário') },
  ])
})

test('two episodes on the same day share a line and both stay claimed', async () => {
  const { record, due } = await subscriber(useAnime())
  record('2026-11-21T13:00:00Z')
  const notices = await due('2026-11-21')
  expect(notices).toHaveLength(1)
  expect(notices[0]?.body.split('\n')).toEqual([
    expect.stringMatching(/T3 E13.*T3 E14/),
  ])
  expect(await due('2026-11-21')).toEqual([])
})

test('seen episodes and shows on hold or left never trigger a notice', async () => {
  const { fixture, due } = await subscriber(useAnime())
  await fixture.ok(
    markEpisodes({
      person: 'bruno',
      show: TITAN,
      episodes: [episodeId(TITAN, 3, 13)],
    }),
  )
  expect(await due('2026-11-19')).toEqual([])
  for (const state of ['paused', 'left'] as const) {
    await fixture.ok(setShowState({ person: 'bruno', show: TITAN, state }))
    expect(await due('2026-11-21')).toEqual([])
  }
})

test('anime and regular shows share one notice with a line for each', async () => {
  const { fixture, due } = await subscriber(useAnime())
  await fixture.ok(releasesOfTheDay(), RECORDED)
  await fixture.ok(
    markEpisodes({
      person: 'bruno',
      show: 'tt9408201',
      episodes: ['tt0006500101'],
    }),
    OFFLINE,
  )
  const notices = await due('2026-11-19')
  expect(notices).toHaveLength(1)
  expect(notices[0]?.body.split('\n')).toEqual([
    expect.stringContaining('Japão'),
    expect.stringContaining('Luzes do Porto'),
  ])
})

test('the noon run uses the subscribing browser’s day and clock', async () => {
  const { record, due } = await subscriber(
    useAnime(),
    TITAN_SEASONS,
    'Asia/Tokyo',
  )
  record('2026-11-20T02:00:00Z')
  // Noon on the 19th in São Paulo is already midnight on the 20th in Tokyo.
  expect(await due('2026-11-19')).toMatchObject([
    { body: expect.stringContaining('11:00 (Asia/Tokyo)') },
  ])
})

test('an announcement links to the show and stays claimed when mapped', async () => {
  const anime = useAnime()
  const { fixture, due } = await subscriber(anime, [25, 12, 13])
  expect(await due('2026-11-21')).toMatchObject([
    {
      show: TITAN,
      episode: null,
      season: null,
      body: expect.stringContaining('Episódio 2'),
    },
  ])
  {
    using db = new DatabaseSync(fixture.database)
    const add = db.prepare(
      'INSERT INTO episodios VALUES (?, ?, 3, ?, ?, 2002, 24)',
    )
    for (let n = 14; n <= 22; n++)
      add.run(episodeId(TITAN, 3, n), TITAN, n, `Chapter ${n}`)
  }
  await anime.update()
  writeFileSync(
    join(anime.recordings, 'anime', 'calendar-2026-11.json'),
    JSON.stringify({
      calendar: [
        {
          simkl_id: 931899,
          date: '2026-11-22T13:00:00Z',
          has_time: true,
          episode: { episode: 2 },
        },
      ],
      metadata: { 931899: { url: '/anime/931899/attack-on-titan' } },
    }),
  )
  const { items } = await fixture.ok(episodeCalendar({ view: 'week' }), {
    ...anime.vars,
    FILMES_HOJE: '2026-11-22',
    FILMES_SIMKL_CLIENT_ID: 'test',
  })
  expect(items).toContainEqual(
    expect.objectContaining({ episode: episodeId(TITAN, 3, 14) }),
  )
  expect(await due('2026-11-22')).toEqual([])
})

test('even if every push fails, moving the episode cannot send it again', async () => {
  const { fixture, on, record, due } = await subscriber(useAnime())
  const failed: string[] = []
  await fixture.ok(
    sendDueNotifications((notice) => {
      failed.push(notice.kind)
      return Promise.resolve('failed')
    }),
    on('2026-11-19'),
  )
  expect(failed).toContain('episode')
  record('2026-11-20T16:30:00Z')
  expect(await due('2026-11-20')).toEqual([])
})

test.each([
  { accepts: true, when: '01:30 (Asia/Tokyo)' },
  { accepts: false, when: '16:30 (Europe/London)' },
])(
  'renewing A after B uses A’s new zone only when A accepts episodes ($accepts)',
  async ({ accepts, when }) => {
    const { fixture, endpoint, due } = await subscriber(
      useAnime(),
      TITAN_SEASONS,
      'America/Sao_Paulo',
    )
    const kinds = accepts ? ['episode'] : ['release']
    await fixture.ok(setPushKinds('bruno', endpoint, kinds))
    const subscribe = (address: string, timeZone: string) =>
      fixture.ok(
        subscribePush('bruno', {
          endpoint: address,
          device: 'Chrome',
          keys: { p256dh: 'key', auth: 'auth' },
          timeZone,
        }),
      )
    await subscribe('https://push/second', 'Europe/London')
    expect((await subscribe(endpoint, 'Asia/Tokyo')).kinds).toEqual(kinds)
    expect(await due('2026-11-19')).toMatchObject([
      { body: expect.stringContaining(when) },
    ])
  },
)
