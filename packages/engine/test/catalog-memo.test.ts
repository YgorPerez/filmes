// What the engine computes from the Catálogo alone is kept for as long as
// the database file is the same (#888): the Tags populares, the tag
// vocabulary and the Grade de sementes' Parecença ranking, and the counts
// of the Galeria's options and the Estatísticas' top rated (#1085). A file swapped
// in (a `db:publish`) computes them again.

import { copyFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, test } from 'vite-plus/test'
import {
  browseOptions,
  expandSeed,
  makeEngine,
  personStats,
  popularTags,
  searchTags,
  seedGrid,
  warmSeedGrids,
} from '../src/index.ts'
import { useFixture, type Fixture } from './fixture.ts'

/** Runs `task` on one engine over the fixture, for its whole life. */
async function withEngine<A>(
  fixture: Fixture,
  task: (engine: ReturnType<typeof makeEngine>) => Promise<A>,
): Promise<A> {
  const engine = makeEngine(fixture.vars)
  try {
    return await task(engine)
  } finally {
    await engine.dispose()
  }
}

/** Takes every tag out of the file, in place. */
const dropTags = (path: string) => {
  const db = new DatabaseSync(path)
  db.exec('DELETE FROM posicoes_das_tags; DELETE FROM tags_no_catalogo')
  db.close()
}

/** Takes every IMDb genre and rating out of the file, in place. */
const dropGenresAndRatings = (path: string) => {
  const db = new DatabaseSync(path)
  db.exec('DELETE FROM generos_imdb; UPDATE filmes SET nota_imdb = NULL')
  db.close()
}

describe('a value of the Catálogo', () => {
  test('is read once per database file, and again from a file swapped in', async () => {
    const fixture = useFixture()
    await withEngine(fixture, async (engine) => {
      const first = await engine.run(popularTags({ limit: 2 }))
      expect(first).toMatchObject({
        exitCode: 0,
        output: { tags: [{ name: 'writers' }, { name: 'road trip' }] },
      })
      const found = await engine.run(searchTags({ query: 'feel' }))
      expect(found.exitCode).toBe(0)

      // The same file, changed in place: the kept values answer.
      dropTags(fixture.database)
      expect(await engine.run(popularTags({ limit: 2 }))).toEqual(first)
      expect(await engine.run(searchTags({ query: 'feel' }))).toEqual(found)

      // A new file under the same path, as `db:publish` swaps one in.
      const next = join(fixture.root, 'next.sqlite')
      copyFileSync(fixture.database, next)
      renameSync(next, fixture.database)
      expect(await engine.run(popularTags({ limit: 2 }))).toEqual({
        exitCode: 0,
        output: { tags: [] },
      })
    })
  })

  test('gives the Grade de sementes the same tiles as a fresh engine', async () => {
    const fixture = useFixture()
    const asked = [{ attendees: ['bruno'] }, { attendees: ['bruno', 'iara'] }]
    const fresh = await Promise.all(
      asked.map((request) => fixture.ok(seedGrid(request))),
    )
    const expanded = await fixture.ok(
      expandSeed({ attendees: ['iara'], filmId: 'tt9000101', shown: [] }),
    )
    await withEngine(fixture, async (engine) => {
      for (const [i, request] of asked.entries())
        expect(await engine.run(seedGrid(request))).toEqual({
          exitCode: 0,
          output: fresh[i],
        })
      expect(
        await engine.run(
          expandSeed({ attendees: ['iara'], filmId: 'tt9000101', shown: [] }),
        ),
      ).toEqual({ exitCode: 0, output: expanded })
    })
  })
})

/** Takes every source of the Parecença but the director out of the file,
 * in place. */
const dropSimilarity = (path: string) => {
  const db = new DatabaseSync(path)
  db.exec(
    'DELETE FROM genoma_relevancias; DELETE FROM tags_do_modelo; DELETE FROM tags_movielens; DELETE FROM vizinhos',
  )
  db.close()
}

describe('warmSeedGrids', () => {
  test('measures the seeds once after the start, and a group’s grid reads them (#1557)', async () => {
    const fixture = useFixture()
    const group = { attendees: ['bruno', 'iara'] }
    const fresh = await fixture.ok(seedGrid(group))
    await withEngine(fixture, async (engine) => {
      const warmed = await engine.run(warmSeedGrids)
      expect(warmed).toMatchObject({ exitCode: 0 })
      expect(warmed.exitCode === 0 && warmed.output).toBeGreaterThan(1)

      // The same file without the Parecença: the group was never asked,
      // and its grid still has the similar films of its members' seeds.
      dropSimilarity(fixture.database)
      expect(await engine.run(seedGrid(group))).toEqual({
        exitCode: 0,
        output: fresh,
      })
    })
    // A fresh engine measures again, and finds other films.
    expect(await fixture.ok(seedGrid(group))).not.toEqual(fresh)
  })
})

describe('the Galeria’s options and the Estatísticas’ top rated', () => {
  test('count the Catálogo once per database file (#1085)', async () => {
    const fixture = useFixture()
    await withEngine(fixture, async (engine) => {
      const options = await engine.run(browseOptions)
      const stats = await engine.run(
        personStats({ person: 'bruno', period: 'all' }),
      )
      expect(options.exitCode).toBe(0)
      expect(stats.exitCode).toBe(0)
      const genresOf = (outcome: typeof options) =>
        outcome.exitCode === 0 ? outcome.output.genres : null
      const topRatedOf = (outcome: typeof stats) =>
        outcome.exitCode === 0 ? outcome.output.progress.topRated : null

      expect(genresOf(options)).not.toEqual([])
      expect(topRatedOf(stats)?.total).toBeGreaterThan(0)

      // The same file, its genres and ratings gone in place: the counts
      // kept answer, while what a Pessoa wrote is read again.
      dropGenresAndRatings(fixture.database)
      expect(genresOf(await engine.run(browseOptions))).toEqual(
        genresOf(options),
      )
      expect(
        topRatedOf(
          await engine.run(personStats({ person: 'bruno', period: 'all' })),
        ),
      ).toEqual(topRatedOf(stats))

      // A new file under the same path counts again.
      const next = join(fixture.root, 'next.sqlite')
      copyFileSync(fixture.database, next)
      renameSync(next, fixture.database)
      expect(genresOf(await engine.run(browseOptions))).toEqual([])
      expect(
        topRatedOf(
          await engine.run(personStats({ person: 'bruno', period: 'all' })),
        ),
      ).toEqual({ seen: 0, total: 0, titles: [] })
    })
  })
})
