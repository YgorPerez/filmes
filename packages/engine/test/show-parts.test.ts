// The parts of a show, their Notas and the absolute number (#4189), over the recorded slice of the anime map.

import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vite-plus/test'
import {
  exportMyData,
  filmPage,
  markEpisodes,
  personSeen,
  progress,
  ratePart,
  rebuild,
  restoreMyData,
  type RunOptions,
  setShowState,
  showEpisodes,
  showParts,
  showStates,
  signIn,
} from '../src/index.ts'
import {
  animeOn,
  episodeId,
  NARUTO,
  TITAN,
  TITAN_SEASONS,
  tmdbTitan,
  useAnime,
} from './anime-shows.ts'
import { type Fixture, useFixture } from './fixture.ts'
import { makeAnime } from './make-anime.ts'
import { recordFailure } from './sources/support.ts'

const person = 'iara'
const THIRD_SECOND = Array.from({ length: 10 }, (_, n) =>
  episodeId(TITAN, 3, 13 + n),
)
const FIRST = Array.from({ length: 25 }, (_, n) => episodeId(TITAN, 1, n + 1))

async function titanOn(
  fixture: Fixture,
  seasons: readonly number[] = TITAN_SEASONS,
) {
  const scene = animeOn(fixture)
  const { add, update, vars } = scene
  add(TITAN, seasons)
  await update()
  const parts = (who?: string) =>
    fixture.ok(showParts({ show: TITAN, person: who }), vars)
  const rate = (episodes: readonly string[], rating: number | null) =>
    fixture.ok(ratePart({ person, show: TITAN, episodes, rating }), vars)
  const rating = async () => {
    const page = await fixture.ok(filmPage({ id: TITAN, viewer: person }))
    return page.viewer?.rating
  }
  return { ...scene, parts, rate, rating }
}

test('a show with split cours has a part for each, over the Episódios it has', async () => {
  const { parts } = await titanOn(useFixture())
  const read = await parts()
  expect(read.parts.map((part) => [part.label, part.absolute])).toEqual([
    ['Temporada 1', { from: 1, to: 25 }],
    ['Temporada 2', { from: 26, to: 37 }],
    ['Temporada 3, parte 1', { from: 38, to: 49 }],
    ['Temporada 3, parte 2', { from: 50, to: 59 }],
    ['Temporada 4, parte 1', { from: 60, to: 75 }],
    ['Temporada 4, parte 2', { from: 76, to: 87 }],
  ])
  expect(read.parts[3]).toEqual({
    label: 'Temporada 3, parte 2',
    name: null,
    format: 'TV',
    ids: expect.objectContaining({ anilist: 104578, mal: 38524 }) as unknown,
    from: { season: 3, number: 13 },
    to: { season: 3, number: 22 },
    absolute: { from: 50, to: 59 },
    year: 2002,
    endYear: 2002,
    episodes: THIRD_SECOND,
    rating: null,
  })
})

test('a part has the name TMDB gives its season, and one that only counts is no name', async () => {
  const scene = await titanOn(useFixture())
  tmdbTitan(scene, [
    'Temporada 1',
    '2ª Temporada',
    'O Porão',
    'Temporada Final',
  ])
  const { parts } = await scene.parts()
  expect(parts.map(({ label, name }) => [label, name])).toEqual([
    ['Temporada 1', null],
    ['Temporada 2', null],
    ['O Porão, parte 1', 'O Porão'],
    ['O Porão, parte 2', 'O Porão'],
    ['Temporada Final, parte 1', 'Temporada Final'],
    ['Temporada Final, parte 2', 'Temporada Final'],
  ])
})

test('without TMDB the parts are called by their place, and the answer says it failed', async () => {
  const scene = await titanOn(useFixture())
  recordFailure(scene.recordings, 'tmdb', `find-${TITAN}-pt-BR`, {
    motivo: 'HTTP 503',
  })
  const read = await scene.parts()
  expect(read.sourceFailed).toBe(true)
  expect(read.parts[3]!.label).toBe('Temporada 3, parte 2')
})

test('a season one of whose parts is unknown says the Episódios, not which part it is', async () => {
  // The IMDb has more of the last season than any entry does.
  const { parts } = await titanOn(useFixture(), [25, 12, 22, 30])
  const labels = (await parts()).parts.map(({ label }) => label)
  expect(labels).not.toContain('Temporada 4, parte 1')
  expect(labels.slice(0, 4)).toEqual([
    'Temporada 1',
    'Temporada 2',
    'Temporada 3, parte 1',
    'Temporada 3, parte 2',
  ])
})

test('a show of one long season is one entry, and has no parts', async () => {
  const { add, update, fixture, vars } = useAnime()
  add(NARUTO, [220])
  makeAnime(fixture, NARUTO)
  await update()
  expect(await fixture.ok(showParts({ show: NARUTO }), vars)).toEqual({
    show: NARUTO,
    parts: [],
  })
  const episodes = Array.from({ length: 220 }, (_, n) =>
    episodeId(NARUTO, 1, n + 1),
  )
  const done = await fixture.run(
    ratePart({ person, show: NARUTO, episodes, rating: 8 }),
    vars,
  )
  expect(done.output).toMatchObject({ error: { code: 'invalid_usage' } })
  const [season] = (await fixture.ok(filmPage({ id: NARUTO }))).seasons
  expect(season!.episodes.at(-1)).toMatchObject({ number: 220, absolute: 220 })
})

test('a show whose entries do not resolve, and one that is no anime, have no parts', async () => {
  const { add, update, fixture, vars } = useAnime()
  add(NARUTO, [100, 119])
  await update()
  const none = async (show: string) =>
    (await fixture.ok(showParts({ show }), vars)).parts
  expect(await none(NARUTO)).toEqual([])
  expect(await none('tt9050701')).toEqual([])
})

test('the list of Episódios has the absolute number of each, only on an anime', async () => {
  const { add, fixture } = useAnime()
  add(TITAN, TITAN_SEASONS)
  const read = async () =>
    (await fixture.ok(showEpisodes({ show: TITAN }))).episodes
  expect((await read())[0]).not.toHaveProperty('absolute')
  makeAnime(fixture, TITAN)
  expect((await read())[49]).toMatchObject({ code: 'T3E13', absolute: 50 })
})

test('the absolute number counts the regular Episódios of an anime alone', async () => {
  const { add, fixture } = useAnime()
  add(TITAN, TITAN_SEASONS)
  using db = new DatabaseSync(fixture.database)
  db.prepare(
    "INSERT INTO episodios VALUES ('tt25601400001', ?, 0, 1, 'Special', 2002, 24)",
  ).run(TITAN)
  const numbers = async () =>
    (await fixture.ok(filmPage({ id: TITAN }))).seasons.map(({ episodes }) => [
      episodes[0]!.absolute,
      episodes.at(-1)!.absolute,
    ])
  expect(new Set((await numbers()).flat())).toEqual(new Set([undefined]))
  makeAnime(fixture, TITAN)
  expect(await numbers()).toEqual([
    [1, 25],
    [26, 37],
    [38, 59],
    [60, 87],
  ])
})

test('marking a part marks its Episódios, moves no mark she had and ends a Pausado', async () => {
  const { fixture, parts } = await titanOn(useFixture())
  await fixture.ok(
    markEpisodes({
      person,
      show: TITAN,
      episodes: [THIRD_SECOND[0]!],
      date: '2026-11-01',
      rating: 9,
    }),
  )
  const line = fixture.docs.read(`episodes/${person}.md`).trimEnd()
  await fixture.ok(setShowState({ person, show: TITAN, state: 'paused' }))
  const part = (await parts()).parts[3]!
  const done = await fixture.ok(
    markEpisodes({ person, show: TITAN, episodes: part.episodes }),
  )
  expect(done.marked.map(({ episode }) => episode)).toEqual(
    THIRD_SECOND.slice(1),
  )
  expect(fixture.docs.read(`episodes/${person}.md`)).toContain(line)
  expect((await fixture.ok(showStates({ person }))).shows).toEqual([])
})

test('neither the map nor a Nota of a part moves what she had', async () => {
  const { fixture, add, update, vars } = useAnime()
  add(TITAN, TITAN_SEASONS)
  const episodes = FIRST.slice(0, 3)
  await fixture.ok(markEpisodes({ person, show: TITAN, episodes }))
  await fixture.ok(personSeen({ person, film: TITAN, rating: '6/10' }))
  const had = async () => ({
    file: fixture.docs.read(`people/${person}.md`),
    history: fixture.docs.read(`episodes/${person}.md`),
    progress: (await fixture.ok(progress({ person }))).shows,
    rating: (await fixture.ok(filmPage({ id: TITAN, viewer: person }))).viewer
      ?.rating,
  })
  const before = await had()
  expect(before.rating).toMatchObject({ value: 6 })
  await update()
  await fixture.ok(showParts({ show: TITAN, person }), vars)
  expect(await had()).toEqual(before)
  await fixture.ok(
    ratePart({ person, show: TITAN, episodes: FIRST, rating: 10 }),
    vars,
  )
  expect(await had()).toEqual(before)
})

test('a show she gave no Nota has the mean of its parts, by their Episódios, before the one of her Episódios', async () => {
  const { fixture, rate, rating, parts } = await titanOn(useFixture())
  for (const episode of FIRST.slice(0, 3))
    await fixture.ok(
      markEpisodes({ person, show: TITAN, episodes: [episode], rating: 2 }),
    )
  expect(await rating()).toMatchObject({ value: 2 })
  await rate(FIRST, 8)
  expect(await rating()).toMatchObject({ value: 8 })
  // (25 x 8 + 10 x 4) / 35
  expect(await rate(THIRD_SECOND, 4)).toMatchObject({ previous: null })
  expect(await rating()).toMatchObject({ value: 6.9 })
  expect((await parts(person)).parts.map((part) => part.rating?.value)).toEqual(
    [8, undefined, undefined, 4, undefined, undefined],
  )

  expect(await rate(THIRD_SECOND, 5)).toMatchObject({ previous: 4 })
  await rate(FIRST, null)
  expect(await rating()).toMatchObject({ value: 5 })
  expect(await rate(THIRD_SECOND, null)).toMatchObject({ previous: 5 })
  expect(await rating()).toMatchObject({ value: 2 })
})

test('a selection that is no part cannot change the show or the saved Notas', async () => {
  const { fixture, rate, rating, vars } = await titanOn(useFixture())
  await rate(FIRST, 8)
  const saved = () => fixture.docs.read(`part-ratings/${person}.json`)
  const before = saved()
  for (const [show, episodes] of [
    [TITAN, [episodeId(TITAN, 3, 1), episodeId(TITAN, 3, 3)]],
    [TITAN, [episodeId(TITAN, 3, 1), episodeId(TITAN, 3, 13)]],
    ['tt9050701', ['tt9050711']],
  ] as const) {
    const done = await fixture.run(
      ratePart({ person, show, episodes, rating: 1 }),
      vars,
    )
    expect(done.output).toMatchObject({ error: { code: 'invalid_usage' } })
  }
  expect(await rating()).toMatchObject({ value: 8 })
  expect(saved()).toBe(before)
})

test('a Nota follows the Episódios of its part when the map draws the parts anew', async () => {
  const { rate, parts, config } = await titanOn(useFixture())
  // The part had two Episódios less when she gave it.
  const overrides = join(config, 'anime_ids.toml')
  writeFileSync(
    overrides,
    `
[[entries]]
site = "mal"
id = 38524
title = "${TITAN}"
ranges = [{ first = 1, last = 8, season = 3, episode = 13 }]
`,
  )
  await rate(THIRD_SECOND.slice(0, 8), 7)
  writeFileSync(overrides, '')
  expect((await parts()).parts[3]!.episodes).toEqual(THIRD_SECOND)
  const rated = async () =>
    (await parts(person)).parts.flatMap(({ label, rating }) =>
      rating ? [[label, rating.value]] : [],
    )
  expect(await rated()).toEqual([['Temporada 3, parte 2', 7]])
  // In the place of the one it had, not beside it.
  await rate(THIRD_SECOND, 9)
  expect(await rated()).toEqual([['Temporada 3, parte 2', 9]])
  expect(await rate(THIRD_SECOND, null)).toMatchObject({ previous: 9 })
  expect(await rated()).toEqual([])
})

test('a Nota of a part is from 1 to 10, over Episódios of the show', async () => {
  const { fixture, vars } = await titanOn(useFixture())
  const refused = async (episodes: string[], rating: number) => {
    const done = await fixture.run(
      ratePart({ person, show: TITAN, episodes, rating }),
      vars,
    )
    return done.exitCode === 0 ? null : done.output.error.code
  }
  expect(await refused(FIRST, 11)).toBe('invalid_usage')
  expect(await refused([], 8)).toBe('invalid_usage')
  expect(await refused(['tt9050711'], 8)).toBe('invalid_usage')
})

test('a show of one season in the IMDb has the parts the names of TMDB prove', async () => {
  const scene = await titanOn(useFixture(), [87])
  tmdbTitan(scene, ['Temporada 1', 'Temporada 2', 'Temporada 3', 'O Fim'])
  const { parts } = await scene.parts()
  expect(
    parts.map(({ label, from, to }) => [label, from.number, to.number]),
  ).toEqual([
    ['Parte 1', 1, 25],
    ['Parte 2', 26, 37],
    ['Parte 3', 38, 49],
    ['Parte 4', 50, 59],
    ['O Fim, parte 1', 60, 75],
    ['O Fim, parte 2', 76, 87],
  ])
})

test('a rebuild keeps the Nota the parts give the show', async () => {
  const { fixture, config, update, vars } = useAnime()
  const show = 'tt9050701'
  writeFileSync(
    join(config, 'anime_ids.toml'),
    [1, 2]
      .map(
        (episode) => `
[[entries]]
site = "mal"
id = ${900000 + episode}
title = "${show}"
ranges = [{ first = 1, last = 1, season = 1, episode = ${episode} }]
`,
      )
      .join(''),
  )
  await update()
  await fixture.ok(
    ratePart({ person: 'bruno', show, episodes: ['tt9050711'], rating: 7 }),
    vars,
  )
  await fixture.ok(rebuild)
  const page = await fixture.ok(filmPage({ id: show, viewer: 'bruno' }))
  expect(page.viewer?.rating).toMatchObject({ value: 7 })
})

test('Baixar meus dados takes her Notas of parts, and restoring brings back the ones she lacks', async () => {
  const { fixture: f, vars } = await titanOn(useFixture())
  const account = async (name: string) => {
    const signed = await f.ok(
      signIn({ sub: name, email: `${name}@example.org`, name }),
    )
    if (signed.kind !== 'account') throw new Error('no account')
    const as: RunOptions = {
      account: signed.account,
      owner: signed.login.person,
    }
    return { id: signed.account, person: signed.login.person, as }
  }
  const [ana, beto] = [await account('Ana'), await account('Beto')]
  for (const [episodes, rating] of [
    [FIRST, 8],
    [THIRD_SECOND, 4],
  ] as const)
    await f.ok(
      ratePart({ person: ana.person, show: TITAN, episodes, rating }),
      vars,
      ana.as,
    )
  await f.ok(
    ratePart({ person: beto.person, show: TITAN, episodes: FIRST, rating: 2 }),
    vars,
    beto.as,
  )
  const { content } = await f.ok(exportMyData({ account: ana.id }), {}, ana.as)
  const restore = () =>
    f.ok(restoreMyData({ account: beto.id, zip: content }), {}, beto.as)
  const first = await restore()
  expect(first.added).toMatchObject({ partRatings: 1 })
  expect(first.kept).toMatchObject({ partRatings: 1 })
  // (25 x 2 + 10 x 4) / 35
  const page = await f.ok(
    filmPage({ id: TITAN, viewer: beto.person }),
    {},
    beto.as,
  )
  expect(page.viewer?.rating).toMatchObject({ value: 2.6 })
  expect((await restore()).added).toMatchObject({ partRatings: 0 })
})
