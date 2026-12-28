import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { Effect } from 'effect'
import { pyParseFloat, factId } from '../compat/text.ts'
import {
  Environment,
  engineError,
  type EngineError,
} from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { ON_DEMAND_CONCURRENCY } from '../sources/concurrency.ts'
import {
  CREW_ROLES,
  Tmdb,
  TMDB_NAME,
  type CountryRelease,
  type CrewRole,
  type Extras,
  type TmdbCredit,
  type TmdbMovie,
  type TmdbCollection,
  type TmdbKeyword,
  type TmdbPictures,
  TMDB_ATTRIBUTION,
} from '../sources/Tmdb.ts'
import {
  type Connection,
  type SqliteError,
  Sqlite,
  type Row,
} from '../sqlite/Sqlite.ts'
import {
  tsvColumns,
  dumpPath,
  IMDB_BASICS,
  IMDB_RATINGS,
  TMDB_TITLES,
  type Dump,
  TMDB_EXTRAS,
} from './dumps.ts'
import { text, textOrNull, num, numOrNull } from '../sqlite/row.ts'
import {
  belowVoteFloor,
  mayBeFilm,
  type RatingFact,
  CLASSIND,
  TMDB_CLASSIND,
  CLASSIND_BADGES,
  classIndBadge,
  type ClassIndRating,
} from './credits.ts'
import {
  GENOME_MIN_RELEVANCE,
  MOVIELENS_TAG_MIN_USERS,
} from '../evidence/ruler.ts'
import { sessionDuration } from '../sessions/file.ts'
import {
  keywordLabeller,
  misnamedByLogo,
  searchKey,
  tagLabels,
  type TagLabels,
} from './title.ts'
import {
  convertedRatings,
  type ChildRating,
} from '../recommendation/constraints/filters.ts'
import { countryOf, countryOfItem } from './country.ts'
import { borrowedBackdrop } from './same-work.ts'
import {
  type TmdbKind,
  tmdbLink,
  tmdbMatches,
  type TmdbMatches,
  writeTmdbCredits,
} from './tmdb-credits.ts'

// The TMDB pt-BR titles of the Candidatos (#468): `update` asks TMDB's /find in pt-BR for every film of
// title.basics with the Candidato's votes and IMDb rating, through the sources' cache (6 months), and pins the
// answers as a gzip JSONL dump, one line per film TMDB has a title for:
//
//     {"tconst": "tt0133093", "title": "Matrix", "original_title": "The Matrix", "fetched_on": "2026-11-20"}
//
// The dump stays in the catalog folder, never in git: TMDB's data is not ours to share. The rebuild puts each title
// in `titulos` under the Fonte "TMDB pt-BR", the first of the Brazilian title's sources, unless it is only the
// original title (TMDB answers that when it has no pt-BR one).

/** The Fonte of the prefetched title in `titulos`. */
export const TMDB_PT_BR_TITLE = 'TMDB pt-BR'

/** One line of the dump. */
interface TmdbTitle {
  readonly tconst: string
  readonly title: string
  readonly original_title: string
  readonly fetched_on: string
}

/** The pinned IMDb dumps `update` reads the Candidatos from. */
interface ImdbDumps {
  readonly catalog: string
  readonly basics: Dump
  readonly ratings: Dump
}

/** The films of title.ratings with the Candidato's votes and rating. */
const rated = async (dumps: ImdbDumps, minVotes: number, minRating: number) => {
  const ids = new Set<string>()
  const path = dumpPath(dumps.catalog, IMDB_RATINGS, dumps.ratings)
  for await (const rows of tsvColumns(path, [
    'tconst',
    'averageRating',
    'numVotes',
  ]))
    for (const [id, rating, votes] of rows)
      if (Number(votes) >= minVotes && pyParseFloat(rating!) >= minRating)
        ids.add(id!)
  return ids
}

/** The Candidatos' tconsts, in title.basics' order: rated films (not adult)
 * with enough votes and a rating at the minimum. */
const candidateIds = (dumps: ImdbDumps) =>
  Effect.gen(function* () {
    const { weights } = yield* Environment
    const { min_votes, min_imdb_rating } = weights.catalog
    return yield* Effect.promise(async () => {
      const ids = await rated(dumps, min_votes, min_imdb_rating)
      const films: string[] = []
      const path = dumpPath(dumps.catalog, IMDB_BASICS, dumps.basics)
      for await (const rows of tsvColumns(path, [
        'tconst',
        'titleType',
        'isAdult',
        'genres',
      ]))
        for (const [id, type, adult, genres] of rows)
          if (adult === '0' && ids.has(id!) && mayBeFilm(type!, genres!))
            films.push(id!)
      return films
    })
  })

/** The dump's text: the TMDB pt-BR title of each Candidato TMDB knows,
 * asked 8 at a time through the cache. `undefined` without the TMDB key,
 * with a warning. */
export const prefetchTmdbTitles = (
  dumps: ImdbDumps,
): Effect.Effect<
  string | undefined,
  EngineError | SqliteError,
  Environment | Run | Tmdb
> =>
  Effect.gen(function* () {
    const { sourceKeys } = yield* Environment
    const run = yield* Run
    if (sourceKeys.FILMES_TMDB_CHAVE === undefined) {
      yield* run.warn(
        'TMDB sem chave de API (defina FILMES_TMDB_CHAVE); os títulos em português do TMDB não foram baixados',
      )
      return undefined
    }
    const tmdb = yield* Tmdb
    const films = yield* candidateIds(dumps)
    const found = yield* Effect.forEach(
      films,
      (tconst) =>
        Effect.map(
          tmdb.titles(tconst),
          (titles): TmdbTitle | null =>
            titles && {
              tconst,
              title: titles.title,
              original_title: titles.originalTitle,
              fetched_on: run.today,
            },
        ),
      { concurrency: ON_DEMAND_CONCURRENCY },
    )
    return found
      .filter((line) => line !== null)
      .map((line) => `${JSON.stringify(line)}\n`)
      .join('')
  })

/** The dump's lines, each checked for a tconst and a title. */
const parseTmdbTitles = (text: string): TmdbTitle[] =>
  text
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line, index) => {
      const record = JSON.parse(line) as Partial<TmdbTitle>
      if (typeof record.tconst !== 'string' || typeof record.title !== 'string')
        throw new Error(`linha ${index + 1} sem tconst ou título`)
      return record as TmdbTitle
    })

/** Loads the pinned dump into `titulos`, for films of the Catálogo, leaving
 * out a title that only repeats the original one. Without the dump, the
 * rebuild goes on with a warning in the log. */
export const loadTmdbTitles = (
  db: Connection,
  catalog: string,
  dump: Dump | undefined,
): Effect.Effect<void, EngineError | SqliteError> =>
  Effect.gen(function* () {
    if (dump === undefined)
      return yield* Effect.logWarning(
        `${TMDB_TITLES} ausente no manifesto: o rebuild segue sem os títulos do TMDB`,
      )
    const records = yield* Effect.try({
      try: () =>
        parseTmdbTitles(
          gunzipSync(
            readFileSync(dumpPath(catalog, TMDB_TITLES, dump)),
          ).toString('utf8'),
        ),
      catch: (error) =>
        engineError(
          'invalid_catalog',
          `${TMDB_TITLES}: ${error instanceof Error ? error.message : String(error)}`,
        ),
    })
    yield* db.run(
      `INSERT OR IGNORE INTO titulos (filme_id, titulo, fonte)
       SELECT f.id, j.value ->> 'title', ? FROM json_each(?) j
       JOIN filmes f ON f.id = j.value ->> 'tconst'
       WHERE search_key(j.value ->> 'title')
             <> search_key(coalesce(j.value ->> 'original_title', ''))
       ORDER BY j.key`,
      TMDB_PT_BR_TITLE,
      JSON.stringify(records),
    )
  })

// The pinned gzip dump (#568, ExtrasLine below) stays outside Git. TMDB credits, release dates,
// images and titles come from the six-month cache. Map recommendations and collection parts to
// tconsts in TMDB order, skipping missing IMDb ids (#1403, #1408). Rebuild keeps the whole entry
// in tmdb_extras and indexes certification, aliases, keywords, recommendations and collections.

/** The Fonte of a BR alternative title in `titulos`. */
export const TMDB_ALT_BR_TITLE = 'TMDB BR alternativo'

/** A release in the dump: country, TMDB's type, date and certification. A
 * film has dozens, so they carry no names. */
type ReleaseLine = readonly [
  country: string,
  type: number,
  date: string,
  certification: string,
]

/** One line of the dump. */
interface ExtrasLine {
  readonly tconst: string
  readonly certification_br: Extras['certificationBr']
  readonly cast: ReadonlyArray<{
    readonly tmdb_id: number
    readonly name: string
    readonly character: string | null
    readonly photo: string | null
  }>
  /** Absent, as the studios, in a dump from before #3813. */
  readonly crew?: Extras['crew']
  readonly studios?: Extras['studios']
  /** Absent in a dump from before #4524. */
  readonly photos?: TmdbPictures
  readonly logos?: TmdbPictures
  readonly backdrop: string | null
  /** Absent in a dump from before #3959. */
  readonly logo?: string | null
  /** Absent in a dump from before #3812. */
  readonly releases?: ReadonlyArray<ReleaseLine>
  readonly alternative_titles_br: ReadonlyArray<string>
  readonly keywords: ReadonlyArray<TmdbKeyword>
  /** tconsts, in TMDB's order. */
  readonly recommendations: ReadonlyArray<string>
  readonly collection: CollectionLine | null
  readonly fetched_on: string
}

/** A collection in the dump: its films as tconsts, in TMDB's order; a dump
 * from before #1408 has none, and its film alone joins the collection. */
interface CollectionLine extends TmdbCollection {
  readonly films?: ReadonlyArray<string>
}

/** What the Ficha técnica reads of the extras (#563); the crew and the
 * studios are absent in a line from before #3813, and their pictures in one
 * from before #4524. */
type FilmDetailsExtras = Pick<
  Extras,
  'cast' | 'certificationBr' | 'backdrop' | 'alternativeTitlesBr'
> &
  Partial<Pick<Extras, 'crew' | 'studios' | 'photos' | 'logos'>> & {
    /** Absent in a database from before #3959. */
    readonly logo?: string | null
  }

/** What `tmdb_extras` keeps of a line. */
type StoredExtras = FilmDetailsExtras & {
  /** As the dump has them; `storedReleases` reads them. */
  readonly releases?: ReadonlyArray<ReleaseLine>
}

const lineOf = (
  tconst: string,
  extras: Extras,
  recommendations: ReadonlyArray<string>,
  collection: CollectionLine | null,
  today: string,
): ExtrasLine => ({
  tconst,
  certification_br: extras.certificationBr,
  cast: extras.cast.map((actor) => ({
    tmdb_id: actor.tmdbId,
    name: actor.name,
    character: actor.character,
    photo: actor.photo,
  })),
  crew: extras.crew,
  studios: extras.studios,
  photos: extras.photos,
  logos: extras.logos,
  backdrop: extras.backdrop,
  logo: extras.logo,
  releases: extras.releases.map((release) => [
    release.country,
    release.type,
    release.date,
    release.certification,
  ]),
  alternative_titles_br: extras.alternativeTitlesBr,
  keywords: extras.keywords,
  recommendations,
  collection,
  fetched_on: today,
})

const extrasOf = (line: ExtrasLine): StoredExtras => ({
  cast: line.cast.map(({ tmdb_id, ...actor }) => ({
    ...actor,
    tmdbId: tmdb_id,
  })),
  ...(line.crew && { crew: line.crew }),
  ...(line.studios && { studios: line.studios }),
  ...(line.photos && { photos: line.photos }),
  ...(line.logos && { logos: line.logos }),
  certificationBr: line.certification_br,
  backdrop: line.backdrop,
  logo: line.logo ?? null,
  ...(line.releases && { releases: line.releases }),
  alternativeTitlesBr: line.alternative_titles_br,
})

/** The extras `update` pins: the dump's text, and how many answers cached
 * before #1403 were asked again. */
interface PrefetchedExtras {
  readonly text: string
  readonly refreshed: number
}

/** The films of each collection of the Candidatos (#1408), as TMDB ids,
 * asked once per collection, 8 at a time. */
const collectionParts = (found: ReadonlyArray<readonly [string, Extras]>) =>
  Effect.gen(function* () {
    const tmdb = yield* Tmdb
    const ids = [
      ...new Set(found.flatMap(([, extras]) => extras.collection?.id ?? [])),
    ]
    const parts = yield* Effect.forEach(
      ids,
      (id) =>
        Effect.map(tmdb.collectionParts(id), (films) => [id, films] as const),
      {
        concurrency: ON_DEMAND_CONCURRENCY,
      },
    )
    return new Map(parts)
  })

/** The tconst of each TMDB id the extras name (the recommendations, the
 * collections' films): the Candidatos' own, then `external_ids` for the
 * rest, 8 at a time. */
const tconstsOfTmdbIds = (
  found: ReadonlyArray<readonly [string, Extras]>,
  named: Iterable<number>,
) =>
  Effect.gen(function* () {
    const tmdb = yield* Tmdb
    const tconsts = new Map<number, string | undefined>(
      found.map(([tconst, extras]) => [extras.tmdbId, tconst]),
    )
    const others = [...new Set(named)].filter((id) => !tconsts.has(id))
    yield* Effect.forEach(
      others,
      (id) =>
        Effect.map(tmdb.imdbId(id), (tconst) => {
          tconsts.set(id, tconst)
        }),
      { concurrency: ON_DEMAND_CONCURRENCY, discard: true },
    )
    return (ids: ReadonlyArray<number>) => [
      ...new Set(
        ids.map((id) => tconsts.get(id)).filter((id) => id !== undefined),
      ),
    ]
  })

/** The extras of each Candidato TMDB knows, asked 8 at a time through the
 * cache. `undefined` without the TMDB key (the titles already warn). */
export const prefetchTmdbExtras = (
  dumps: ImdbDumps,
): Effect.Effect<
  PrefetchedExtras | undefined,
  EngineError | SqliteError,
  Environment | Run | Tmdb
> =>
  Effect.gen(function* () {
    const { sourceKeys } = yield* Environment
    if (sourceKeys.FILMES_TMDB_CHAVE === undefined) return undefined
    const { today } = yield* Run
    const tmdb = yield* Tmdb
    const films = yield* candidateIds(dumps)
    let refreshed = 0
    const asked = yield* Effect.forEach(
      films,
      (tconst) =>
        Effect.gen(function* () {
          const stale = yield* tmdb.staleExtras(tconst)
          const extras = yield* tmdb.extras(tconst)
          if (extras === null) return null
          if (stale) refreshed += 1
          return [tconst, extras] as const
        }),
      { concurrency: ON_DEMAND_CONCURRENCY },
    )
    const found = asked.filter((entry) => entry !== null)
    const parts = yield* collectionParts(found)
    const tconstsOf = yield* tconstsOfTmdbIds(found, [
      ...found.flatMap(([, extras]) => extras.recommendations),
      ...[...parts.values()].flatMap((films) => films ?? []),
    ])
    const collectionOf = (extras: Extras): CollectionLine | null => {
      if (extras.collection === null) return null
      const films = parts.get(extras.collection.id)
      return films == null
        ? extras.collection
        : { ...extras.collection, films: tconstsOf(films) }
    }
    const text = found
      .map(([tconst, extras]) =>
        lineOf(
          tconst,
          extras,
          tconstsOf(extras.recommendations),
          collectionOf(extras),
          today,
        ),
      )
      .map((line) => `${JSON.stringify(line)}\n`)
      .join('')
    return { text, refreshed }
  })

const parseLines = (text: string): ExtrasLine[] =>
  text
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line, index) => {
      const record = JSON.parse(line) as Partial<ExtrasLine>
      if (typeof record.tconst !== 'string' || !Array.isArray(record.cast))
        throw new Error(`linha ${index + 1} sem tconst ou elenco`)
      // A dump from before #1403 has none of the similarity data.
      return {
        keywords: [],
        recommendations: [],
        collection: null,
        ...record,
      } as ExtrasLine
    })

const readLines = (catalog: string, dump: Dump) =>
  Effect.try({
    try: () =>
      parseLines(
        gunzipSync(readFileSync(dumpPath(catalog, TMDB_EXTRAS, dump))).toString(
          'utf8',
        ),
      ),
    catch: (error) =>
      engineError(
        'invalid_catalog',
        `${TMDB_EXTRAS}: ${error instanceof Error ? error.message : String(error)}`,
      ),
  })

/** TMDB's BR certification of `film` as a `TMDB-BR` Fato of
 * `classificacoes`, written only for a film with no ClassInd row (Wikidata's
 * or TMDB's); the Fato, or null when none was written. */
export const tmdbCertification = (
  db: Connection,
  film: string,
  certification: string | null,
  day: string,
): Effect.Effect<RatingFact | null, SqliteError> =>
  Effect.gen(function* () {
    if (certification === null) return null
    const rated = yield* db.get(
      'SELECT 1 FROM classificacoes WHERE filme_id = ? AND propriedade IN (?, ?)',
      film,
      CLASSIND,
      TMDB_CLASSIND,
    )
    if (rated !== undefined) return null
    const values = [film, TMDB_CLASSIND, certification, TMDB_NAME, day]
    const fact = factId('classificacoes', ...values)
    yield* db.run(
      `INSERT INTO classificacoes (fato_id, filme_id, propriedade, rotulo, fonte, data)
       VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
      fact,
      ...values,
    )
    return {
      factId: fact,
      film,
      property: TMDB_CLASSIND,
      label: certification,
      source: TMDB_NAME,
      day,
    }
  })

/** A row of `table` with its Fonte and its day, and a `fato_id` from all
 * of it. */
const insertFact = (
  db: Connection,
  table: string,
  columns: ReadonlyArray<string>,
  values: ReadonlyArray<string | number>,
  day: string,
) => {
  const row = [...values, TMDB_NAME, day]
  return db.run(
    `INSERT OR IGNORE INTO ${table} (fato_id, ${columns.join(', ')}, fonte, data)
     VALUES (?, ${row.map(() => '?').join(', ')})`,
    factId(table, ...row.map(String)),
    ...row,
  )
}

/** The similarity data of #1403: the keywords, the recommendations in the
 * Catálogo at their place in TMDB's list, and the collection, with each of
 * its films in the Catálogo (#1408); a film in two lines' collections stays
 * in the first. */
const loadSimilarity = (
  db: Connection,
  films: ReadonlySet<string>,
  line: ExtrasLine,
) =>
  Effect.gen(function* () {
    const day = line.fetched_on
    for (const keyword of line.keywords)
      yield* insertFact(
        db,
        'palavras_chave_tmdb',
        ['filme_id', 'palavra_id', 'palavra'],
        [line.tconst, keyword.id, keyword.name],
        day,
      )
    for (const [index, film] of line.recommendations.entries())
      if (films.has(film) && film !== line.tconst)
        yield* insertFact(
          db,
          'recomendacoes_tmdb',
          ['filme_id', 'recomendado_id', 'posicao'],
          [line.tconst, film, index + 1],
          day,
        )
    const { collection } = line
    if (collection !== null)
      for (const film of new Set([line.tconst, ...(collection.films ?? [])]))
        if (films.has(film))
          yield* insertFact(
            db,
            'colecoes_tmdb',
            ['filme_id', 'colecao_id', 'nome'],
            [film, collection.id, collection.name],
            day,
          )
  })

/** Loads the pinned dump for the films of the Catálogo. Without the dump,
 * the rebuild goes on with a warning in the log. */
export const loadTmdbExtras = (
  db: Connection,
  catalog: string,
  dump: Dump | undefined,
): Effect.Effect<void, EngineError | SqliteError> =>
  Effect.gen(function* () {
    if (dump === undefined)
      return yield* Effect.logWarning(
        `${TMDB_EXTRAS} ausente no manifesto: o rebuild segue sem os extras do TMDB`,
      )
    const films = new Set(
      (yield* db.all('SELECT id FROM filmes')).map((row) => text(row, 'id')),
    )
    for (const line of yield* readLines(catalog, dump)) {
      if (!films.has(line.tconst)) continue
      yield* db.run(
        'INSERT OR REPLACE INTO tmdb_extras (filme_id, json) VALUES (?, ?)',
        line.tconst,
        JSON.stringify(extrasOf(line)),
      )
      yield* tmdbCertification(
        db,
        line.tconst,
        line.certification_br,
        line.fetched_on,
      )
      yield* writeTmdbCredits(db, line.tconst, extrasOf(line), line.fetched_on)
      yield* loadSimilarity(db, films, line)
      for (const title of line.alternative_titles_br)
        yield* db.run(
          'INSERT OR IGNORE INTO titulos (filme_id, titulo, fonte) VALUES (?, ?, ?)',
          line.tconst,
          title,
          TMDB_ALT_BR_TITLE,
        )
    }
  })

/** Prefetched extras by film, absent when the dump had none. */
export const storedExtras = (db: Connection, films: readonly string[]) =>
  Effect.map(
    db.all(
      'SELECT filme_id,json FROM tmdb_extras WHERE filme_id IN (SELECT value FROM json_each(?))',
      JSON.stringify(films),
    ),
    (rows) =>
      new Map(
        rows.map((row) => [
          text(row, 'filme_id'),
          JSON.parse(text(row, 'json')) as StoredExtras,
        ]),
      ),
  )

/** The film's prefetched dates; `undefined` with none, or from a dump that
 * did not keep them (#3812). */
export const storedReleases = (db: Connection, film: string) =>
  Effect.map(storedExtras(db, [film]), (stored) =>
    stored
      .get(film)
      ?.releases?.map(
        ([country, type, date, certification]): CountryRelease => ({
          country,
          type,
          date,
          certification,
        }),
      ),
  )

// The Ficha técnica of a film (#558): runtime, countries, original languages, studios, distributors, crew by role,
// cast and the ClassInd rating, read from the rebuilt SQLite, and from TMDB's extras (#563) the cast with photos
// and characters, the crew roles and the studios Wikidata has none for (#3813), the BR certification when Wikidata
// has no ClassInd, and the backdrop, and its top own tags in Portuguese (#565). The extras `update` prefetched for
// the Candidatos (#568) are read from `tmdb_extras`; only the other films ask TMDB. Computed when a screen asks,
// never saved in a Session.

/** A Wikidata entity as the Ficha names it. */
export interface DetailEntity {
  /** The QID; TMDB's id (`tmdb-person-7`, `tmdb-company-7`) for a person or
   * a studio the Catálogo does not have (#3819). Null for a name with no
   * page: a country or a language only TMDB gives, or a director of its
   * sheet. */
  readonly id: string | null
  /** The label in `pt`, else `en`, else `mul`, else the entity's own. */
  readonly name: string
}

/** A country of the title. */
export interface FilmCountry extends DetailEntity {
  /** `countryOf`'s, which its flag is found by; absent for one no source
   * has a code of (#4524). */
  readonly code?: string
}

/** The URLs of the pictures TMDB has of whom the Ficha names, by the `id`
 * she or the studio has there (#4524). The cast's are in `cast`. */
export interface FilmPictures {
  readonly people: Readonly<Record<string, string>>
  readonly studios: Readonly<Record<string, string>>
}

/** A language the title was made in. */
export interface OriginalLanguage extends DetailEntity {
  /** Its ISO 639-1 code, as `originalLanguages` gives it to the resolver;
   * absent when the Catálogo has none or the name came from TMDB. */
  readonly code?: string
}

export interface CastMember {
  /** The QID; TMDB's id for an actor no Catálogo entity matches. */
  readonly id: string | null
  readonly name: string
  /** The actor's photo URL, from TMDB. */
  readonly photo: string | null
  /** The character's name, from TMDB. */
  readonly character: string | null
}

/** The main crew by role: Wikidata's, or TMDB's for a role it has nobody
 * in (the original author and the casting are always TMDB's). */
export type FilmCrew = Readonly<Record<CrewRole, ReadonlyArray<DetailEntity>>>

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
  readonly countries: ReadonlyArray<FilmCountry>
  readonly originalLanguages: ReadonlyArray<OriginalLanguage>
  readonly studios: ReadonlyArray<DetailEntity>
  readonly distributors: ReadonlyArray<DetailEntity>
  readonly crew: FilmCrew
  /** Absent when TMDB has none. */
  readonly pictures?: FilmPictures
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
  /** The URL of its title as the film draws it, in Portuguese or in English,
   * from TMDB (#3959). */
  readonly logo: string | null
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
  montador: 'editor',
  figurinista: 'costumeDesigner',
  diretor_de_arte: 'productionDesigner',
  elenco: 'cast',
} as const
type Role = (typeof ROLES)[keyof typeof ROLES]

const entity = (row: Row): DetailEntity => ({
  id: text(row, 'id'),
  name: text(row, 'name'),
})

const originalLanguage = (row: Row): OriginalLanguage => {
  const code = textOrNull(row, 'code')
  return code ? { ...entity(row), code } : entity(row)
}

const filmCountry = (country: DetailEntity): FilmCountry => {
  const known = country.id === null ? undefined : countryOfItem(country.id)
  return known ? { ...country, code: known.code } : country
}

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
  const seen = new Set<string | null>()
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
      `SELECT f.id AS filme_id, f.duracao_min, f.votos, f.kind,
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
      `SELECT i.filme_id,i.idioma_id AS id,
         COALESCE(NULLIF(r.pt, ''), NULLIF(r.en, ''), NULLIF(r.mul, ''), i.rotulo) AS name,
         min(lower(i.codigo)) AS code
       FROM idiomas_originais i LEFT JOIN rotulos_wikidata r ON r.item = i.idioma_id
       WHERE i.filme_id ${within}
       GROUP BY i.filme_id, i.idioma_id, name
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
    const misnamed = yield* misnamedByLogo(db, films)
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
          countries: role('countries').map(filmCountry),
          originalLanguages: (languages.get(film) ?? []).map(originalLanguage),
          studios: role('studios'),
          distributors: role('distributors'),
          crew: {
            director: role('director'),
            writer: role('writer'),
            originalAuthor: [],
            cinematography: role('cinematography'),
            producer: role('producer'),
            music: role('music'),
            editor: role('editor'),
            casting: [],
            costumeDesigner: role('costumeDesigner'),
            productionDesigner: role('productionDesigner'),
          },
          cast: castOf(principals.get(film) ?? [], role('cast')),
          ...ratingFor(film),
          tags: tagsFor(film),
          backdrop: null,
          logo: null,
          attributions: [],
        }
        const kind = text(row, 'kind')
        return {
          details,
          stored: extras.get(film),
          show: kind === 'show',
          misnamed: misnamed.has(film),
          belowFloor: belowVoteFloor(num(row, 'votos')),
        }
      }),
    )
  })

/** Whom of the Catálogo each person and studio of TMDB's extras is. */
interface CreditMatches {
  readonly people: TmdbMatches
  readonly studios: TmdbMatches
}

const NO_MATCHES: CreditMatches = { people: new Map(), studios: new Map() }

const creditMatches = (
  db: Connection,
  { cast, crew, studios = [], photos = {} }: FilmDetailsExtras,
) =>
  Effect.all({
    people: tmdbMatches(db, 'person', [
      ...cast.map(({ tmdbId }) => tmdbId),
      ...CREW_ROLES.flatMap((role) => crew?.[role] ?? []).map(({ id }) => id),
      ...Object.keys(photos).map(Number),
    ]),
    studios: tmdbMatches(
      db,
      'company',
      studios.map(({ id }) => id),
    ),
  })

/** TMDB's cast, each actor linked to the Catálogo entity Wikidata says is
 * TMDB's number (#3819), else to the one of the film with the same folded
 * name (the first one, in the Catálogo's order). */
const tmdbCast = (
  catalog: ReadonlyArray<DetailEntity>,
  extras: FilmDetailsExtras,
  { people }: CreditMatches,
): ReadonlyArray<CastMember> => {
  const byName = new Map<string, DetailEntity>()
  for (const member of catalog) {
    const key = searchKey(member.name)
    if (!byName.has(key)) byName.set(key, member)
  }
  return extras.cast.slice(0, CAST_MAX).map((actor) => {
    const { tmdbId: id, name } = actor
    return {
      ...(people.get(id) ??
        byName.get(searchKey(name)) ??
        tmdbLink('person', { id, name }, people)),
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

/** The Catálogo's crew and studios, with TMDB's where it has none. */
const filledCredits = (
  { crew, studios }: CatalogDetails,
  extras: FilmDetailsExtras | null,
  { people, studios: companies }: CreditMatches,
) => {
  let filled = false
  const orTmdb = (
    own: ReadonlyArray<DetailEntity>,
    kind: TmdbKind,
    found: ReadonlyArray<TmdbCredit> = [],
  ) => {
    if (own.length > 0 || found.length === 0) return own
    filled = true
    const matches = kind === 'person' ? people : companies
    return found.map((credit) => tmdbLink(kind, credit, matches))
  }
  const credits = {
    crew: Object.fromEntries(
      CREW_ROLES.map((role) => [
        role,
        orTmdb(crew[role], 'person', extras?.crew?.[role]),
      ]),
    ) as FilmCrew,
    studios: orTmdb(studios, 'company', extras?.studios),
  }
  return { credits, filled }
}

/** The pictures of `named`, by the id each has in the Ficha: that of whom
 * Wikidata says TMDB's number is, else TMDB's own. */
const picturesOf = (
  kind: TmdbKind,
  pictures: TmdbPictures = {},
  matches: TmdbMatches,
  named: ReadonlyArray<DetailEntity>,
) => {
  const ids = new Set(named.map(({ id }) => id))
  return Object.fromEntries(
    Object.entries(pictures)
      .map(
        ([id, url]) =>
          [
            tmdbLink(kind, { id: Number(id), name: '' }, matches).id,
            url,
          ] as const,
      )
      .filter(([id]) => ids.has(id)),
  )
}

const filmPictures = (
  { crew, studios }: Pick<FilmDetails, 'crew' | 'studios'>,
  extras: FilmDetailsExtras | null,
  matches: CreditMatches,
): FilmPictures | undefined => {
  const people = picturesOf(
    'person',
    extras?.photos,
    matches.people,
    CREW_ROLES.flatMap((role) => crew[role]),
  )
  const logos = picturesOf('company', extras?.logos, matches.studios, studios)
  return Object.keys({ ...people, ...logos }).length === 0
    ? undefined
    : { people, studios: logos }
}

/** The Catálogo's Ficha with TMDB's extras over it. */
const withExtras = (
  details: CatalogDetails,
  extras: FilmDetailsExtras | null,
  borrowed: string | null,
  matches: CreditMatches,
): FilmDetails => {
  const cast =
    extras !== null && extras.cast.length > 0
      ? tmdbCast(details.cast, extras, matches)
      : catalogCast(details.cast)
  const certification =
    details.ageRating === null ? (extras?.certificationBr ?? null) : null
  const backdrop = extras?.backdrop ?? borrowed
  const logo = extras?.logo ?? null
  // TMDB's BR certification is ClassInd: no converted one beside it.
  const { convertedRating: _converted, ...withoutConverted } = details
  const { credits, filled } = filledCredits(details, extras, matches)
  const pictures = filmPictures(credits, extras, matches)
  const fromTmdb =
    filled ||
    pictures !== undefined ||
    cast.some((member) => member.photo !== null || member.character !== null) ||
    certification !== null ||
    backdrop !== null ||
    logo !== null
  return {
    ...(certification === null ? details : withoutConverted),
    ...credits,
    ...(pictures && { pictures }),
    cast,
    ...(certification === null
      ? {}
      : { ageRating: certification, ageRatingSource: 'TMDB' as const }),
    backdrop,
    logo,
    attributions: fromTmdb ? [TMDB_ATTRIBUTION] : [],
  }
}

const languages = new Intl.DisplayNames('pt-BR', { type: 'language' })
const unlinked = (name: string): DetailEntity => ({ id: null, name })

/** A rebuild can already have populated some fields from the dumps. */
const fillDetails = (
  details: FilmDetails,
  movie: TmdbMovie | null,
): FilmDetails => {
  if (!movie) return details
  const { crew, countries, originalLanguages } = details
  return {
    ...details,
    runtime:
      details.runtime ??
      (movie.runtime ? sessionDuration(movie.runtime) : null),
    countries: countries.length
      ? countries
      : movie.countries.map((given) => {
          const country = countryOf(given)
          return country
            ? { ...unlinked(country.name), code: country.code }
            : unlinked(given)
        }),
    originalLanguages:
      originalLanguages.length || !movie.language
        ? originalLanguages
        : [unlinked(languages.of(movie.language) ?? movie.language)],
    crew: crew.director.length
      ? crew
      : { ...crew, director: movie.directors.map(unlinked) },
    attributions: [TMDB_ATTRIBUTION],
  }
}

/** The Ficha técnica of each film, in the order asked, with TMDB's sheet
 * of a film under the dumps' vote floor (a Título acrescentado, null for any
 * other), which its page and card fill from. */
export const detailsAndTmdbSheets = (request: FilmDetailsRequest) =>
  Effect.gen(function* () {
    const sqlite = yield* Sqlite
    const tmdb = yield* Tmdb
    const labels = yield* tagLabels
    const found = yield* sqlite.read((db) =>
      catalogDetails(db, request.films, labels),
    )
    // Asked together, so that slow answers hold the caller once (#3178).
    const shows = new Map(
      yield* Effect.forEach(
        found.filter((row) => row.show),
        ({ details: { id }, belowFloor }) =>
          Effect.map(
            Effect.all([
              tmdb.showExtras(id),
              belowFloor ? tmdb.showCertificationBr(id) : Effect.succeed(null),
            ]),
            ([extras, certificationBr]) =>
              [id, extras && { ...extras, certificationBr }] as const,
          ),
        { concurrency: ON_DEMAND_CONCURRENCY },
      ),
    )
    return yield* Effect.forEach(
      found,
      ({ details, stored, show, misnamed, belowFloor }) =>
        Effect.gen(function* () {
          const extras =
            stored ??
            (show
              ? (shows.get(details.id) ?? null)
              : yield* tmdb.extras(details.id))
          const sheet = belowFloor
            ? yield* tmdb.detailsByImdbId(details.id)
            : null
          const backdrop =
            extras === null ? yield* borrowedBackdrop(details.id) : null
          const matches =
            extras === null
              ? NO_MATCHES
              : yield* sqlite.read((db) => creditMatches(db, extras))
          const filled = fillDetails(
            withExtras(details, extras, backdrop, matches),
            sheet,
          )
          return {
            details: misnamed ? { ...filled, logo: null } : filled,
            sheet,
          }
        }),
    )
  })

/** The Ficha técnica of each film, in the order asked. Fails
 * `unknown_target` on an id out of the Catalog. */
export const filmDetails = (
  request: FilmDetailsRequest,
): Effect.Effect<
  ReadonlyArray<FilmDetails>,
  EngineError | SqliteError,
  Sqlite | Environment | Tmdb | Run
> =>
  Effect.map(detailsAndTmdbSheets(request), (rows) =>
    rows.map((row) => row.details),
  )
