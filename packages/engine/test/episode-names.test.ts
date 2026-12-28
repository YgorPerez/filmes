// The name of an episode (#3790): TMDB's in Portuguese, else in English, else none. Vila Serena is made German here,
// with names in German in the Catálogo.

import { DatabaseSync } from 'node:sqlite'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  audioProfileSet,
  DEFAULT_AUDIO_PROFILE,
  filmPage,
  makeEngine,
  pairTv,
  tvEpisodes,
  tvShelves,
  markEpisodes,
  nameEpisodes,
  nameWatchedShows,
  progress,
  seasonPreviews,
  setShowState,
  showEpisodes,
} from '../src/index.ts'
import { useFixture, type Fixture } from './fixture.ts'
import { RECORDED, recordFailure, recordingsCopy } from './sources/support.ts'

const SHOW = 'tt9050701'

const change = (fixture: Fixture, sql: string) => {
  using db = new DatabaseSync(fixture.database)
  db.exec(sql)
}

/** The show made in `language`, its episodes named "Die Reise <id>". */
const made = (fixture: Fixture, language: string) =>
  change(
    fixture,
    `UPDATE idiomas_originais SET codigo = '${language}' WHERE filme_id = '${SHOW}';
     UPDATE episodios SET titulo = 'Die Reise ' || id WHERE serie_id = '${SHOW}'`,
  )

/** The first season as TMDB names it. */
const named = (fixture: Fixture, pt: string[], en: string[]) => {
  const dir = recordingsCopy(fixture)
  for (const [language, names] of [
    ['pt-BR', pt],
    ['en-US', en],
  ] as const)
    writeFileSync(
      join(dir, 'tmdb', `temporada-9501-1-${language}.json`),
      JSON.stringify({
        episodes: names.map((name, n) => ({
          season_number: 1,
          episode_number: n + 1,
          name,
          air_date: '2019-05-01',
        })),
      }),
    )
  return { ...RECORDED, FILMES_GRAVACOES: dir }
}

test('a localized title can still need the English synopsis and episode credits', async () => {
  const fixture = useFixture()
  const vars = named(fixture, ['Chegada', 'Volta'], ['Arrival', 'Return'])
  writeFileSync(
    join(vars.FILMES_GRAVACOES, 'tmdb', 'temporada-9501-1-en-US.json'),
    JSON.stringify({
      episodes: [1, 2].map((number) => ({
        season_number: 1,
        episode_number: number,
        name: 'Arrival',
        air_date: '2019-05-03',
        overview: number === 1 ? 'A storm comes.' : '',
        crew: [
          { job: 'Director', name: 'Ana' },
          { job: 'Screenplay', name: 'Leo' },
          { job: 'Writer', name: 'Leo' },
          { job: 'Editor', name: 'Lou' },
        ],
        guest_stars: [{ name: 'Eva' }],
      })),
    }),
  )
  const { episodes } = await fixture.ok(seasonPreviews(SHOW, 1), vars)
  expect(episodes[0]).toMatchObject({
    title: 'Chegada',
    airDate: '2019-05-01',
    synopsis: 'A storm comes.',
    synopsisLanguage: 'en',
    directors: ['Ana'],
    writers: ['Leo'],
    guests: ['Eva'],
  })
  expect(episodes[1]).not.toHaveProperty('synopsisLanguage')
})

test('a failed English lookup keeps the Brazilian episode name and synopsis', async () => {
  const fixture = useFixture()
  const vars = named(fixture, ['Chegada', 'Volta'], [])
  const dir = vars.FILMES_GRAVACOES
  writeFileSync(
    join(dir, 'tmdb', 'temporada-9501-1-pt-BR.json'),
    JSON.stringify({
      episodes: [
        {
          season_number: 1,
          episode_number: 1,
          name: 'Atracando',
          overview: 'Uma tempestade.',
        },
        { season_number: 1, episode_number: 2, name: 'Volta' },
      ],
    }),
  )
  recordFailure(dir, 'tmdb', 'temporada-9501-1-en-US', { motivo: 'HTTP 503' })
  const read = await fixture.ok(seasonPreviews(SHOW, 1), vars)
  expect(read).toMatchObject({
    sourceFailed: true,
    episodes: [
      {
        title: 'Atracando',
        synopsis: 'Uma tempestade.',
        synopsisLanguage: 'pt',
      },
      { title: 'Volta' },
    ],
  })
})

const names = async (fixture: Fixture) =>
  (await fixture.ok(showEpisodes({ show: SHOW }))).episodes
    .filter((e) => e.season === 1)
    .map((e) => e.title)

test('a name in another language never shows: Portuguese, else English, else the code alone', async () => {
  const fixture = useFixture()
  made(fixture, 'de')
  expect(await names(fixture)).toEqual(['', ''])
  const vars = named(
    fixture,
    ['Expostos', 'Episódio 2'],
    ['Exposed', 'Noblesse Oblige'],
  )
  const { episodes } = await fixture.ok(seasonPreviews(SHOW, 1), vars)
  expect(episodes.map((e) => e.airDate)).toEqual(['2019-05-01', '2019-05-01'])
  expect(episodes.map((e) => e.title)).toEqual(['Expostos', 'Noblesse Oblige'])
  const page = await fixture.ok(filmPage({ id: SHOW }), vars)
  expect(page.seasons[0]?.episodes[0]).toMatchObject({
    airDate: '2019-05-01',
    today: '2026-11-20',
  })
  // The player's list and Continuar assistindo read the stored ones.
  expect(await names(fixture)).toEqual(['Expostos', 'Noblesse Oblige'])
  await fixture.ok(
    markEpisodes({ person: 'iara', show: SHOW, upTo: 'tt9050711' }),
  )
  const { shows } = await fixture.ok(progress({ person: 'iara' }))
  expect(shows.find((s) => s.show === SHOW)?.next).toMatchObject({
    code: 'T1E2',
    title: 'Noblesse Oblige',
  })
})

test('with placeholders in both languages, only a show made in English keeps the IMDb name', async () => {
  const fixture = useFixture()
  const vars = named(
    fixture,
    ['Episódio 1', 'Episódio 2'],
    ['Episode 1', 'Episode 2'],
  )
  made(fixture, 'de')
  await fixture.ok(nameEpisodes(SHOW, { first: 1 }), vars)
  expect(await names(fixture)).toEqual(['', ''])
  made(fixture, 'en')
  expect(await names(fixture)).toEqual([
    'Die Reise tt9050711',
    'Die Reise tt9050712',
  ])
  change(
    fixture,
    "UPDATE episodios SET titulo = 'Episode #1.1' WHERE id = 'tt9050711'",
  )
  expect(await names(fixture)).toEqual(['', 'Die Reise tt9050712'])
})

test('a season TMDB does not answer is read again', async () => {
  const fixture = useFixture()
  made(fixture, 'en')
  const vars = named(fixture, ['Expostos', 'Nobreza'], [])
  const key = 'temporada-9501-1-pt-BR'
  recordFailure(vars.FILMES_GRAVACOES, 'tmdb', key, { motivo: 'HTTP 503' })
  await fixture.ok(nameEpisodes(SHOW), vars)
  expect(await names(fixture)).toEqual(['', ''])
  rmSync(join(vars.FILMES_GRAVACOES, 'tmdb', `${key}.falha.json`))
  await fixture.ok(nameEpisodes(SHOW), vars)
  expect(await names(fixture)).toEqual(['Expostos', 'Nobreza'])
})

test('the daily read revises pending dates even when every name is known', async () => {
  const fixture = useFixture()
  const vars = named(fixture, ['Expostos', 'Nobreza'], [])
  const path = join(vars.FILMES_GRAVACOES, 'tmdb/temporada-9501-1-pt-BR.json')
  const schedule = (date: string) =>
    writeFileSync(
      path,
      JSON.stringify({
        episodes: ['Expostos', 'Nobreza'].map((name, n) => ({
          season_number: 1,
          episode_number: n + 1,
          name,
          air_date: n ? date : '2019-05-01',
        })),
      }),
    )
  await fixture.ok(
    markEpisodes({ person: 'iara', show: SHOW, upTo: 'tt9050711' }),
  )
  const read = async (day: string) =>
    (await fixture.ok(seasonPreviews(SHOW, 1), { ...vars, FILMES_HOJE: day }))
      .episodes[1]?.airDate
  change(fixture, "UPDATE episodios SET ano = NULL WHERE id = 'tt9050712'")
  schedule('2019')
  const uncertain = await fixture.ok(seasonPreviews(SHOW, 1), {
    ...vars,
    FILMES_HOJE: '2019-04-30',
  })
  expect(uncertain.episodes[1]).toMatchObject({ year: 2019 })
  expect(uncertain.episodes[1]).not.toHaveProperty('airDate')
  schedule('2019-02-29')
  await fixture.ok(nameWatchedShows, { ...vars, FILMES_HOJE: '2019-05-01' })
  expect(await read('2019-05-01')).toBeUndefined()
  schedule('2019-05-04')
  expect(await read('2019-05-01')).toBeUndefined()
  await fixture.ok(nameWatchedShows, { ...vars, FILMES_HOJE: '2019-05-02' })
  expect(await read('2019-05-02')).toBe('2019-05-04')
  schedule('2019-05-07')
  await fixture.ok(nameWatchedShows, { ...vars, FILMES_HOJE: '2019-05-03' })
  expect(await read('2019-05-03')).toBe('2019-05-07')
  recordFailure(vars.FILMES_GRAVACOES, 'tmdb', 'temporada-9501-1-pt-BR', {
    motivo: 'HTTP 503',
  })
  await fixture.ok(nameWatchedShows, { ...vars, FILMES_HOJE: '2019-05-04' })
  expect(await read('2019-05-04')).toBe('2019-05-07')
})

/** Takes answers out of the sources' cache, by their key. */
const forget = (fixture: Fixture, keys: string) => {
  using db = new DatabaseSync(join(fixture.root, 'filmes-cache.sqlite'))
  db.prepare('DELETE FROM respostas WHERE chave GLOB ?').run(keys)
}

const recorded = (
  vars: { FILMES_GRAVACOES: string },
  language: string,
  episodes: readonly object[],
) =>
  writeFileSync(
    join(vars.FILMES_GRAVACOES, `tmdb/temporada-9501-1-${language}.json`),
    JSON.stringify({
      episodes: episodes.map((episode, n) => ({
        season_number: 1,
        episode_number: n + 1,
        ...episode,
      })),
    }),
  )

test('an empty or missing answer keeps the season it had, and says why', async () => {
  const fixture = useFixture()
  const vars = named(fixture, [], [])
  change(fixture, `UPDATE episodios SET ano = NULL WHERE serie_id = '${SHOW}'`)
  recorded(vars, 'pt-BR', [
    { name: 'Expostos', overview: 'Uma queda.', air_date: '2026-11-19' },
    { name: 'Nobreza', overview: 'Um jantar.', air_date: '2026-12-01' },
  ])
  await fixture.ok(
    markEpisodes({ person: 'iara', show: SHOW, upTo: 'tt9050711' }),
  )
  const before = await fixture.ok(seasonPreviews(SHOW, 1), vars)
  const said = vi.spyOn(console, 'log').mockReturnValue()
  onTestFinished(() => said.mockRestore())
  const season = async (day: string) => {
    const at = { ...vars, FILMES_HOJE: day }
    await fixture.ok(nameWatchedShows, at)
    return (await fixture.ok(seasonPreviews(SHOW, 1), at)).episodes
  }
  const good = before.episodes.map(({ today: _today, ...episode }) => episode)
  recorded(vars, 'pt-BR', [])
  expect(await season('2026-11-21')).toMatchObject(good)
  // What a 404 leaves.
  rmSync(join(vars.FILMES_GRAVACOES, 'tmdb/temporada-9501-1-pt-BR.json'))
  expect(await season('2026-11-22')).toMatchObject(good)
  expect(await names(fixture)).toEqual(['Expostos', 'Nobreza'])
  expect(said.mock.calls.flat().join(' ')).toContain('season refresh: empty')
  // With no answer kept, the names stay all the same.
  forget(fixture, 'temporada-*')
  expect((await season('2026-11-23')).map((e) => e.title)).toEqual([
    'Expostos',
    'Nobreza',
  ])
})

test('playback fills the calendar of a season named before there was one', async () => {
  const fixture = useFixture()
  const vars = named(fixture, ['Expostos', 'Nobreza'], [])
  await fixture.ok(nameEpisodes(SHOW), vars)
  const days = async () =>
    (await fixture.ok(showEpisodes({ show: SHOW, airDates: true }))).episodes
      .filter((e) => e.season === 1)
      .map((e) => [e.airDate, e.today])
  forget(fixture, `${SHOW}:*`)
  expect(await days()).toEqual([
    [undefined, undefined],
    [undefined, undefined],
  ])
  await fixture.ok(nameEpisodes(SHOW, { first: 1 }), vars)
  expect(await days()).toEqual([
    ['2019-05-01', '2026-11-20'],
    ['2019-05-01', '2026-11-20'],
  ])
})

test('the dates kept among the answers of TMDB still show until the season is read again', async () => {
  const fixture = useFixture()
  const vars = named(fixture, ['Expostos', 'Nobreza'], [])
  await fixture.ok(nameEpisodes(SHOW), vars)
  forget(fixture, `${SHOW}:*`)
  {
    using db = new DatabaseSync(join(fixture.root, 'filmes-cache.sqlite'))
    db.prepare(
      "INSERT INTO respostas VALUES ('tmdb', ?, ?, '2026-11-01', '2027-05-01')",
    ).run(`calendar-${SHOW}-1`, JSON.stringify({ tt9050711: '2019-04-30' }))
  }
  const days = async () =>
    (await fixture.ok(showEpisodes({ show: SHOW, airDates: true }))).episodes
      .filter((e) => e.season === 1)
      .map((e) => [e.airDate, e.today])
  expect(await days()).toEqual([
    ['2019-04-30', '2026-11-20'],
    [undefined, '2026-11-20'],
  ])
  await fixture.ok(nameEpisodes(SHOW, { first: 1 }), vars)
  expect((await days())[0]).toEqual(['2019-05-01', '2026-11-20'])
})

test('Hoje comes alone only where the calendar was read and has no day', async () => {
  const fixture = useFixture()
  const vars = named(fixture, [], [])
  recorded(vars, 'pt-BR', [
    { name: 'Expostos', air_date: '2019-05-01' },
    { name: 'Nobreza' },
  ])
  const unread = await fixture.ok(filmPage({ id: SHOW }), vars)
  expect(unread.seasons[0]?.episodes[1]).not.toHaveProperty('today')
  await fixture.ok(seasonPreviews(SHOW, 1), vars)
  const { seasons } = await fixture.ok(filmPage({ id: SHOW }), vars)
  expect(seasons[0]?.episodes[1]).toMatchObject({ today: '2026-11-20' })
  expect(seasons[0]?.episodes[1]).not.toHaveProperty('airDate')
  expect(seasons[1]?.episodes[0]).not.toHaveProperty('today')
})

test('a cached Brazilian season does not wait for the English, which the next read has', async () => {
  const fixture = useFixture()
  const vars = named(fixture, ['Chegada', 'Volta'], [])
  recordFailure(vars.FILMES_GRAVACOES, 'tmdb', 'temporada-9501-1-en-US', {
    motivo: 'HTTP 503',
  })
  await fixture.ok(seasonPreviews(SHOW, 1), vars)
  rmSync(join(vars.FILMES_GRAVACOES, 'tmdb/temporada-9501-1-en-US.falha.json'))
  recorded(vars, 'en-US', [{ overview: 'A storm comes.' }])
  const engine = makeEngine({ ...fixture.vars, ...vars })
  onTestFinished(() => engine.dispose())
  const read = async () => {
    const answer = await engine.run(seasonPreviews(SHOW, 1))
    if (answer.exitCode !== 0) throw new Error('no season')
    return answer.output.episodes[0]
  }
  const first = await read()
  expect(first).toMatchObject({ title: 'Chegada', airDate: '2019-05-01' })
  expect(first).not.toHaveProperty('synopsis')
  await vi.waitFor(async () =>
    expect(await read()).toMatchObject({
      synopsis: 'A storm comes.',
      synopsisLanguage: 'en',
    }),
  )
})

test('a missing episode keeps its season pending after the others aired', async () => {
  const fixture = useFixture()
  const vars = named(fixture, ['Expostos'], ['Exposed', 'Nobility'])
  await fixture.ok(
    markEpisodes({ person: 'iara', show: SHOW, upTo: 'tt9050711' }),
  )
  await fixture.ok(seasonPreviews(SHOW, 1), vars)
  writeFileSync(
    join(vars.FILMES_GRAVACOES, 'tmdb/temporada-9501-1-pt-BR.json'),
    JSON.stringify({
      episodes: ['Expostos', 'Nobreza'].map((name, n) => ({
        season_number: 1,
        episode_number: n + 1,
        name,
        air_date: '2019-05-02',
      })),
    }),
  )
  const tomorrow = { ...vars, FILMES_HOJE: '2026-11-21' }
  await fixture.ok(nameWatchedShows, tomorrow)
  const read = await fixture.ok(seasonPreviews(SHOW, 1), tomorrow)
  expect(read.episodes[1]?.airDate).toBe('2019-05-02')
})

test('the shows someone watches are named ahead', async () => {
  const fixture = useFixture()
  made(fixture, 'de')
  const vars = named(fixture, ['Expostos', 'Nobreza'], [])
  await fixture.ok(
    markEpisodes({ person: 'iara', show: SHOW, upTo: 'tt9050711' }),
  )
  expect(await fixture.ok(nameWatchedShows, vars)).toBeGreaterThan(0)
  expect(await names(fixture)).toEqual(['Expostos', 'Nobreza'])
})

test('a profile hides previews until she watches or asks for just that episode', async () => {
  const fixture = useFixture()
  const person = 'iara'
  const episode = 'tt9050713'
  const read = (reveal?: string) =>
    fixture.ok(seasonPreviews(SHOW, 2, { person, reveal }), RECORDED)
  const visible = (await read()).episodes[0]
  expect(visible).toMatchObject({
    title: 'O inverno chega',
    synopsis: 'A vila enfrenta uma tempestade.',
    still: 'https://image.tmdb.org/t/p/w780/winter.jpg',
  })
  await fixture.ok(
    audioProfileSet({
      person,
      profile: { ...DEFAULT_AUDIO_PROFILE, hideSpoilers: true },
    }),
  )
  const hidden = (await read()).episodes[0]
  expect(hidden).toMatchObject({ code: 'T2E1', title: '', hidden: true })
  expect(hidden).not.toHaveProperty('still')
  expect(hidden).not.toHaveProperty('synopsis')
  const opened = await read(episode)
  expect(opened.episodes[0]).toEqual(visible)
  expect(opened.episodes[1]).toMatchObject({ title: '', hidden: true })
  expect((await read()).episodes[0]).toEqual(hidden)
  await fixture.ok(markEpisodes({ person, show: SHOW, episodes: [episode] }))
  expect((await read()).episodes[0]).toEqual(visible)
})

test('the page, player, progress and Continue watching agree on the unseen episode', async () => {
  const f = useFixture()
  const person = 'iara'
  const { deviceToken } = await f.ok(
    pairTv('casa-do-bruno'),
    {},
    { owner: 'bruno' },
  )
  const page = () => f.ok(filmPage({ id: SHOW, viewer: person }), RECORDED)
  await f.ok(markEpisodes({ person, show: SHOW, upTo: 'tt9050712' }))
  await f.ok(seasonPreviews(SHOW, 2), RECORDED)
  expect((await page()).viewer?.progress?.next?.title).toBe('O inverno chega')
  await f.ok(
    audioProfileSet({
      person,
      profile: { ...DEFAULT_AUDIO_PROFILE, hideSpoilers: true },
    }),
  )
  const hidden = { code: 'T2E1', title: '', hidden: true }
  const after = await page()
  expect(after.viewer?.progress?.next).toMatchObject(hidden)
  expect(after.seasons[1].episodes[0]).toMatchObject(hidden)
  expect(after.seasons[0].episodes[0]).not.toHaveProperty('hidden')
  expect((await f.ok(progress({ person }))).shows).toContainEqual(
    expect.objectContaining({ next: expect.objectContaining(hidden) }),
  )
  const list = await f.ok(tvEpisodes(deviceToken, person, SHOW))
  expect(list.episodes[2]).toMatchObject(hidden)
  const shelf = await f.ok(tvShelves(deviceToken, person))
  expect(
    shelf.unfinished.find((item) => item.id === SHOW)?.episode,
  ).toMatchObject(hidden)

  for (const state of ['paused', 'left'] as const) {
    await f.ok(setShowState({ person, show: SHOW, state }))
    expect((await f.ok(progress({ person }))).shows).not.toContainEqual(
      expect.objectContaining({ show: SHOW }),
    )
    expect((await page()).viewer?.progress?.next).toMatchObject(hidden)
    await f.ok(setShowState({ person, show: SHOW, state: null }))
    expect((await f.ok(progress({ person }))).shows).toContainEqual(
      expect.objectContaining({
        show: SHOW,
        next: expect.objectContaining(hidden),
      }),
    )
  }
})
