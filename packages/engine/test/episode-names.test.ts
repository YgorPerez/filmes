// The name of an episode (#3790): TMDB's in Portuguese, else in English, else none. Vila Serena is made German here,
// with names in German in the Catálogo.

import { DatabaseSync } from 'node:sqlite'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import {
  audioProfileSet,
  DEFAULT_AUDIO_PROFILE,
  filmPage,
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
  expect(episodes.map((e) => e.title)).toEqual(['Expostos', 'Noblesse Oblige'])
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
