// The Ficha técnica of a film (#558): runtime, countries, original
// languages, studios, distributors, crew by role, cast and the ClassInd
// rating, read from the rebuilt SQLite, and from TMDB's extras (#563) the
// cast with photos and characters, the BR certification when Wikidata has
// no ClassInd, and the backdrop. Computed when a screen asks, never saved in
// a Session. A later ticket fills `tags`.

import { Effect } from 'effect'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import type { Environment } from '../runtime/Environment.ts'
import type { Run } from '../runtime/Run.ts'
import { Tmdb, TMDB_ATTRIBUTION, type Extras } from '../sources/Tmdb.ts'
import { sessionDuration } from '../sessions/file.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import {
  Sqlite,
  type Connection,
  type Row,
  type SqliteError,
} from '../sqlite/Sqlite.ts'
import { searchKey } from './search-key.ts'
import {
  CLASSIND,
  CLASSIND_BADGES,
  classIndBadge,
  type ClassIndRating,
} from './age-rating.ts'

/** A Wikidata entity as the Ficha names it. */
export interface DetailEntity {
  /** The QID. */
  readonly id: string
  /** The label in `pt`, else `en`, else `mul`, else the entity's own. */
  readonly name: string
}

export interface CastMember {
  /** The QID; null for a TMDB actor no Catálogo entity of the film matches. */
  readonly id: string | null
  readonly name: string
  /** The actor's photo URL, from TMDB. */
  readonly photo: string | null
  /** The character's name, from TMDB. */
  readonly character: string | null
}

export interface FilmCrew {
  readonly director: ReadonlyArray<DetailEntity>
  readonly writer: ReadonlyArray<DetailEntity>
  readonly cinematography: ReadonlyArray<DetailEntity>
  readonly producer: ReadonlyArray<DetailEntity>
  readonly music: ReadonlyArray<DetailEntity>
}

export type { ClassIndRating }

/** One own tag of the film, in Portuguese (filled by a later ticket). */
export interface FilmTag {
  readonly label: string
}

export interface FilmDetails {
  readonly id: string
  /** "1h44", or null. */
  readonly runtime: string | null
  readonly countries: ReadonlyArray<DetailEntity>
  readonly originalLanguages: ReadonlyArray<DetailEntity>
  readonly studios: ReadonlyArray<DetailEntity>
  readonly distributors: ReadonlyArray<DetailEntity>
  readonly crew: FilmCrew
  /** TMDB's billing order; without it, the IMDb's top 3 in billing
   * order, then the other cast edges by name. At most `CAST_MAX`. */
  readonly cast: ReadonlyArray<CastMember>
  /** Wikidata's ClassInd, else TMDB's BR certification. */
  readonly ageRating: ClassIndRating | null
  readonly ageRatingSource: 'Wikidata' | 'TMDB' | null
  readonly tags: ReadonlyArray<FilmTag>
  /** The backdrop's URL, from TMDB. */
  readonly backdrop: string | null
  /** TMDB's notice, when anything came from it. */
  readonly attributions: ReadonlyArray<typeof TMDB_ATTRIBUTION>
}

export interface FilmDetailsRequest {
  /** Catalog ids (tt...). */
  readonly films: ReadonlyArray<string>
}

const CAST_MAX = 10

const LABEL = `COALESCE(NULLIF(r.pt, ''), NULLIF(r.en, ''), NULLIF(r.mul, ''), e.rotulo)`

/** Edge predicate → where it goes in the Ficha. */
const ROLES = {
  pais: 'countries',
  estudio: 'studios',
  distribuidora: 'distributors',
  diretor: 'director',
  roteiro: 'writer',
  fotografia: 'cinematography',
  produtor: 'producer',
  musica: 'music',
  elenco: 'cast',
} as const
type Role = (typeof ROLES)[keyof typeof ROLES]

const entity = (row: Row): DetailEntity => ({
  id: text(row, 'id'),
  name: text(row, 'name'),
})

const edgesOf = (
  db: Connection,
  film: string,
): Effect.Effect<Map<Role, DetailEntity[]>, SqliteError> =>
  Effect.gen(function* () {
    const predicates = Object.keys(ROLES)
    const rows = yield* db.all(
      `SELECT DISTINCT a.predicado, e.id, ${LABEL} AS name
       FROM arestas a JOIN entidades e ON e.id = a.entidade_id
       LEFT JOIN rotulos_wikidata r ON r.item = e.id
       WHERE a.filme_id = ? AND a.predicado IN (${predicates.map(() => '?').join(', ')})
       ORDER BY name, e.id`,
      film,
      ...predicates,
    )
    const byRole = new Map<Role, DetailEntity[]>()
    for (const row of rows) {
      const role = ROLES[text(row, 'predicado') as keyof typeof ROLES]
      const list = byRole.get(role) ?? []
      list.push(entity(row))
      byRole.set(role, list)
    }
    return byRole
  })

/** The IMDb's top 3 that have a Wikidata item, then the other cast edges,
 * all of them: TMDB's names are matched against the whole list. */
const castOf = (
  db: Connection,
  film: string,
  edges: ReadonlyArray<DetailEntity>,
): Effect.Effect<ReadonlyArray<DetailEntity>, SqliteError> =>
  Effect.gen(function* () {
    const principals = yield* db.all(
      `SELECT e.id, ${LABEL} AS name
       FROM elenco_principal_imdb c
       JOIN atores_imdb a ON a.imdb = c.ator_imdb
       JOIN entidades e ON e.id = a.item
       LEFT JOIN rotulos_wikidata r ON r.item = e.id
       WHERE c.filme_id = ?
       ORDER BY c.ordem, e.id`,
      film,
    )
    const seen = new Set<string>()
    return [...principals.map(entity), ...edges].filter((member) => {
      if (seen.has(member.id)) return false
      seen.add(member.id)
      return true
    })
  })

const languagesOf = (
  db: Connection,
  film: string,
): Effect.Effect<ReadonlyArray<DetailEntity>, SqliteError> =>
  Effect.map(
    db.all(
      `SELECT DISTINCT i.idioma_id AS id,
         COALESCE(NULLIF(r.pt, ''), NULLIF(r.en, ''), NULLIF(r.mul, ''), i.rotulo) AS name
       FROM idiomas_originais i LEFT JOIN rotulos_wikidata r ON r.item = i.idioma_id
       WHERE i.filme_id = ?
       ORDER BY name, id`,
      film,
    ),
    (rows) => rows.map(entity),
  )

/** The strictest ClassInd label the table takes, on the badge's scale. */
const ageRatingOf = (
  db: Connection,
  film: string,
): Effect.Effect<ClassIndRating | null, SqliteError> =>
  Effect.map(
    db.all(
      'SELECT rotulo FROM classificacoes WHERE filme_id = ? AND propriedade = ?',
      film,
      CLASSIND,
    ),
    (rows) => {
      let best: ClassIndRating | null = null
      for (const row of rows) {
        const rating = classIndBadge(text(row, 'rotulo'))
        if (rating === null) continue
        if (
          best === null ||
          CLASSIND_BADGES.indexOf(rating) > CLASSIND_BADGES.indexOf(best)
        )
          best = rating
      }
      return best
    },
  )

/** What the Ficha has before TMDB: the Catálogo's cast in full. */
interface CatalogDetails extends Omit<FilmDetails, 'cast'> {
  readonly cast: ReadonlyArray<DetailEntity>
}

const catalogDetails = (
  db: Connection,
  film: string,
): Effect.Effect<CatalogDetails, EngineError | SqliteError> =>
  Effect.gen(function* () {
    const row = yield* db.get(
      'SELECT duracao_min FROM filmes WHERE id = ?',
      film,
    )
    if (row === undefined)
      return yield* engineError(
        'unknown_target',
        `${film} não está no Catálogo`,
      )
    const minutes = numOrNull(row, 'duracao_min')
    const edges = yield* edgesOf(db, film)
    const role = (name: Role) => edges.get(name) ?? []
    const ageRating = yield* ageRatingOf(db, film)
    return {
      id: film,
      runtime: minutes ? sessionDuration(minutes) : null,
      countries: role('countries'),
      originalLanguages: yield* languagesOf(db, film),
      studios: role('studios'),
      distributors: role('distributors'),
      crew: {
        director: role('director'),
        writer: role('writer'),
        cinematography: role('cinematography'),
        producer: role('producer'),
        music: role('music'),
      },
      cast: yield* castOf(db, film, role('cast')),
      ageRating,
      ageRatingSource: ageRating === null ? null : 'Wikidata',
      tags: [],
      backdrop: null,
      attributions: [],
    }
  })

/** TMDB's cast, each actor linked to the Catálogo entity of the film with
 * the same folded name (the first one, in the Catálogo's order). */
const tmdbCast = (
  catalog: ReadonlyArray<DetailEntity>,
  extras: Extras,
): ReadonlyArray<CastMember> => {
  const byName = new Map<string, DetailEntity>()
  for (const member of catalog) {
    const key = searchKey(member.name)
    if (!byName.has(key)) byName.set(key, member)
  }
  return extras.cast.slice(0, CAST_MAX).map((actor) => {
    const match = byName.get(searchKey(actor.name))
    return {
      id: match?.id ?? null,
      name: match?.name ?? actor.name,
      photo: actor.photo,
      character: actor.character,
    }
  })
}

const catalogCast = (
  catalog: ReadonlyArray<DetailEntity>,
): ReadonlyArray<CastMember> =>
  catalog
    .slice(0, CAST_MAX)
    .map((member) => ({ ...member, photo: null, character: null }))

/** The Catálogo's Ficha with TMDB's extras over it. */
const withExtras = (
  details: CatalogDetails,
  extras: Extras | null,
): FilmDetails => {
  const cast =
    extras !== null && extras.cast.length > 0
      ? tmdbCast(details.cast, extras)
      : catalogCast(details.cast)
  const certification =
    details.ageRating === null ? (extras?.certificationBr ?? null) : null
  const backdrop = extras?.backdrop ?? null
  const fromTmdb =
    cast.some((member) => member.photo !== null || member.character !== null) ||
    certification !== null ||
    backdrop !== null
  return {
    ...details,
    cast,
    ...(certification === null
      ? {}
      : { ageRating: certification, ageRatingSource: 'TMDB' as const }),
    backdrop,
    attributions: fromTmdb ? [TMDB_ATTRIBUTION] : [],
  }
}

/** The Ficha técnica of each film, in the order asked. Fails
 * `unknown_target` on an id out of the Catalog. */
export const filmDetails = (
  request: FilmDetailsRequest,
): Effect.Effect<
  ReadonlyArray<FilmDetails>,
  EngineError | SqliteError,
  Sqlite | Environment | Tmdb | Run
> =>
  Effect.gen(function* () {
    const sqlite = yield* Sqlite
    const tmdb = yield* Tmdb
    const found = yield* sqlite.read((db) =>
      Effect.forEach(request.films, (film) => catalogDetails(db, film)),
    )
    return yield* Effect.forEach(found, (details) =>
      Effect.map(tmdb.extras(details.id), (extras) =>
        withExtras(details, extras),
      ),
    )
  })
