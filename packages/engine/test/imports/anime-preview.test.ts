import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { expect, test } from 'vite-plus/test'
import {
  browseCatalog,
  importAnimeFile,
  personImports,
  personWatchlistOf,
  previewImport,
  serviceSummary,
} from '../../src/index.ts'
import { useAnime } from '../anime-shows.ts'

test('an anime preview can match a movie added by TMDB during the import and leaves nothing behind', async () => {
  const { fixture, config, update, tmdb, vars } = useAnime()
  const person = 'teo'
  const film = 'tt9418601'
  appendFileSync(
    join(config, 'anime_ids.toml'),
    '\n[[entries]]\nsite = "mal"\nid = 7654321\ntitle = "tt9418601"\n',
  )
  tmdb('find-tt9418601-pt-BR', {
    movie_results: [
      {
        id: 418601,
        title: 'Farol de Papel',
        original_title: 'Paper Light',
        release_date: '1998-07-01',
        adult: false,
      },
    ],
    tv_results: [],
  })
  await update()
  const content = Buffer.from(
    '<myanimelist><anime><series_animedb_id>7654321</series_animedb_id><my_status>Plan to Watch</my_status></anime></myanimelist>',
  )
  const load = importAnimeFile({ person, content })
  const catalog = async () =>
    (await fixture.ok(browseCatalog({ q: 'farol de papel' }), vars)).films
  const marks = () =>
    fixture.ok(personWatchlistOf({ person, films: [film] }), vars)
  const before = await fixture.ok(personImports(person), vars)
  const broken = importAnimeFile({
    person,
    content: Buffer.from('<myanimelist>'),
  })
  const failed = await fixture.run(
    previewImport(Effect.andThen(load, broken)),
    vars,
  )
  expect(failed).toMatchObject({ output: { error: { code: 'invalid_file' } } })
  expect(await catalog()).toEqual([])
  expect(await marks()).toEqual({})
  expect(await fixture.ok(personImports(person), vars)).toEqual(before)

  const preview = await fixture.ok(previewImport(load), vars)
  expect(preview).toMatchObject({ matched: 1, outside: 0 })
  expect(await catalog()).toEqual([])
  expect(await marks()).toEqual({})
  expect(await fixture.ok(personImports(person), vars)).toEqual(before)
  expect(
    await fixture.ok(serviceSummary({ person, service: 'myanimelist' }), vars),
  ).toMatchObject({ waiting: [] })
  expect(await fixture.ok(load, vars)).toEqual(preview)
  expect(await catalog()).toHaveLength(1)
  expect(await marks()).toEqual({ [film]: 'MyAnimeList' })
})
