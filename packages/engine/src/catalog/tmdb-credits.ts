import { Effect } from 'effect'
import { factId } from '../compat/text.ts'
import { DataStore } from '../data/DataStore.ts'
import { ON_DEMAND_CONCURRENCY } from '../sources/concurrency.ts'
import {
  CREW_ROLES,
  type Extras,
  Tmdb,
  TMDB_NAME,
  type TmdbCredit,
  type TmdbTitle,
} from '../sources/Tmdb.ts'
import { num, text } from '../sqlite/row.ts'
import { type Connection, otherReleases, Sqlite } from '../sqlite/Sqlite.ts'
import type { Clause, FacetRef } from './list-filters.ts'
import { searchKey } from './title.ts'

// The people and studios TMDB credits (#3819, ADR 0022): their ids, the Catálogo entity each one is, and the titles
// they are on. What ranks reads `arestas`, and these are not there: the Recomendação reads them only for what she chose
// about one of them (`tmdb-choices.ts`, #3820).

export type TmdbKind = 'person' | 'company'

/** The entry's id where a QID goes: `tmdb-person-7`. */
export const tmdbEntryId = (kind: TmdbKind, tmdbId: number) =>
  `tmdb-${kind}-${tmdbId}`

/** TMDB's number in an id of `kind`; undefined for any other id. */
export const tmdbNumberOf = (
  kind: TmdbKind,
  id: string,
): number | undefined => {
  const digits = new RegExp(`^tmdb-${kind}-([1-9]\\d{0,8})$`).exec(id)?.[1]
  return digits === undefined ? undefined : Number(digits)
}

/** The Catálogo entity an entry is, by TMDB's number, with its name. */
export type TmdbMatches = ReadonlyMap<
  number,
  { readonly id: string; readonly name: string }
>

/** Whom Wikidata says each entry is (P4985, P11806); the lowest QID when it
 * says two. */
export const tmdbMatches = (
  db: Connection,
  kind: TmdbKind,
  tmdbIds: ReadonlyArray<number>,
) =>
  Effect.map(
    db.all(
      `SELECT i.tmdb_id, e.id,
         COALESCE(NULLIF(r.pt, ''), NULLIF(r.en, ''), NULLIF(r.mul, ''), e.rotulo) AS name
       FROM itens_tmdb i JOIN entidades e ON e.id = i.item
       LEFT JOIN rotulos_wikidata r ON r.item = e.id
       WHERE i.tipo = ? AND i.tmdb_id IN (SELECT value FROM json_each(?))
       ORDER BY e.id DESC`,
      kind,
      JSON.stringify(tmdbIds),
    ),
    (rows): TmdbMatches =>
      new Map(
        rows.map((row) => [
          num(row, 'tmdb_id'),
          { id: text(row, 'id'), name: text(row, 'name') },
        ]),
      ),
  )

/** An entry as a link: the entity it is, else itself. */
export const tmdbLink = (
  kind: TmdbKind,
  { id, name }: TmdbCredit,
  matches: TmdbMatches,
) => matches.get(id) ?? { id: tmdbEntryId(kind, id), name }

/** TMDB's numbers of a Catálogo entity. */
export const tmdbNumbersOf = (db: Connection, kind: TmdbKind, item: string) =>
  Effect.map(
    db.all(
      'SELECT tmdb_id FROM itens_tmdb WHERE item = ? AND tipo = ? ORDER BY tmdb_id',
      item,
      kind,
    ),
    (rows) => rows.map((row) => num(row, 'tmdb_id')),
  )

/** What the credits of a title are read from. */
export type CreditedExtras = {
  readonly cast: ReadonlyArray<Pick<Extras['cast'][number], 'tmdbId' | 'name'>>
} & Partial<Pick<Extras, 'crew' | 'studios'>>

/** Writes TMDB's credits of `film`, a Fato each. The name is not in the
 * `fato_id`: TMDB may correct it. */
export const writeTmdbCredits = (
  db: Connection,
  film: string,
  { cast, crew, studios = [] }: CreditedExtras,
  day: string,
) => {
  const credits: ReadonlyArray<readonly [TmdbKind, string, TmdbCredit]> = [
    ...cast.map(
      ({ tmdbId, name }) => ['person', 'cast', { id: tmdbId, name }] as const,
    ),
    ...CREW_ROLES.flatMap((role) =>
      (crew?.[role] ?? []).map((person) => ['person', role, person] as const),
    ),
    ...studios.map((studio) => ['company', 'studio', studio] as const),
  ]
  return db.runMany(
    `INSERT OR IGNORE INTO creditos_tmdb
       (fato_id, filme_id, tipo, tmdb_id, papel, nome, fonte, data)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    credits.map(([kind, role, { id, name }]) => [
      factId('creditos_tmdb', film, kind, String(id), role, TMDB_NAME, day),
      film,
      kind,
      id,
      role,
      name,
      TMDB_NAME,
      day,
    ]),
  )
}

/** The most titles one page asks TMDB the IMDb id of. */
const MAX_CONFIRMED = 20

const TMDB_PROPERTY = { film: 'P4947', show: 'P4983' } as const

/** The Catálogo titles of TMDB's numbers, by Wikidata's TMDB ids. The CROSS
 * JOINs keep SQLite from starting at the IMDb ids: on the real Catálogo it
 * read every one of them for ten numbers, 120 MB a name page (#4103). */
const linkedTitles = (db: Connection, kind: TmdbTitle['kind'], ids: number[]) =>
  Effect.map(
    db.all(
      `SELECT t.valor, min(f.id) AS film FROM metadados_wikidata t
       CROSS JOIN metadados_wikidata i ON i.item = t.item AND i.propriedade = 'P345'
       CROSS JOIN filmes f ON f.id = i.valor AND f.kind = ?
       WHERE t.propriedade = ? AND t.valor IN (SELECT CAST(value AS TEXT) FROM json_each(?))
       GROUP BY t.valor`,
      kind,
      TMDB_PROPERTY[kind],
      JSON.stringify(ids),
    ),
    (rows) =>
      rows.map(
        (row) => [`${kind}-${text(row, 'valor')}`, text(row, 'film')] as const,
      ),
  )

/** Of `titles`, those with the title and the year of a Catálogo title. */
const likelyTitles = (db: Connection, titles: ReadonlyArray<TmdbTitle>) =>
  Effect.map(
    db.all(
      `SELECT DISTINCT j.key AS at FROM json_each(?) j
       JOIN titulos t ON t.chave IN (j.value ->> 0, j.value ->> 1)
       JOIN filmes f ON f.id = t.filme_id AND f.kind = j.value ->> 2
                    AND abs(f.ano - (j.value ->> 3)) <= 1
       WHERE t.chave <> '' ORDER BY j.key LIMIT ?`,
      JSON.stringify(
        titles.map((title) => [
          searchKey(title.title),
          searchKey(title.originalTitle),
          title.kind,
          title.year,
        ]),
      ),
      MAX_CONFIRMED,
    ),
    (rows) => rows.map((row) => titles[num(row, 'at')]!),
  )

const keyOf = ({ kind, tmdbId }: Pick<TmdbTitle, 'kind' | 'tmdbId'>) =>
  `${kind}-${tmdbId}`

/** The tconst of each title TMDB answered that the Catálogo has: by
 * Wikidata, by the list of the Títulos acrescentados, or, for one with a
 * Catálogo title's name and year, by its IMDb id on TMDB. */
export const catalogTitles = (titles: ReadonlyArray<TmdbTitle>) =>
  Effect.gen(function* () {
    if (titles.length === 0) return () => undefined
    const sqlite = yield* Sqlite
    const tmdb = yield* Tmdb
    const added = yield* Effect.flatMap(
      DataStore,
      (store) => store.catalogAdditions,
    )
    const numbers = (kind: TmdbTitle['kind']) =>
      titles.filter((t) => t.kind === kind).map((t) => t.tmdbId)
    const { found, likely } = yield* sqlite.read((db) =>
      Effect.gen(function* () {
        const known = new Map<string, string>([
          ...added.map((title) => [keyOf(title), title.tconst] as const),
          ...(yield* linkedTitles(db, 'film', numbers('film'))),
          ...(yield* linkedTitles(db, 'show', numbers('show'))),
        ])
        const rest = titles.filter((title) => !known.has(keyOf(title)))
        return { found: known, likely: yield* likelyTitles(db, rest) }
      }),
    )
    yield* Effect.forEach(
      new Map(likely.map((title) => [keyOf(title), title])),
      ([key, { kind, tmdbId }]) =>
        Effect.map(
          kind === 'film' ? tmdb.imdbId(tmdbId) : tmdb.tvImdbId(tmdbId),
          (tconst) => tconst !== undefined && found.set(key, tconst),
        ),
      { concurrency: ON_DEMAND_CONCURRENCY, discard: true },
    )
    const { shown } = yield* otherReleases
    return (title: TmdbTitle) => {
      const tconst = found.get(keyOf(title))
      return tconst === undefined ? undefined : shown(tconst)
    }
  })

/** The name the stored credits have for an entry; undefined with none. */
export const creditedName = (db: Connection, kind: TmdbKind, tmdbId: number) =>
  Effect.map(
    db.get(
      'SELECT nome FROM creditos_tmdb WHERE tipo = ? AND tmdb_id = ? ORDER BY data DESC LIMIT 1',
      kind,
      tmdbId,
    ),
    (row) => (row === undefined ? undefined : text(row, 'nome')),
  )

/** The face of someone only TMDB has, whom a stored title credits. */
export const creditedFace = (tmdbId: number) =>
  Effect.gen(function* () {
    const name = yield* (yield* Sqlite).read((db) =>
      creditedName(db, 'person', tmdbId),
    )
    if (name === undefined) return null
    const entry = yield* (yield* Tmdb).person({ tmdbId, credited: true })
    return entry === null || entry.adult ? null : entry.person.photo
  })

/** The titles of a studio only TMDB has: those its stored credits have and
 * those TMDB lists now. Its name is undefined when neither knows it. */
export const companyTitles = (tmdbId: number) =>
  Effect.gen(function* () {
    const tmdb = yield* Tmdb
    const stored = yield* (yield* Sqlite).read((db) =>
      Effect.all({
        name: creditedName(db, 'company', tmdbId),
        films: db.all(
          "SELECT DISTINCT filme_id FROM creditos_tmdb WHERE tipo = 'company' AND tmdb_id = ?",
          tmdbId,
        ),
      }),
    )
    const credited = stored.name !== undefined
    const company = yield* tmdb.company({ tmdbId, credited })
    const filmOf = yield* catalogTitles(company?.titles ?? [])
    const films = new Set([
      ...stored.films.map((row) => text(row, 'filme_id')),
      ...(company?.titles ?? []).flatMap((title) => filmOf(title) ?? []),
    ])
    if (company !== null && films.size === 0)
      yield* tmdb.forget('company', tmdbId)
    return { name: company?.name ?? stored.name, films: [...films] }
  })

/** The studio a page's id stands for: the Catálogo's when TMDB's number is
 * one it has, else the number itself. Any other page is what it says. */
export const studioOf = ({ kind, id }: FacetRef) =>
  Effect.gen(function* () {
    const tmdbId = kind === 'studio' ? tmdbNumberOf('company', id) : undefined
    if (tmdbId === undefined) return { id, tmdbId }
    const matches = yield* (yield* Sqlite).read((db) =>
      tmdbMatches(db, 'company', [tmdbId]),
    )
    const match = matches.get(tmdbId)
    return match === undefined
      ? { id, tmdbId }
      : { id: match.id, tmdbId: undefined }
  })

/** The titles of a list, as a clause of Explorar's read. */
export const filmsClause = (films: ReadonlyArray<string>): Clause => ({
  sql: 'f.id IN (SELECT value FROM json_each(?))',
  params: [JSON.stringify(films)],
})

/** The titles of the Catálogo's `items`: those of `edges`, and those TMDB
 * credits any of them on, in one of `roles`. */
export const orCredited = (
  db: Connection,
  kind: TmdbKind,
  items: ReadonlyArray<string>,
  edges: Clause,
  roles: ReadonlyArray<string>,
) =>
  Effect.map(
    Effect.forEach(items, (item) => tmdbNumbersOf(db, kind, item)),
    (numbers): Clause => {
      const tmdbIds = numbers.flat()
      return tmdbIds.length === 0
        ? edges
        : {
            sql: `(${edges.sql} OR f.id IN (
                     SELECT filme_id FROM creditos_tmdb WHERE tipo = ?
                        AND tmdb_id IN (SELECT value FROM json_each(?))
                        AND papel IN (SELECT value FROM json_each(?))))`,
            params: [
              ...edges.params,
              kind,
              JSON.stringify(tmdbIds),
              JSON.stringify(roles),
            ],
          }
    },
  )
