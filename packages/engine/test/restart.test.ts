// What outlives a restart of the app (#1800): the seed rankings of the Grade de sementes and the start-up reload's
// mark, in the cache file, kept only under the commit the code was built from. Each `fixture.ok` is a fresh engine,
// as a restarted process is.
import { DatabaseSync } from 'node:sqlite'
import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  DataStore,
  type Vars,
  browseCatalog,
  personSeen,
  reloadIfBehind,
  seedGrid,
  warmSeedGrids,
} from '@filmes/engine'
import { type Fixture, useFixture } from './fixture.ts'

const BUILT = { FILMES_COMMIT: 'c0ffee1' }

/** Takes every source of the Parecença but the director out of the file,
 * in place: a ranking measured now differs from the one before. */
const dropSimilarity = (path: string) => {
  const db = new DatabaseSync(path)
  db.exec(
    'DELETE FROM genoma_relevancias; DELETE FROM tags_do_modelo; DELETE FROM tags_movielens; DELETE FROM vizinhos',
  )
  db.close()
}

describe('the seed rankings across a restart', () => {
  const group = { attendees: ['bruno', 'iara'] }

  test('a restart of the same code on the same file reads them back instead of measuring', async () => {
    const fixture = useFixture()
    const fresh = await fixture.ok(seedGrid(group), BUILT)
    expect(await fixture.ok(warmSeedGrids, BUILT)).toBeGreaterThan(1)

    dropSimilarity(fixture.database)

    expect(await fixture.ok(seedGrid(group), BUILT)).toEqual(fresh)
  })

  test('another commit measures them again', async () => {
    const fixture = useFixture()
    const fresh = await fixture.ok(seedGrid(group), BUILT)
    await fixture.ok(warmSeedGrids, BUILT)

    dropSimilarity(fixture.database)

    expect(
      await fixture.ok(seedGrid(group), { FILMES_COMMIT: 'deadbee' }),
    ).not.toEqual(fresh)
  })

  test('without a commit nothing is kept', async () => {
    const fixture = useFixture()
    const fresh = await fixture.ok(seedGrid(group))
    await fixture.ok(warmSeedGrids)

    dropSimilarity(fixture.database)

    expect(await fixture.ok(seedGrid(group), BUILT)).not.toEqual(fresh)
  })
})

describe.skipIf(process.env.FILMES_ENGINE_TEST_STORE !== 'sqlite')(
  'the start-up reload across a restart',
  () => {
    const skipped = async (fixture: Fixture, vars: Vars = BUILT) =>
      (await fixture.ok(reloadIfBehind, vars)).skipped

    const unseenBy = async (fixture: Fixture, person: string) =>
      (
        await fixture.ok(
          browseCatalog({ person, seen: 'unseen', limit: 60 }),
          BUILT,
        )
      ).films.map((film) => film.id)

    test('a restart after the app wrote through both files skips it, and the database has the write', async () => {
      const fixture = useFixture()
      expect(await skipped(fixture)).toBe(false)
      const film = (await unseenBy(fixture, 'bruno'))[0]!
      await fixture.ok(personSeen({ person: 'bruno', film }), BUILT)

      expect(await skipped(fixture)).toBe(true)
      expect(await unseenBy(fixture, 'bruno')).not.toContain(film)
    })

    test('a write that reached users.sqlite alone reloads at the next start', async () => {
      const fixture = useFixture()
      await fixture.ok(reloadIfBehind, BUILT)
      // As the daily Avisos claim their run: a write outside a transaction.
      await fixture.ok(
        Effect.flatMap(DataStore, (store) =>
          store.write('notifications/last-run.json', '{"day":"2026-11-20"}\n'),
        ),
        BUILT,
      )

      expect(await skipped(fixture)).toBe(false)
      expect(await skipped(fixture)).toBe(true)
    })

    test('another commit, or none, always reloads', async () => {
      const fixture = useFixture()
      await fixture.ok(reloadIfBehind, BUILT)

      expect(await skipped(fixture, { FILMES_COMMIT: 'deadbee' })).toBe(false)
      expect(await skipped(fixture, {})).toBe(false)
    })
  },
)
