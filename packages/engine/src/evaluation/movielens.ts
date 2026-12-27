import {
  closeSync,
  openSync,
  readSync,
  existsSync,
  readFileSync,
  statSync,
} from 'node:fs'
import { basename, join } from 'node:path'
import {
  CsvLineError,
  CsvRecords,
  LineSplitter,
  type CsvRecord,
} from '../catalog/dumps.ts'
import { Effect } from 'effect'
import {
  compareTuple,
  factId,
  pyFloat,
  pyParseFloat,
  pyParseInt,
  pythonError,
  pyReprStr,
} from '../compat/text.ts'
import { hasDataLocation, type DataStore } from '../data/DataStore.ts'
import { HIGH_RATING } from '../evidence/ruler.ts'
import { personLetterboxdRows } from '../imports/letterboxd.ts'
import { rowDay, rowKey } from '../imports/backups.ts'
import { readPeople } from '../people/people.ts'
import {
  Environment,
  type EngineError,
  engineError,
} from '../runtime/EngineError.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'
import { num, text } from '../sqlite/row.ts'
import { computeNeighbors } from '../catalog/predicted.ts'
import { countTags, reviewFacts } from '../catalog/availability.ts'
import { similarity } from '../rebuild/rebuild.ts'

// `avaliacao/movielens.py` `_linhas`: Python's `csv.reader` (default dialect, not strict) over a file opened with
// `encoding="utf-8-sig", newline=""`, read as a stream (`catalog/csv-stream.ts`), since ml-32m's ratings.csv is
// about 900 MB.
//
// Errors carry the text Python's would: `csv.Error` messages, `ValueError` for the column checks. The caller adds
// the path.

const CHUNK = 1 << 20

/** `csv.reader` rows of a file, with `line_num`. The BOM goes. */
function* records(path: string): Generator<CsvRecord> {
  const fd = openSync(path, 'r')
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false })
    const buffer = Buffer.allocUnsafe(CHUNK)
    const lines = new LineSplitter()
    const rows = new CsvRecords()
    for (;;) {
      const read = readSync(fd, buffer, 0, CHUNK, null)
      let text: string
      try {
        text = decoder.decode(buffer.subarray(0, read), { stream: read > 0 })
      } catch {
        throw new CsvLineError(`'utf-8' codec can't decode the file`)
      }
      yield* rows.push(lines.push(text))
      if (read === 0) break
    }
    yield* rows.push(lines.end(), true)
  } finally {
    closeSync(fd)
  }
}

/** `_linhas(caminho, colunas)`: the named columns of each row, after the
 * header; a row with another number of columns is a `ValueError`. */
function* csvColumns<const C extends readonly string[]>(
  path: string,
  columns: C,
): Generator<{ [K in keyof C]: string }> {
  const rows = records(path)
  const first = rows.next()
  const header = first.done ? [] : first.value.fields
  const indexes = columns.map((column) => {
    const at = header.indexOf(column)
    if (at < 0) throw new CsvLineError(`'${column}' is not in list`)
    return at
  })
  for (const { fields, line } of rows) {
    if (fields.length !== header.length)
      throw new CsvLineError(
        `${basename(path)}, linha ${line}: número de colunas inválido`,
      )
    yield indexes.map((i) => fields[i]!) as { [K in keyof C]: string }
  }
}

// The Pessoas the evaluation measures (`avaliacao/pessoas.py`): the cut in each one's diary and the ratings held
// out.

/** A rating kept for training a MovieLens user (a `notas` row without
 * `tipo`): `[fato_id, pessoa, filme_id, nota, data, fonte]`. */
type TrainingRating = readonly [string, string, string, number, string, string]

/** A Pessoa (or a sampled MovieLens user) measured offline. */
export interface MeasuredPerson {
  readonly person: string
  /** The first day held out: what she did before it is training. */
  readonly cut: string
  /** Films held out. */
  readonly heldOut: ReadonlySet<string>
  /** Held-out films rated 4 or more: what the list should find. */
  readonly targets: ReadonlySet<string>
  /** The Nota of each held-out film that has one (a diary line may have
   * none). */
  readonly heldOutRatings: ReadonlyMap<string, number>
  readonly training: ReadonlyArray<TrainingRating>
}

/** `separar`: holds out the most recent 20% of the diary's films, rounded
 * up; `null` with fewer than two films. `diary` maps film → date. */
const split = (
  person: string,
  diary: ReadonlyMap<string, string>,
  ratings: ReadonlyMap<string, number>,
): MeasuredPerson | null => {
  if (diary.size < 2) return null
  const ordered = [...diary.keys()].sort((a, b) =>
    compareTuple([diary.get(a)!, a], [diary.get(b)!, b]),
  )
  const heldOut = new Set(ordered.slice(-Math.ceil(diary.size / 5)))
  let cut: string | undefined
  for (const film of heldOut) {
    const date = diary.get(film)!
    if (cut === undefined || compareTuple([date], [cut]) < 0) cut = date
  }
  const targets = new Set(
    [...heldOut].filter((film) => (ratings.get(film) ?? 0) >= HIGH_RATING),
  )
  const heldOutRatings = new Map(
    [...heldOut].flatMap((film) => {
      const rating = ratings.get(film)
      return rating === undefined ? [] : [[film, rating] as const]
    }),
  )
  return { person, cut: cut!, heldOut, targets, heldOutRatings, training: [] }
}

const firstDate = (diary: Map<string, string>, film: string, date: string) => {
  const known = diary.get(film)
  diary.set(film, known === undefined || date < known ? date : known)
}

const getOrCreate = <V>(map: Map<string, V>, key: string, make: () => V): V => {
  let value = map.get(key)
  if (value === undefined) {
    value = make()
    map.set(key, value)
  }
  return value
}

/** `_diarios`: when each Pessoa first watched each film, from the Letterboxd
 * diary and reviews (resolved lines) and the Trakt history. */
const diaries = (
  db: Connection,
  today: string,
): Effect.Effect<
  Map<string, Map<string, string>>,
  EngineError | SqliteError,
  Environment | DataStore
> =>
  Effect.gen(function* () {
    const hasData = yield* hasDataLocation
    const out = new Map<string, Map<string, string>>()
    const resolved = new Map<string, string>()
    for (const row of yield* db.all(
      "SELECT pessoa, id, filme_id FROM itens_letterboxd WHERE situacao = 'resolvido' ORDER BY pessoa, id",
    ))
      resolved.set(
        `${text(row, 'pessoa')}\0${text(row, 'id')}`,
        text(row, 'filme_id'),
      )
    if (resolved.size > 0 && hasData) {
      for (const person of yield* readPeople) {
        for (const line of yield* personLetterboxdRows(person)) {
          const film = resolved.get(`${person.slug}\0${rowKey(line)}`)
          const day = rowDay(line)
          if (
            film &&
            (line.file === 'diary' || line.file === 'reviews') &&
            day <= today
          )
            firstDate(
              getOrCreate(out, person.slug, () => new Map()),
              film,
              day,
            )
        }
      }
    }
    for (const row of yield* db.all(
      `SELECT pessoa, filme_id, data FROM ja_visto
       WHERE sessao IS NULL AND fonte LIKE 'Trakt %' AND data <= ?
       ORDER BY pessoa, filme_id, data`,
      today,
    ))
      firstDate(
        getOrCreate(out, text(row, 'pessoa'), () => new Map()),
        text(row, 'filme_id'),
        text(row, 'data'),
      )
    return out
  })

/** `pessoas_medidas`: each Pessoa with Letterboxd, Trakt, IMDb, Simkl or TV Time ratings up to
 * today, cut in her diary (or, without one, in her rating dates), in slug
 * order. */
export const measuredPeople = (
  db: Connection,
  today: string,
): Effect.Effect<
  MeasuredPerson[],
  EngineError | SqliteError,
  Environment | DataStore
> =>
  Effect.gen(function* () {
    const byDiary = yield* diaries(db, today)
    const history = new Map<string, Map<string, string>>()
    const ratings = new Map<string, Map<string, number>>()
    for (const row of yield* db.all(
      `SELECT n.pessoa, n.filme_id, n.nota, n.data FROM notas n
       JOIN pessoas p ON p.slug = n.pessoa
       WHERE n.tipo = 'nota' AND n.sessao IS NULL
         AND (n.fonte LIKE 'Letterboxd %' OR n.fonte LIKE 'Trakt %' OR n.fonte LIKE 'IMDb %' OR n.fonte LIKE 'Simkl %'
              OR n.fonte LIKE 'TV Time %')
         AND n.data <= ?
       ORDER BY n.data DESC, n.fato_id`,
      today,
    )) {
      const person = text(row, 'pessoa')
      const film = text(row, 'filme_id')
      getOrCreate(history, person, () => new Map()).set(film, text(row, 'data'))
      const mine = getOrCreate(ratings, person, () => new Map())
      if (!mine.has(film)) mine.set(film, num(row, 'nota'))
    }
    const out: MeasuredPerson[] = []
    for (const person of [...ratings.keys()].sort((a, b) =>
      compareTuple([a], [b]),
    )) {
      const diary = byDiary.get(person)
      const measured = split(
        person,
        diary !== undefined && diary.size > 0
          ? diary
          : (history.get(person) ?? new Map()),
        ratings.get(person)!,
      )
      if (measured) out.push(measured)
    }
    return out
  })

// The ml-32m sample (`avaliacao/movielens.py`): 1,000 users drawn with a fixed seed, held out of the item-item
// neighbourhood and of the MovieLens tags, and measured like the Pessoas.

export const SEED = 27
export const SAMPLE_SIZE = Number(process.env['LAB_USERS'] ?? 1000)
/** The MovieLens dump's name in the versions manifest. */
const MOVIELENS_DUMP = 'ml-32m.zip'

/** Progress as Python's callback: (percent, message). */
export type Progress = (value: number, message: string) => Effect.Effect<void>

export interface Sample {
  readonly measured: ReadonlyArray<MeasuredPerson>
  readonly users: ReadonlySet<number>
  /** movieId → tconst. */
  readonly films: ReadonlyMap<number, string>
  /** The 4+ votes of the users outside the sample: films (sorted), then
   * (item index, user) pairs. */
  readonly votes: {
    readonly films: readonly string[]
    readonly items: Int32Array
    readonly users: Int32Array
  }
  /** `(film, ratings, high)` from the ratings outside the sample: each
   * film's base rate of 4+ (`altas_movielens`, #519). */
  readonly highShares: ReadonlyArray<readonly [string, number, number]>
  readonly sourceAndDate: readonly [string, string]
}

const isFile = (path: string) => existsSync(path) && statSync(path).isFile()

/** `versoes.fonte_e_data`: the dump's Fonte and date from the manifest. */
const sourceAndDate = (
  manifest: string,
  name: string,
): Effect.Effect<readonly [string, string], EngineError> =>
  Effect.try({
    try: () => {
      if (!existsSync(manifest))
        throw new Error(
          `[Errno 2] No such file or directory: ${pyReprStr(manifest)}`,
        )
      const dump = (
        JSON.parse(readFileSync(manifest, 'utf8')) as {
          dumps: Record<string, { source: unknown; date: unknown }>
        }
      ).dumps[name]
      if (dump === undefined) throw new Error(pyReprStr(name))
      if (!('source' in dump)) throw new Error("'source'")
      if (!('date' in dump)) throw new Error("'date'")
      return [String(dump.source), String(dump.date)] as const
    },
    catch: (error) =>
      engineError(
        'invalid_versions',
        `${manifest}: sem fonte e data de ${name} (${error instanceof Error ? error.message : String(error)})`,
      ),
  })

const int = (value: string): number => {
  const parsed = pyParseInt(value)
  if (parsed === null)
    throw pythonError(
      'ValueError',
      `invalid literal for int() with base 10: ${pyReprStr(value)}`,
    )
  return parsed
}

/** `datetime.fromtimestamp(t, UTC).isoformat()`. */
const isoInstant = (seconds: number): string => {
  const date = new Date(seconds * 1000)
  const year = date.getUTCFullYear()
  if (!(year >= 1 && year <= 9999))
    throw pythonError('ValueError', `year ${year} is out of range`)
  return `${date.toISOString().slice(0, 19)}+00:00`
}

/** Python's `str(exception)` for the `dados_invalidos` message. */
const reason = (error: unknown): string => {
  if (error instanceof CsvLineError) return error.message
  if (error instanceof Error)
    return error.message.replace(/^[A-Za-z]+Error: /, '')
  return String(error)
}

/** `_pessoa`: a sampled user cut like a Pessoa, with her ratings before
 * the cut kept for training. `ratings` maps film → (instant, rating), in
 * the order films first appeared. */
const sampledPerson = (
  user: number,
  ratings: ReadonlyMap<string, readonly [number, number]>,
  source: string,
): MeasuredPerson | null => {
  const person = `movielens:${user}`
  const dates = new Map(
    [...ratings].map(([film, [instant]]) => [film, isoInstant(instant)]),
  )
  const values = new Map(
    [...ratings].map(([film, [, rating]]) => [film, rating]),
  )
  const measured = split(person, dates, values)
  if (measured === null) return null
  const training: TrainingRating[] = []
  for (const [film, date] of dates)
    if (date < measured.cut) {
      const rating = values.get(film)!
      const day = date.slice(0, 10)
      training.push([
        factId('notas', person, film, pyFloat(rating), day, source),
        person,
        film,
        rating,
        day,
        source,
      ])
    }
  return { ...measured, cut: measured.cut.slice(0, 10), training }
}

const RATING_COLUMNS = ['userId', 'movieId', 'rating', 'timestamp'] as const

/** links.csv's movieId → tconst, and the users drawn from ratings.csv. */
const drawUsers = (linksCsv: string, ratingsCsv: string, seed: number) => {
  const films = new Map<number, string>()
  for (const [movieId, imdbId] of csvColumns(linksCsv, ['movieId', 'imdbId']))
    if (imdbId) films.set(int(movieId), `tt${imdbId}`)
  const ids = new Set<number>()
  for (const [userId] of csvColumns(ratingsCsv, RATING_COLUMNS))
    ids.add(int(userId))
  const sorted = [...ids].sort((a, b) => a - b)
  // Partial Fisher-Yates with xorshift32 keeps the holdout reproducible
  // across runs and independent of the order of the ratings CSV.
  const count = Math.min(SAMPLE_SIZE, sorted.length)
  let state = seed
  for (let i = 0; i < count; i++) {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    const j = i + Math.floor(((state >>> 0) / 2 ** 32) * (sorted.length - i))
    ;[sorted[i], sorted[j]] = [sorted[j]!, sorted[i]!]
  }
  const drawn = new Set(sorted.slice(0, count))
  return { films, drawn }
}

/** The 4+ votes outside the sample, (user, item) pairs in typed arrays
 * that grow. */
class OutsideVotes {
  private users = new Int32Array(1024)
  private items = new Int32Array(1024)
  private votes = 0

  push(user: number, item: number): void {
    if (this.votes === this.users.length) {
      const grownUsers = new Int32Array(this.votes * 2)
      grownUsers.set(this.users)
      this.users = grownUsers
      const grownItems = new Int32Array(this.votes * 2)
      grownItems.set(this.items)
      this.items = grownItems
    }
    this.users[this.votes] = user
    this.items[this.votes] = item
    this.votes += 1
  }

  pairs(films: readonly string[]): Sample['votes'] {
    return {
      films,
      items: this.items.slice(0, this.votes),
      users: this.users.slice(0, this.votes),
    }
  }
}

/** A sampled user's rating, unless she rated the film later. */
const keepLatest = (
  mine: Map<string, readonly [number, number]>,
  film: string,
  instant: number,
  rating: number,
) => {
  const before = mine.get(film)
  if (before === undefined || instant > before[0])
    mine.set(film, [instant, rating])
}

/** ratings.csv split: the drawn users' ratings, measured like Pessoas, and
 * everyone else's 4+ votes. */
const splitRatings = (
  ratingsCsv: string,
  drawing: ReturnType<typeof drawUsers>,
  sourceDate: readonly [string, string],
): Sample => {
  const { films, drawn } = drawing
  const imdbs = [...new Set(films.values())].sort((a, b) =>
    compareTuple([a], [b]),
  )
  const columns = new Map(imdbs.map((imdb, i) => [imdb, i]))
  const outside = new OutsideVotes()
  const rated = new Int32Array(imdbs.length)
  const high = new Int32Array(imdbs.length)
  const byUser = new Map<number, Map<string, readonly [number, number]>>()
  for (const [userId, movieId, rawRating, rawInstant] of csvColumns(
    ratingsCsv,
    RATING_COLUMNS,
  )) {
    const film = films.get(int(movieId))
    if (film === undefined) continue
    const user = int(userId)
    const rating = pyParseFloat(rawRating)
    if (drawn.has(user)) {
      const instant = int(rawInstant)
      let mine = byUser.get(user)
      if (mine === undefined) {
        mine = new Map()
        byUser.set(user, mine)
      }
      keepLatest(mine, film, instant, rating)
    } else {
      const column = columns.get(film)!
      rated[column]! += 1
      if (rating >= HIGH_RATING) {
        high[column]! += 1
        outside.push(user, column)
      }
    }
  }
  const measured: MeasuredPerson[] = []
  for (const user of [...byUser.keys()].sort((a, b) => a - b)) {
    const person = sampledPerson(user, byUser.get(user)!, sourceDate[0])
    if (person) measured.push(person)
  }
  return {
    measured,
    users: drawn,
    films,
    votes: outside.pairs(imdbs),
    highShares: imdbs.flatMap((film, i) =>
      rated[i]! > 0 ? [[film, rated[i]!, high[i]!] as const] : [],
    ),
    sourceAndDate: sourceDate,
  }
}

/** `ler`: the sample, or `null` when the Catalog has neither ratings.csv
 * nor links.csv. */
export const readSample = (
  folder: string,
  manifest: string,
  seed: number,
  progress: Progress,
): Effect.Effect<Sample | null, EngineError> =>
  Effect.gen(function* () {
    const ratingsCsv = join(folder, 'ratings.csv')
    const linksCsv = join(folder, 'links.csv')
    const hasRatings = isFile(ratingsCsv)
    const hasLinks = isFile(linksCsv)
    if (!hasRatings && !hasLinks) return null
    if (!hasRatings || !hasLinks)
      return yield* engineError(
        'invalid_data',
        `${folder}: são necessários ratings.csv e links.csv para avaliar o MovieLens`,
      )
    const sourceDate = yield* sourceAndDate(manifest, MOVIELENS_DUMP)
    const fail = (error: unknown) =>
      engineError('invalid_data', `${folder}: ${reason(error)}`)
    const drawing = yield* Effect.try({
      try: () => drawUsers(linksCsv, ratingsCsv, seed),
      catch: fail,
    })
    yield* progress(14, 'Separando as Notas de treino e da amostra')
    return yield* Effect.try({
      try: () => splitRatings(ratingsCsv, drawing, sourceDate),
      catch: fail,
    })
  })

const insertMany = (
  db: Connection,
  sql: string,
  rows: Iterable<ReadonlyArray<string | number>>,
): Effect.Effect<void, SqliteError> =>
  Effect.gen(function* () {
    for (const row of rows) yield* db.run(sql, ...row)
  })

/** The TEMP `vizinhos` from the votes outside the sample, only for films
 * someone uses as a seed. */
const sampleNeighbors = (db: Connection, sample: Sample, progress: Progress) =>
  Effect.gen(function* () {
    const seeds = new Set(
      (yield* db.all(
        'SELECT DISTINCT n.filme_id FROM notas_vigentes n JOIN filmes f ON f.id = n.filme_id WHERE n.nota >= 3',
      )).map((row) => text(row, 'filme_id')),
    )
    const { films, items, users } = sample.votes
    const rows = films.flatMap((film, i) => (seeds.has(film) ? [i] : []))
    const batches: Array<readonly [number, number]> = []
    const pairs = [
      ...computeNeighbors(films, items, users, {
        seeds: rows,
        onBatch: (done, total) => batches.push([done, total]),
      }),
    ]
    for (const [done, total] of batches)
      yield* progress(
        20 + Math.floor((14 * done) / total),
        'Calculando vizinhos sem os usuários sorteados',
      )
    yield* insertMany(
      db,
      'INSERT INTO vizinhos (fato_id, filme_id, vizinho_id, base, ambos, fonte, data) VALUES (?, ?, ?, ?, ?, ?, ?)',
      reviewFacts('vizinhos', pairs, sample.sourceAndDate),
    )
  })

/** The TEMP `tags_movielens` without the sampled users' tags. */
const sampleTags = (
  db: Connection,
  folder: string,
  sample: Sample,
  progress: Progress,
) =>
  Effect.gen(function* () {
    const tagsCsv = join(folder, 'tags.csv')
    if (!isFile(tagsCsv)) return
    yield* progress(34, 'Contando as tags dos usuários de treino')
    const counted = yield* Effect.try({
      try: () => {
        const lines = [...csvColumns(tagsCsv, ['userId', 'movieId', 'tag'])]
        const map = new Map(
          [...sample.films].map(([id, film]) => [String(id), film]),
        )
        return countTags(lines, map, sample.users)
      },
      catch: (error) =>
        engineError('invalid_data', `${tagsCsv}: ${reason(error)}`),
    })
    yield* insertMany(
      db,
      'INSERT INTO tags_movielens (fato_id, filme_id, tag, usuarios, fonte, data) VALUES (?, ?, ?, ?, ?, ?)',
      reviewFacts('tags_movielens', counted, sample.sourceAndDate),
    )
  })

/** The keys of the similarity's tables: a TEMP copy made with `AS SELECT` has none, and every similarity would then
 * walk whole tables. */
const SIMILARITY_KEYS = `
  CREATE UNIQUE INDEX temp.catalogo_por_tag ON tags_no_catalogo(fonte, tag);
  CREATE UNIQUE INDEX temp.normas_por_filme ON normas_tags_movielens(filme_id);
  CREATE UNIQUE INDEX temp.posicoes_por_filme ON posicoes_das_tags(fonte, filme_id, tag);
  CREATE UNIQUE INDEX temp.palavras_por_palavra ON palavras_tmdb_no_catalogo(palavra);
  CREATE INDEX temp.palavras_por_chave ON palavras_tmdb_no_catalogo(chave);
  CREATE UNIQUE INDEX temp.normas_palavras_por_filme ON normas_palavras_tmdb(filme_id);
`

/** `preparar`: TEMP `vizinhos` from the votes outside the sample (only for
 * films someone uses as a seed) and their base rates (`altas_movielens`), TEMP `tags_movielens` without the sampled
 * users, and a TEMP view of the taste neighbours' MovieLens ratings
 * without them either (#174): a sampled user would otherwise be his own
 * closest neighbour, held-out films included. Runs after the offline views, since the seeds come from
 * the TEMP `notas_vigentes`. The similarity's tag rarities and norms, and
 * the films' own tags for the Clima (#439), are computed again over those tags (#171: the top 5's similarity reads
 * them), with the rebuild's own step, into TEMP tables; the TMDB keywords'
 * rarities and norms (#1404) come out the same, into TEMP tables too. */
export const prepareSample = (
  db: Connection,
  folder: string,
  sample: Sample,
  progress: Progress,
): Effect.Effect<void, EngineError | SqliteError, Environment | DataStore> =>
  Effect.gen(function* () {
    yield* db.exec(
      'CREATE TEMP TABLE usuarios_sorteados (usuario INTEGER PRIMARY KEY)',
    )
    yield* insertMany(
      db,
      'INSERT INTO usuarios_sorteados VALUES (?)',
      [...sample.users].map((user) => [user]),
    )
    yield* db.exec(`
      CREATE TEMP VIEW notas_gosto_movielens AS
      SELECT g.* FROM main.notas_gosto_movielens g
      WHERE g.usuario NOT IN (SELECT usuario FROM usuarios_sorteados)
    `)
    yield* db.exec(`
      CREATE TEMP TABLE vizinhos AS SELECT * FROM main.vizinhos WHERE 0;
      CREATE INDEX temp.vizinhos_por_filme ON vizinhos(filme_id);
    `)
    yield* sampleNeighbors(db, sample, progress)
    yield* db.exec(
      `CREATE TEMP TABLE altas_movielens AS SELECT * FROM main.altas_movielens WHERE 0;
       CREATE INDEX temp.altas_por_filme ON altas_movielens(filme_id);`,
    )
    yield* insertMany(
      db,
      'INSERT INTO altas_movielens VALUES (?, ?, ?)',
      sample.highShares,
    )
    yield* db.exec(`
      CREATE TEMP TABLE tags_movielens AS SELECT * FROM main.tags_movielens WHERE 0;
      CREATE INDEX temp.tags_por_tag ON tags_movielens(tag);
    `)
    yield* sampleTags(db, folder, sample, progress)
    yield* db.exec(`
      CREATE UNIQUE INDEX temp.tags_por_filme ON tags_movielens(filme_id, tag);
      CREATE TEMP TABLE tags_no_catalogo AS SELECT * FROM main.tags_no_catalogo WHERE 0;
      CREATE TEMP TABLE normas_tags_movielens AS SELECT * FROM main.normas_tags_movielens WHERE 0;
      CREATE TEMP TABLE posicoes_das_tags AS SELECT * FROM main.posicoes_das_tags WHERE 0;
      CREATE TEMP TABLE palavras_tmdb_no_catalogo AS SELECT * FROM main.palavras_tmdb_no_catalogo WHERE 0;
      CREATE TEMP TABLE normas_palavras_tmdb AS SELECT * FROM main.normas_palavras_tmdb WHERE 0;
      CREATE TEMP TABLE filmes_na_vizinhanca (filme_id TEXT PRIMARY KEY) WITHOUT ROWID;
    `)
    yield* similarity.load(db)
    yield* db.exec(SIMILARITY_KEYS)
  })
