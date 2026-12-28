import { DatabaseSync } from 'node:sqlite'
import { Effect } from 'effect'
import { onTestFinished, vi } from 'vite-plus/test'
import {
  forgetService,
  makeEngine,
  markEpisodes,
  personSeen,
  serviceSummary,
  setShowState,
  syncServices,
  syncTrakt,
  undoServiceSends,
  unseeFilm,
  Fetch,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { FakeService } from '../sources/fake-service.ts'
import { traktConnectionOf, TraktSite } from '../sources/trakt-site.ts'
import { FILMS, liveOf, ok, person } from './two-services.ts'

// Teo with his Trakt connected to send everything (#4196), over `trakt-site.ts`, and a Simkl beside it.

export const HARBOR = 'tt9050701'
export const FIRST = 'tt9050711'
export const SECOND = 'tt9050712'
export const FILM = FILMS[0]!
export const OTHER = FILMS[1]!
export const NOON = '2026-10-02T12:00:00.000Z'
export const MINUTE = 60_000

/** `limits`: what the Finder keeps of her connection as it starts, one that
 * has been here for a while; null for one that no sync has read. */
export const useTrakt = (limits: { since: number } | null = { since: 0 }) => {
  const fixture = useFixture()
  if (limits)
    fixture.docs.write(
      `connected-services/${person}/trakt-limits.json`,
      JSON.stringify(limits) + '\n',
    )
  const site = new TraktSite()
  for (const id of [FIRST, SECOND]) site.showOf.set(id, HARBOR)
  const app = traktConnectionOf([person])
  const { connection, running } = app
  const simkl = new FakeService({ id: 'simkl', oneEntry: false })
  const engine = makeEngine(
    { ...fixture.vars, FILMES_GRAVACOES: undefined },
    { trakt: connection, services: [liveOf(simkl)] },
  )
  onTestFinished(() => engine.dispose())
  const run = <A, F>(effect: Parameters<typeof engine.run<A, F>>[0]) =>
    ok(engine.run(Effect.provideService(effect, Fetch, site.fetch)))
  return {
    fixture,
    site,
    simkl,
    running,
    connection,
    run,
    later: (minutes: number) => vi.setSystemTime(Date.now() + minutes * MINUTE),
    sync: () => run(syncServices({ person, asked: true })),
    sees: (film: string, on: string | null = '2026-10-02') =>
      run(
        personSeen({ person, film, ...(on === null ? {} : { watched: on }) }),
      ),
    unsees: (film: string) => run(unseeFilm({ person, film, undoMs: 0 })),
    marks: (episodes: readonly string[], on: string | null = '2026-10-02') =>
      run(
        markEpisodes({
          person,
          show: HARBOR,
          episodes: [...episodes],
          ...(on !== null && { date: on }),
        }),
      ),
    /** The films and Episódios she has seen, by what the Finder has here. */
    here: () => {
      using db = new DatabaseSync(fixture.database, { readOnly: true })
      return new Set(
        db
          .prepare(
            'SELECT filme_id AS id FROM ja_vistos WHERE pessoa = ? UNION SELECT episodio_id FROM episodios_vistos WHERE pessoa = ?',
          )
          .all(person, person)
          .map(({ id }) => String(id)),
      )
    },
    /** What she says of the show here; null takes it back. */
    sets: (state: 'paused' | 'left' | null) =>
      run(setShowState({ person, show: HARBOR, state })),
    states: async () => {
      const file = `show-states/${person}.json`
      return fixture.docs.exists(file)
        ? (JSON.parse(fixture.docs.read(file)) as unknown[])
        : []
    },
    /** The snapshot of her own account that a new Sessão takes. */
    snapshot: () =>
      run(syncTrakt({ person, author: { name: 'filmes', email: '' } })),
    undo: () => run(undoServiceSends({ person, service: 'trakt' })),
    leaves: () => run(forgetService({ person, service: 'trakt' })),
    /** She disconnects on the site, with the access gone first. */
    disconnects: () => {
      app.disconnects(person)
      return run(forgetService({ person, service: 'trakt' }))
    },
    connects: () => app.connects(person),
    summary: () => run(serviceSummary({ person, service: 'trakt' })),
  }
}
