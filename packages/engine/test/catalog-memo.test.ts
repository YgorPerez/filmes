// What the engine computes from the Catálogo alone is kept for as long as
// the database file is the same (#888): the Tags populares, the tag
// vocabulary and the Grade de sementes' Parecença ranking. A file swapped
// in (a `db:publish`) computes them again.

import { copyFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, test } from 'vite-plus/test'
import {
  expandSeed,
  makeEngine,
  popularTags,
  searchTags,
  seedGrid,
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

describe('a value of the Catálogo', () => {
  test('is read once per database file, and again from a file swapped in', async () => {
    const fixture = useFixture()
    await withEngine(fixture, async (engine) => {
      const first = await engine.run(popularTags({ limit: 2 }))
      expect(first).toMatchObject({
        exitCode: 0,
        output: { tags: [{ name: 'feel-good' }, { name: 'family' }] },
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
