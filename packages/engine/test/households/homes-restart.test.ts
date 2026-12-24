import { describe, expect, test } from 'vite-plus/test'
import {
  castVotes,
  DataStore,
  recommendSession,
  reloadIfBehind,
  shelfPage,
  type Vars,
  watchlistAdd,
} from '../../src/index.ts'
import { Effect } from 'effect'
import { type Fixture, useFixture } from '../fixture.ts'
import { workerHome } from './home-engine.ts'

// The homes across a restart of the app (#3429): kept in the cache file under the engine's code, and read back by the
// next start while nothing they read has changed. Each `workerHome` is a fresh engine, as a restarted process is.

const BUILT = { FILMES_ENGINE_CODE: 'c0ffee1' }

describe.skipIf(process.env.FILMES_ENGINE_TEST_STORE !== 'sqlite')(
  'the homes across a restart',
  () => {
    /** A started app: its start-up reload has run, as before the warm-up. */
    const started = async (f: Fixture, vars: Vars = BUILT) => {
      await f.ok(reloadIfBehind, vars)
      return workerHome({ ...f.vars, ...vars })
    }

    /** How many jobs bruno's home asks for in an app just started. */
    const jobsAfterRestart = async (f: Fixture, vars?: Vars) => {
      const home = await started(f, vars)
      await home.load('bruno')
      return home.asked.length
    }

    test('the same code reads back the same home and its pages, and computes nothing', async () => {
      const f = useFixture()
      const before = await started(f)
      const rows = await before.load('bruno')
      const page = shelfPage({ person: 'bruno', shelf: 'para-voce' })
      const films = await before.engine.run(page)
      expect(before.asked).toHaveLength(1)

      const after = await started(f)
      expect(await after.load('bruno')).toEqual(rows)
      expect(await after.engine.run(page)).toEqual(films)
      expect(after.asked).toEqual([])
      // Another's home is not hers.
      await after.load('iara')
      expect(after.asked.map((request) => request.person)).toEqual(['iara'])
    })

    test('another code, another day or no code computes it again', async () => {
      const f = useFixture()
      expect(await jobsAfterRestart(f)).toBe(1)
      expect(await jobsAfterRestart(f, {})).toBe(1)
      expect(
        await jobsAfterRestart(f, { ...BUILT, FILMES_HOJE: '2026-11-21' }),
      ).toBe(1)
      expect(await jobsAfterRestart(f, { FILMES_ENGINE_CODE: 'deadbee' })).toBe(
        1,
      )
    })

    test('a change in what she likes computes it again, one in what others like does not', async () => {
      const f = useFixture()
      await jobsAfterRestart(f)
      const list = (person: string) =>
        f.ok(
          watchlistAdd({ person, film: 'tt9000303', addedBy: person }),
          BUILT,
          { owner: person },
        )
      await list('iara')
      expect(await jobsAfterRestart(f)).toBe(0)
      await list('bruno')
      expect(await jobsAfterRestart(f)).toBe(1)
      expect(await jobsAfterRestart(f)).toBe(0)
    })

    test('a Session of others leaves it kept, and a Voto in hers does not', async () => {
      const f = useFixture()
      const open = (attendees: string[]) =>
        f.ok(recommendSession({ attendees }), BUILT, { owner: attendees[0]! })
      const hers = await open(['bruno', 'teo'])
      await jobsAfterRestart(f)
      await open(['iara', 'teo'])
      expect(await jobsAfterRestart(f)).toBe(0)
      await f.ok(
        castVotes({
          session: hers.session.id,
          person: 'bruno',
          version: 1,
          votes: [{ film: hers.films[0]!.id, vote: 'no' }],
        }),
        BUILT,
        { owner: 'bruno' },
      )
      expect(await jobsAfterRestart(f)).toBeGreaterThan(0)
    })

    test('a write the derived database lacks keeps nothing', async () => {
      const f = useFixture()
      const home = await started(f)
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
    })
  },
)
