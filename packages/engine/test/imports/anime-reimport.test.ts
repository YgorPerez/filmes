import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { expect, test } from 'vite-plus/test'
import {
  previewImport,
  serviceSummary,
  personImports,
  removeImport,
  episodeHistory,
  Fetch,
  importAnimeFile,
} from '../../src/index.ts'
import { TITAN, TITAN_SEASONS, useAnime } from '../anime-shows.ts'

const person = 'teo'
const row = (id: number, n: number) =>
  `<anime><series_animedb_id>${id}</series_animedb_id><my_status>Watching</my_status><my_watched_episodes>${n}</my_watched_episodes></anime>`
const file = (rows: string) =>
  importAnimeFile({
    person,
    content: Buffer.from('<myanimelist>' + rows + '</myanimelist>'),
  })

test.each([false, true])(
  'an import waiting for TMDB keeps episodes another file brought in the meantime (preview: %s)',
  async (preview) => {
    const { fixture, vars, add, update, config } = useAnime()
    add(TITAN, TITAN_SEASONS)
    appendFileSync(
      join(config, 'anime_ids.toml'),
      '\n[[entries]]\nsite = "mal"\nid = 7654321\ntitle = "tt9418601"\n',
    )
    await update()
    const asked = Promise.withResolvers<void>()
    const resume = Promise.withResolvers<void>()
    const network: typeof globalThis.fetch = async () => {
      asked.resolve()
      await resume.promise
      return Response.json({ movie_results: [], tv_results: [] })
    }
    const operation = file(row(38524, 3) + row(7654321, 1))
    const slow = fixture.run(
      (preview ? previewImport(operation) : operation).pipe(
        Effect.provideService(Fetch, network),
      ),
      { ...vars, FILMES_GRAVACOES: undefined, FILMES_TMDB_CHAVE: 'k' },
    )
    await Promise.race([
      asked.promise,
      slow.then(() => {
        throw new Error('TMDB not reached')
      }),
    ])
    try {
      expect(await fixture.ok(file(row(38524, 7)), vars)).toMatchObject({
        episodes: 7,
      })
    } finally {
      resume.resolve()
    }
    expect(await slow).toMatchObject(
      preview
        ? { output: { error: { code: 'update_failed' } } }
        : { exitCode: 0, output: { episodes: 0 } },
    )
    const history = await fixture.ok(episodeHistory(person), vars)
    expect(
      history.find((s) => s.show === TITAN)?.seasons[0]?.episodes,
    ).toHaveLength(7)
  },
)
test('a file covering two shows keeps only the episodes already placed and waits for the rest', async () => {
  const { fixture, vars, add, update, recordings } = useAnime()
  const a = 'tt9991234'
  const b = 'tt9991235'
  add(a, [2])
  add(b, [2])
  const folder = join(recordings, 'anime')
  const lists = join(folder, 'anime-lists.json')
  const mappings = join(folder, 'mappings.json')
  const rows = JSON.parse(readFileSync(lists, 'utf8')) as unknown[]
  rows.push({ type: 'TV', mal_id: 7654321, imdb_id: [a, b] })
  writeFileSync(lists, JSON.stringify(rows))
  writeFileSync(
    mappings,
    JSON.stringify({
      ...(JSON.parse(readFileSync(mappings, 'utf8')) as object),
      'mal:7654321': {
        ['imdb_show:' + a + ':s1']: { '1-2': '1-2' },
        ['imdb_show:' + b + ':s1']: { '3-4': '1-2' },
      },
    }),
  )
  await update()
  const first = file(row(7654321, 2))
  const both = file(row(7654321, 3))
  const history = () => fixture.ok(episodeHistory(person), vars)
  expect(await fixture.ok(both, vars)).toMatchObject({
    matched: 0,
    outside: 1,
    episodes: 0,
  })
  expect(await history()).toEqual([])
  const [record] = (await fixture.ok(personImports(person), vars)).imports
  await fixture.ok(
    removeImport({
      person,
      file: record!.file,
      author: { name: 'Teo', email: '' },
    }),
    vars,
  )
  expect(await fixture.ok(first, vars)).toMatchObject({
    matched: 1,
    outside: 0,
    episodes: 2,
  })
  const before = await history()
  expect(before).toMatchObject([{ show: a }])
  expect(await fixture.ok(both, vars)).toMatchObject({
    outside: 1,
    episodes: 0,
  })
  expect(await history()).toEqual(before)
  expect(
    JSON.parse(fixture.docs.read(`unmatched/${person}.json`)),
  ).toMatchObject([
    {
      service: 'myanimelist',
      reason: 'several_titles',
      title: null,
      entry: { watched: [{ number: 3 }] },
    },
  ])
  expect(
    (await fixture.ok(serviceSummary({ person, service: 'myanimelist' }), vars))
      .waiting,
  ).toMatchObject([{ episodes: 1, reason: 'several_titles' }])
})
