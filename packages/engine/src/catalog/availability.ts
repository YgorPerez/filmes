import { Effect, Schema } from 'effect'
import {
  compareTuple,
  factId,
  pyInt,
  type PyValue,
  pyParseFloat,
  pyParseInt,
  pythonError,
  pyReprStr,
  pyStrip,
  isIsoDate,
} from '../compat/text.ts'
import { HIGH_RATING } from '../evidence/ruler.ts'
import { type Connection, type SqliteError, Sqlite } from '../sqlite/Sqlite.ts'
import {
  CsvDictRows,
  CsvRecords,
  forEachBatch,
  lineBatches,
  utf8Text,
  dumpPath,
  GENOME,
  ML_LATEST,
  MOVIELENS,
  type Dump,
  type Dumps,
  zipMember,
  MODEL_TAGS,
} from './dumps.ts'
import {
  computeNeighbors,
  predictedFor,
  type Predicted,
  freshPredictions,
} from './predicted.ts'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { readMoods } from '../recommendation/preferences.ts'
import { readTagGroups } from '../recommendation/vetoes.ts'
import {
  Environment,
  engineError,
  type EngineError,
} from '../runtime/EngineError.ts'
import { Run, cachedRead } from '../runtime/Run.ts'
import {
  DDD_ATTRIBUTION,
  DDD_NAME,
  DDD_SOURCE_ID,
  DoesTheDogDie,
  findTopic,
  topicState,
  type Topic,
  type Topics,
  type TopicState,
  field,
  jsonText,
  list,
  ON_DEMAND_CONCURRENCY,
  JUSTWATCH_ATTRIBUTION,
  type WatchProviders,
} from '../sources/Source.ts'
import { resolvePerson } from '../people/people.ts'
import { catalogFilm, type Candidate } from '../recommendation/candidates.ts'
import { timedPart, type EngineServices } from '../runtime/Engine.ts'
import { passesServices, withAliases } from './list-filters.ts'
import { searchKey } from './title.ts'
import { allowedTitles } from '../households/child-limit.ts'
import { CLASSIND_BADGES, type ClassIndRating } from './credits.ts'
import { type FilmToAdd, joinCatalog } from './additions.ts'
import {
  posterUrl,
  Tmdb,
  type ReleaseList,
  TMDB_ATTRIBUTION,
} from '../sources/Tmdb.ts'
import { addDays } from '../compat/days.ts'

// `catalogo/review.py`: the GroupLens dumps behind the Review Signals. From ml-32m, the item-item neighbourhood of
// the 4+ ratings, the tags counted by distinct user and every rating counted by value (the population's scale the
// ruler falls back on, #172); from the Tag Genome 2021, each tag's relevance; from ml-latest, its newer genome run,
// only for the films the Tag Genome 2021 lacks (#410). The evaluation shares the tag counting and the Fatos with
// the Catalog.

/** `contar_tags`: distinct users by (film, tag), as `(film, tag, users)`,
 * by film then tag. `rows` gives (userId, movieId, tag) of tags.csv; `map`
 * takes the movieId (text) to the tconst. The tag counts lower-cased and
 * stripped; the users in `excluded` do not count (the evaluation leaves its
 * sampled users out). A userId `int()` refuses throws Python's
 * ValueError. */
export const countTags = (
  rows: Iterable<readonly [string, string, string]>,
  map: ReadonlyMap<string, string>,
  excluded: ReadonlySet<number> = new Set(),
): Array<readonly [string, string, number]> => {
  const users = new Map<
    string,
    { film: string; tag: string; ids: Set<number> }
  >()
  for (const [userId, movieId, rawTag] of rows) {
    const film = map.get(movieId)
    const tag = pyStrip(rawTag).toLowerCase()
    const user = pyParseInt(userId)
    if (user === null)
      throw pythonError(
        'ValueError',
        `invalid literal for int() with base 10: ${pyReprStr(userId)}`,
      )
    if (film && tag && !excluded.has(user)) {
      const key = `${film}\0${tag}`
      const entry = users.get(key) ?? { film, tag, ids: new Set<number>() }
      entry.ids.add(user)
      users.set(key, entry)
    }
  }
  return [...users.values()]
    .sort((a, b) => compareTuple([a.film, a.tag], [b.film, b.tag]))
    .map(({ film, tag, ids }) => [film, tag, ids.size] as const)
}

/** `fatos`: each row with Fonte and date after it and its `fato_id` in
 * front, one at a time. Numbers are Python ints. */
function* reviewFactRows(
  table: string,
  rows: Iterable<ReadonlyArray<string | number>>,
  [source, date]: readonly [string, string],
): Generator<Array<string | number>> {
  for (const row of rows) {
    const values = [...row, source, date]
    const typed: PyValue[] = values.map((v) =>
      typeof v === 'number' ? pyInt(v) : v,
    )
    yield [factId(table, ...typed), ...values]
  }
}

/** `fatos`, collected. */
export const reviewFacts = (
  table: string,
  rows: Iterable<ReadonlyArray<string | number>>,
  sourceAndDate: readonly [string, string],
): Array<Array<string | number>> => [
  ...reviewFactRows(table, rows, sourceAndDate),
]

/** `FONTES`: each GroupLens dump's Fonte, date and URL. The dumps never
 * change, so `atualizar` pins them with this date. */
export const GROUPLENS_SOURCES: ReadonlyMap<
  string,
  { readonly source: string; readonly date: string; readonly url: string }
> = new Map([
  [
    MOVIELENS,
    {
      source: 'MovieLens ml-32m',
      date: '2023-10-13',
      url: 'https://files.grouplens.org/datasets/movielens/ml-32m.zip',
    },
  ],
  [
    GENOME,
    {
      source: 'Tag Genome 2021',
      date: '2021-12-30',
      url: 'https://files.grouplens.org/datasets/tag-genome-2021/genome_2021.zip',
    },
  ],
  [
    ML_LATEST,
    {
      source: 'MovieLens ml-latest',
      date: '2023-07-20',
      url: 'https://files.grouplens.org/datasets/movielens/ml-latest.zip',
    },
  ],
])

const MOVIELENS_MEMBERS = {
  links: 'ml-32m/links.csv',
  ratings: 'ml-32m/ratings.csv',
  tags: 'ml-32m/tags.csv',
} as const
const GENOME_MEMBERS = {
  metadata: 'movie_dataset_public_final/raw/metadata.json',
  scores: 'movie_dataset_public_final/scores/glmer.csv',
} as const
const ML_LATEST_MEMBERS = {
  links: 'ml-latest/links.csv',
  tags: 'ml-latest/genome-tags.csv',
  scores: 'ml-latest/genome-scores.csv',
} as const

/** The members each GroupLens dump's loading reads. */
const MEMBERS = new Map<string, readonly string[]>([
  [MOVIELENS, Object.values(MOVIELENS_MEMBERS)],
  [GENOME, Object.values(GENOME_MEMBERS)],
  [ML_LATEST, Object.values(ML_LATEST_MEMBERS)],
])

/** `validar_zip`: reads every member the loading reads to its end, so a
 * download cut short or corrupt fails here, before it is pinned. */
export const validateZip = async (path: string, name: string) => {
  for (const member of MEMBERS.get(name)!)
    for await (const chunk of zipMember(path, member)) void chunk
}

type Lookup = (column: string) => string | null

/** `csv.DictReader` over a ZIP member (`utf-8`, `newline=""`), a batch of
 * rows per chunk. */
async function* csvRows(zip: string, member: string): AsyncGenerator<Lookup[]> {
  const records = new CsvRecords()
  const dict = new CsvDictRows()
  for await (const lines of lineBatches(utf8Text(zipMember(zip, member)))) {
    const rows = dict.push(records.push(lines))
    if (rows.length > 0) yield rows
  }
  const rows = dict.push(records.push([], true))
  if (rows.length > 0) yield rows
}

/** A column a row lacks is Python's `None`, which the next step refuses. */
const present = (value: string | null, column: string): string => {
  if (value === null)
    throw pythonError(
      'TypeError',
      `column ${pyReprStr(column)} is None in a short row`,
    )
  return value
}

/** `_imdb`: "tt" and the digits, or `undefined`. */
const imdbId = (value: unknown): string | undefined => {
  if (value === null || value === undefined || value === '') return undefined
  if (typeof value !== 'string')
    throw pythonError(
      'AttributeError',
      `'${typeof value === 'number' ? 'int' : typeof value}' object has no attribute 'isdecimal'`,
    )
  return /^\p{Nd}+$/u.test(value) ? `tt${value}` : undefined
}

const sourceOf = (dump: Dump): readonly [string, string] => {
  if (dump.source === undefined) throw pythonError('KeyError', "'source'")
  return [dump.source, dump.date]
}

/** MovieLens rates from 0.5 to 5 in half steps. */
const RATING_STEPS = 10

/** `(film, ratings, entropy)` of each film with a rating: the entropy, in
 * bits, of its ratings' histogram by half step (`entropia_movielens`). */
function* spreadRows(
  films: readonly string[],
  spread: Int32Array,
): Generator<readonly [string, number, number]> {
  for (const [index, film] of films.entries()) {
    const counts = spread.subarray(
      index * RATING_STEPS,
      (index + 1) * RATING_STEPS,
    )
    const total = counts.reduce((sum, count) => sum + count, 0)
    if (total === 0) continue
    let entropy = 0
    for (const count of counts)
      if (count > 0) entropy += (count / total) * Math.log2(total / count)
    yield [film, total, entropy]
  }
}

/** The histogram's bins of 4, 4.5 and 5 (`HIGH_RATING` and up). */
const HIGH_STEP = Math.round(HIGH_RATING * 2) - 1

/** `(film, ratings, high)` of each film with a rating: how many ratings it
 * has and how many are 4 or more, its base rate (`altas_movielens`, #519). */
function* highShareRows(
  films: readonly string[],
  spread: Int32Array,
): Generator<readonly [string, number, number]> {
  for (const [index, film] of films.entries()) {
    const counts = spread.subarray(
      index * RATING_STEPS,
      (index + 1) * RATING_STEPS,
    )
    const total = counts.reduce((sum, count) => sum + count, 0)
    if (total === 0) continue
    const high = counts
      .subarray(HIGH_STEP)
      .reduce((sum, count) => sum + count, 0)
    yield [film, total, high]
  }
}

/** Ratings in typed arrays that grow: ml-32m's sample holds millions. */
class TasteRatings {
  private users = new Int32Array(1 << 16)
  private items = new Int32Array(1 << 16)
  // Halves from 0.5 to 5 are exact in 32 bits.
  private ratings = new Float32Array(1 << 16)
  private size = 0

  push(user: number, item: number, rating: number): void {
    if (this.size === this.users.length) {
      const grow = <T extends Int32Array | Float32Array>(old: T, next: T) => {
        next.set(old)
        return next
      }
      this.users = grow(this.users, new Int32Array(this.size * 2))
      this.items = grow(this.items, new Int32Array(this.size * 2))
      this.ratings = grow(this.ratings, new Float32Array(this.size * 2))
    }
    this.users[this.size] = user
    this.items[this.size] = item
    this.ratings[this.size] = rating
    this.size += 1
  }

  *rows(
    films: readonly string[],
  ): Generator<readonly [number, string, number]> {
    for (let i = 0; i < this.size; i++)
      yield [this.users[i]!, films[this.items[i]!]!, this.ratings[i]!]
  }
}

/** The taste neighbours' sample (#174): the users whose id is a multiple of
 * this, with at least `TASTE_SAMPLE_MIN_RATINGS` ratings of linked films. On
 * ml-32m, about one user in ten. */
const TASTE_SAMPLE_STRIDE = 10
const TASTE_SAMPLE_MIN_RATINGS = 50

/** The high ratings' items and users, in typed arrays that grow. */
class HighRatings {
  private itemsOf = new Int32Array(1 << 20)
  private usersOf = new Int32Array(1 << 20)
  private votes = 0

  push(item: number, user: number): void {
    if (this.votes === this.itemsOf.length) {
      const grownItems = new Int32Array(this.votes * 2)
      grownItems.set(this.itemsOf)
      this.itemsOf = grownItems
      const grownUsers = new Int32Array(this.votes * 2)
      grownUsers.set(this.usersOf)
      this.usersOf = grownUsers
    }
    this.itemsOf[this.votes] = item
    this.usersOf[this.votes] = user
    this.votes += 1
  }

  get items(): Int32Array {
    return this.itemsOf.subarray(0, this.votes)
  }

  get users(): Int32Array {
    return this.usersOf.subarray(0, this.votes)
  }
}

/** What reading ml-32m's ratings gathers. */
interface RatingsScan {
  readonly byMovieId: ReadonlyMap<string, number>
  readonly spread: Int32Array
  /** Every rating, linked or not, by value: the population's scale (#172). */
  readonly population: Map<number, number>
  /** The taste neighbours' sample (#174), one rating per index. */
  readonly taste: TasteRatings
  readonly high: HighRatings
}

/** A MovieLens links.csv: movieId to tconst. */
const readLinks = (zip: string, member: string) =>
  Effect.gen(function* () {
    const map = new Map<string, string>()
    yield* forEachBatch(csvRows(zip, member), (rows) =>
      Effect.sync(() => {
        for (const row of rows) {
          const imdb = imdbId(row('imdbId'))
          if (imdb !== undefined)
            map.set(present(row('movieId'), 'movieId'), imdb)
        }
      }),
    )
    return map
  })

const scanRating = (scan: RatingsScan, row: Lookup): void => {
  const rating = pyParseFloat(present(row('rating'), 'rating'))
  if (rating >= 0.5 && rating <= 5)
    scan.population.set(rating, (scan.population.get(rating) ?? 0) + 1)
  const movieId = row('movieId')
  const item = movieId === null ? undefined : scan.byMovieId.get(movieId)
  if (item === undefined) return
  const step = Math.round(rating * 2) - 1
  const bin = Math.min(RATING_STEPS - 1, Math.max(0, step))
  scan.spread[item * RATING_STEPS + bin]! += 1
  const sampled = row('userId')
  if (
    sampled !== null &&
    /^\d+$/.test(sampled) &&
    Number(sampled) % TASTE_SAMPLE_STRIDE === 0 &&
    rating >= 0.5 &&
    rating <= 5
  )
    scan.taste.push(Number(sampled), item, rating)
  if (!(rating >= HIGH_RATING)) return
  const user = pyParseInt(present(row('userId'), 'userId'))
  if (user === null)
    throw pythonError(
      'ValueError',
      `invalid literal for int() with base 10: ${pyReprStr(row('userId')!)}`,
    )
  scan.high.push(item, user)
}

const writeRatings = (
  db: Connection,
  films: readonly string[],
  scan: RatingsScan,
  sourceAndDate: readonly [string, string],
) =>
  Effect.gen(function* () {
    yield* db.runMany(
      'INSERT INTO notas_movielens VALUES (?, ?)',
      [...scan.population].sort(([a], [b]) => a - b),
    )
    // Two movieIds may link to the same film: the later rating stays.
    yield* db.runMany(
      'INSERT OR REPLACE INTO notas_gosto_movielens VALUES (?, ?, ?)',
      scan.taste.rows(films),
    )
    yield* db.run(
      `DELETE FROM notas_gosto_movielens WHERE usuario IN (
         SELECT usuario FROM notas_gosto_movielens
         GROUP BY usuario HAVING count(*) < ?)`,
      TASTE_SAMPLE_MIN_RATINGS,
    )
    yield* db.run(
      'INSERT INTO fonte_gosto_movielens VALUES (?, ?)',
      ...sourceAndDate,
    )
    yield* db.runMany(
      'INSERT INTO vizinhos VALUES (?, ?, ?, ?, ?, ?, ?)',
      reviewFactRows(
        'vizinhos',
        computeNeighbors(films, scan.high.items, scan.high.users),
        sourceAndDate,
      ),
    )
    yield* db.runMany(
      'INSERT INTO entropia_movielens VALUES (?, ?, ?)',
      spreadRows(films, scan.spread),
    )
    yield* db.runMany(
      'INSERT INTO altas_movielens VALUES (?, ?, ?)',
      highShareRows(films, scan.spread),
    )
  })

const loadTags = (
  db: Connection,
  zip: string,
  map: ReadonlyMap<string, string>,
  sourceAndDate: readonly [string, string],
) =>
  Effect.gen(function* () {
    const tagRows: Array<readonly [string, string, string]> = []
    yield* forEachBatch(csvRows(zip, MOVIELENS_MEMBERS.tags), (rows) =>
      Effect.sync(() => {
        for (const row of rows)
          tagRows.push([
            present(row('userId'), 'userId'),
            present(row('movieId'), 'movieId'),
            present(row('tag'), 'tag'),
          ])
      }),
    )
    yield* db.runMany(
      'INSERT INTO tags_movielens VALUES (?, ?, ?, ?, ?, ?)',
      reviewFactRows('tags_movielens', countTags(tagRows, map), sourceAndDate),
    )
  })

/** `vizinhos(notas, links)`, the ratings' spread, the tags, the ratings by
 * value of ml-32m, and the taste neighbours' sample. */
const loadMovielens = (db: Connection, zip: string, dump: Dump) =>
  Effect.gen(function* () {
    const sourceAndDate = sourceOf(dump)
    const map = yield* readLinks(zip, MOVIELENS_MEMBERS.links)
    const films = [...new Set(map.values())].sort((a, b) =>
      compareTuple([a], [b]),
    )
    const index = new Map(films.map((film, i) => [film, i] as const))
    const scan: RatingsScan = {
      byMovieId: new Map(
        [...map].map(([movieId, film]) => [movieId, index.get(film)!] as const),
      ),
      spread: new Int32Array(films.length * RATING_STEPS),
      population: new Map<number, number>(),
      taste: new TasteRatings(),
      high: new HighRatings(),
    }
    yield* forEachBatch(csvRows(zip, MOVIELENS_MEMBERS.ratings), (rows) =>
      Effect.sync(() => {
        for (const row of rows) scanRating(scan, row)
      }),
    )
    yield* writeRatings(db, films, scan, sourceAndDate)
    yield* loadTags(db, zip, map, sourceAndDate)
  })

/** The lines of a binary stream split on "\n" only (Python iterating a
 * binary file), decoded. */
async function* binaryLines(
  bytes: AsyncIterable<Buffer>,
): AsyncGenerator<string[]> {
  let pending = ''
  for await (const text of utf8Text(bytes)) {
    const parts = (pending + text).split('\n')
    pending = parts.pop()!
    if (parts.length > 0) yield parts
  }
  if (pending.length > 0) yield [pending]
}

// Use the same sorted tag ids as compact/10_genoma.sql. The score file
// can contain tags whose only items have no IMDb id.
const genomeTags = (
  db: Connection,
  zip: string,
  films: ReadonlyMap<string, string>,
) =>
  Effect.gen(function* () {
    const tags = new Set<string>()
    yield* forEachBatch(csvRows(zip, GENOME_MEMBERS.scores), (rows) =>
      Effect.sync(() => {
        for (const row of rows) {
          const item = row('item_id')
          const tag = pyStrip(present(row('tag'), 'tag')).toLowerCase()
          if (item !== null && films.has(item) && tag !== '') tags.add(tag)
        }
      }),
    )
    const ids = new Map(
      [...tags]
        .sort((a, b) => compareTuple([a], [b]))
        .map((tag, i) => [tag, i + 1] as const),
    )
    yield* db.runMany('INSERT INTO genoma_tags (tag, id) VALUES (?, ?)', ids)
    return ids
  })

const INSERT_SCORE = `INSERT INTO genoma_relevancias (filme_id, tag_id, relevancia, fonte_id, fato)
  VALUES (?, ?, ?, ?, unhex(substr(?, 8)))
  ON CONFLICT(filme_id, tag_id) DO UPDATE SET
    fato = excluded.fato, relevancia = excluded.relevancia
  WHERE excluded.relevancia > genoma_relevancias.relevancia`

interface GenomeSource {
  readonly id: number
  readonly origin: readonly [string, string]
}

/** `_carregar_genoma`: each tag's relevance, the highest kept when two
 * Tag Genome items share a tconst. */
const loadGenome = (db: Connection, zip: string, source: GenomeSource) =>
  Effect.gen(function* () {
    const map = new Map<string, string>()
    yield* forEachBatch(
      binaryLines(zipMember(zip, GENOME_MEMBERS.metadata)),
      (lines) =>
        Effect.sync(() => {
          for (const line of lines) {
            const row = JSON.parse(line) as Record<string, unknown>
            const imdb = imdbId(row['imdbId'])
            if (imdb !== undefined) map.set(String(row['item_id']), imdb)
          }
        }),
    )
    const ids = yield* genomeTags(db, zip, map)
    yield* forEachBatch(csvRows(zip, GENOME_MEMBERS.scores), (rows) =>
      db.runMany(
        INSERT_SCORE,
        (function* () {
          for (const row of rows) {
            const itemId = row('item_id')
            const film = itemId === null ? undefined : map.get(itemId)
            const tag = pyStrip(present(row('tag'), 'tag')).toLowerCase()
            if (film === undefined || tag === '') continue
            yield genomeRow(
              film,
              tag,
              present(row('score'), 'score'),
              ids.get(tag)!,
              source,
            )
          }
        })(),
      ),
    )
    return ids
  })

/** The genome Fato of one score, its `fato_id` hashing the score as
 * written, not the float. */
const genomeRow = (
  film: string,
  tag: string,
  score: string,
  tagId: number,
  { id, origin: [source, date] }: GenomeSource,
) => [
  film,
  tagId,
  pyParseFloat(score),
  id,
  factId('genoma', film, tag, score, source, date),
]

/** ml-latest's genome, a newer run over more films (#410), only for the
 * films the Tag Genome 2021 lacks and only in its tags, so it never changes
 * a film the 2021 genome has. Two movieIds of one film keep the highest. */
const fillGenome = (
  db: Connection,
  zip: string,
  source: GenomeSource,
  ids: ReadonlyMap<string, number>,
) =>
  Effect.gen(function* () {
    const covered = new Set(
      (yield* db.all('SELECT DISTINCT filme_id FROM genoma_relevancias')).map(
        (row) => String(row['filme_id']),
      ),
    )
    const links = yield* readLinks(zip, ML_LATEST_MEMBERS.links)
    const tags = new Map<string, string>()
    yield* forEachBatch(csvRows(zip, ML_LATEST_MEMBERS.tags), (rows) =>
      Effect.sync(() => {
        for (const row of rows) {
          const tag = pyStrip(present(row('tag'), 'tag')).toLowerCase()
          if (ids.has(tag)) tags.set(present(row('tagId'), 'tagId'), tag)
        }
      }),
    )
    yield* forEachBatch(csvRows(zip, ML_LATEST_MEMBERS.scores), (rows) =>
      db.runMany(
        INSERT_SCORE,
        (function* () {
          for (const row of rows) {
            const movieId = row('movieId')
            const film = movieId === null ? undefined : links.get(movieId)
            const tagId = row('tagId')
            const tag = tagId === null ? undefined : tags.get(tagId)
            if (film === undefined || tag === undefined || covered.has(film))
              continue
            yield genomeRow(
              film,
              tag,
              present(row('relevance'), 'relevance'),
              ids.get(tag)!,
              source,
            )
          }
        })(),
      ),
    )
  })

// Match the compact schema's source ordering, including identical sources.
function genomeSources(genome: Dump, latest: Dump | undefined) {
  const primary = sourceOf(genome)
  const extra = latest && sourceOf(latest)
  const order = extra ? compareTuple(primary, extra) : 0
  return {
    primary,
    extra,
    primaryId: order > 0 ? 1 : 0,
    extraId: order < 0 ? 1 : 0,
  }
}

/** `carregar`: nothing without ml-32m in the manifest (the manifest check
 * already asked for both GroupLens dumps together). */
export const loadReview = (
  db: Connection,
  catalog: string,
  dumps: Dumps,
): Effect.Effect<void, SqliteError> =>
  Effect.gen(function* () {
    const movielens = dumps.get(MOVIELENS)
    if (movielens === undefined) return
    yield* timedPart(
      '11_catalogo_real:review:movielens',
      loadMovielens(db, dumpPath(catalog, MOVIELENS, movielens), movielens),
    )
    const genome = dumps.get(GENOME)!
    const latest = dumps.get(ML_LATEST)
    const { primary, extra, primaryId, extraId } = genomeSources(genome, latest)
    const ids = yield* timedPart(
      '11_catalogo_real:review:genome',
      loadGenome(db, dumpPath(catalog, GENOME, genome), {
        id: primaryId,
        origin: primary,
      }),
    )
    if (latest && extra)
      yield* timedPart(
        '11_catalogo_real:review:fill_genome',
        fillGenome(
          db,
          dumpPath(catalog, ML_LATEST, latest),
          { id: extraId, origin: extra },
          ids,
        ),
      )
    if (ids.size === 0) return
    if (extra && primaryId !== extraId) {
      const inserted = yield* db.run(
        'INSERT INTO genoma_fontes SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM genoma_relevancias WHERE fonte_id = ?)',
        extraId,
        ...extra,
        extraId,
      )
      // Compaction numbers only sources with scores, starting at zero.
      if (Number(inserted.changes) === 0 && primaryId === 1) {
        yield* db.run('UPDATE genoma_relevancias SET fonte_id = 0')
        yield* db.run('INSERT INTO genoma_fontes VALUES (0, ?, ?)', ...primary)
        return
      }
    }
    yield* db.run(
      'INSERT INTO genoma_fontes VALUES (?, ?, ?)',
      primaryId,
      ...primary,
    )
  })

// The model tags dump (#390, ADR 0009): the tone of the films without a genome, as Claude Code subagents read it
// from the English Wikipedia plot or the TMDB overview with the #388 rubric. No model runs here: the dump is made
// outside the engine (`frontend/scripts/model-tags.ts`), kept in the config folder beside the manifest
// (`model-tags.jsonl`), and `update` pins a gzipped copy in the catalog like any other dump. The `rebuild` loads it
// into `tags_do_modelo`, only for the films with no genome row.
//
// One JSON object per line, sorted by IMDb id:
//
//   {"imdb_id":"tt…","input":"wikipedia_plot","rubric":"388-v1","date":"2026-11-28","tags":{"dark":0.8}}
//
// `input` null with no tags: a film with neither text, kept so the next run does not try it again.

/** The dump's source in the config folder, beside the manifest. */
export const MODEL_TAGS_SOURCE = 'model-tags.jsonl'

/** The Fonte `update` pins it with. */
export const MODEL_TAGS_ORIGIN = 'Claude Code'

/** The rubric of #388, as each record names it. */
export const MODEL_TAGS_RUBRIC = '388-v1'

export type ModelTagsInput = 'wikipedia_plot' | 'tmdb_overview'

const INPUTS: ReadonlySet<string> = new Set(['wikipedia_plot', 'tmdb_overview'])

/** One film of the dump. */
export interface ModelTagsRecord {
  readonly imdbId: string
  /** `null`: the film had neither text and has no tags. */
  readonly input: ModelTagsInput | null
  readonly rubric: string
  /** When the subagents tagged it. */
  readonly date: string
  /** Tag → confidence, above 0 and up to 1. */
  readonly tags: Readonly<Record<string, number>>
}

const IMDB_ID = /^tt[0-9]+$/

const isConfidence = (value: unknown): value is number =>
  typeof value === 'number' && value > 0 && value <= 1

/** One line as a record, or the reason it is not one. */
const recordOf = (value: unknown): ModelTagsRecord | string => {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return 'não é um objeto'
  const line = value as Record<string, unknown>
  const { imdb_id: imdbId, input, rubric, date, tags } = line
  if (typeof imdbId !== 'string' || !IMDB_ID.test(imdbId))
    return 'imdb_id inválido'
  if (input !== null && !(typeof input === 'string' && INPUTS.has(input)))
    return 'input inválido'
  if (typeof rubric !== 'string' || rubric === '') return 'rubric inválida'
  if (typeof date !== 'string' || !isIsoDate(date)) return 'date inválida'
  if (typeof tags !== 'object' || tags === null || Array.isArray(tags))
    return 'tags inválidas'
  const entries = Object.entries(tags as Record<string, unknown>)
  if (
    entries.some(
      ([tag, v]) => tag !== tag.trim().toLowerCase() || !isConfidence(v),
    )
  )
    return 'tag ou confiança inválida'
  if (input === null && entries.length > 0) return 'tags sem input'
  return {
    imdbId,
    input: input as ModelTagsInput | null,
    rubric,
    date,
    tags: Object.fromEntries(entries) as Record<string, number>,
  }
}

/** The records of the dump's text; a line out of the format, or a film
 * twice, throws with the line's number. */
export const parseModelTags = (
  text: string,
): ReadonlyArray<ModelTagsRecord> => {
  const out: ModelTagsRecord[] = []
  const seen = new Set<string>()
  for (const [index, raw] of text.split('\n').entries()) {
    if (raw.trim() === '') continue
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      throw new Error(`${MODEL_TAGS_SOURCE}, linha ${index + 1}: não é JSON`)
    }
    const record = recordOf(parsed)
    if (typeof record === 'string')
      throw new Error(`${MODEL_TAGS_SOURCE}, linha ${index + 1}: ${record}`)
    if (seen.has(record.imdbId))
      throw new Error(
        `${MODEL_TAGS_SOURCE}, linha ${index + 1}: ${record.imdbId} repetido`,
      )
    seen.add(record.imdbId)
    out.push(record)
  }
  return out
}

/** The dump's text: one line per film, sorted by IMDb id, the tags in the
 * order given. */
export const formatModelTags = (
  records: ReadonlyArray<ModelTagsRecord>,
): string =>
  [...records]
    .sort((a, b) => Number(a.imdbId > b.imdbId) - Number(a.imdbId < b.imdbId))
    .map(
      (r) =>
        `${JSON.stringify({ imdb_id: r.imdbId, input: r.input, rubric: r.rubric, date: r.date, tags: r.tags })}\n`,
    )
    .join('')

/** The tags a model may give: those of the Climas (`moods.toml`), then
 * those of the tag groups (`tag_vetoes.toml`), each once, in file order. */
const modelTagVocabulary: Effect.Effect<
  ReadonlyArray<string>,
  EngineError,
  Environment
> = Effect.gen(function* () {
  const moods = yield* readMoods
  const groups = yield* readTagGroups
  return [
    ...new Set([
      ...moods.flatMap((mood) => mood.tags),
      ...[...groups.values()].flatMap((group) =>
        group.tags.map((tag) => tag.toLowerCase()),
      ),
    ]),
  ]
})

/** What the batch reads: the vocabulary, the Candidate minimums of
 * `[catalog]`, the database and the sources' cache, and today. */
export const modelTagsPlan: Effect.Effect<
  {
    readonly vocabulary: ReadonlyArray<string>
    readonly minVotes: number
    readonly minRating: number
    readonly database: string | undefined
    readonly cache: string | undefined
    readonly today: string
  },
  EngineError,
  Environment | Run
> = Effect.gen(function* () {
  const { weights, paths } = yield* Environment
  return {
    vocabulary: yield* modelTagVocabulary,
    minVotes: weights.catalog.min_votes,
    minRating: weights.catalog.min_imdb_rating,
    database: paths.database,
    cache: paths.cache,
    today: (yield* Run).today,
  }
})

/** Loads the pinned dump into `tags_do_modelo`: only films of the Catálogo
 * with no genome row, since the genome wins. */
export const loadModelTags = (
  db: Connection,
  catalog: string,
  dumps: Dumps,
): Effect.Effect<void, EngineError | SqliteError> =>
  Effect.gen(function* () {
    const dump = dumps.get(MODEL_TAGS)
    if (dump === undefined) return
    const records = yield* Effect.try({
      try: () =>
        parseModelTags(
          gunzipSync(
            readFileSync(dumpPath(catalog, MODEL_TAGS, dump)),
          ).toString('utf8'),
        ),
      catch: (error) =>
        engineError(
          'invalid_catalog',
          error instanceof Error ? error.message : String(error),
        ),
    })
    const tagged = new Set(
      (yield* db.all(
        `SELECT id FROM filmes WHERE id IN (SELECT value FROM json_each(?))
           AND NOT EXISTS (SELECT 1 FROM genoma WHERE filme_id = id)`,
        JSON.stringify(records.map((r) => r.imdbId)),
      )).map((row) => String(row['id'])),
    )
    yield* db.runMany(
      'INSERT INTO tags_do_modelo (filme_id, tag, confianca) VALUES (?, ?, ?)',
      (function* () {
        for (const record of records)
          if (tagged.has(record.imdbId))
            for (const [tag, confidence] of Object.entries(record.tags))
              yield [record.imdbId, tag, confidence]
      })(),
    )
  })

// Notas de conteúdo [content notes] (#638, map #461): what Does the Dog Die says of one film, theme by theme of
// `config/content_notes.toml`, in the file's order, by the Gatilho's vote rule (`topicState`). Display only: no
// Fato, no Evidence, no effect on any order. The topic's name is quoted as the site wrote it.

export interface ContentNotesRequest {
  /** The film's Catálogo id (tt...). */
  readonly film: string
}

export interface ContentNote {
  /** Does the Dog Die's name for the theme, as it came ("a dog dies"); the
   * config's first name when the film has no such topic. */
  readonly topic: string
  /** The theme in Portuguese ("um cachorro morre"). */
  readonly label: string
  readonly state: TopicState
  readonly yes: number
  readonly no: number
}

export interface ContentNotes {
  readonly film: string
  /** One per theme of `content_notes.toml`, in its order. */
  readonly notes: ReadonlyArray<ContentNote>
  /** Does the Dog Die and the day it answered; null when it has nothing on
   * the film or could not be asked. */
  readonly source: {
    readonly name: typeof DDD_NAME
    readonly attribution: typeof DDD_ATTRIBUTION
    readonly date: string
  } | null
  /** "O Does the Dog Die não conhece este filme." when it was asked and has
   * nothing; null otherwise. */
  readonly line: string | null
  readonly warnings: ReadonlyArray<string>
}

const ContentNotesToml = Schema.Struct({
  themes: Schema.Array(
    Schema.Struct({
      label: Schema.String,
      topics: Schema.NonEmptyArray(Schema.String),
    }),
  ),
})

const UNKNOWN_FILM = `O ${DDD_NAME} não conhece este filme.`
const WITHOUT_IT = 'as notas de conteúdo ficam sem informação'

const inCatalog = (film: string) =>
  Effect.gen(function* () {
    const sqlite = yield* Sqlite
    return yield* sqlite.read((db) =>
      db.get('SELECT 1 AS found FROM filmes WHERE id = ?', film),
    )
  })

const note = (
  theme: {
    readonly label: string
    readonly topics: readonly [string, ...string[]]
  },
  topics: Topics | undefined,
): ContentNote => {
  const found: Topic | undefined =
    topics === undefined
      ? undefined
      : theme.topics
          .map((name) => findTopic(topics, name))
          .find((topic) => topic !== undefined)
  if (found === undefined)
    return {
      topic: theme.topics[0],
      label: theme.label,
      state: 'unclear',
      yes: 0,
      no: 0,
    }
  return {
    topic: found.name,
    label: theme.label,
    state: topicState(found),
    yes: found.yes,
    no: found.no,
  }
}

/** The film's Notas de conteúdo. Fails `unknown_target` on an id out of the
 * Catálogo. Without the key, or when the source fails, every theme is
 * unclear, `source` is null and the request warns. */
export const contentNotes = (
  request: ContentNotesRequest,
): Effect.Effect<
  ContentNotes,
  EngineError | SqliteError,
  Sqlite | Environment | DoesTheDogDie | Run
> =>
  Effect.gen(function* () {
    if ((yield* inCatalog(request.film)) === undefined)
      return yield* engineError(
        'unknown_target',
        `${request.film} não está no Catálogo`,
      )
    const { themes } = yield* (yield* Environment).readConfig(
      'content_notes',
      ContentNotesToml,
    )
    const topics = yield* (yield* DoesTheDogDie).topics(
      request.film,
      WITHOUT_IT,
    )
    const run = yield* Run
    const unasked =
      topics === undefined && (yield* run.isSourceDisabled(DDD_SOURCE_ID))
    return {
      film: request.film,
      notes: themes.map((theme) => note(theme, topics)),
      source:
        topics === undefined
          ? null
          : { name: DDD_NAME, attribution: DDD_ATTRIBUTION, date: topics.date },
      line: topics === undefined && !unasked ? UNKNOWN_FILM : null,
      warnings: yield* run.warnings,
    }
  })

// The Lançamentos [releases] (#640): what just came out or is coming out in Brazil, from TMDB's now playing and
// upcoming lists for region BR (cached a day), within 30 days before `Today` and 90 after it. A film the Catálogo
// has carries its tconst and, for a viewer, her Nota prevista; one it does not still shows, with TMDB's title,
// poster and date. No Evidence, no Fato. Without TMDB, the list is empty and the request warns.
//
// The filters (#1543) combine with AND: Gênero (TMDB's genres of each release, any of them), Onde assistir (in
// cinemas now, or offered in Brazil by one of the services by subscription, free or with ads), Na minha lista, Já
// vi and a minimum Nota prevista. The last three are about the viewer and the Catálogo: with any of them on, a film
// outside it drops out, and the answer says how many did.
//
// The order (#1971) is TMDB's popularity by default, the most popular first; by date or by Nota prevista on request.
// The `RELEASES_BR_DATES` most popular ask TMDB for their Brazilian theatrical date (cached 6 months), which decides
// the window, whether a film is in cinemas, and the date shown: the list's own date may be another country's.

/** The window around `Today`, in days. */
export const RELEASES_BEFORE = 30
export const RELEASES_AFTER = 90

export type ReleaseSort = 'popularity' | 'date' | 'predicted'

/** How many of the most popular releases get their Brazilian date. */
const RELEASES_BR_DATES = 60

/** The minimum Nota prevista the filter takes (#1543). */
export const RELEASE_MIN_PREDICTED = [6, 7, 8] as const

/** TMDB's movie genres, in Portuguese (TMDB's own pt-BR names). */
export const TMDB_GENRES: Readonly<Record<number, string>> = {
  28: 'Ação',
  12: 'Aventura',
  16: 'Animação',
  35: 'Comédia',
  80: 'Crime',
  99: 'Documentário',
  18: 'Drama',
  10751: 'Família',
  14: 'Fantasia',
  36: 'História',
  27: 'Terror',
  10402: 'Música',
  9648: 'Mistério',
  10749: 'Romance',
  878: 'Ficção científica',
  10770: 'Cinema TV',
  53: 'Thriller',
  10752: 'Guerra',
  37: 'Faroeste',
}

export interface ReleasesRequest {
  /** The Pessoa whose Nota prevista the Catálogo's films carry, and whom
   * `onWatchlist`, `seen` and `minPredicted` are about. */
  readonly viewer?: string
  /** `YYYY-MM-DD`, narrowing the window, never widening it. */
  readonly from?: string
  readonly to?: string
  /** By TMDB's popularity (the default, #1971), by date, or by the safe
   * score of her Nota prevista (#1702), highest first. */
  readonly sort?: ReleaseSort
  /** Genres, as `TMDB_GENRES` names them: a release of any of them. */
  readonly genres?: ReadonlyArray<string>
  /** Where to watch it: `cinema` (released on `Today` or before) or a
   * TMDB provider id offering it in Brazil by subscription, free or with
   * ads; any of them. */
  readonly where?: ReadonlyArray<'cinema' | number>
  /** Only the films on her current Watchlist she has not seen. */
  readonly onWatchlist?: boolean
  /** Only the films she has a Já visto of, or only the others. */
  readonly seen?: 'seen' | 'unseen'
  /** Only the films of a Nota prevista of at least this. */
  readonly minPredicted?: (typeof RELEASE_MIN_PREDICTED)[number]
  /** A child profile's "Classificação até" (#1957): only the Catálogo's
   * films it allows, as on the home's row (#2716). */
  readonly maxAgeRating?: ClassIndRating
}

/** One Lançamento. `kind` is `cinema` for TMDB's lists; `digital` comes
 * with the BR digital release date of #563's extras. */
export interface Release {
  readonly tmdbId: number
  /** The tconst, when the Catálogo has the film. */
  readonly filmId: string | null
  readonly title: string
  /** TMDB's original title when it is not the same words as `title`
   * (#1971), else `null`. */
  readonly originalTitle: string | null
  /** TMDB's popularity, 0 when the list gives none. */
  readonly popularity: number
  /** `YYYY-MM-DD`: the Brazilian theatrical date for the most popular,
   * else the list's. */
  readonly date: string
  readonly kind: 'cinema' | 'digital'
  readonly poster: string | null
  /** The viewer's Nota prevista, from 1 to 10. */
  readonly predicted: number | null
  /** How sure the Nota prevista is, 0 to 1 (#1702). */
  readonly confidence: number | null
  /** The Nota prevista less its doubt, which `sort: predicted` goes by
   * (#1702). */
  readonly safe: number | null
  /** TMDB's genres of it, in Portuguese, in TMDB's order. */
  readonly genres: ReadonlyArray<string>
}

export interface Releases {
  readonly items: ReadonlyArray<Release>
  readonly warnings: ReadonlyArray<string>
  /** The genres of the window's releases, before the filters, in
   * alphabetical order: the Gênero filter's choices. */
  readonly genres: ReadonlyArray<string>
  /** With Na minha lista, Já vi or Nota prevista mínima on: how many
   * releases outside the Catálogo dropped out for it. */
  readonly outside?: number
}

const LISTS: ReadonlyArray<ReleaseList> = ['now_playing', 'upcoming']
const DATE = /^\d{4}-\d{2}-\d{2}$/

const checkDate = (name: string, value: string | undefined) =>
  value === undefined || (DATE.test(value) && !Number.isNaN(Date.parse(value)))
    ? Effect.void
    : engineError('invalid_usage', `${name} é uma data AAAA-MM-DD: ${value}`)

/** The window: `Today`'s, narrowed by the request. */
const windowOf = (request: ReleasesRequest, today: string) => {
  const from = addDays(today, -RELEASES_BEFORE)
  const to = addDays(today, RELEASES_AFTER)
  return {
    from:
      request.from !== undefined && request.from > from ? request.from : from,
    to: request.to !== undefined && request.to < to ? request.to : to,
  }
}

interface Listed {
  readonly tmdbId: number
  readonly title: string
  readonly originalTitle: string | null
  readonly popularity: number
  readonly date: string
  readonly poster: string | null
  readonly genres: ReadonlyArray<string>
}

const genresOf = (film: unknown) =>
  list(field(film, 'genre_ids')).flatMap((id) => {
    const name = typeof id === 'number' ? TMDB_GENRES[id] : undefined
    return name === undefined ? [] : [name]
  })

const listed = (film: unknown): Listed | undefined => {
  const id = field(film, 'id')
  const date = jsonText(field(film, 'release_date'))
  const title = jsonText(field(film, 'title'))
  if (!Number.isSafeInteger(id) || !DATE.test(date) || title === '')
    return undefined
  const original = jsonText(field(film, 'original_title'))
  const popularity = Number(field(film, 'popularity'))
  return {
    tmdbId: id as number,
    title,
    originalTitle:
      original === '' || searchKey(original) === searchKey(title)
        ? null
        : original,
    popularity: Number.isFinite(popularity) ? popularity : 0,
    date,
    poster: posterUrl(field(film, 'poster_path')),
    genres: genresOf(film),
  }
}

/** By popularity, the most popular first; then by date and TMDB id. */
const byPopularity = (a: Listed, b: Listed) =>
  b.popularity - a.popularity ||
  a.date.localeCompare(b.date) ||
  a.tmdbId - b.tmdbId

const byDate = (a: Listed, b: Listed) =>
  a.date.localeCompare(b.date) || a.tmdbId - b.tmdbId

/** Both lists' films, each once, the most popular with their Brazilian
 * date (#1971). */
const listedFilms = Effect.gen(function* () {
  const tmdb = yield* Tmdb
  const byId = new Map<number, Listed>()
  for (const which of LISTS)
    for (const film of list(yield* tmdb.releases(which))) {
      const item = listed(film)
      if (item !== undefined && !byId.has(item.tmdbId))
        byId.set(item.tmdbId, item)
    }
  const popular = [...byId.values()]
    .sort(byPopularity)
    .slice(0, RELEASES_BR_DATES)
  const dated = yield* Effect.forEach(
    popular,
    (film) =>
      Effect.map(tmdb.releaseDateBr(film.tmdbId), (date) =>
        date === null ? film : { ...film, date },
      ),
    { concurrency: ON_DEMAND_CONCURRENCY },
  )
  for (const film of dated) byId.set(film.tmdbId, film)
  return [...byId.values()]
})

/** Both lists' films in the window, each once, in the request's order
 * (by Nota prevista starts from the date order). */
const listedIn = (
  window: { from: string; to: string },
  sort: ReleaseSort | undefined,
) =>
  Effect.map(listedFilms, (films) =>
    films
      .filter((film) => film.date >= window.from && film.date <= window.to)
      .sort(
        sort === undefined || sort === 'popularity' ? byPopularity : byDate,
      ),
  )

/** The tconst TMDB gives each listed film, by TMDB id; one without stays
 * out. */
const releaseTconsts = (films: ReadonlyArray<Listed>) =>
  Effect.gen(function* () {
    const tmdb = yield* Tmdb
    const found = yield* Effect.forEach(
      films,
      (film) =>
        Effect.map(
          tmdb.releaseImdbId(film.tmdbId),
          (tconst) => [film.tmdbId, tconst] as const,
        ),
      { concurrency: ON_DEMAND_CONCURRENCY },
    )
    const out = new Map<number, string>()
    for (const [id, tconst] of found)
      if (tconst !== undefined) out.set(id, tconst)
    return out
  })

/** Each listed film with a tconst as a Filme acrescentado to be, when the
 * Catálogo lacks it (#2459). */
const toAdd = (
  films: ReadonlyArray<Listed>,
  tconsts: ReadonlyMap<number, string>,
): FilmToAdd[] =>
  films.flatMap((film) => {
    const tconst = tconsts.get(film.tmdbId)
    return tconst === undefined
      ? []
      : [
          {
            tconst,
            tmdbId: film.tmdbId,
            title: film.title,
            originalTitle: film.originalTitle ?? film.title,
            year: Number(film.date.slice(0, 4)),
            poster: film.poster,
          },
        ]
  })

/** The Catálogo's film for each listed one, by TMDB id. */
const releasesInCatalog = (
  db: Connection,
  tconsts: ReadonlyMap<number, string>,
) =>
  Effect.gen(function* () {
    const out = new Map<number, Candidate>()
    for (const [id, tconst] of tconsts) {
      const candidate = yield* catalogFilm(db, db.releases().shown(tconst))
      if (candidate !== undefined) out.set(id, candidate)
    }
    return out
  })

/** By the safe score of the Nota prevista (#1702), the highest first;
 * a film with none last. */
const byPredicted = (a: Release, b: Release) =>
  (b.safe ?? -Infinity) - (a.safe ?? -Infinity)

/** Whether the request filters by something only the Catálogo's films
 * have for her. */
const asksCatalog = (request: ReleasesRequest) =>
  request.onWatchlist === true ||
  request.seen !== undefined ||
  request.minPredicted !== undefined

const checkFilters = (request: ReleasesRequest) =>
  Effect.gen(function* () {
    const genres = Object.values(TMDB_GENRES)
    if (request.genres?.some((genre) => !genres.includes(genre)))
      return yield* engineError(
        'invalid_usage',
        `cada gênero é um de: ${genres.join(', ')}`,
      )
    if (
      request.where?.some(
        (where) =>
          where !== 'cinema' && !(Number.isSafeInteger(where) && where > 0),
      )
    )
      return yield* engineError(
        'invalid_usage',
        'onde assistir é cinema ou o id de um serviço do TMDB',
      )
    if (
      request.minPredicted !== undefined &&
      !RELEASE_MIN_PREDICTED.includes(request.minPredicted)
    )
      return yield* engineError(
        'invalid_usage',
        `a Nota prevista mínima é uma de: ${RELEASE_MIN_PREDICTED.join(', ')}`,
      )
    if (
      request.seen !== undefined &&
      request.seen !== 'seen' &&
      request.seen !== 'unseen'
    )
      return yield* engineError('invalid_usage', 'já vi é seen ou unseen')
  })

const checkAgeRating = (rating: ClassIndRating | undefined) =>
  rating === undefined || CLASSIND_BADGES.includes(rating)
    ? Effect.void
    : engineError(
        'invalid_usage',
        `a classificação é uma de: ${CLASSIND_BADGES.join(', ')}`,
      )

const SORTS: ReadonlyArray<ReleaseSort> = ['popularity', 'date', 'predicted']

const checkSort = (sort: ReleaseSort | undefined) =>
  sort === undefined || SORTS.includes(sort)
    ? Effect.void
    : engineError('invalid_usage', 'a ordem é popularity, date ou predicted')

/** Her Já vistos and current Watchlist among the Catálogo's `ids`. */
const marksOf = (db: Connection, viewer: string, ids: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    if (ids.length === 0)
      return { seen: new Set<string>(), listed: new Set<string>() }
    const marks = ids.map(() => '?').join(', ')
    const seen = yield* db.all(
      `SELECT DISTINCT filme_id FROM ja_vistos WHERE pessoa = ? AND filme_id IN (${marks})`,
      viewer,
      ...ids,
    )
    const listed = yield* db.all(
      `SELECT DISTINCT filme_id FROM watchlist WHERE pessoa = ? AND filme_id IN (${marks})`,
      viewer,
      ...ids,
    )
    return {
      seen: new Set(seen.map((row) => String(row.filme_id))),
      listed: new Set(listed.map((row) => String(row.filme_id))),
    }
  })

/** Whether a release passes the Onde assistir filter: in cinemas now, or
 * on one of the services. */
const passesWhere = (
  item: Release,
  today: string,
  where: ReleasesRequest['where'],
) =>
  Effect.gen(function* () {
    if (where === undefined || where.length === 0) return true
    if (where.includes('cinema') && item.date <= today) return true
    const services = where.filter((w): w is number => w !== 'cinema')
    if (services.length === 0) return false
    const offers = yield* (yield* Tmdb).releaseWatchProviders(item.tmdbId)
    return passesServices(
      offers,
      yield* withAliases({ include: new Set(services), exclude: null }),
    )
  })

/** The filters about the viewer, on a release of the Catálogo. */
const passesMarks = (
  item: Release,
  request: ReleasesRequest,
  marks: { seen: ReadonlySet<string>; listed: ReadonlySet<string> },
) => {
  const id = item.filmId
  if (id === null) return false
  if (
    request.seen !== undefined &&
    marks.seen.has(id) !== (request.seen === 'seen')
  )
    return false
  if (
    request.onWatchlist === true &&
    (!marks.listed.has(id) || marks.seen.has(id))
  )
    return false
  return (
    request.minPredicted === undefined ||
    (item.predicted !== null && item.predicted >= request.minPredicted)
  )
}

/** The Lançamentos in the window, by popularity, by date or by the viewer's
 * Nota prevista (a stable sort: a tie, or no Nota prevista, keeps the date
 * order), with the filters. */
const computeReleases = (
  request: ReleasesRequest,
  viewer: string | undefined,
): Effect.Effect<Releases, EngineError | SqliteError, EngineServices | Run> =>
  Effect.gen(function* () {
    const run = yield* Run
    const films = yield* listedIn(windowOf(request, run.today), request.sort)
    const tconsts = yield* releaseTconsts(films)
    yield* joinCatalog(toAdd(films, tconsts))
    // Her stored set when it is fresh (#1703), else computed here.
    const stored =
      viewer === undefined ? undefined : yield* freshPredictions(viewer)
    const { items, marks } = yield* (yield* Sqlite).read((db) =>
      Effect.gen(function* () {
        const catalog = yield* releasesInCatalog(db, tconsts)
        const predicted: ReadonlyMap<string, Predicted> =
          viewer === undefined
            ? new Map()
            : (stored?.films ??
              (yield* predictedFor(db, viewer, [...catalog.values()])))
        const all = films.map((film): Release => {
          const filmId = catalog.get(film.tmdbId)?.id ?? null
          const prediction = filmId === null ? undefined : predicted.get(filmId)
          return {
            ...film,
            filmId,
            kind: 'cinema',
            predicted: prediction?.value ?? null,
            confidence: prediction?.confidence ?? null,
            safe: prediction?.safe ?? null,
          }
        })
        const marks =
          viewer === undefined || !asksCatalog(request)
            ? null
            : yield* marksOf(
                db,
                viewer,
                [...catalog.values()].map((film) => film.id),
              )
        return { items: all, marks }
      }),
    )
    const genres = [...new Set(items.flatMap((item) => item.genres))].sort(
      (a, b) => a.localeCompare(b, 'pt'),
    )
    const asked = request.genres ?? []
    const byGenre = items.filter(
      (item) =>
        asked.length === 0 || item.genres.some((g) => asked.includes(g)),
    )
    const placed = yield* Effect.filter(
      byGenre,
      (item) => passesWhere(item, run.today, request.where),
      {
        concurrency: ON_DEMAND_CONCURRENCY,
      },
    )
    const kept =
      marks === null
        ? placed
        : placed.filter((item) => passesMarks(item, request, marks))
    return {
      items: request.sort === 'predicted' ? kept.toSorted(byPredicted) : kept,
      warnings: yield* run.warnings,
      genres,
      ...(marks !== null && {
        outside: placed.filter((item) => item.filmId === null).length,
      }),
    }
  })

/** The Lançamentos, from the cache of results for the day when the data
 * did not change (#890). A list that warned is never kept. */
export const releases = (
  request: ReleasesRequest,
): Effect.Effect<Releases, EngineError | SqliteError, EngineServices | Run> =>
  Effect.gen(function* () {
    yield* checkDate('from', request.from)
    yield* checkDate('to', request.to)
    yield* checkFilters(request)
    yield* checkAgeRating(request.maxAgeRating)
    yield* checkSort(request.sort)
    const viewer =
      request.viewer === undefined && !asksCatalog(request)
        ? undefined
        : (yield* resolvePerson(request.viewer ?? 'dono')).slug
    const { maxAgeRating, ...asked } = request
    const listed = yield* cachedRead(
      'releases',
      asked,
      {
        perViewer: true,
        scope: { catalog: true, people: viewer === undefined ? [] : [viewer] },
      },
      computeReleases(asked, viewer),
    )
    if (maxAgeRating === undefined) return listed
    const kept = yield* allowedTitles(
      listed.items.flatMap((item) => item.filmId ?? []),
      maxAgeRating,
    )
    return {
      ...listed,
      items: listed.items.filter(
        (item) => item.filmId !== null && kept.has(item.filmId),
      ),
    }
  })

// Where to watch a film in Brazil (#478): TMDB's watch providers, JustWatch's data, for one film (the film's page)
// or for each film of a Recomendação (the MCP's `recommend`). Without a key or on a failure there is no value and
// the request carries the source's warning.

export interface WatchProvidersRequest {
  /** The film's Catalog id (tt...). */
  readonly film: string
}

export interface FilmWatchProviders {
  readonly film: string
  /** null when TMDB did not answer or does not know the film. */
  readonly watchProviders: WatchProviders | null
  /** TMDB's and JustWatch's notices, when a value came. */
  readonly attributions: ReadonlyArray<
    typeof TMDB_ATTRIBUTION | typeof JUSTWATCH_ATTRIBUTION
  >
  readonly warnings: ReadonlyArray<string>
}

/** Where to watch the film. Fails `unknown_target` on an id out of the
 * Catalog. */
export const watchProviders = (
  request: WatchProvidersRequest,
): Effect.Effect<
  FilmWatchProviders,
  EngineError | SqliteError,
  Sqlite | Tmdb | Run
> =>
  Effect.gen(function* () {
    const known = yield* (yield* Sqlite).read((db) =>
      db.get('SELECT 1 FROM filmes WHERE id = ?', request.film),
    )
    if (known === undefined)
      return yield* engineError(
        'unknown_target',
        `${request.film} não está no Catálogo`,
      )
    const run = yield* Run
    const before = (yield* run.warnings).length
    const providers = yield* (yield* Tmdb).watchProviders(request.film)
    return {
      film: request.film,
      watchProviders: providers,
      attributions:
        providers === null ? [] : [TMDB_ATTRIBUTION, JUSTWATCH_ATTRIBUTION],
      warnings: (yield* run.warnings).slice(before),
    }
  })

/** The official trailer of a title on YouTube, alone (#4004): the link its
 * page shows (`FilmPage.trailer`), or null. Fails `unknown_target` on an id
 * out of the Catalog. */
export const filmTrailer = Effect.fnUntraced(function* (film: string) {
  const known = yield* (yield* Sqlite).read((db) =>
    db.get('SELECT 1 FROM filmes WHERE id = ?', film),
  )
  if (known === undefined)
    return yield* engineError('unknown_target', `${film} não está no Catálogo`)
  return { trailer: yield* (yield* Tmdb).trailer(film) }
})

type WithProviders<F> = F & { readonly watchProviders?: WatchProviders }

/** A Recomendação's films each with where to watch it, when TMDB knows the
 * film (the others as they are), and its warnings with the source's.
 * Outside `recommend` so its recorded outputs stay whole. */
export const withWatchProviders = <
  F extends { readonly id: string },
  R extends {
    readonly films: ReadonlyArray<F>
    readonly warnings: ReadonlyArray<string>
  },
>(
  recommendation: R,
): Effect.Effect<
  R & { readonly films: ReadonlyArray<WithProviders<F>> },
  EngineError | SqliteError,
  Tmdb | Run
> =>
  Effect.gen(function* () {
    const tmdb = yield* Tmdb
    const run = yield* Run
    const before = (yield* run.warnings).length
    const films = yield* Effect.forEach(recommendation.films, (film) =>
      Effect.map(tmdb.watchProviders(film.id), (providers): WithProviders<F> =>
        providers === null ? film : { ...film, watchProviders: providers },
      ),
    )
    const added = (yield* run.warnings).slice(before)
    return {
      ...recommendation,
      films,
      warnings: [...recommendation.warnings, ...added],
    }
  })
