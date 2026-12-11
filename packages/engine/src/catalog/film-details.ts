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
import { tagLabels, type TagLabels } from './tag-labels.ts'
import { storedExtras, type FilmDetailsExtras } from './tmdb-extras.ts'
import {
  convertedRatingOf,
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

/** The film's own tags (`posicoes_das_tags`) that back a Clima: the
 * genome's at the mood minimum, else, without a genome, MovieLens' from
 * the minimum of users, else, without either, its TMDB keywords; only the
 * labelled ones, each label once, up to `TAGS_MAX`. */
const tagsOf = (
  db: Connection,
  film: string,
  labels: TagLabels,
): Effect.Effect<ReadonlyArray<FilmTag>, SqliteError> =>
  Effect.gen(function* () {
    const genome =
      (yield* db.get(
        'SELECT 1 FROM genoma WHERE filme_id = ? LIMIT 1',
        film,
      )) !== undefined
    const [table, column, minimum] = genome
      ? (['genoma', 'relevancia', GENOME_MIN_RELEVANCE] as const)
      : (['tags_movielens', 'usuarios', MOVIELENS_TAG_MIN_USERS] as const)
    const rows = yield* db.all(
      `SELECT p.tag FROM posicoes_das_tags p
       JOIN ${table} t ON t.filme_id = p.filme_id AND t.tag = p.tag
       WHERE p.fonte = ? AND p.filme_id = ? AND t.${column} >= ?
       ORDER BY p.posicao, p.tag`,
      table,
      film,
      minimum,
    )
    const tags: FilmTag[] = []
    for (const row of rows) {
      const tag = text(row, 'tag')
      const label = labels.labels.get(tag.toLowerCase())
      if (label !== undefined && !tags.some((t) => t.label === label))
        tags.push({ tag, label })
    }
    if (genome || rows.length > 0) return tags.slice(0, TAGS_MAX)
    return yield* keywordTags(db, film, labels)
  })

/** A film with no genome and no MovieLens tags shows its TMDB keywords
 * (#1404), the rarest first: they have no own-tag order. Each keyword
 * takes the label of its name's search key, as the tag vocabulary joins
 * them ("feel good" reads "feel-good"'s). */
const keywordTags = (
  db: Connection,
  film: string,
  labels: TagLabels,
): Effect.Effect<ReadonlyArray<FilmTag>, SqliteError> =>
  Effect.gen(function* () {
    const hidden = new Set([...labels.hidden].map(searchKey))
    const byKey = new Map<string, string>()
    for (const [tag, label] of labels.labels)
      if (!byKey.has(searchKey(tag))) byKey.set(searchKey(tag), label)
    const tags: FilmTag[] = []
    for (const row of yield* db.all(
      `SELECT k.palavra FROM palavras_chave_tmdb k
       JOIN palavras_tmdb_no_catalogo r ON r.palavra = k.palavra
       WHERE k.filme_id = ? ORDER BY r.raridade DESC, k.palavra`,
      film,
    )) {
      const tag = text(row, 'palavra')
      const key = searchKey(tag)
      const label = hidden.has(key) ? undefined : byKey.get(key)
      if (label !== undefined && !tags.some((t) => t.label === label))
        tags.push({ tag, label })
    }
    return tags.slice(0, TAGS_MAX)
  })

/** What the Ficha has before TMDB: the Catálogo's cast in full. */
interface CatalogDetails extends Omit<FilmDetails, 'cast'> {
  readonly cast: ReadonlyArray<DetailEntity>
}

const catalogDetails = (
  db: Connection,
  film: string,
  labels: TagLabels,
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
    const converted =
      ageRating === null ? yield* convertedRatingOf(db, film) : null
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
      ...(converted !== null && { convertedRating: converted }),
      tags: yield* tagsOf(db, film, labels),
      backdrop: null,
      attributions: [],
    }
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
      Effect.forEach(request.films, (film) =>
        Effect.all([catalogDetails(db, film, labels), storedExtras(db, film)]),
      ),
    )
    return yield* Effect.forEach(found, ([details, stored]) =>
      Effect.map(
        stored === undefined ? tmdb.extras(details.id) : Effect.succeed(stored),
        (extras) => withExtras(details, extras),
      ),
    )
  })
