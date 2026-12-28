import { DatabaseSync } from 'node:sqlite'
import { expect, onTestFinished, vi } from 'vite-plus/test'
import {
  answerSends,
  ENGINE_AUTHOR,
  forgetService,
  importAnimeFile,
  makeEngine,
  malService,
  markEpisodes,
  personEdit,
  personRate,
  personSeen,
  removeImport,
  serviceSummary,
  setShowState,
  syncServices,
  undoServiceSends,
  unmarkEpisodes,
  watchlistAdd,
  watchlistRemove,
  type LiveService,
} from '../../src/index.ts'
import {
  episodeId,
  NARUTO,
  TITAN,
  TITAN_SEASONS,
  type useAnime,
} from '../anime-shows.ts'
import { FakeService } from '../sources/fake-service.ts'
import { MalSite, type MalStatus } from '../sources/mal-site.ts'
import { ok, person } from './two-services.ts'

// Teo's MyAnimeList (#4199): Naruto is one entry there, Attack on Titan six, and Spirited Away a film.

export const SPIRITED = 'tt0245429'
export const FILM = 199
export const SHOW = 20
/** Titan's first season, and the two parts of its third. */
export const FIRST = 16498
export const THIRD = [35760, 38524] as const

export const naruto = (number: number) => episodeId(NARUTO, 1, number)
export const titan = (season: number, number: number) =>
  episodeId(TITAN, season, number)

const WORDS: Record<MalStatus, string> = {
  watching: 'Watching',
  completed: 'Completed',
  on_hold: 'On-Hold',
  dropped: 'Dropped',
  plan_to_watch: 'Plan to Watch',
}

/** An entry of a file of her list, as MyAnimeList exports it. */
export const row = (
  id: number,
  status: MalStatus,
  progress = 0,
  score = 0,
  more = '',
) =>
  `<anime><series_animedb_id>${id}</series_animedb_id><my_status>${WORDS[status]}</my_status><my_watched_episodes>${progress}</my_watched_episodes><my_score>${score}</my_score>${more}</anime>`

/** The engine keeps the first `fetch` it finds, so it is one for the file. */
let current: MalSite | undefined
/** The other services' sites, by host. */
let besides: Readonly<Record<string, typeof fetch>> = {}
const network: typeof fetch = (address, init) => {
  const url = String(address instanceof Request ? address.url : address)
  const other = besides[new URL(url).host]
  return other ? other(address, init) : current!.answer(url, init)
}

/** `site` answers all of the engine's requests. */
const installed = (site: MalSite, sites: typeof besides) => {
  current = site
  besides = sites
  vi.stubGlobal('fetch', network)
  return site
}

const fileOf = (rows: readonly string[]) =>
  importAnimeFile({
    person,
    content: Buffer.from(`<myanimelist>${rows.join('')}</myanimelist>`),
  })

export const malScene = async (
  scene: ReturnType<typeof useAnime>,
  {
    others = [],
    sites = {},
    connect = true,
    gap = 0,
  }: {
    others?: readonly LiveService[]
    sites?: Readonly<Record<string, typeof fetch>>
    connect?: boolean
    gap?: number
  } = {},
) => {
  scene.add(TITAN, TITAN_SEASONS)
  scene.add(NARUTO, [220])
  scene.add(SPIRITED)
  await scene.update()
  const site = installed(new MalSite(), sites)
  const login = new FakeService({ id: 'myanimelist', writeOnly: true })
  if (connect) login.connect(person)
  const woken: string[] = []
  const engine = makeEngine(
    { ...scene.fixture.vars, ...scene.vars },
    {
      services: [malService(login.connection, gap), ...others],
      wake: (people, why) => woken.push(`${why} ${people.join()}`),
    },
  )
  onTestFinished(async () => {
    vi.unstubAllGlobals()
    await engine.dispose()
    expect(site.forbidden).toEqual([])
    expect(site.bodiesRead).toBe(0)
  })
  const run = <A, E>(effect: Parameters<typeof engine.run<A, E>>[0]) =>
    ok(engine.run(effect))
  const service = 'myanimelist'
  return {
    ...scene,
    site,
    login,
    engine,
    woken,
    run,
    sql: (statement: string) => {
      using db = new DatabaseSync(scene.fixture.database)
      db.exec(statement)
    },
    sync: () => run(syncServices({ person, asked: true })),
    file: (...rows: string[]) => run(fileOf(rows)),
    /** A file of her Kitsu, which has MyAnimeList's numbers too. */
    kitsuFile: (...rows: string[]) =>
      run(
        fileOf([
          '<myinfo><user_export_type>1</user_export_type></myinfo>',
          ...rows,
        ]),
      ),
    mark: (show: string, episodes: readonly string[], date = '2026-11-19') =>
      run(markEpisodes({ person, show, episodes: [...episodes], date })),
    /** Notas she gives to episodes: from three on, the Finder calculates one of
     * the show. */
    rateEpisodes: async (
      show: string,
      episodes: readonly string[],
      rating: number,
    ) => {
      for (const id of episodes)
        await run(
          markEpisodes({
            person,
            show,
            episodes: [id],
            date: '2026-11-19',
            rating,
          }),
        )
    },
    unmark: (...episodes: string[]) =>
      run(unmarkEpisodes({ person, episodes })),
    /** A Nota of hers in the Finder, from 1 to 10. */
    rate: (film: string, rating: number) =>
      run(personRate({ person, ratings: [{ film, rating }] })),
    /** Takes out only the Nota she gave in the Finder. */
    unrate: (id: string) =>
      run(personEdit({ person, kind: 'seen', id, rating: null })),
    /** Takes the file of a site out of the Finder. */
    dropFileOf: async (kind: string) => {
      const { docs } = scene.fixture
      const files = docs.list('imports').filter((path) => path.includes(kind))
      expect(files).toHaveLength(1)
      await run(
        removeImport({ person, file: files[0]!, author: ENGINE_AUTHOR }),
      )
    },
    /** The episodes she has seen, by the Finder. */
    seen: () => {
      using db = new DatabaseSync(scene.fixture.database, { readOnly: true })
      return new Set(
        db
          .prepare('SELECT episodio_id FROM episodios_vistos WHERE pessoa = ?')
          .all(person)
          .map((row) => row['episodio_id']),
      )
    },
    /** The Notas somebody gave it, and none of a calculation. */
    given: (id: string) => {
      using db = new DatabaseSync(scene.fixture.database, { readOnly: true })
      return db
        .prepare(
          `SELECT nota * 2 AS nota FROM notas WHERE pessoa = ? AND filme_id = ?
           AND fato_id NOT LIKE 'notas_de_episodios:%'`,
        )
        .all(person, id)
        .map(({ nota }) => Number(nota))
    },
    see: (film: string) =>
      run(personSeen({ person, film, watched: '2026-11-19' })),
    list: (film: string) => run(watchlistAdd({ person, film })),
    unlist: (film: string) => run(watchlistRemove({ person, film })),
    state: (show: string, state: 'paused' | 'left' | null) =>
      run(setShowState({ person, show, state })),
    undo: () => run(undoServiceSends({ person, service })),
    summary: () => run(serviceSummary({ person, service })),
    answer: (create: boolean, ids?: number[]) =>
      run(answerSends({ person, create, ids })),
    disconnect: async () => {
      login.disconnect(person)
      await run(forgetService({ person, service }))
    },
    /** She says that none of the titles that wait is there, and they go. */
    create: async () => {
      await run(syncServices({ person, asked: true }))
      const { answered } = await run(answerSends({ person, create: true }))
      if (answered > 0) await run(syncServices({ person, asked: true }))
      return answered
    },
    /** What was written since the last time. */
    sent: () => site.sent.splice(0),
    /** What she has there of a title. */
    there: (id: number) => {
      const is = site.list.get(id)
      return is && `${is.status} ${is.progress} ${is.score}`
    },
    record: () => {
      const { docs } = scene.fixture
      const path = `connected-services/${person}/myanimelist-sends.json`
      return docs.list('connected-services').includes(path)
        ? (JSON.parse(docs.read(path)) as {
            entries: {
              id: number
              known: { progress: number } | null
              out?: string
            }[]
          })
        : null
    },
  }
}

/** Hears all that is logged from here on; says it as one text. */
export const failureLines = () => {
  const lines: string[] = []
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    const spy = vi
      .spyOn(console, level)
      .mockImplementation((...parts: unknown[]) => {
        lines.push(parts.map(String).join(' '))
      })
    onTestFinished(() => spy.mockRestore())
  }
  return () => lines.join('\n')
}

export type MalScene = Awaited<ReturnType<typeof malScene>>
export { person }
