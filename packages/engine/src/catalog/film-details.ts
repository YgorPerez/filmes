// The Ficha técnica of a film (#558): runtime, countries, original
// languages, studios, distributors, crew by role, cast and the ClassInd
// rating, read from the rebuilt SQLite, and from TMDB's extras (#563) the
// cast with photos and characters, the BR certification when Wikidata has
// no ClassInd, and the backdrop, and its top own tags in Portuguese (#565).
// The extras `update` prefetched for the Candidatos (#568) are read from
// `tmdb_extras`; only the other films ask TMDB.
// Computed when a screen asks, never saved in a Session.

import { Effect } from 'effect'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import type { Environment } from '../runtime/Environment.ts'
import type { Run } from '../runtime/Run.ts'
import {
  GENOME_MIN_RELEVANCE,
  MOVIELENS_TAG_MIN_USERS,
} from '../evidence/ruler.ts'
import { Tmdb, TMDB_ATTRIBUTION } from '../sources/Tmdb.ts'
import { sessionDuration } from '../sessions/file.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import {
  Sqlite,
  type Connection,
  type Row,
  type SqliteError,
} from '../sqlite/Sqlite.ts'
import { searchKey } from './search-key.ts'
import { keywordLabeller, tagLabels, type TagLabels } from './tag-labels.ts'
import { storedExtras, type FilmDetailsExtras } from './tmdb-extras.ts'
import {
  convertedRatings,
  type ChildRating,
} from '../recommendation/constraints/child.ts'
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

/** One own tag of the film: the tag as its source has it, for a link, and
 * its label from `config/tag_labels.toml`. */
export interface FilmTag {
  readonly tag: string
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
  /** With no ClassInd, the rating another country's system gives, on the
   * badge's scale, with where it came from (#1222): the one the child
   * Restrição reads. Absent with a ClassInd or none. */
  readonly convertedRating?: ChildRating
  /** The first `TAGS_MAX` own tags with a label, in own-tag order: the
   * genome's, else MovieLens', else the TMDB keywords (#1404), the rarest
   * first. Never a Tag do modelo. */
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
const TAGS_MAX = 5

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

const byFilm = (rows: readonly Row[]) =>
  Map.groupBy(rows, (row) => text(row, 'filme_id'))

const edgesOf = (rows: readonly Row[]) => {
  const byRole = new Map<Role, DetailEntity[]>()
  for (const row of rows) {
    const role = ROLES[text(row, 'predicado') as keyof typeof ROLES]
    const list = byRole.get(role) ?? []
    list.push(entity(row))
    byRole.set(role, list)
  }
  return byRole
}

const castOf = (principals: readonly Row[], edges: readonly DetailEntity[]) => {
  const seen = new Set<string>()
  return [...principals.map(entity), ...edges].filter((member) => {
    if (seen.has(member.id)) return false
    seen.add(member.id)
    return true
  })
}

const ageRatingOf = (rows: readonly Row[]) => {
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
}

const tagsOf = (
  rows: readonly Row[],
  labelOf: (tag: string) => string | undefined,
) => {
  const tags: FilmTag[] = []
  for (const row of rows) {
    const tag = text(row, 'tag')
    const label = labelOf(tag)
    if (label !== undefined && !tags.some((t) => t.label === label))
      tags.push({ tag, label })
  }

  return tags.slice(0, TAGS_MAX)
}

/** What the Ficha has before TMDB: the Catálogo's cast in full. */
interface CatalogDetails extends Omit<FilmDetails, 'cast'> {
  readonly cast: ReadonlyArray<DetailEntity>
}

const within = 'IN (SELECT value FROM json_each(?))'

const detailRatings = Effect.fnUntraced(function* (
  db: Connection,
  films: readonly string[],
) {
  const ratings = byFilm(
    yield* db.all(
      `SELECT filme_id,rotulo FROM classificacoes WHERE filme_id ${within} AND propriedade = ?`,
      JSON.stringify(films),
      CLASSIND,
    ),
  )
  const convert = yield* convertedRatings(
    db,
    films.filter((id) => ageRatingOf(ratings.get(id) ?? []) === null),
  )
  return (film: string) => {
    const ageRating = ageRatingOf(ratings.get(film) ?? [])
    const converted = ageRating === null ? convert(film) : null
    return {
      ageRating,
      ageRatingSource: ageRating === null ? null : 'Wikidata',
      ...(converted !== null && { convertedRating: converted }),
    } as const
  }
})

const detailRows = Effect.fnUntraced(function* (
  db: Connection,
  films: readonly string[],
) {
  const ids = JSON.stringify(films)
  const info = byFilm(
    yield* db.all(
      `SELECT f.id AS filme_id, f.duracao_min,
      EXISTS (SELECT 1 FROM genoma g WHERE g.filme_id=f.id) AS genome
      FROM filmes f WHERE f.id ${within}`,
      ids,
    ),
  )
  const predicates = Object.keys(ROLES)
  const roles = byFilm(
    yield* db.all(
      `SELECT DISTINCT a.filme_id, a.predicado, e.id, ${LABEL} AS name
       FROM arestas a JOIN entidades e ON e.id = a.entidade_id
       LEFT JOIN rotulos_wikidata r ON r.item = e.id
       WHERE a.filme_id ${within} AND a.predicado IN (${predicates.map(() => '?').join(', ')})
       ORDER BY name, e.id`,
      ids,
      ...predicates,
    ),
  )
  const principals = byFilm(
    yield* db.all(
      `SELECT c.filme_id,e.id, ${LABEL} AS name
       FROM elenco_principal_imdb c
       JOIN atores_imdb a ON a.imdb = c.ator_imdb
       JOIN entidades e ON e.id = a.item
       LEFT JOIN rotulos_wikidata r ON r.item = e.id
       WHERE c.filme_id ${within}
       ORDER BY c.ordem, e.id`,
      ids,
    ),
  )
  const languages = byFilm(
    yield* db.all(
      `SELECT DISTINCT i.filme_id,i.idioma_id AS id,
         COALESCE(NULLIF(r.pt, ''), NULLIF(r.en, ''), NULLIF(r.mul, ''), i.rotulo) AS name
       FROM idiomas_originais i LEFT JOIN rotulos_wikidata r ON r.item = i.idioma_id
       WHERE i.filme_id ${within}
       ORDER BY name, id`,
      ids,
    ),
  )
  const ratingFor = yield* detailRatings(db, films)
  return { info, roles, principals, languages, ratingFor }
})

const detailTags = Effect.fnUntraced(function* (
  db: Connection,
  films: readonly string[],
  info: ReturnType<typeof byFilm>,
  labels: TagLabels,
) {
  const genome = films.filter((id) => info.get(id)?.[0]?.['genome'])
  const others = films.filter((id) => !info.get(id)?.[0]?.['genome'])
  const tags = byFilm(
    yield* db.all(
      `
      SELECT p.filme_id,p.tag,p.posicao FROM posicoes_das_tags p
      JOIN genoma g ON g.filme_id=p.filme_id AND g.tag=p.tag
      WHERE p.fonte='genoma' AND p.filme_id ${within} AND g.relevancia>=?
      UNION ALL
      SELECT p.filme_id,p.tag,p.posicao FROM posicoes_das_tags p
      JOIN tags_movielens t ON t.filme_id=p.filme_id AND t.tag=p.tag
      WHERE p.fonte='tags_movielens' AND p.filme_id ${within} AND t.usuarios>=?
      ORDER BY 3,2`,
      JSON.stringify(genome),
      GENOME_MIN_RELEVANCE,
      JSON.stringify(others),
      MOVIELENS_TAG_MIN_USERS,
    ),
  )
  const missing = others.filter((id) => !tags.has(id))
  const keywords = byFilm(
    missing.length === 0
      ? []
      : yield* db.all(
          `SELECT k.filme_id,k.palavra AS tag FROM palavras_chave_tmdb k
       JOIN palavras_tmdb_no_catalogo r ON r.palavra = k.palavra
       WHERE k.filme_id ${within} ORDER BY r.raridade DESC,k.palavra`,
          JSON.stringify(missing),
        ),
  )
  const keyword = keywordLabeller(labels)
  return (film: string) => {
    const own = tags.get(film) ?? []
    return own.length
      ? tagsOf(own, (tag) => labels.labels.get(tag.toLowerCase()))
      : tagsOf(keywords.get(film) ?? [], keyword)
  }
})

const catalogDetails = (
  db: Connection,
  films: readonly string[],
  labels: TagLabels,
) =>
  Effect.gen(function* () {
    const { info, roles, principals, languages, ratingFor } = yield* detailRows(
      db,
      films,
    )
    const tagsFor = yield* detailTags(db, films, info, labels)
    const extras = yield* storedExtras(db, films)
    return yield* Effect.forEach(films, (film) =>
      Effect.gen(function* () {
        const row = info.get(film)?.[0]
        if (!row)
          return yield* engineError(
            'unknown_target',
            `${film} não está no Catálogo`,
          )
        const minutes = numOrNull(row, 'duracao_min')
        const edges = edgesOf(roles.get(film) ?? [])
        const role = (name: Role) => edges.get(name) ?? []
        const details: CatalogDetails = {
          id: film,
          runtime: minutes ? sessionDuration(minutes) : null,
          countries: role('countries'),
          originalLanguages: (languages.get(film) ?? []).map(entity),
          studios: role('studios'),
          distributors: role('distributors'),
          crew: {
            director: role('director'),
            writer: role('writer'),
            cinematography: role('cinematography'),
            producer: role('producer'),
            music: role('music'),
          },
          cast: castOf(principals.get(film) ?? [], role('cast')),
          ...ratingFor(film),
          tags: tagsFor(film),
          backdrop: null,
          attributions: [],
        }
        return [details, extras.get(film)] as const
      }),
    )
  })

/** TMDB's cast, each actor linked to the Catálogo entity of the film with
 * the same folded name (the first one, in the Catálogo's order). */
const tmdbCast = (
  catalog: ReadonlyArray<DetailEntity>,
  extras: FilmDetailsExtras,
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
  extras: FilmDetailsExtras | null,
): FilmDetails => {
  const cast =
    extras !== null && extras.cast.length > 0
      ? tmdbCast(details.cast, extras)
      : catalogCast(details.cast)
  const certification =
    details.ageRating === null ? (extras?.certificationBr ?? null) : null
  const backdrop = extras?.backdrop ?? null
  // TMDB's BR certification is ClassInd: no converted one beside it.
  const { convertedRating: _converted, ...withoutConverted } = details
  const fromTmdb =
    cast.some((member) => member.photo !== null || member.character !== null) ||
    certification !== null ||
    backdrop !== null
  return {
    ...(certification === null ? details : withoutConverted),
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
    const labels = yield* tagLabels
    const found = yield* sqlite.read((db) =>
      catalogDetails(db, request.films, labels),
    )
    return yield* Effect.forEach(found, ([details, stored]) =>
      Effect.map(
        stored === undefined ? tmdb.extras(details.id) : Effect.succeed(stored),
        (extras) => withExtras(details, extras),
      ),
    )
  })
