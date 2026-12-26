import { Effect } from 'effect'
import { engineError } from '../runtime/EngineError.ts'
import type { Connection } from '../sqlite/Sqlite.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import { browseCount } from './browse.ts'
import type { ClassIndRating } from './credits.ts'
import { FACET_FIELD, type FacetRef, listFilterNames } from './list-filters.ts'
import { readOrigins } from './origins.ts'
import { companyTitles, studioOf } from './tmdb-credits.ts'

// The page of a studio, a country or an original language (#3817): its name and how many titles it has. Its titles,
// their filters and the counts of the filters are Explorar's own reads, with `within` naming the page.

export interface FacetPageRequest extends FacetRef {
  /** The logged-in Pessoa's slug; without it, `seen` is null. */
  readonly viewer?: string
  /** The most a child's profile sees; the counts leave the rest out. */
  readonly maxAgeRating?: ClassIndRating
}

export interface FacetPage extends FacetRef {
  /** The id of the whole: a variant's page is the page of what
   * `config/origins.toml` joins it to, and the page of TMDB's number of a
   * studio is the studio's once the Catálogo has it (#3819). */
  readonly id: string
  /** As a title: a filter says "inglês", the page "Inglês". */
  readonly name: string
  /** Every title of the page, films and Séries de TV, whatever the
   * filters on it. */
  readonly total: number
  /** How many of them are Séries de TV. */
  readonly shows: number
  /** How many of them the viewer has seen; null with no viewer. */
  readonly seen: number | null
}

const outOfCatalog = (id: string) =>
  engineError('unknown_target', `${id} não está no Catálogo`)

/** Where each kind is known. A country with only secondary titles (`pais`,
 * but no País do filme) is known, and its page is empty. */
const KNOWN_SQL: Readonly<Record<FacetRef['kind'], string>> = {
  studio: `SELECT 1 FROM arestas WHERE predicado = 'estudio'
            AND entidade_id IN (SELECT value FROM json_each(?1))
           UNION ALL
           SELECT 1 FROM itens_tmdb WHERE tipo = 'company'
            AND item IN (SELECT value FROM json_each(?1)) LIMIT 1`,
  country: `SELECT 1 FROM main_countries
             WHERE country_id IN (SELECT value FROM json_each(?1))
            UNION ALL
            SELECT 1 FROM arestas WHERE predicado = 'pais'
             AND entidade_id IN (SELECT value FROM json_each(?1)) LIMIT 1`,
  language: `SELECT 1 FROM idiomas_originais
              WHERE idioma_id IN (SELECT value FROM json_each(?1)) LIMIT 1`,
}

/** A studio only TMDB has (#3819), or undefined for any other id: one of
 * the Catálogo's, or TMDB's number of one. */
const tmdbStudio = ({ kind, id }: FacetRef) =>
  Effect.gen(function* () {
    const { id: page, tmdbId } = yield* studioOf({ kind, id })
    if (tmdbId === undefined) return { id: page }
    const { name, films } = yield* companyTitles(tmdbId)
    return name === undefined || films.length === 0
      ? yield* outOfCatalog(id)
      : { id: page, name }
  })

/** The whole an id stands for, and its name. */
const named = (db: Connection, { kind, id: asked }: FacetRef) =>
  Effect.gen(function* () {
    const field = FACET_FIELD[kind]
    const origins = field === 'studios' ? null : yield* readOrigins(field)
    const id = origins?.wholeOf(asked) ?? asked
    const known = yield* db.get(
      KNOWN_SQL[kind],
      JSON.stringify(origins?.idsOf(id) ?? [id]),
    )
    if (known === undefined) return yield* outOfCatalog(asked)
    const names = yield* listFilterNames(db, { include: { [field]: [id] } })
    const name = names[id] ?? id
    return { kind, id, name: name.charAt(0).toUpperCase() + name.slice(1) }
  })

/** The header of the page. Fails `unknown_target` on an id no title of the
 * Catálogo has as this kind. */
export const facetPage = ({
  kind,
  id,
  viewer,
  maxAgeRating,
}: FacetPageRequest) =>
  Effect.gen(function* () {
    const studio = yield* tmdbStudio({ kind, id })
    const facet =
      studio.name === undefined
        ? yield* (yield* Sqlite).read((db) =>
            named(db, { kind, id: studio.id }),
          )
        : { kind, id, name: studio.name }
    const titles = {
      kind: 'all',
      within: { kind, id: facet.id },
      ...(maxAgeRating !== undefined && { maxAgeRating }),
    } as const
    const { total } = yield* browseCount(titles)
    const shows = yield* browseCount({ ...titles, kind: 'show' })
    const seen =
      viewer === undefined
        ? null
        : yield* browseCount({ ...titles, seen: 'seen', person: viewer })
    return {
      ...facet,
      total,
      shows: shows.total,
      seen: seen?.total ?? null,
    } satisfies FacetPage
  })
