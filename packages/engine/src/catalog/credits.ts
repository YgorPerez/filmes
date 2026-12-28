import { Effect } from 'effect'
import { akaLanguage } from './aka-language.ts'
import {
  engineError,
  type EngineError,
  type Environment,
} from '../runtime/EngineError.ts'
import type { SqliteError, Connection } from '../sqlite/Sqlite.ts'
import {
  casefold,
  pyStrip,
  factId,
  pyParseFloat,
  pyParseInt,
  pythonError,
  pyReprStr,
  compareTuple,
  type PyValue,
} from '../compat/text.ts'
import { PY_WHITESPACE_CLASS } from '../compat/utf8.ts'
import {
  forEachBatch,
  tsvColumns,
  dumpPath,
  IMDB_BASICS,
  IMDB_EPISODES,
  IMDB_RATINGS,
  type Dump,
  type Dumps,
  IMDB_AKAS,
  COMPETITIONS,
  readCompetitions,
  WIKIPEDIA,
  EDGES,
  lastSegment,
  LIST_EDGES,
  qid,
  RATING_PROPERTIES,
  sparqlRows,
  TMDB_NUMBERS,
  type Binding,
  IMDB_PRINCIPALS,
} from './dumps.ts'
import { text } from '../sqlite/row.ts'
import { loadMainCountries } from './main-country.ts'
import { ANIME_GENRE, ANIME_SQL } from './title-kind.ts'

// Age ratings on the scale L, 6, 10, 12, 14, 16, 18 (`catalogo/classificacao.py`).
//
// The table comes from the age-rating research, with the 6 decided in #15: take the minimum age to watch without a
// guardian and round up to the next step, so a conversion never lets a younger child in. Exceptions from the
// research and #15:
//
// - MPA R is 16, not 18 (it agrees with ClassInd in 41% of films, against
//   25%).
// - FSK 6, Kijkwijzer 6 and Medierådet 7 fall on 6.
// - The "all ages" of EIRIN (G) and of the French CNC (tous publics) counts
//   as no information: both come out milder than ClassInd in over 80% of
//   films. So EIRIN and CNC count only when they restrict.
//
// A label outside the table also counts as no information.
//
// A Série de TV [show] (#510) takes TMDB's content rating: BR on the ClassInd row, else US on the TV Parental
// Guidelines', by the same rule (TV-Y7 and TV-PG are 10, TV-14 is 14 and TV-MA, 17 and up, is 18).
//
// TMDB's BR certification (#568) is ClassInd's own scale, loaded only for a film with no Wikidata ClassInd. Like
// EIRIN and CNC, its "livre" counts as no information: TMDB's L is often a blank the distributor left.

export const AGE_SCALE = ['L', '6', '10', '12', '14', '16', '18'] as const
type AgeRating = (typeof AGE_SCALE)[number]

/** Wikidata's ClassInd property. */
export const CLASSIND = 'P3216'
/** The `propriedade` of TMDB's BR certification in `classificacoes`. */
export const TMDB_CLASSIND = 'TMDB-BR'
/** The properties on ClassInd's own scale, which beat any other system. */
export const CLASSIND_PROPERTIES: ReadonlySet<string> = new Set([
  CLASSIND,
  TMDB_CLASSIND,
])
/** Wikidata's MPA property; OMDb's `Rated` is read with its row. */
export const MPA = 'P1657'

/** Wikidata property → [system, {normalized label: rating}], in Python's
 * order (it breaks ties between systems). */
const AGE_SYSTEMS: ReadonlyArray<
  readonly [string, string, Readonly<Record<string, AgeRating>>]
> = [
  [
    CLASSIND,
    'ClassInd',
    {
      l: 'L',
      al: 'L',
      livre: 'L',
      '6': '6',
      '10': '10',
      '12': '12',
      '14': '14',
      '16': '16',
      '18': '18',
    },
  ],
  [
    TMDB_CLASSIND,
    'ClassInd',
    {
      '6': '6',
      '10': '10',
      '12': '12',
      '14': '14',
      '16': '16',
      '18': '18',
    },
  ],
  [
    MPA,
    'MPA',
    {
      g: 'L',
      pg: '10',
      m: '10',
      gp: '10',
      'pg-13': '14',
      r: '16',
      'nc-17': '18',
      x: '18',
    },
  ],
  [
    'P2629',
    'BBFC',
    {
      u: 'L',
      pg: '10',
      '12': '12',
      '12a': '12',
      '15': '16',
      '18': '18',
      x: '18',
    },
  ],
  ['P1981', 'FSK', { '0': 'L', '6': '6', '12': '12', '16': '16', '18': '18' }],
  [
    'P2684',
    'Kijkwijzer',
    {
      al: 'L',
      '6': '6',
      '9': '10',
      '12': '12',
      '14': '14',
      '16': '16',
      '18': '18',
    },
  ],
  [
    'P5970',
    'Medierådet',
    {
      a: 'L',
      'tilladt for alle': 'L',
      'suitable for a general audience': 'L',
      '7': '6',
      'suitable for a general audience, but not recommended for children under 7':
        '6',
      '11': '12',
      'for ages 11 and up': '12',
      '12': '12',
      'for ages 12 and up': '12',
      '15': '16',
      'for ages 15 and up': '16',
      '16': '16',
      'prohibited for children under 16': '16',
    },
  ],
  ['P2756', 'EIRIN', { pg12: '12', 'r15+': '16', 'r18+': '18' }],
  [
    'P2758',
    'CNC',
    {
      '-12': '12',
      'no minors under twelve': '12',
      '-16': '16',
      'no minors under sixteen': '16',
      '-18': '18',
      'no minors under eighteen': '18',
      x: '18',
      'x rating (incitement to violence)': '18',
      'x rating (pornographic content)': '18',
    },
  ],
]

/** The systems in Python's order. */
export const SYSTEM_ORDER: ReadonlyArray<string> = AGE_SYSTEMS.map(
  ([, system]) => system,
)

/** The rating in years, to compare with the child's age. L is 0. */
export const ratingAge = (rating: string): number =>
  rating === 'L' ? 0 : Number.parseInt(rating, 10)

const SPACES = new RegExp(`${PY_WHITESPACE_CLASS}+`, 'gu')

/** "FSK 12" becomes "12"; "  PG-13 " becomes "pg-13". */
const normalize = (label: string, system: string): string => {
  let text = casefold(pyStrip(label)).replace(SPACES, ' ')
  const prefix = `${casefold(system)} `
  if (text.startsWith(prefix)) text = text.slice(prefix.length)
  if (system === 'BBFC') {
    if (text.startsWith('certificado '))
      text = text.slice('certificado '.length)
    if (text.endsWith(' certificate'))
      text = text.slice(0, -' certificate'.length)
  }
  return text
}

/** [system, rating] of a label, or `undefined` when the table does not take
 * it (Python's `converter`). */
export const convertRating = (
  property: string,
  label: string,
): readonly [string, AgeRating] | undefined => {
  const entry = AGE_SYSTEMS.find(([p]) => p === property)
  if (entry === undefined) return undefined
  const [, system, table] = entry
  const key = normalize(label, system)
  const rating = Object.hasOwn(table, key) ? table[key] : undefined
  return rating === undefined ? undefined : [system, rating]
}

/** The US system TMDB gives a show's rating in. */
const TV_PARENTAL: Readonly<Record<string, AgeRating>> = {
  'tv-y': 'L',
  'tv-g': 'L',
  'tv-y7': '10',
  'tv-y7-fv': '10',
  'tv-pg': '10',
  'tv-14': '14',
  'tv-ma': '18',
}

/** [system, rating] of a show's TMDB content rating, BR on ClassInd's row
 * and US on the TV Parental Guidelines'; `undefined` off the tables. */
export const convertTmdbRating = (
  country: 'BR' | 'US',
  label: string,
): readonly [string, AgeRating] | undefined => {
  if (country === 'BR') return convertRating(CLASSIND, label)
  const system = 'TV Parental Guidelines'
  const key = normalize(label, system)
  const rating = Object.hasOwn(TV_PARENTAL, key) ? TV_PARENTAL[key] : undefined
  return rating === undefined ? undefined : [system, rating]
}

/** ClassInd's badges. A "6" rounds up to 10, as every age conversion does,
 * so the badge never lets a younger child in. */
export type ClassIndRating = 'L' | '10' | '12' | '14' | '16' | '18'

/** The badges, mildest first. */
export const CLASSIND_BADGES = [
  'L',
  '10',
  '12',
  '14',
  '16',
  '18',
] as const satisfies ReadonlyArray<ClassIndRating>

/** A ClassInd label ("ClassInd 14", "L", "AL") as a badge, or `null` when
 * the table does not take it. */
export const classIndBadge = (label: string): ClassIndRating | null => {
  const converted = convertRating(CLASSIND, label)
  if (converted === undefined) return null
  return converted[1] === '6' ? '10' : converted[1]
}

/** A row of `classificacoes`, by the Fato it is. */
export interface RatingFact {
  readonly factId: string
  readonly film: string
  readonly property: string
  readonly label: string
  readonly source: string
  readonly day: string
}

/** The row of `faixas_etarias` of `rating`, converted to the scale L, 6,
 * 10, 12, 14, 16, 18 with the `fato_id` of its `classificacoes` row; a
 * label the table does not take leaves no row. */
export const insertAgeRating = (db: Connection, rating: RatingFact) => {
  const converted = convertRating(rating.property, rating.label)
  if (converted === undefined) return Effect.void
  const [system, age] = converted
  return Effect.asVoid(
    db.run(
      `INSERT INTO faixas_etarias (fato_id, filme_id, faixa, idade, sistema, propriedade, rotulo,
                                   convertida, fonte, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      rating.factId,
      rating.film,
      age,
      ratingAge(age),
      system,
      rating.property,
      rating.label,
      CLASSIND_PROPERTIES.has(rating.property) ? 0 : 1,
      rating.source,
      rating.day,
    ),
  )
}

/** The film's age by the stored `child` chain against `?`: the ClassInd
 * rows' when it has any, else every row's highest; none is NULL, so out. */
const ageRatingSql = (
  bound: '<=' | '>',
) => `f.id NOT IN (SELECT filme_id FROM adultos)
  AND coalesce(
    (SELECT max(x.idade) FROM faixas_etarias x
     WHERE x.filme_id = f.id AND x.propriedade IN (${[...CLASSIND_PROPERTIES].map(() => '?').join(', ')})),
    (SELECT max(x.idade) FROM faixas_etarias x WHERE x.filme_id = f.id)
  ) ${bound} ?`

/** At most the badge, and above it (#3175); both take
 * `CLASSIND_PROPERTIES`, then the badge's age. */
export const AGE_RATING_SQL = ageRatingSql('<=')
export const ABOVE_AGE_RATING_SQL = ageRatingSql('>')

/** Limit the IMDb exclusions to the titles in this request or rebuild. */
export const ADULT_TITLES_SQL =
  'SELECT filme_id FROM adultos WHERE filme_id IN (SELECT value FROM json_each(?))'

// `catalogo/imdb.py`: the films with 100+ votes in the IMDb's published TSVs, with the genres of title.basics; an
// adult title is a Fato of `adultos` instead of a film. The TV series and miniseries go in too, as Séries de TV
// (`kind = 'show'`, #507), with every episode title.episode gives them, whatever its votes. The episodes wait in
// TEMP tables, not in the heap: title.basics has some 9 million of them, and an array of their titles, each a slice
// of its chunk of text, kept the whole decompressed file alive, about 3 GB (#1067). A Título acrescentado (#2460,
// ADR 0018) goes in under the floor, with whatever votes the dump gives it, none when title.ratings lacks it.
//
// Anime also comes in the types an OVA, an ONA or a special has (#4185). title.basics says that one is an animation and
// not where it is from, so it waits in a TEMP table until `loadGraph` has read Wikidata's content and can ask the rule
// of Anime (`title-kind.ts`). Whatever was imported goes in, of any of these types.

const MIN_VOTES = 100

/** Only Títulos acrescentados can be below the IMDb dump's vote floor. */
export const belowVoteFloor = (votes: number) => votes < MIN_VOTES

/** A kept title title.ratings lacks: no rating, no votes. */
const UNRATED: readonly [number, number] = [0, 0]
const NULL = '\\N'

/** The IMDb title types each kind of Título takes. */
const KIND_OF_TYPE: ReadonlyMap<string, 'film' | 'show'> = new Map([
  ['movie', 'film'],
  ['tvSeries', 'show'],
  ['tvMiniSeries', 'show'],
])
/** The types that are a film when it is an anime (#4185). */
const ANIME_TYPES: ReadonlySet<string> = new Set([
  'tvMovie',
  'tvSpecial',
  'tvShort',
  'video',
])

/** Whether title.basics lets the title be a Candidato's: a film, or an
 * animation of the types only an anime comes in. */
export const mayBeFilm = (type: string, genres: string) =>
  type === 'movie' ||
  (ANIME_TYPES.has(type) && genres.split(',').includes(ANIME_GENRE))
const EPISODE = 'tvEpisode'

/** Python's `int(text)`. */
const int = (text: string): number => {
  const value = pyParseInt(text)
  if (value === null)
    throw pythonError(
      'ValueError',
      `invalid literal for int() with base 10: ${pyReprStr(text)}`,
    )
  return value
}

const optionalInt = (text: string): number | null =>
  text === NULL ? null : int(text)

/** title.ratings: the votes and rating of each title with 100+ votes, or
 * on the `kept` list, plus the scores of less rated episodes. */
const readRatings = (
  catalog: string,
  ratings: Dump,
  kept: ReadonlySet<string>,
) =>
  Effect.gen(function* () {
    // Episodes have no vote floor. Keep only the score below it.
    const belowFloor = new Map<string, number>()
    const ratingById = new Map<string, readonly [number, number]>()
    yield* forEachBatch(
      tsvColumns(dumpPath(catalog, IMDB_RATINGS, ratings), [
        'tconst',
        'averageRating',
        'numVotes',
      ]),
      (rows) =>
        Effect.sync(() => {
          for (const [id, rating, votes] of rows) {
            const count = int(votes!)
            if (count >= MIN_VOTES || kept.has(id!))
              ratingById.set(id!, [pyParseFloat(rating!), count])
            else belowFloor.set(id!, pyParseFloat(rating!))
          }
        }),
    )
    return { ratingById, belowFloor }
  })

/** What `filmes` takes from title.basics and title.ratings. */
const FILM_COLUMNS = `id, titulo, titulo_original, ano, duracao_min, votos, nota_imdb,
  data_imdb, data_votos_imdb, kind, ano_fim`

/** The TEMP tables the films that may be no anime wait in (`loadGraph`), and
 * the episodes until title.basics has said which
 * shows went in: their places from title.episode, by id (a later line of
 * the same episode replaces an earlier one), and their titles from
 * title.basics, in the file's order. */
const STAGING = `
  CREATE TEMP TABLE episode_places (
    id TEXT PRIMARY KEY, serie_id TEXT NOT NULL, temporada INTEGER, numero INTEGER
  );
  CREATE TEMP TABLE episode_titles (
    id TEXT NOT NULL, titulo TEXT NOT NULL, ano INTEGER, duracao_min INTEGER, nota_imdb REAL, titulo_original TEXT
  );
  CREATE TEMP TABLE open_films AS SELECT ${FILM_COLUMNS}, '' AS generos FROM filmes LIMIT 0;
`

/** title.episode: the place of each episode of a title with 100+ votes or
 * on the `kept` list (no other can be a show of the Catálogo). */
const stageEpisodePlaces = (
  db: Connection,
  catalog: string,
  episodes: Dump,
  ratingById: ReadonlyMap<string, unknown>,
  kept: ReadonlySet<string>,
) =>
  forEachBatch(
    tsvColumns(dumpPath(catalog, IMDB_EPISODES, episodes), [
      'tconst',
      'parentTconst',
      'seasonNumber',
      'episodeNumber',
    ]),
    (rows) =>
      db.runMany(
        `INSERT OR REPLACE INTO temp.episode_places (id, serie_id, temporada, numero)
         VALUES (?, ?, ?, ?)`,
        (function* () {
          for (const [episode, show, season, number] of rows)
            if (ratingById.has(show!) || kept.has(show!))
              yield [
                episode!,
                show!,
                optionalInt(season!),
                optionalInt(number!),
              ]
        })(),
      ),
  )

/** What reading title.basics gathers besides the films. */
interface BasicsScan {
  readonly belowFloor: ReadonlyMap<string, number>
  readonly ratingById: ReadonlyMap<string, readonly [number, number]>
  /** The Títulos acrescentados, which go in under the floor. */
  readonly kept: ReadonlySet<string>
  readonly basics: Dump
  readonly ratings: Dump
  readonly adults: string[][]
  /** The films of the batch at hand that go in only if they are anime, for
   * `open_films`. */
  readonly open: Array<ReadonlyArray<string | number | null>>
  readonly genres: Array<readonly [string, number, string]>
  /** The episodes of the batch at hand, for `episode_titles`. */
  readonly episodes: Array<
    readonly [
      string,
      string,
      number | null,
      number | null,
      number | null,
      string | null,
    ]
  >
}

function stageEpisode(scan: BasicsScan, row: readonly string[]) {
  const [film, , title, original, , year, , runtime] = row
  scan.episodes.push([
    film!,
    title!,
    optionalInt(year!),
    optionalInt(runtime!),
    scan.ratingById.get(film!)?.[0] ?? scan.belowFloor.get(film!) ?? null,
    original === NULL || original!.startsWith('Episode #') ? null : original!,
  ])
}

/** The `filmes` rows of a batch of title.basics; an adult title goes to
 * `adults` instead, each title's genres to `genres` and each episode to
 * `episodes`. */
function* filmRows(scan: BasicsScan, rows: readonly string[][]) {
  for (const line of rows) {
    const [film, type, title, original, adult, year, end, runtime, names] = line
    if (type === EPISODE) {
      stageEpisode(scan, line)
      continue
    }
    // An import may bring any title TMDB knows, even below the vote floor.
    if (adult === '1') {
      const values = [film!, 'IMDb', scan.basics.date]
      scan.adults.push([factId('adultos', ...values), ...values])
      continue
    }
    const kept = scan.kept.has(film!)
    const animeType = ANIME_TYPES.has(type!)
    const kind = animeType ? 'film' : KIND_OF_TYPE.get(type!)
    if (kind === undefined) continue
    if (animeType && !kept && !mayBeFilm(type!, names!)) continue
    const rated = scan.ratingById.get(film!) ?? (kept ? UNRATED : undefined)
    if (rated === undefined) continue
    if (adult !== '0')
      throw pythonError(
        'ValueError',
        `isAdult inesperado no IMDb para ${film}: ${pyReprStr(adult!)}`,
      )
    const row = [
      film!,
      title!,
      original === NULL ? null : original!,
      optionalInt(year!),
      optionalInt(runtime!),
      rated[1],
      rated === UNRATED ? null : rated[0],
      scan.basics.date,
      rated === UNRATED ? null : scan.ratings.date,
      kind,
      kind === 'show' ? optionalInt(end!) : null,
    ]
    if (animeType && !kept) {
      scan.open.push([...row, names!])
      continue
    }
    if (names !== NULL)
      names!
        .split(',')
        .forEach((genre, i) => scan.genres.push([film!, i + 1, genre]))
    yield row
  }
}

/** What the scan gathered besides the films: the genres
 * and the episodes of a show that went in, in title.basics' order. */
const insertScanned = (db: Connection, scan: BasicsScan) =>
  Effect.gen(function* () {
    yield* db.runMany(
      'INSERT INTO generos_imdb (filme_id, ordem, genero) VALUES (?, ?, ?)',
      scan.genres,
    )
    yield* db.exec(`
      INSERT INTO episodios (id, serie_id, temporada, numero, titulo, ano, duracao_min)
      SELECT t.id, p.serie_id, p.temporada, p.numero, t.titulo, t.ano, t.duracao_min
      FROM temp.episode_titles t
      JOIN temp.episode_places p ON p.id = t.id
      JOIN filmes f ON f.id = p.serie_id AND f.kind = 'show'
      ORDER BY t.rowid;
      INSERT INTO episodios_imdb (episodio_id, titulo_original, nota_imdb)
      SELECT t.id, t.titulo_original, t.nota_imdb FROM temp.episode_titles t
      JOIN episodios e ON e.id = t.id
      WHERE t.titulo_original IS NOT NULL OR t.nota_imdb IS NOT NULL;
      DROP TABLE temp.episode_titles;
      DROP TABLE temp.episode_places;
    `)
  })

/** Loads title.basics. The films that go in only if they are anime wait in
 * `temp.open_films`, for `loadGraph`. */
export const loadImdb = (
  db: Connection,
  catalog: string,
  dumps: Dumps,
  kept: ReadonlySet<string>,
): Effect.Effect<void, SqliteError> =>
  Effect.gen(function* () {
    const basics = dumps.get(IMDB_BASICS)!
    const ratings = dumps.get(IMDB_RATINGS)!
    const episodes = dumps.get(IMDB_EPISODES)
    const { ratingById, belowFloor } = yield* readRatings(
      catalog,
      ratings,
      kept,
    )
    yield* db.exec(STAGING)
    if (episodes !== undefined)
      yield* stageEpisodePlaces(db, catalog, episodes, ratingById, kept)
    const scan: BasicsScan = {
      belowFloor,
      ratingById,
      kept,
      basics,
      ratings,
      adults: [],
      open: [],
      genres: [],
      episodes: [],
    }
    yield* forEachBatch(
      tsvColumns(dumpPath(catalog, IMDB_BASICS, basics), [
        'tconst',
        'titleType',
        'primaryTitle',
        'originalTitle',
        'isAdult',
        'startYear',
        'endYear',
        'runtimeMinutes',
        'genres',
      ]),
      (rows) =>
        Effect.gen(function* () {
          yield* db.runMany(
            `INSERT INTO filmes (${FILM_COLUMNS})
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            filmRows(scan, rows),
          )
          yield* db.runMany(
            'INSERT INTO adultos (fato_id, filme_id, fonte, data) VALUES (?, ?, ?, ?)',
            scan.adults.splice(0),
          )
          yield* db.runMany(
            'INSERT INTO temp.episode_titles (id, titulo, ano, duracao_min, nota_imdb, titulo_original) VALUES (?, ?, ?, ?, ?, ?)',
            scan.episodes.splice(0),
          )
          yield* db.runMany(
            `INSERT INTO temp.open_films (${FILM_COLUMNS}, generos)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            scan.open.splice(0),
          )
        }),
    )
    yield* insertScanned(db, scan)
  })

// IMDb's title.akas (#467): the Brazilian titles of each film in the Catálogo, the best source of
// `filmes.titulo_br` after TMDB's, and the original title. The dump is optional in the manifest; without it the
// Brazilian title comes from the Wikidata labels. Every other title goes into `titulos_de_paises` (#3816), one row
// for each title of a film with the countries that use it and, when IMDb says one, its language (#3815). The real dump has millions of them, so they wait in a TEMP
// table, not in the heap.

/** The Fonte of a title.akas row of region BR. */
export const IMDB_BR_TITLE = 'IMDb BR'
/** The Fonte of IMDb's original title (`filmes.titulo_original`). */
export const IMDB_ORIGINAL_TITLE = 'IMDb original'

/** The `types` of a BR aka, best first: the title shown in Brazil before a
 * working, festival, video or alternative one. A type not listed comes
 * after these. */
const TYPE_ORDER: ReadonlyArray<string> = [
  '',
  'imdbDisplay',
  'working',
  'festival',
  'video',
  'alternative',
]

/** An aka's place by its `types` (several are joined by \x02): its worst. */
const typeRank = (types: string): number =>
  Math.max(
    ...(types === '\\N' ? [''] : types.split('\x02')).map((type) => {
      const at = TYPE_ORDER.indexOf(type)
      return at === -1 ? TYPE_ORDER.length : at
    }),
  )

/** A copy of `text` that holds nothing else. A field the TSV reader cut
 * from a chunk is a slice of the whole chunk (about 2 MB), so keeping it
 * keeps the chunk: kept as they came, the akas of every film held most
 * of the decompressed dump and the build ran out of heap (#1067). */
const own = (text: string): string => Buffer.from(text, 'utf8').toString('utf8')

const COUNTRY_TITLES = `CREATE TEMP TABLE country_titles (
  filme_id TEXT NOT NULL, titulo TEXT NOT NULL, pais TEXT NOT NULL,
  idioma TEXT, dito INTEGER NOT NULL)`

/** The waiting rows, one for each title of a film. */
const COUNTRY_TITLES_SQL = `
  INSERT INTO titulos_de_paises (filme_id, titulo, paises, idioma)
  SELECT filme_id, titulo,
         coalesce(group_concat(DISTINCT nullif(pais, '') ORDER BY nullif(pais, '')), ''),
         CASE WHEN max(dito) AND min(idioma) = max(idioma) THEN max(idioma) END
  FROM temp.country_titles
  GROUP BY filme_id, titulo ORDER BY filme_id, titulo`

/** One kept aka: its film, its rank, its ordering in the file, the title
 * and the Fonte. */
type Aka = readonly [string, number, number, string, string]

/** A batch's rows of the Catálogo's films: the Brazilian and original
 * titles, and the ones of other countries, as `country_titles` takes them. */
const akasOf = (
  rows: ReadonlyArray<ReadonlyArray<string | undefined>>,
  films: ReadonlyMap<string, string>,
) => {
  const mine: Aka[] = []
  const elsewhere: Array<
    readonly [string, string, string, string | null, 0 | 1]
  > = []
  for (const [id, ordering, title, region, language, types, original] of rows) {
    const film = films.get(id!)
    if (film === undefined) continue
    if (region === 'BR')
      mine.push([
        film,
        typeRank(types!),
        int(ordering!),
        own(title!),
        IMDB_BR_TITLE,
      ])
    else if (original === '1')
      mine.push([film, 0, int(ordering!), own(title!), IMDB_ORIGINAL_TITLE])
    else
      elsewhere.push([
        film,
        title!,
        region === NULL ? '' : region!,
        ...akaLanguage(
          language === NULL ? null : language!,
          region === NULL ? null : region!,
        ),
      ])
  }
  return { own: mine, elsewhere }
}

export const loadAkas = (
  db: Connection,
  catalog: string,
  dumps: Dumps,
): Effect.Effect<void, SqliteError> =>
  Effect.gen(function* () {
    const akas = dumps.get(IMDB_AKAS)
    if (akas === undefined) return
    // Each film's id as SQLite gave it: the kept rows take this string, not
    // the slice of the dump.
    const films = new Map(
      (yield* db.all('SELECT id FROM filmes')).map((row) => {
        const id = text(row, 'id')
        return [id, id] as const
      }),
    )
    const kept: Aka[] = []
    yield* db.run(COUNTRY_TITLES)
    yield* forEachBatch(
      tsvColumns(dumpPath(catalog, IMDB_AKAS, akas), [
        'titleId',
        'ordering',
        'title',
        'region',
        'language',
        'types',
        'isOriginalTitle',
      ]),
      (rows) =>
        Effect.suspend(() => {
          const { own, elsewhere } = akasOf(rows, films)
          for (const aka of own) kept.push(aka)
          return db.runMany(
            'INSERT INTO temp.country_titles (filme_id, titulo, pais, idioma, dito) VALUES (?, ?, ?, ?, ?)',
            elsewhere,
          )
        }),
    )
    // The rows of a Fonte in order of preference: the step of the titles
    // takes the first one.
    kept.sort((a, b) => compareTuple(a.slice(0, 3), b.slice(0, 3)))
    yield* db.runMany(
      'INSERT OR IGNORE INTO titulos (filme_id, titulo, fonte) VALUES (?, ?, ?)',
      kept.map(([film, , , title, source]) => [film, title, source]),
    )
    yield* db.run(COUNTRY_TITLES_SQL)
    yield* db.run('DROP TABLE temp.country_titles')
  })

// `catalogo/grafo.py`: ties the Wikidata triples to the tconst and loads the Catalog's Fatos (edges, original
// languages, age ratings), the ids the imports resolve with, the labels and the film series.

const SOURCE = 'Wikidata'

/** The dumps whose name starts with one of `prefixes`, by name. */
const dumpsNamed = (
  dumps: Dumps,
  ...prefixes: string[]
): Array<readonly [string, Dump]> =>
  [...dumps]
    .filter(([name]) => prefixes.some((prefix) => name.startsWith(prefix)))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))

/** Every row of every dump named with `prefix`, a batch at a time. */
const forEachRow = <E, R>(
  catalog: string,
  dumps: Dumps,
  prefix: string,
  use: (rows: Binding[], dump: Dump) => Effect.Effect<void, E, R>,
): Effect.Effect<void, E, R> =>
  Effect.forEach(
    dumpsNamed(dumps, prefix),
    ([name, dump]) =>
      forEachBatch(sparqlRows(dumpPath(catalog, name, dump)), (rows) =>
        use(rows, dump),
      ),
    { discard: true },
  )

const value = (row: Binding, key: string): string => {
  const term = row[key]
  if (term === undefined) throw pythonError('KeyError', pyReprStr(key))
  return term.value
}

const loadIds = (db: Connection, catalog: string, dumps: Dumps) =>
  Effect.gen(function* () {
    yield* forEachRow(catalog, dumps, 'wikidata-ids', (rows, dump) =>
      db.runMany(
        `INSERT INTO metadados_wikidata (item, propriedade, valor, fonte, data)
         VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
        rows.map((row) => [
          lastSegment(row['item']),
          lastSegment(row['p']),
          value(row, 'valor'),
          SOURCE,
          dump.date,
        ]),
      ),
    )
    yield* db.run(`
      INSERT INTO slugs_letterboxd (slug, item, imdb, tmdb, tmdb_serie, ano)
      SELECT s.valor, s.item, MIN(CASE WHEN m.propriedade = 'P345' THEN m.valor END),
             MIN(CASE WHEN m.propriedade = 'P4947' THEN m.valor END),
             MIN(CASE WHEN m.propriedade = 'P4983' THEN m.valor END),
             MIN(CASE WHEN m.propriedade = 'P577' AND m.valor GLOB '[0-9][0-9][0-9][0-9]-*'
                      THEN CAST(substr(m.valor, 1, 4) AS INTEGER) END)
      FROM metadados_wikidata s JOIN metadados_wikidata m USING (item)
      WHERE s.propriedade = 'P6127'
      GROUP BY s.item, s.valor
    `)
  })

const loadLabels = (db: Connection, catalog: string, dumps: Dumps) =>
  forEachRow(catalog, dumps, 'wikidata-rotulos', (rows) =>
    db.runMany(
      `INSERT INTO rotulos_wikidata (item, pt, pt_br, en, mul, codigo)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (item) DO UPDATE SET pt = COALESCE(excluded.pt, pt),
           pt_br = COALESCE(excluded.pt_br, pt_br),
           en = COALESCE(excluded.en, en), mul = COALESCE(excluded.mul, mul),
           codigo = COALESCE(excluded.codigo, codigo)`,
      rows.map((row) => [
        lastSegment(row['valor']),
        ...(['pt', 'ptbr', 'en', 'mul', 'codigo'] as const).map(
          (field) => row[field]?.value ?? null,
        ),
      ]),
    ),
  )

const SERIES_DUMP = 'wikidata-series'

/** The root a series class falls under, the dump's `?raiz`. A dump from
 * before #165 has none, and only a class that is a root itself could be
 * told; a class below Q24856 through P279 (a film trilogy) would load with
 * no root and the Série na ordem would skip its films (#793). */
const seriesRoot = (row: Binding, name: string) => {
  const root = qid(row['raiz'])
  return root === undefined
    ? Effect.fail(
        engineError(
          'invalid_catalog',
          `o dump ${name} não tem a coluna ?raiz (anterior ao #165): ` +
            'fixe-o de novo com pnpm catalog:update.',
        ),
      )
    : Effect.succeed(root)
}

const loadSeries = (db: Connection, catalog: string, dumps: Dumps) =>
  Effect.forEach(
    dumpsNamed(dumps, SERIES_DUMP),
    ([name, dump]) =>
      forEachBatch(sparqlRows(dumpPath(catalog, name, dump)), (rows) =>
        Effect.gen(function* () {
          const values = yield* Effect.forEach(rows, (row) =>
            Effect.map(seriesRoot(row, name), (root) => [
              qid(row['item']) ?? null,
              qid(row['valor']) ?? null,
              root,
            ]),
          )
          yield* db.runMany(
            'INSERT INTO series_de_filmes (item, classe, raiz) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
            values,
          )
        }),
      ),
    { discard: true },
  )

/** A film's release date from its P577 values (#165): the earliest year
 * and, in it, the earliest day. Wikidata writes a date known only to the
 * year as the 1st of January, so a year with nothing but that keeps only
 * the year. `undefined` with no dated value. */
const releaseDate = (values: ReadonlyArray<string>): string | undefined => {
  const dates = values
    .filter((v) => /^\d{4}-\d{2}-\d{2}/.test(v))
    .map((v) => v.slice(0, 10))
    .sort()
  const year = dates[0]?.slice(0, 4)
  if (year === undefined) return undefined
  const day = dates.find((d) => d.startsWith(year) && !d.endsWith('-01-01'))
  return day ?? year
}

/** Each film's release date, of the item its IMDb id (P345) names. */
const loadReleaseDates = (db: Connection) =>
  Effect.gen(function* () {
    const byFilm = new Map<string, string[]>()
    for (const row of yield* db.all(`
      SELECT f.id, d.valor FROM metadados_wikidata i
      JOIN filmes f ON f.id = i.valor
      JOIN metadados_wikidata d ON d.item = i.item AND d.propriedade = 'P577'
      WHERE i.propriedade = 'P345'
    `)) {
      const id = text(row, 'id')
      byFilm.set(id, [...(byFilm.get(id) ?? []), text(row, 'valor')])
    }
    yield* db.runMany(
      'INSERT INTO estreias (filme_id, data) VALUES (?, ?)',
      [...byFilm].flatMap(([id, values]) => {
        const date = releaseDate(values)
        return date === undefined ? [] : [[id, date]]
      }),
    )
  })

/** An entity's label, its pt/en/mul labels and its language code. */
interface Entity {
  readonly label: string
  readonly labels: ReadonlyArray<string | null>
  readonly code: string | null
}

const insertFact = (
  db: Connection,
  table: string,
  columns: string,
  values: PyValue[],
) =>
  db.run(
    `INSERT INTO ${table} (fato_id, ${columns}) VALUES (${values.map(() => '?').join(', ')}, ?) ON CONFLICT DO NOTHING`,
    factId(table, ...values),
    ...(values as Array<string | null>),
  )

/** An item's entity, from its labels the first time, then remembered. */
const entityOf = (
  db: Connection,
  target: string,
  entities: Map<string, Entity>,
): Effect.Effect<Entity, SqliteError> =>
  Effect.gen(function* () {
    const known = entities.get(target)
    if (known !== undefined) return known
    const found = yield* db.get(
      'SELECT pt, pt_br, en, mul, codigo FROM rotulos_wikidata WHERE item = ?',
      target,
    )
    const [pt, ptBr, en, mul, languageCode] = (
      ['pt', 'pt_br', 'en', 'mul', 'codigo'] as const
    ).map((column) => (found?.[column] as string | null | undefined) ?? null)
    const entity = {
      // The pt-br label before the English one (#1034).
      label: pt || ptBr || en || mul || target,
      labels: [pt ?? null, en ?? null, mul ?? null],
      code: languageCode ?? null,
    }
    yield* db.run(
      'INSERT INTO entidades (id, rotulo) VALUES (?, ?)',
      target,
      entity.label,
    )
    entities.set(target, entity)
    return entity
  })

/** `_carregar_conteudo`: one triple, for each film of its item. */
const loadContent = (
  db: Connection,
  row: Binding,
  films: readonly string[],
  entities: Map<string, Entity>,
  date: string,
): Effect.Effect<void, SqliteError> =>
  Effect.gen(function* () {
    const property = lastSegment(row['p'])
    const raw = value(row, 'valor')
    const target = qid(row['valor'])
    let label = raw
    let labels: ReadonlyArray<string | null> = []
    let code: string | null = null
    if (target !== undefined)
      ({ label, labels, code } = yield* entityOf(db, target, entities))
    const predicate = EDGES.get(property)
    const list = LIST_EDGES.get(property)
    if (list !== undefined) yield* entityOf(db, list[1], entities)
    for (const film of films) {
      // Both Criterion properties give the same edge, once (#411).
      if (list !== undefined)
        yield* insertFact(
          db,
          'arestas',
          'filme_id, predicado, entidade_id, fonte, data',
          [film, list[0], list[1], SOURCE, date],
        )
      if (target !== undefined && predicate !== undefined)
        yield* insertFact(
          db,
          'arestas',
          'filme_id, predicado, entidade_id, fonte, data',
          [film, predicate, target, SOURCE, date],
        )
      if (target !== undefined && property === 'P364')
        yield* insertFact(
          db,
          'idiomas_originais',
          'filme_id, idioma_id, codigo, rotulo, fonte, data',
          [film, target, code, label, SOURCE, date],
        )
      if (RATING_PROPERTIES.has(property)) {
        // The code the table knows may be only in the English or mul label.
        const rating =
          labels.find(
            (candidate) =>
              candidate && convertRating(property, candidate) !== undefined,
          ) ?? label
        yield* insertFact(
          db,
          'classificacoes',
          'filme_id, propriedade, rotulo, fonte, data, valor_wikidata',
          [film, property, rating, SOURCE, date, target ?? null],
        )
      }
    }
  })

/** The festival competitions (#411): an edge `competicao` → the festival
 * for each film of an edition's main competition, Fonte Wikipedia. */
const loadCompetitions = (
  db: Connection,
  catalog: string,
  dumps: Dumps,
  filmsByItem: ReadonlyMap<string, ReadonlyArray<string>>,
  entities: Map<string, Entity>,
): Effect.Effect<void, SqliteError> =>
  Effect.gen(function* () {
    const dump = dumps.get(COMPETITIONS)
    if (dump === undefined) return
    const editions = readCompetitions(dumpPath(catalog, COMPETITIONS, dump))
    for (const edition of editions)
      for (const item of edition.items)
        for (const film of filmsByItem.get(item) ?? []) {
          yield* entityOf(db, edition.festival, entities)
          yield* insertFact(
            db,
            'arestas',
            'filme_id, predicado, entidade_id, fonte, data',
            [film, 'competicao', edition.festival, WIKIPEDIA, dump.date],
          )
        }
  })

/** A triple of titles whose place in the Catálogo is still open. */
interface HeldTriple {
  readonly row: Binding
  readonly films: readonly string[]
  readonly date: string
}

/** The tables the rule of Anime reads and `loadContent` writes. */
const RULE_TABLES = [
  'filmes',
  'generos_imdb',
  'entidades',
  'arestas',
  'idiomas_originais',
  'classificacoes',
  'main_countries',
]

/** Writes the open films among `ids` into `filmes`, with their genres. */
const writeOpenFilms = (db: Connection, ids: Iterable<string>) => {
  const among = 'o.id IN (SELECT value FROM json_each(?))'
  const json = JSON.stringify([...ids])
  return Effect.gen(function* () {
    yield* db.run(
      `INSERT INTO filmes (${FILM_COLUMNS})
       SELECT ${FILM_COLUMNS} FROM temp.open_films o WHERE ${among} ORDER BY o.rowid`,
      json,
    )
    yield* db.run(
      `INSERT INTO generos_imdb (filme_id, ordem, genero)
       SELECT o.id, g.key + 1, g.value FROM temp.open_films o,
         json_each('["' || replace(o.generos, ',', '","') || '"]') g
       WHERE ${among}`,
      json,
    )
  })
}

/** Puts into the Catálogo the films of `temp.open_films` that are anime, with
 * the triples `held` back for them, and gives their ids. The rule reads what
 * those triples write, so it is asked over TEMP tables that stand in for the
 * real ones: what is no anime then leaves nothing behind, nor its people. */
const settleAnime = (
  db: Connection,
  open: ReadonlySet<string>,
  held: ReadonlyArray<HeldTriple>,
  entities: Map<string, Entity>,
) =>
  Effect.gen(function* () {
    const load = (
      films: ReadonlySet<string>,
      known: Map<string, Entity>,
    ): Effect.Effect<void, SqliteError> =>
      Effect.forEach(
        held,
        (triple) => {
          const mine = triple.films.filter((film) => films.has(film))
          return mine.length === 0
            ? Effect.void
            : loadContent(db, triple.row, mine, known, triple.date)
        },
        { discard: true },
      )
    for (const table of RULE_TABLES)
      yield* db.exec(
        `CREATE TEMP TABLE ${table} AS SELECT * FROM main.${table} LIMIT 0`,
      )
    yield* writeOpenFilms(db, open)
    yield* load(open, new Map(entities))
    yield* loadMainCountries(db)
    const anime = new Set(
      (yield* db.all(`SELECT f.id FROM filmes f WHERE ${ANIME_SQL}`)).map(
        (row) => text(row, 'id'),
      ),
    )
    for (const table of RULE_TABLES) yield* db.exec(`DROP TABLE temp.${table}`)
    yield* writeOpenFilms(db, anime)
    yield* load(anime, entities)
    return anime
  })

/** Loads Wikidata's graph of the titles of `filmes`, after `loadImdb`, and the
 * films it left open that are anime. */
export const loadGraph = (
  db: Connection,
  catalog: string,
  dumps: Dumps,
): Effect.Effect<void, SqliteError | EngineError, Environment> =>
  Effect.gen(function* () {
    yield* loadIds(db, catalog, dumps)
    yield* loadLabels(db, catalog, dumps)
    yield* loadSeries(db, catalog, dumps)
    const open = new Set(
      (yield* db.all('SELECT id FROM temp.open_films')).map((row) =>
        text(row, 'id'),
      ),
    )
    const filmsByItem = new Map<string, string[]>()
    for (const row of yield* db.all(`
      SELECT m.item, f.id FROM metadados_wikidata m
      JOIN (SELECT id FROM filmes UNION ALL SELECT id FROM temp.open_films) f ON f.id = m.valor
      WHERE m.propriedade = 'P345'
      ORDER BY m.item, f.id
    `)) {
      const item = text(row, 'item')
      const films = filmsByItem.get(item) ?? []
      films.push(text(row, 'id'))
      filmsByItem.set(item, films)
    }
    const entities = new Map<string, Entity>()
    const held: HeldTriple[] = []
    const isOpen = (film: string) => open.has(film)
    for (const [name, dump] of dumpsNamed(
      dumps,
      'wikidata-conteudo',
      'wikidata-elenco',
      'wikidata-colecao',
      'wikidata-criador',
      'wikidata-equipe',
    ))
      yield* forEachBatch(sparqlRows(dumpPath(catalog, name, dump)), (rows) =>
        Effect.forEach(
          rows,
          (row) => {
            const films = filmsByItem.get(lastSegment(row['item']))
            if (films === undefined) return Effect.void
            if (!films.some(isOpen))
              return loadContent(db, row, films, entities, dump.date)
            held.push({ row, films: films.filter(isOpen), date: dump.date })
            const settled = films.filter((film) => !isOpen(film))
            return settled.length === 0
              ? Effect.void
              : loadContent(db, row, settled, entities, dump.date)
          },
          { discard: true },
        ),
      )
    if (open.size > 0) {
      const anime = yield* settleAnime(db, open, held, entities)
      for (const [item, films] of filmsByItem)
        filmsByItem.set(
          item,
          films.filter((film) => !isOpen(film) || anime.has(film)),
        )
    }
    yield* db.exec('DROP TABLE temp.open_films')
    yield* loadReleaseDates(db)
    yield* loadCompetitions(db, catalog, dumps, filmsByItem, entities)
  })

// `catalogo/elenco.py`: the cast credits. The first 3 actors of each film in the IMDb's title.principals, and each
// Wikidata actor's nconst (P345), so the content path knows who is a supporting actor. Both dumps are optional in
// the manifest; without them the tables stay empty and the cast's ruler does not change.

const ACTING = new Set(['actor', 'actress'])
const FIRST = 3

export const loadCast = (
  db: Connection,
  catalog: string,
  dumps: Dumps,
): Effect.Effect<void, SqliteError> =>
  Effect.gen(function* () {
    const principals = dumps.get(IMDB_PRINCIPALS)
    if (principals !== undefined) {
      const films = new Set(
        (yield* db.all('SELECT id FROM filmes ORDER BY id')).map((row) =>
          text(row, 'id'),
        ),
      )
      // By film, in the order films first appear in the file.
      const credits = new Map<string, Array<readonly [number, string]>>()
      yield* forEachBatch(
        tsvColumns(dumpPath(catalog, IMDB_PRINCIPALS, principals), [
          'tconst',
          'ordering',
          'nconst',
          'category',
        ]),
        (rows) =>
          Effect.sync(() => {
            for (const [film, ordering, person, category] of rows)
              if (films.has(film!) && ACTING.has(category!)) {
                const mine = credits.get(film!) ?? []
                mine.push([int(ordering!), person!])
                credits.set(film!, mine)
              }
          }),
      )
      yield* db.runMany(
        'INSERT INTO elenco_principal_imdb (filme_id, ordem, ator_imdb) VALUES (?, ?, ?)',
        (function* () {
          for (const [film, mine] of credits) {
            const sorted = mine.toSorted((a, b) => compareTuple(a, b))
            for (const [i, [, actor]] of sorted.slice(0, FIRST).entries())
              yield [film, i + 1, actor]
          }
        })(),
      )
    }
    yield* forEachRow(catalog, dumps, 'wikidata-atores', (rows) =>
      db.runMany(
        'INSERT INTO atores_imdb (item, imdb) VALUES (?, ?) ON CONFLICT DO NOTHING',
        rows.map((row) => [
          qid(row['item']) ?? null,
          row['valor']?.value ?? null,
        ]),
      ),
    )
  })

/** TMDB's number of the people and studios of the graph (#3819), which must
 * be loaded: an item out of it is no page. The dump is optional. */
export const loadTmdbNumbers = (
  db: Connection,
  catalog: string,
  dumps: Dumps,
): Effect.Effect<void, SqliteError> =>
  forEachRow(catalog, dumps, 'wikidata-tmdb', (rows) =>
    db.runMany(
      `INSERT OR IGNORE INTO itens_tmdb (tipo, tmdb_id, item)
       SELECT ?, ?, id FROM entidades WHERE id = ?`,
      rows.flatMap((row) => {
        const kind = TMDB_NUMBERS.get(lastSegment(row['p']))
        const number = row['valor']?.value ?? ''
        const item = qid(row['item'])
        return kind !== undefined &&
          item !== undefined &&
          /^[1-9]\d{0,8}$/.test(number)
          ? [[kind, Number(number), item]]
          : []
      }),
    ),
  )

// `catalogo/subgeneros.py`: the Wikidata genre hierarchy (P279), so a Veto on a genre reaches its subgenres. The
// dump is optional in the manifest; without it the table stays empty and the Veto acts only on the vetoed genre and
// the IMDb genre that matches it.

export const loadSubgenres = (
  db: Connection,
  catalog: string,
  dumps: Dumps,
): Effect.Effect<void, SqliteError> =>
  forEachRow(catalog, dumps, 'wikidata-subgeneros', (rows) =>
    db.runMany(
      'INSERT INTO subclasses_wikidata (item, classe) VALUES (?, ?) ON CONFLICT DO NOTHING',
      rows.flatMap((row) => {
        const item = qid(row['item'])
        const genre = qid(row['valor'])
        return item !== undefined && genre !== undefined ? [[item, genre]] : []
      }),
    ),
  )
