// TMDB as a test says it, over the recordings, and the Catálogo a rebuild
// reads (#3819, #3820).

import { cpSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Effect } from 'effect'
import {
  type EngineServices,
  rebuild,
  type Run,
  type RunOptions,
} from '../src/index.ts'
import { ROOT, useFixture } from './fixture.ts'
import { RECORDED, recordingsCopy } from './sources/support.ts'

const CATALOG = join(ROOT, 'tests/fixture/catalogo')

/** A Lançamento that joins the Catálogo when the list is read. */
export const GUARDIOES = 'tt9200601'
/** Rita Lobo, nm9001902 on IMDb and 77001 on TMDB. */
export const RITA = 'Q9001902'

/** Who TMDB says made Guardiões. */
export const CREDITS = {
  keywords: { keywords: [] },
  release_dates: {
    results: [
      { iso_3166_1: 'BR', release_dates: [{ type: 3, certification: '12' }] },
    ],
  },
  credits: {
    cast: [
      { id: 77001, name: 'Rita Lobo', character: 'Eva', order: 0 },
      { id: 501, name: 'Lia Cruz', character: 'Ada', order: 1 },
    ],
    crew: [
      { id: 502, name: 'Dana Whitfield', job: 'Director' },
      { id: 502, name: 'Dana Whitfield', job: 'Editor' },
      { id: 503, name: 'Otto Lim', job: 'Stunts', department: 'Crew' },
    ],
  },
  production_companies: [
    { id: 601, name: 'Northlight' },
    { id: 602, name: 'Aurora Pictures' },
  ],
}

/** TMDB as the test says, over the recordings, and the Catálogo's folder,
 * whose tables a rebuild reads. */
export const useTmdb = (answers: Record<string, object> = {}) => {
  const fixture = useFixture()
  const recordings = recordingsCopy(fixture)
  const catalog = join(fixture.root, 'catalogo')
  cpSync(CATALOG, catalog, { recursive: true })
  for (const [key, body] of Object.entries({
    'extras-64006': CREDITS,
    ...answers,
  }))
    writeFileSync(join(recordings, 'tmdb', `${key}.json`), JSON.stringify(body))
  const vars = {
    ...RECORDED,
    FILMES_GRAVACOES: recordings,
    FILMES_CATALOGO: catalog,
  }
  return {
    fixture,
    vars,
    ok: <A, E>(
      action: Effect.Effect<A, E, EngineServices | Run>,
      as?: RunOptions,
    ) => fixture.ok(action, vars, as),
    run: <A, E>(
      action: Effect.Effect<A, E, EngineServices | Run>,
      as?: RunOptions,
    ) => fixture.run(action, vars, as),
    /** Rebuilds with `rows` in the Catálogo's `table`. */
    rebuildWith: (table: string, ...rows: ReadonlyArray<string>) => {
      writeFileSync(join(catalog, `${table}.csv`), `${rows.join('\n')}\n`)
      return fixture.ok(rebuild, vars)
    },
  }
}
export type Tmdb = ReturnType<typeof useTmdb>

/** What Wikidata says of TMDB's numbers. */
export const wikidataSays = (tmdb: Tmdb, ...rows: ReadonlyArray<string>) =>
  tmdb.rebuildWith('itens_tmdb', 'tipo,tmdb_id,item', ...rows)

// --- what she chooses about someone only TMDB has (#3820) -----------------

/** Only TMDB has him: he directed two films and edited a third. */
export const NILO = 'tmdb-person-900'
export const NILOS = ['tt9000102', 'tt9000103', 'tt9000201']
/** Helena Prado, who directs tt9000101 to tt9000106 for Wikidata: the match
 * of Nilo in the tests with one. */
export const HELENA = 'Q9000001'
export const HELENAS = [101, 102, 103, 104, 105, 106].map((n) => `tt9000${n}`)
/** A studio only TMDB has. */
export const NINE = 'tmdb-company-950'
export const NINES = ['tt9000102', 'tt9000104']

const NILOS_CREDITS = [
  'filme_id,tipo,tmdb_id,papel,nome,fonte,data',
  'tt9000102,person,900,director,Nilo Faria,TMDB,2026-11-20',
  'tt9000103,person,900,director,Nilo Faria,TMDB,2026-11-20',
  'tt9000103,person,900,editor,Nilo Faria,TMDB,2026-11-20',
  'tt9000201,person,900,editor,Nilo Faria,TMDB,2026-11-20',
  // Another one of Helena's name, and two of one name.
  'tt9000202,person,901,cast,Helena Prado,TMDB,2026-11-20',
  'tt9000202,person,902,music,Bia Moura,TMDB,2026-11-20',
  'tt9000101,person,903,music,Bia Moura,TMDB,2026-11-20',
  ...NINES.map(
    (film) => `${film},company,950,studio,Casa Nove,TMDB,2026-11-20`,
  ),
]

export const useCredits = async (answers: Record<string, object> = {}) => {
  const tmdb = useTmdb({
    'estudio-950': { id: 950, name: 'Casa Nove' },
    'estudio-950-movie': { results: [] },
    'estudio-950-tv': { results: [] },
    ...answers,
  })
  const [head, ...rows] = NILOS_CREDITS
  await tmdb.rebuildWith('creditos_tmdb', head!, ...rows)
  return tmdb
}

/** Wikidata learns that Nilo is Helena. */
export const match = (tmdb: Tmdb) => wikidataSays(tmdb, `person,900,${HELENA}`)
