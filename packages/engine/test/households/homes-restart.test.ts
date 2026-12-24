import { Effect } from 'effect'
import { expect, test } from 'vite-plus/test'
import { DataStore, shelfPage } from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { BUILT, jobsAfterRestart, startedHome } from './home-engine.ts'

// The homes across a restart of the app (#3429): kept in the cache file under the engine's code, and read back by the
// next start while nothing they read has changed (`homes-restart-changes.test.ts`). Each start is a fresh engine.

// Only this store tells one change from another.
const keepsNone = process.env.FILMES_ENGINE_TEST_STORE !== 'sqlite'

test.skipIf(keepsNone)(
  'the same code reads back the same home and its pages, and computes nothing',
  async () => {
    const f = useFixture()
    const before = await startedHome(f)
    const rows = await before.load('bruno')
    const page = shelfPage({ person: 'bruno', shelf: 'para-voce' })
    const films = await before.engine.run(page)
    expect(before.asked).toHaveLength(1)

    const after = await startedHome(f)
    expect(await after.load('bruno')).toEqual(rows)
    expect(await after.engine.run(page)).toEqual(films)
    expect(after.asked).toEqual([])
    // Another's home is not hers.
    await after.load('iara')
    expect(after.asked.map((request) => request.person)).toEqual(['iara'])
  },
)

test.skipIf(keepsNone)(
  'another code, another day or no code computes it again',
  async () => {
    const f = useFixture()
    expect(await jobsAfterRestart(f)).toBe(1)
    expect(await jobsAfterRestart(f, {})).toBe(1)
    expect(
      await jobsAfterRestart(f, { ...BUILT, FILMES_HOJE: '2026-11-21' }),
    ).toBe(1)
    expect(await jobsAfterRestart(f, { FILMES_ENGINE_CODE: 'deadbee' })).toBe(1)
  },
)

test.skipIf(keepsNone)(
  'a write the derived database lacks keeps nothing',
  async () => {
    const f = useFixture()
    const home = await startedHome(f)
    // A write outside a transaction reaches users.sqlite alone.
    await f.ok(
      Effect.flatMap(DataStore, (store) =>
        store.write('notifications/last-run.json', '{"day":"2026-11-20"}\n'),
      ),
      BUILT,
    )
    await home.load('bruno')
    expect(await jobsAfterRestart(f)).toBe(1)
    expect(await jobsAfterRestart(f)).toBe(0)
  },
)
