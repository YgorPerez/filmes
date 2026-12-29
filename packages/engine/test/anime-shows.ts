// Shows of the recorded slice of the anime map (`tests/fixture/gravacoes/anime`), with the seasons each test gives them.

import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  outsideEntriesOf,
  outsideOfEpisode,
  resolveOutsideEntries,
  updateAnimeMap,
  type OutsideEpisode,
} from '../src/index.ts'
import { type Fixture, useFixture } from './fixture.ts'
import { RECORDED, recordingsCopy } from './sources/support.ts'

export const TITAN = 'tt2560140'
export const NARUTO = 'tt0409591'

/** Attack on Titan, whose third and fourth seasons are two entries each outside. */
export const TITAN_SEASONS = [25, 12, 22, 28] as const

export const episodeId = (show: string, season: number, number: number) =>
  `${show}${season}${String(number).padStart(3, '0')}`

export const animeOn = (fixture: Fixture) => {
  const recordings = recordingsCopy(fixture)
  const vars = { ...RECORDED, FILMES_GRAVACOES: recordings }
  const add = (id: string, seasons?: ReadonlyArray<number>) => {
    using db = new DatabaseSync(fixture.database)
    db.exec('BEGIN')
    db.prepare(
      'INSERT INTO filmes (id, titulo, ano, votos, kind) VALUES (?, ?, 2001, 900, ?)',
    ).run(id, id, seasons ? 'show' : 'film')
    const insert = db.prepare(
      'INSERT INTO episodios VALUES (?, ?, ?, ?, ?, 2002, 24)',
    )
    let run = 0
    seasons?.forEach((size, n) => {
      for (let number = 1; number <= size; number++)
        insert.run(
          episodeId(id, n + 1, number),
          id,
          n + 1,
          number,
          `Chapter of ${name(++run)}`,
        )
    })
    db.exec('COMMIT')
  }
  return {
    add,
    fixture,
    vars,
    config: fixture.config,
    recordings,
    update: (more = {}) => fixture.run(updateAnimeMap, { ...vars, ...more }),
    resolve: async (one: OutsideEpisode) =>
      (await fixture.ok(resolveOutsideEntries([one]), vars))[0],
    entries: (title: string) => fixture.ok(outsideEntriesOf(title), vars),
    back: (title: string, season?: number, number?: number) =>
      fixture.ok(
        outsideOfEpisode(
          title,
          season === undefined ? undefined : { season, number: number! },
        ),
        vars,
      ),
    tmdb: (key: string, body: unknown) =>
      writeFileSync(
        join(recordings, 'tmdb', `${key}.json`),
        JSON.stringify(body),
      ),
  }
}

export const useAnime = () => animeOn(useFixture())

/** A name of its own for each episode of a run: 28 is `bi`. */
const name = (n: number) => {
  let word = ''
  for (let rest = n; rest > 0; rest = Math.floor((rest - 1) / 26))
    word = String.fromCharCode(97 + ((rest - 1) % 26)) + word
  return word
}

/** TMDB's seasons of a show, over the names `add` gives its Episódios. Naruto's go on counting from one to the next. */
const tmdbShow = (
  { tmdb }: Pick<ReturnType<typeof useAnime>, 'tmdb'>,
  show: string,
  id: number,
  sizes: ReadonlyArray<number>,
  names: ReadonlyArray<string> = [],
) => {
  tmdb(`find-${show}-pt-BR`, {
    movie_results: [],
    tv_results: [{ id, name: 'A show' }],
  })
  tmdb(`extras-tv-${id}`, {
    seasons: sizes.map((size, n) => ({
      season_number: n + 1,
      episode_count: size,
      ...(names[n] !== undefined && { name: names[n] }),
    })),
  })
  let run = 0
  sizes.forEach((size, n) => {
    const episodes = Array.from({ length: size }, (_, at) => ({
      season_number: n + 1,
      episode_number: show === NARUTO ? run + 1 : at + 1,
      name: `Chapter of ${name(++run)}`,
      air_date: '2002-05-01',
    }))
    for (const language of ['pt-BR', 'en-US'])
      tmdb(`temporada-${id}-${n + 1}-${language}`, { episodes })
  })
}

type Scene = Pick<ReturnType<typeof useAnime>, 'tmdb'>

export const tmdbNaruto = (scene: Scene) =>
  tmdbShow(scene, NARUTO, 46260, [52, 52, 54, 62])

export const tmdbTitan = (scene: Scene, names: ReadonlyArray<string>) =>
  tmdbShow(scene, TITAN, 1429, TITAN_SEASONS, names)
