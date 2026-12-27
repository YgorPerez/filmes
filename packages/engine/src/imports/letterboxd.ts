import { Effect } from 'effect'
import { DataStore, type Author } from '../data/DataStore.ts'
import {
  readMarkdown,
  writeMarkdown,
  isMapping,
  pyIterate,
  pyStrValue,
  type YamlMapping,
  type YamlValue,
  isPyFloat,
  isPyInt,
  pyTruthy,
  yamlToJson,
} from '../data/yaml.ts'
import {
  type EngineError,
  engineError,
  type Environment,
} from '../runtime/EngineError.ts'
import {
  attempt,
  inCatalog,
  storedImports,
  storeImport,
  withCatalogTitles,
  withLatestWatchlist,
  tasteChange,
  tasteSnapshot,
  type TasteChange,
} from './stored.ts'
import { basename } from 'node:path'
import {
  factId,
  pyFloat,
  pyInt,
  type PyValue,
  casefold,
  isalnum,
  letterboxdSlug,
  pyStrip,
} from '../compat/text.ts'
import type { GitError } from '../data/git.ts'
import { readPeople, resolvePerson } from '../people/people.ts'
import type { Person } from '../people/Person.ts'
import { Run, AccountAccess } from '../runtime/Run.ts'
import {
  Sqlite,
  type Connection,
  type SqliteError,
  type Row,
} from '../sqlite/Sqlite.ts'
import { field, truthy } from '../sources/Source.ts'
import { TMDB_ATTRIBUTION, Tmdb, type TmdbMovie } from '../sources/Tmdb.ts'
import { joinTitles, titlesToJoin } from '../catalog/additions.ts'
import {
  filmKey,
  hasLetterboxdWatchlist,
  readLetterboxdExport,
  rowDay,
  rowViewing,
  rowKey,
  RSS_FILE,
  type LetterboxdRow,
  fetchLetterboxdRss,
  letterboxdRssUrl,
  readLetterboxdRss,
  RSS_ORIGIN,
  NETFLIX_KIND,
  readNetflixHistory,
} from './backups.ts'
import { readTvTimeBackup, TVTIME_KIND } from './tvtime-backup.ts'
import { CSV_KIND, csvLetterboxdRows, decodeCsvDocument } from './ratings.ts'

// What the Letterboxd resolution keeps in filmes-dados: `imports/ letterboxd.md` (`importar/decisoes.py`).
//
// The rebuild redoes the Wikidata lookup from the local Catalog. To repeat the result offline, it reads here TMDB's
// answers and the Dono's decisions, one entry per pair (Name, Year). The search's candidates stay in the source
// cache.
//
//     status: tmdb         TMDB found one film by the title; `film` is the tconst
//                          (with `tmdb` when it came from the TMDB id the RSS gave)
//     status: miniseries   TMDB's series with the title has more votes than the films
//     status: pending      TMDB did not find one film with an IMDb id
//     status: confirmed    the Dono said which film it is (`film`)
//     status: discarded    the Dono said it is not a film, or to ignore it (`discard_reason`)
//
// The last two come before anything, Wikidata included. Each entry is kept as read (its keys in order, the queue's
// `source`, `kind` and `input` too) and written back as it was.

export const RESOLUTIONS_PATH = 'imports/letterboxd.md'

const BODY =
  'Resoluções do import do Letterboxd que não saem do Wikidata: os IDs resolvidos e as\n' +
  'decisões do Dono na fila. `reconstruir` lê este arquivo; os comandos `importar` e `fila` o escrevem.\n'

/** One entry, by its film key (`id`). */
export type Resolution = YamlMapping
export type Resolutions = Map<string, Resolution>

/** `decisao["situacao"]`, or undefined. */
export const statusOf = (
  resolution: Resolution | undefined,
): string | undefined => {
  const status = resolution?.get('status')
  return typeof status === 'string' ? status : undefined
}

/** `decisao.get(key)` as Python's `str()` would show it, null when absent
 * or None. */
export const textField = (
  resolution: Resolution,
  key: string,
): string | null => {
  const value = resolution.get(key)
  return value === undefined || value === null ? null : pyStrValue(value)
}

/** Every entry, by id (`decisoes.ler`). */
export const readResolutions: Effect.Effect<
  Resolutions,
  EngineError,
  DataStore
> = Effect.gen(function* () {
  if ((yield* (yield* DataStore).read(RESOLUTIONS_PATH)) === null)
    return new Map()
  const { frontmatter } = yield* readMarkdown(RESOLUTIONS_PATH)
  const films: YamlValue =
    (isMapping(frontmatter) && frontmatter.get('films')) || []
  const resolutions: Resolutions = new Map()
  for (const entry of pyIterate(films))
    if (isMapping(entry))
      resolutions.set(pyStrValue(entry.get('id') ?? null), entry)
  return resolutions
})

/** Code point order, as Python sorts str. */
const byCodePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/** Writes every entry, by id (`decisoes.salvar`). */
export const saveResolutions = (
  resolutions: Resolutions,
): Effect.Effect<void, EngineError, DataStore> =>
  Effect.gen(function* () {
    const films = [...resolutions.keys()]
      .sort(byCodePoint)
      .map((id) => resolutions.get(id) ?? null)
    yield* writeMarkdown(RESOLUTIONS_PATH, new Map([['films', films]]), BODY)
  })

// The Letterboxd import (`importar/letterboxd.py`): from a Pessoa's export (or the RSS copies #100 keeps) to Fatos
// in the database.
//
// The resolution chain of each film (Name, Year):
//
// 1. The Dono's decision in the queue (`confirmed` or `discarded` in
//    imports/letterboxd.md).
// 2. When the RSS gave the TMDB id: the Wikidata item with that id in P4947,
//    or TMDB's answer for that id recorded in imports/letterboxd.md.
// 3. Wikidata: `slug(Name)` and `slug(Name)-Year` in P6127, taking the item
//    whose earliest P577 falls in Year ± 1; on a tie, the slug with the year
//    wins. An item with only a TMDB series id is a miniseries and goes.
// 4. TMDB, as imports/letterboxd.md recorded its last answer.
// 5. The rest waits in the queue.
//
// `importLetterboxd` asks TMDB for what reaches step 4 and records the answers. `loadLetterboxd` (the rebuild, and
// every change to an import) only reads what is recorded, offline.
//
// Fatos, all with a `letterboxd:...` fato_id and Fonte "Letterboxd de <name>": Nota (ratings, and the diary's and
// review's Nota on the day she watched), Já visto (watched and diary), Declarado específico (each review's text and
// each tag, dated the day she watched) and watchlist. The RSS gives only Já visto and Nota, with Fonte "RSS do
// Letterboxd de <name>". The fato_id does not depend on the origin: the same diary entry in the RSS and in the ZIP
// is one Fato, and the ZIP's Fonte wins.

/** The kinds of a Pessoa's `imports:` records this module reads. */
export const LETTERBOXD_KIND = 'letterboxd'
export const LETTERBOXD_RSS_KIND = 'letterboxd-rss'

/** How a film was resolved (`caminho` in the database). */
export const RESOLUTION_PATHS = ['wikidata', 'tmdb', 'manual'] as const
export type ResolutionPath = (typeof RESOLUTION_PATHS)[number]

/** The tables with the import's Fatos, by their database names. */
const FACT_TABLES = ['notas', 'ja_visto', 'declarados', 'watchlist'] as const

/** How the `fato_id` of the Fatos this loader writes starts: its own, the
 * TV Time import's (#300), the generic CSV's (#645) and the Netflix
 * history's (#644), whose films go through the same chain. */
const FACT_KINDS = [
  LETTERBOXD_KIND,
  TVTIME_KIND,
  CSV_KIND,
  NETFLIX_KIND,
] as const
type FactTable = (typeof FACT_TABLES)[number]

/** A film's state in `itens_letterboxd.situacao` (the database's values). */
type ItemStatus = 'resolvido' | 'descartado' | 'fila'

interface Outcome {
  readonly status: ItemStatus
  readonly path: ResolutionPath | null
  readonly filmId: string | null
  readonly reason: string | null
  readonly tmdbId: string | null
}

const outcome = (
  status: ItemStatus,
  fields: Partial<Omit<Outcome, 'status'>> = {},
): Outcome => ({
  status,
  path: fields.path ?? null,
  filmId: fields.filmId ?? null,
  reason: fields.reason ?? null,
  tmdbId: fields.tmdbId ?? null,
})

type Services = Environment | Sqlite | Run

/** Python's `if decisao` on a decision. */
const present = (
  resolution: Resolution | undefined,
): resolution is Resolution => resolution !== undefined && resolution.size > 0

const asText = (value: unknown): string | null =>
  typeof value === 'string' ||
  typeof value === 'number' ||
  typeof value === 'bigint'
    ? String(value)
    : null

// --- the chain ----------------------------------------------------------------

/** The film a TMDB id gives offline: by Wikidata's P4947 when it points to
 * one tconst, or by TMDB's answer for that same id (`pelo_id_do_tmdb`). */
const byTmdbId = (
  db: Connection,
  tmdbId: string,
  resolution: Resolution | undefined,
): Effect.Effect<Outcome | null, SqliteError> =>
  Effect.gen(function* () {
    const rows = yield* db.all(
      `SELECT imdb FROM slugs_letterboxd WHERE tmdb = ? AND imdb IS NOT NULL
       UNION SELECT i.valor FROM metadados_wikidata t
       CROSS JOIN metadados_wikidata i ON i.item = t.item AND i.propriedade = 'P345'
       WHERE t.propriedade = 'P4947' AND t.valor = ?
       ORDER BY 1`,
      tmdbId,
      tmdbId,
    )
    const imdbs = new Set(rows.map((row) => asText(row.imdb)))
    const [only] = imdbs
    if (imdbs.size === 1 && only !== undefined && only !== null)
      return outcome('resolvido', { path: 'wikidata', filmId: only })
    if (
      present(resolution) &&
      statusOf(resolution) === 'tmdb' &&
      (textField(resolution, 'tmdb') ?? 'None') === tmdbId
    )
      return outcome('resolvido', {
        path: 'tmdb',
        filmId: textField(resolution, 'film'),
      })
    return null
  })

/** Wikidata's P6127 within Year ± 1; on a tie, the slug with the year. */
const byWikidata = (
  db: Connection,
  name: string,
  year: number,
): Effect.Effect<Outcome | null, SqliteError> =>
  Effect.gen(function* () {
    const base = letterboxdSlug(name)
    if (!base) return null
    const withYear = `${base}-${year}`
    const rows = yield* db.all(
      `SELECT slug, item, imdb, tmdb, tmdb_serie FROM slugs_letterboxd
       WHERE slug IN (?, ?) AND ano BETWEEN ? AND ? ORDER BY item`,
      base,
      withYear,
      year - 1,
      year + 1,
    )
    let items = new Map(rows.map((row) => [row.item, row]))
    if (items.size > 1)
      items = new Map(
        rows
          .filter((row) => row.slug === withYear)
          .map((row) => [row.item, row]),
      )
    if (items.size !== 1) return null
    const [item] = items.values()
    if (item === undefined) return null
    if (item.tmdb_serie && !item.tmdb)
      return outcome('descartado', {
        path: 'wikidata',
        reason: `minissérie (${asText(item.item)} só tem ID de série no TMDB)`,
      })
    if (item.imdb)
      return outcome('resolvido', {
        path: 'wikidata',
        filmId: asText(item.imdb),
      })
    return outcome('fila', { tmdbId: asText(item.tmdb) })
  })

const NO_YEAR = 'o export não traz o ano do filme'
const MINISERIES =
  'minissérie (no TMDB, a série com esse título tem mais votos que qualquer filme)'
/** Said to the Dono in the Fila: what she does, not which source failed
 * (#1292). */
const NOT_ASKED =
  'Não achamos este filme sozinhos. Busque o título ou cole o link do IMDb.'
/** What the Fila stored before #1292 for a film neither source found; it
 * lives on in the Dono's data, so it is read as NOT_ASKED (#1296). */
const NOT_FOUND_BEFORE = 'nem o Wikidata nem o TMDB acharam o filme'
const pendingReason = (stored: string | null): string | null =>
  stored === NOT_FOUND_BEFORE ? NOT_ASKED : stored

/** Resolves offline: the Dono, the TMDB id, Wikidata, what TMDB already
 * answered, the queue (`resolver`). */
const resolve = (
  db: Connection,
  name: string,
  year: number | null,
  resolution: Resolution | undefined,
  tmdbId: string | null = null,
): Effect.Effect<Outcome, SqliteError> =>
  Effect.gen(function* () {
    const status = present(resolution) ? statusOf(resolution) : undefined
    if (status === 'confirmed' && resolution)
      return outcome('resolvido', {
        path: 'manual',
        filmId: textField(resolution, 'film'),
      })
    if (status === 'discarded' && resolution) {
      const reason = resolution.get('discard_reason')
      return outcome('descartado', {
        path: 'manual',
        reason:
          reason !== undefined && pyTruthy(reason)
            ? textField(resolution, 'discard_reason')
            : 'descartado pelo Dono',
      })
    }
    if (tmdbId) {
      const found = yield* byTmdbId(db, tmdbId, resolution)
      if (found) return found
    }
    if (year === null) return outcome('fila', { reason: NO_YEAR })
    const found = yield* byWikidata(db, name, year)
    if (found && found.status !== 'fila') return found
    const itemTmdb = found ? found.tmdbId : null
    if (status === 'tmdb' && resolution)
      return outcome('resolvido', {
        path: 'tmdb',
        filmId: textField(resolution, 'film'),
      })
    if (status === 'miniseries')
      return outcome('descartado', { path: 'tmdb', reason: MINISERIES })
    if (status === 'pending' && resolution)
      return outcome('fila', {
        reason: pendingReason(textField(resolution, 'discard_reason')),
        tmdbId: itemTmdb,
      })
    return outcome('fila', { reason: NOT_ASKED, tmdbId: itemTmdb })
  })

// --- TMDB ---------------------------------------------------------------------

/** A title without case, accents or punctuation. */
const titleKey = (title: string): string =>
  Array.from(casefold(title).normalize('NFKD'))
    .filter((char) => isalnum(char))
    .join('')

const sameTitle = (
  name: string,
  result: unknown,
  ...fields: string[]
): boolean => {
  const wanted = titleKey(name)
  return (
    wanted !== '' &&
    fields.some((key) => {
      const value = field(result, key)
      return wanted === titleKey(truthy(value) ? String(value) : '')
    })
  )
}

const votes = (result: unknown): number => {
  const count = field(result, 'vote_count')
  return truthy(count) ? Number(count) : 0
}

/** A short film: under 40 minutes and 10 votes. */
const SHORT_MINUTES = 40
const SHORT_VOTES = 10

type TmdbService = Tmdb['Service']
type SourceError = EngineError | SqliteError

/** A TMDB film search: the results, or undefined with no answer. */
type MovieSearch = (
  title: string,
  year: number,
) => Effect.Effect<ReadonlyArray<unknown> | undefined, SourceError, Run>

/** The films titled as the name, in the year, then in year ± 1; null when
 * the search stopped answering (`filmes_com_mesmo_titulo`). */
const moviesTitled = (
  search: MovieSearch,
  name: string,
  year: number,
): Effect.Effect<unknown[] | null, SourceError, Run> =>
  Effect.gen(function* () {
    for (const years of [[year], [year - 1, year + 1]]) {
      const same = new Map<unknown, unknown>()
      for (const tried of years) {
        const results = yield* search(name, tried)
        if (results === undefined) return null
        for (const film of results)
          if (sameTitle(name, film, 'title', 'original_title'))
            same.set(field(film, 'id'), film)
      }
      if (same.size > 0) return [...same.values()]
    }
    return []
  })

/** A TMDB search result as the queue shows it (`candidato`). */
export interface QueueCandidate {
  readonly tmdb: unknown
  readonly title: unknown
  readonly originalTitle: unknown
  readonly year: number | null
  readonly link: string
  /** The poster's URL, when the search gave one. */
  readonly poster: string | null
  /** TMDB's synopsis, in the language of the search, when it gave one. */
  readonly overview: string | null
}

const TMDB_POSTERS = 'https://image.tmdb.org/t/p/w185'

const queueCandidate = (result: unknown): QueueCandidate => {
  const released = field(result, 'release_date')
  const head = (truthy(released) ? String(released) : '').slice(0, 4)
  const id = field(result, 'id')
  const poster = field(result, 'poster_path')
  const overview = field(result, 'overview')
  return {
    tmdb: id,
    title: field(result, 'title') ?? null,
    originalTitle: field(result, 'original_title') ?? null,
    year: /^[0-9]+$/.test(head) ? Number(head) : null,
    link: `https://www.themoviedb.org/movie/${String(id)}`,
    poster:
      typeof poster === 'string' && poster !== ''
        ? `${TMDB_POSTERS}${poster}`
        : null,
    overview:
      typeof overview === 'string' && overview.trim() !== ''
        ? overview.trim()
        : null,
  }
}

/** The candidates without the shorts, when any is left; null when TMDB
 * stopped answering. The runtime is asked only for those with few votes. */
const withoutShorts = (
  tmdb: TmdbService,
  candidates: unknown[],
): Effect.Effect<unknown[] | null, SourceError, Run> =>
  Effect.gen(function* () {
    if (candidates.length < 2) return candidates
    const features = []
    for (const film of candidates) {
      if (votes(film) < SHORT_VOTES) {
        const runtime = yield* tmdb.runtime(
          field(film, 'id') as string | number,
        )
        if (runtime === undefined && (yield* tmdb.searchDisabled)) return null
        if (runtime && runtime < SHORT_MINUTES) continue
      }
      features.push(film)
    }
    return features.length > 0 ? features : candidates
  })

/** The fields every recorded answer starts with (`_decisao`). */
const answerBase = (
  name: string,
  year: number | null,
  today: string,
): [string, YamlValue][] => [
  ['id', filmKey(name, year)],
  ['name', name],
  ['year', year === null ? null : pyInt(year)],
  ['date', today],
]

/** The decision TMDB's search gives the film, or null when TMDB did not
 * answer (`consultar_tmdb`).
 *
 * It takes one film with the same title (ignoring case, accents and
 * punctuation), first in the year, then in year ± 1. A short with almost no
 * votes leaves the candidates when another is left. A series with the title
 * in the year and more votes than every film is a miniseries. More than one
 * film goes to the queue with the candidates. */
const askTmdb = (
  tmdb: TmdbService,
  name: string,
  year: number,
  tmdbId: string | null,
): Effect.Effect<Resolution | null, SourceError, Run> =>
  Effect.gen(function* () {
    const base = answerBase(name, year, (yield* Run).today)
    const answer = (...more: [string, YamlValue][]) =>
      new Map([...base, ...more])
    if (tmdbId) {
      const imdb = yield* tmdb.imdbId(tmdbId)
      if (imdb) return answer(['status', 'tmdb'], ['film', imdb])
      if (yield* tmdb.searchDisabled) return null
    }
    const titled = yield* moviesTitled(tmdb.movies, name, year)
    if (titled === null) return null
    const same = yield* withoutShorts(tmdb, titled)
    if (same === null) return null
    const series = yield* tmdb.series(name, year)
    if (series === undefined) return null
    const seriesVotes = series
      .filter((s) => sameTitle(name, s, 'name', 'original_name'))
      .map(votes)
    if (
      seriesVotes.length > 0 &&
      Math.max(...seriesVotes) > Math.max(-1, ...same.map(votes))
    )
      return answer(['status', 'miniseries'])
    const [only] = same
    if (same.length === 1) {
      const imdb = yield* tmdb.imdbId(field(only, 'id') as string | number)
      if (imdb) return answer(['status', 'tmdb'], ['film', imdb])
      if (yield* tmdb.searchDisabled) return null
      return answer(
        ['status', 'pending'],
        ['discard_reason', 'o TMDB achou o filme, mas sem ID do IMDb'],
      )
    }
    if (same.length > 0)
      return answer(
        ['status', 'pending'],
        ['discard_reason', 'o TMDB achou mais de um filme com esse título'],
      )
    return answer(['status', 'pending'], ['discard_reason', NOT_ASKED])
  })

/** The decision the RSS's TMDB id gives the film, or null without a tconst
 * or an answer (`consultar_id_do_tmdb`). */
const askTmdbId = (
  tmdb: TmdbService,
  name: string,
  year: number | null,
  tmdbId: string,
): Effect.Effect<Resolution | null, SourceError, Run> =>
  Effect.gen(function* () {
    const imdb = yield* tmdb.imdbId(tmdbId)
    if (!imdb) return null
    return new Map<string, YamlValue>([
      ...answerBase(name, year, (yield* Run).today),
      ['status', 'tmdb'],
      ['film', imdb],
      ['tmdb', tmdbId],
    ])
  })

/** Python's `!=` between a recorded value and a new one. */
const differs = (
  recorded: YamlValue | undefined,
  value: YamlValue,
): boolean => {
  const number = (v: YamlValue | undefined) =>
    isPyInt(v)
      ? Number(v.int)
      : isPyFloat(v)
        ? v.float
        : typeof v === 'boolean'
          ? Number(v)
          : undefined
  const a = number(recorded)
  const b = number(value)
  if (a !== undefined || b !== undefined) return a !== b
  return (recorded ?? null) !== value
}

/** Asks TMDB for what the offline chain leaves in the queue and records the
 * answers in imports/letterboxd.md (`_registrar_respostas_do_tmdb`).
 * Returns the decisions and whether TMDB answered anything. */
export const recordTmdbAnswers = (
  db: Connection,
  rows: readonly LetterboxdRow[],
): Effect.Effect<
  { readonly resolutions: Resolutions; readonly usedTmdb: boolean },
  SourceError,
  Services | Tmdb | DataStore
> =>
  Effect.gen(function* () {
    const resolutions = yield* readResolutions
    const tmdb = yield* Tmdb
    let usedTmdb = false
    let changed = false
    const titled = yield* withCatalogTitles(db, rows)
    for (const [id, filmRows] of byFilm(titled)) {
      const [row] = filmRows
      if (row === undefined) continue
      const tmdbId = tmdbIdOf(filmRows)
      const resolution = resolutions.get(id)
      const status = present(resolution) ? statusOf(resolution) : undefined
      let answer: Resolution | null = null
      const byOwner = status === 'confirmed' || status === 'discarded'
      if (tmdbId && !byOwner && !(yield* byTmdbId(db, tmdbId, resolution)))
        answer = yield* askTmdbId(tmdb, row.name, row.year, tmdbId)
      if (answer === null) {
        const found = yield* resolve(db, row.name, row.year, resolution, tmdbId)
        if (found.status !== 'fila' || row.year === null) continue
        answer = yield* askTmdb(tmdb, row.name, row.year, found.tmdbId)
      }
      if (answer !== null) {
        usedTmdb = true
        const fresh = answer
        if (
          !present(resolution) ||
          [...fresh].some(
            ([key, value]) =>
              key !== 'date' && differs(resolution.get(key), value),
          )
        ) {
          resolutions.set(id, fresh)
          changed = true
        }
      }
    }
    if (changed) yield* saveResolutions(resolutions)
    return { resolutions, usedTmdb }
  })

// --- the load -----------------------------------------------------------------

/** The rows by film, in the order they first appear (`_por_filme`); a row
 * that names its tconst needs no resolution and stays out. */
const byFilm = (
  rows: readonly LetterboxdRow[],
): Map<string, LetterboxdRow[]> => {
  const films = new Map<string, LetterboxdRow[]>()
  for (const row of rows) {
    if (row.imdb) continue
    const key = rowKey(row)
    const list = films.get(key)
    if (list) list.push(row)
    else films.set(key, [row])
  }
  return films
}

/** The TMDB id some row of the film has (only the RSS has it). */
const tmdbIdOf = (rows: readonly LetterboxdRow[]): string | null =>
  rows.find((row) => row.tmdb)?.tmdb ?? null

/** The rows of the Pessoa's ZIPs, then those of her RSS copies, so the
 * ZIP's Fonte wins on a repeated Fato (`linhas_da_pessoa`), then those of
 * her TV Time backups (#300), of her generic CSVs (#645), each file
 * name's newest, and of her newest Netflix history (#644), which holds
 * every viewing of the profile. The watchlist is the latest ZIP's that has
 * one (`withLatestWatchlist`), and the latest backup's. */
export const personLetterboxdRows = (
  person: Person,
): Effect.Effect<LetterboxdRow[], EngineError, Environment | DataStore> =>
  Effect.gen(function* () {
    const zips = yield* storedImports(
      person,
      LETTERBOXD_KIND,
      (path, content) =>
        attempt(() => ({
          rows: readLetterboxdExport(basename(path), content),
          hasWatchlist: hasLetterboxdWatchlist(content),
        })),
    )
    const feeds = yield* storedImports(
      person,
      LETTERBOXD_RSS_KIND,
      (path, content) =>
        attempt(() => readLetterboxdRss(basename(path), content)),
    )
    const backups = yield* storedImports(person, TVTIME_KIND, (path, content) =>
      attempt(() => ({
        rows: readTvTimeBackup(basename(path), content),
        hasWatchlist: true,
      })),
    )
    const csvs = yield* storedImports(person, CSV_KIND, (path, content) =>
      attempt(() => decodeCsvDocument(basename(path), content)),
    )
    const netflix = yield* storedImports(
      person,
      NETFLIX_KIND,
      (path, content) =>
        attempt(() => readNetflixHistory(basename(path), content).rows),
    )
    const isWatchlist = (row: LetterboxdRow) => row.file === 'watchlist'
    return [
      ...withLatestWatchlist(zips, isWatchlist),
      ...feeds.flat(),
      ...withLatestWatchlist(backups, isWatchlist),
      ...(yield* attempt(() => csvLetterboxdRows(csvs))),
      ...(netflix.at(-1) ?? []),
    ]
  })

/** Inserts one Letterboxd Fato of the film, its `fato_id` from the values. */
const factInserter =
  (db: Connection, slug: string, source: string, film: string, kind: string) =>
  (
    table: FactTable,
    columns: readonly string[],
    values: readonly PyValue[],
  ) => {
    const id = factId(kind, table, slug, film, ...values)
    const target = table === 'declarados' ? 'alvo' : 'filme_id'
    const params = values.map((v) =>
      typeof v === 'object' && v !== null
        ? 'float' in v
          ? v.float
          : v.int
        : v,
    )
    return Effect.as(
      db.run(
        `INSERT INTO ${table} (fato_id, pessoa, ${target}, fonte, ${columns.join(', ')}) ` +
          `VALUES (?, ?, shown_title(?), ?, ${columns.map(() => '?').join(', ')}) ON CONFLICT(fato_id) DO NOTHING`,
        id,
        slug,
        film,
        source,
        ...params.map((p) => (typeof p === 'boolean' ? Number(p) : p)),
      ),
      id,
    )
  }

/** Marks a Já visto as an Assistida on `day` (#609). A watched.csv line of
 * the same day has the same `fato_id`, so the mark goes on whichever came
 * first; a Rewatch flag is never taken back. */
const markViewing = (
  db: Connection,
  id: string,
  day: string,
  rewatch: boolean,
) =>
  db.run(
    'UPDATE ja_visto SET assistida = ?, reprise = max(reprise, ?) WHERE fato_id = ?',
    day,
    rewatch ? 1 : 0,
    id,
  )

const insertFacts = (
  db: Connection,
  slug: string,
  source: string,
  film: string,
  row: LetterboxdRow,
): Effect.Effect<void, SqliteError> =>
  Effect.gen(function* () {
    const insert = factInserter(
      db,
      slug,
      source,
      film,
      row.factKind ?? LETTERBOXD_KIND,
    )
    if (row.file === 'watchlist') {
      yield* insert('watchlist', ['data'], [row.date])
      return
    }
    if (row.file === 'ratings') {
      if (row.rating !== null)
        yield* insert(
          'notas',
          ['data', 'nota'],
          [row.date, pyFloat(row.rating)],
        )
      return
    }
    const day = rowDay(row)
    const seen = yield* insert('ja_visto', ['data', 'tipo'], [day, 'declarado'])
    const viewing = rowViewing(row)
    if (viewing !== null)
      yield* markViewing(db, seen, viewing, row.rewatch === true)
    if (
      (row.file === 'diary' ||
        row.file === 'reviews' ||
        row.file === RSS_FILE) &&
      row.rating !== null
    )
      yield* insert('notas', ['data', 'nota'], [day, pyFloat(row.rating)])
    const said = [
      ...(row.review ? [row.review] : []),
      ...row.tags.map((t) => `tag: ${t}`),
    ]
    for (const text of said)
      yield* insert(
        'declarados',
        ['data', 'especifico', 'rotulo', 'texto'],
        [day, pyInt(1), row.name, text],
      )
  })

/** The Nota the file gave the film, the most recent one, for the queue to
 * show (#932): the ratings file's, or a diary entry's. Null without one. */
const latestRating = (rows: readonly LetterboxdRow[]) =>
  rows
    .filter(
      (row): row is LetterboxdRow & { rating: number } =>
        row.rating !== null && row.file !== 'watchlist',
    )
    .toSorted((a, b) => rowDay(a).localeCompare(rowDay(b)))
    .at(-1) ?? null

/** Where a queued film's Nota came from, as the queue names it: the RSS
 * is Letterboxd's too. */
const ratingSource = (origin: string) =>
  origin === RSS_ORIGIN ? 'Letterboxd' : origin

const loadPerson = (
  db: Connection,
  person: Person,
  given: readonly LetterboxdRow[],
  resolutions: Resolutions,
): Effect.Effect<void, SqliteError> =>
  Effect.gen(function* () {
    const rows = yield* withCatalogTitles(db, given)
    for (const [id, filmRows] of byFilm(rows)) {
      const [first] = filmRows
      if (first === undefined) continue
      const rated = latestRating(filmRows)
      const r = yield* resolve(
        db,
        first.name,
        first.year,
        resolutions.get(id),
        tmdbIdOf(filmRows),
      )
      yield* db.run(
        `INSERT INTO itens_letterboxd (pessoa, id, nome, ano, situacao, caminho, filme_id, razao, nota, fonte_nota)
         VALUES (?, ?, ?, ?, ?, ?, shown_title(?), ?, ?, ?)`,
        person.slug,
        id,
        first.name,
        first.year,
        r.status,
        r.path,
        r.filmId,
        r.reason,
        rated === null ? null : rated.rating,
        rated === null ? null : ratingSource(rated.origin),
      )
      if (r.status === 'resolvido' && r.filmId !== null)
        for (const row of filmRows)
          yield* insertFacts(
            db,
            person.slug,
            `${row.origin} de ${person.name}`,
            r.filmId,
            row,
          )
    }
    yield* loadNamedFilms(db, person, rows)
  })

/** The Fatos of the rows that name their tconst, when the Catálogo has the
 * film; the others stay out, as in the IMDb import. */
const loadNamedFilms = (
  db: Connection,
  person: Person,
  rows: readonly LetterboxdRow[],
): Effect.Effect<void, SqliteError> =>
  Effect.gen(function* () {
    const known = new Map<string, boolean>()
    for (const row of rows) {
      if (!row.imdb) continue
      let catalogued = known.get(row.imdb)
      if (catalogued === undefined) {
        catalogued = yield* inCatalog(db, row.imdb)
        known.set(row.imdb, catalogued)
      }
      if (catalogued)
        yield* insertFacts(
          db,
          person.slug,
          `${row.origin} de ${person.name}`,
          row.imdb,
          row,
        )
    }
  })

/** Redoes every Pessoa's Letterboxd Fatos in the database, offline
 * (`carregar`): the rebuild, and every change to an import. */
export const loadLetterboxd = (
  db: Connection,
  resolutions?: Resolutions,
): Effect.Effect<void, EngineError | SqliteError, Environment | DataStore> =>
  Effect.gen(function* () {
    for (const table of FACT_TABLES)
      for (const kind of FACT_KINDS)
        yield* db.run(`DELETE FROM ${table} WHERE fato_id LIKE '${kind}:%'`)
    yield* db.run('DELETE FROM itens_letterboxd')
    const decided = resolutions ?? (yield* readResolutions)
    for (const person of yield* readPeople) {
      const rows = yield* personLetterboxdRows(person)
      if (rows.length > 0) yield* loadPerson(db, person, rows, decided)
    }
  })

/** The tconsts her rows name or were resolved to, for what the Catálogo
 * lacks to join it. */
export const letterboxdTconsts = (db: Connection, person: Person) =>
  Effect.gen(function* () {
    const named = (yield* personLetterboxdRows(person)).flatMap(({ imdb }) =>
      imdb ? [imdb] : [],
    )
    const resolved = yield* db.all(
      `SELECT DISTINCT filme_id FROM itens_letterboxd
       WHERE pessoa = ? AND situacao = 'resolvido' AND filme_id IS NOT NULL
       ORDER BY filme_id`,
      person.slug,
    )
    return [...named, ...resolved.map((row) => String(row.filme_id))]
  })

/** `loadLetterboxd` after an import of `slug`, once the titles her files
 * name are in the Catálogo. A Fato of a film resolved by its title does not
 * wait for the film, so the load comes first and says which those are. */
export const loadJoining = (
  db: Connection,
  slug: string,
  resolutions: Resolutions,
): Effect.Effect<
  void,
  EngineError | SqliteError,
  Services | Tmdb | DataStore
> =>
  Effect.gen(function* () {
    yield* loadLetterboxd(db, resolutions)
    const person = yield* resolvePerson(slug)
    const titles = yield* titlesToJoin(yield* letterboxdTconsts(db, person))
    if ((yield* joinTitles(db, titles)) > 0)
      yield* loadLetterboxd(db, resolutions)
  })

/** `loadLetterboxd` in its own write: what the app runs on start (E23). */
export const reloadLetterboxd: Effect.Effect<
  void,
  EngineError | SqliteError,
  Environment | Sqlite | DataStore
> = Effect.flatMap(Sqlite, (sqlite) => sqlite.write((db) => loadLetterboxd(db)))

// --- the report ---------------------------------------------------------------

export interface ImportItem {
  readonly id: string
  readonly name: string
  readonly year: number | null
  readonly reason: string | null
}

export interface DiscardedItem extends ImportItem {
  readonly resolvedBy: ResolutionPath | null
}

export type CountsByPath = Readonly<Record<ResolutionPath, number>>

/** How many of the Pessoa's films each path resolved, which were discarded
 * and which wait in the queue (`relatorio`). */
export interface LetterboxdReport {
  /** Distinct films identified in this upload, including direct IDs. */
  readonly matched?: number
  readonly person: string
  readonly films: number
  readonly resolved: CountsByPath
  readonly discarded: CountsByPath
  readonly queued: number
  readonly queue: readonly ImportItem[]
  readonly discardedItems: readonly DiscardedItem[]
}

const PATHS_BY_DB: Readonly<Record<string, ResolutionPath>> = {
  wikidata: 'wikidata',
  tmdb: 'tmdb',
  manual: 'manual',
}

const item = (row: Record<string, unknown>): ImportItem => ({
  id: String(row.id),
  name: String(row.nome),
  year: row.ano === null ? null : Number(row.ano),
  reason: asText(row.razao),
})

const matchedFilms = (
  rows: readonly LetterboxdRow[],
  outside: readonly { film: string }[],
  counted: readonly Record<string, unknown>[],
  shown: (film: string) => string,
) => {
  const matched = new Set(
    rows.flatMap((row) => (row.imdb ? [shown(row.imdb)] : [])),
  )
  for (const row of outside) matched.delete(shown(row.film))
  for (const row of counted) {
    if (row.situacao === 'resolvido' && typeof row.filme_id === 'string')
      matched.add(row.filme_id)
  }
  return matched.size
}

/** The report; with `ids`, of those films only (the TV Time import's,
 * #300: the items are one per film, whichever import brought it). */
export const letterboxdReport = (
  db: Connection,
  slug: string,
  ids?: ReadonlySet<string>,
  file?: {
    rows: readonly LetterboxdRow[]
    outside: readonly { film: string }[]
  },
): Effect.Effect<LetterboxdReport, SqliteError> =>
  Effect.gen(function* () {
    const titled = file && (yield* withCatalogTitles(db, file.rows))
    const selected = titled ? new Set(byFilm(titled).keys()) : ids
    const among = (rows: readonly Record<string, unknown>[]) =>
      selected === undefined
        ? rows
        : rows.filter((row) => selected.has(String(row.id)))
    const counted = among(
      yield* db.all(
        'SELECT id, situacao, caminho, filme_id FROM itens_letterboxd WHERE pessoa = ? ORDER BY situacao, caminho, id',
        slug,
      ),
    )
    const count = (status: ItemStatus) =>
      Object.fromEntries(
        RESOLUTION_PATHS.map((path) => [
          path,
          counted.filter((r) => r.situacao === status && r.caminho === path)
            .length,
        ]),
      ) as CountsByPath
    const queue = among(
      yield* db.all(
        "SELECT id, nome, ano, razao FROM itens_letterboxd WHERE pessoa = ? AND situacao = 'fila' ORDER BY id",
        slug,
      ),
    ).map(item)
    const discardedItems = among(
      yield* db.all(
        "SELECT id, nome, ano, caminho, razao FROM itens_letterboxd WHERE pessoa = ? AND situacao = 'descartado' ORDER BY id",
        slug,
      ),
    ).map((row) => ({
      ...item(row),
      resolvedBy: PATHS_BY_DB[String(row.caminho)] ?? null,
    }))
    return {
      person: slug,
      ...(file &&
        titled && {
          matched: matchedFilms(
            titled,
            file.outside,
            counted,
            db.releases().shown,
          ),
        }),
      films: counted.length,
      resolved: count('resolvido'),
      discarded: count('descartado'),
      queued: queue.length,
      queue,
      discardedItems,
    }
  })

// --- importing ------------------------------------------------------------------

export type FactCounts = Readonly<
  Record<'ratings' | 'seen' | 'stated' | 'watchlist', number>
>

export const factDifference = (
  after: FactCounts,
  before: FactCounts,
): FactCounts => ({
  ratings: after.ratings - before.ratings,
  seen: after.seen - before.seen,
  stated: after.stated - before.stated,
  watchlist: after.watchlist - before.watchlist,
})

const FACT_NAMES: Readonly<Record<FactTable, keyof FactCounts>> = {
  notas: 'ratings',
  ja_visto: 'seen',
  declarados: 'stated',
  watchlist: 'watchlist',
}

/** The Pessoa's Fatos of an import kind (`letterboxd`, or `tvtime`). */
export const countFacts = (
  db: Connection,
  slug: string,
  kind: string = LETTERBOXD_KIND,
): Effect.Effect<FactCounts, SqliteError> =>
  Effect.gen(function* () {
    const counts: Record<string, number> = {}
    for (const table of FACT_TABLES) {
      const row = yield* db.get(
        `SELECT count(*) AS n FROM ${table} WHERE pessoa = ? AND fato_id LIKE ?`,
        slug,
        `${kind}:%`,
      )
      counts[FACT_NAMES[table]] = Number(row?.n ?? 0)
    }
    return counts as FactCounts
  })

export interface LetterboxdImport extends LetterboxdReport {
  /** The kept copy, relative to filmes-dados. */
  readonly file: string
  /** False when the same file had been imported before. */
  readonly newFile: boolean
  readonly facts: FactCounts
  readonly newFacts: FactCounts
  /** What she sees on her Notas: new, changed and repeated Notas (#274). */
  readonly changes: TasteChange
  readonly warnings: readonly string[]
  readonly attributions: readonly (typeof TMDB_ATTRIBUTION)[]
}

export interface LetterboxdImportInput {
  /** Limit the resolution report to this upload. */
  readonly reportFile?: boolean
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** The file's name as uploaded: the messages and the record show it. */
  readonly original: string
  /** The ZIP's bytes. */
  readonly content: Uint8Array
  /** Who asked: the commit's author. */
  readonly author: Author
}

/** The check Python's `abrir_escrita` makes before a Letterboxd write. */
export const ensureLetterboxdTables = (
  db: Connection,
): Effect.Effect<void, EngineError | SqliteError> =>
  Effect.gen(function* () {
    const current = yield* db.get(
      "SELECT 1 FROM sqlite_master WHERE name = 'itens_letterboxd'",
    )
    if (current === undefined)
      return yield* engineError(
        'outdated_database',
        'o banco ainda não tem o import do Letterboxd. Rode `reconstruir`.',
      )
  })

/** What an import keeps: the kind of record, the name the record shows,
 * the bytes and the extension of the copy. */
interface ImportOriginal {
  readonly kind: string
  readonly name: string
  readonly content: Uint8Array
  readonly extension: string
}

/** Keeps the file, resolves the films of the new rows and of the
 * Pessoa's earlier imports, asks TMDB for what Wikidata did not resolve,
 * and reloads the Letterboxd Fatos (`_importar`). */
const importRows = (
  person: string,
  rows: readonly LetterboxdRow[],
  original: ImportOriginal,
  author: Author,
  reportFile = false,
): Effect.Effect<
  LetterboxdImport,
  EngineError | SqliteError | GitError,
  Services | Tmdb | DataStore
> =>
  Effect.gen(function* () {
    const writer = yield* DataStore
    return yield* writer.transaction(
      {
        author,
        message: `import ${original.kind} ${person}: ${original.name}`,
      },
      (db) =>
        Effect.gen(function* () {
          yield* ensureLetterboxdTables(db)
          const found = yield* resolvePerson(person)
          const before = yield* countFacts(db, found.slug)
          const taste = yield* tasteSnapshot(db, found.slug)
          const { resolutions, usedTmdb } = yield* recordTmdbAnswers(db, [
            ...rows,
            ...(yield* personLetterboxdRows(found)),
          ])
          const stored = yield* storeImport(
            found,
            original.kind,
            original.name,
            original.content,
            original.extension,
          )
          yield* loadJoining(db, found.slug, resolutions)
          const after = yield* countFacts(db, found.slug)
          const tmdbItem = yield* db.get(
            "SELECT 1 FROM itens_letterboxd WHERE pessoa = ? AND caminho = 'tmdb'",
            found.slug,
          )
          return {
            ...(yield* letterboxdReport(
              db,
              found.slug,
              undefined,
              reportFile ? { rows, outside: [] } : undefined,
            )),
            file: stored.file,
            newFile: stored.new,
            facts: after,
            changes: yield* tasteChange(db, found.slug, LETTERBOXD_KIND, taste),
            newFacts: factDifference(after, before),
            warnings: yield* (yield* Run).warnings,
            attributions:
              usedTmdb || tmdbItem !== undefined ? [TMDB_ATTRIBUTION] : [],
          }
        }),
    )
  })

/** Imports a Pessoa's Letterboxd export (`importar --letterboxd`): keeps
 * the ZIP, resolves its films, asks TMDB for what Wikidata did not resolve,
 * and reloads the Letterboxd Fatos. */
export const importLetterboxd = (
  input: LetterboxdImportInput,
): Effect.Effect<
  LetterboxdImport,
  EngineError | SqliteError | GitError,
  Services | Tmdb | DataStore
> =>
  Effect.gen(function* () {
    const rows = yield* attempt(() =>
      readLetterboxdExport(input.original, input.content),
    )
    return yield* importRows(
      input.person,
      rows,
      {
        kind: LETTERBOXD_KIND,
        name: input.original,
        content: input.content,
        extension: 'zip',
      },
      input.author,
      input.reportFile,
    )
  })

export interface LetterboxdRssImportInput {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** Her Letterboxd user: only with her consent. */
  readonly user: string
  /** Who asked: the commit's author. */
  readonly author: Author
}

/** Imports a Pessoa's public Letterboxd RSS (`importar --letterboxd-rss`):
 * fetches it, keeps the copy and imports it as a ZIP. */
export const importLetterboxdRss = (
  input: LetterboxdRssImportInput,
): Effect.Effect<
  LetterboxdImport,
  EngineError | SqliteError | GitError,
  Services | Tmdb | DataStore
> =>
  Effect.gen(function* () {
    const content = yield* fetchLetterboxdRss(input.user)
    const rows = yield* attempt(() =>
      readLetterboxdRss(`rss-${input.user}.xml`, content),
    )
    return yield* importRows(
      input.person,
      rows,
      {
        kind: LETTERBOXD_RSS_KIND,
        name: letterboxdRssUrl(input.user),
        content,
        extension: 'xml',
      },
      input.author,
    )
  })

// --- reprocessing ---------------------------------------------------------------

/** A film of the queue after `fila reprocessar`, and whose it is. */
export interface ReprocessedItem extends ImportItem {
  readonly status: 'resolved' | 'discarded' | 'queued'
  readonly resolvedBy: ResolutionPath | null
  readonly filmId: string | null
  readonly people: readonly string[]
}

export interface LetterboxdReprocess {
  readonly people: readonly string[]
  readonly resolved: readonly ReprocessedItem[]
  readonly discarded: readonly ReprocessedItem[]
  readonly queue: readonly ReprocessedItem[]
  readonly warnings: readonly string[]
  readonly attributions: readonly (typeof TMDB_ATTRIBUTION)[]
}

const ITEM_STATUSES: Readonly<Record<ItemStatus, ReprocessedItem['status']>> = {
  resolvido: 'resolved',
  descartado: 'discarded',
  fila: 'queued',
}

/** The queue's items before the reprocessing, by id, of the slugs. */
const queuedIds = (db: Connection, slugs: readonly string[]) =>
  Effect.map(
    db.all(
      `SELECT id FROM itens_letterboxd WHERE situacao = 'fila' AND pessoa IN (${slugs.map(() => '?').join(',')}) ORDER BY id`,
      ...slugs,
    ),
    (rows) => new Set(rows.map((row) => String(row.id))),
  )

/** What became of the items that were queued (`before`), with whose each
 * one is. */
const reprocessedItems = (
  db: Connection,
  slugs: readonly string[],
  before: ReadonlySet<string>,
) =>
  Effect.map(
    db.all(
      `SELECT id, nome, ano, situacao, caminho, filme_id, razao, pessoa FROM itens_letterboxd
             WHERE pessoa IN (${slugs.map(() => '?').join(',')}) ORDER BY nome, ano, id, pessoa`,
      ...slugs,
    ),
    (rows) => {
      const items = new Map<string, ReprocessedItem & { people: string[] }>()
      for (const row of rows) {
        const id = String(row.id)
        if (!before.has(id)) continue
        let found = items.get(id)
        if (found === undefined) {
          found = {
            ...item(row),
            status: ITEM_STATUSES[row.situacao as ItemStatus],
            resolvedBy: PATHS_BY_DB[String(row.caminho)] ?? null,
            filmId: asText(row.filme_id),
            people: [],
          }
          items.set(id, found)
        }
        found.people.push(String(row.pessoa))
      }
      return [...items.values()]
    },
  )

/** `reprocessLetterboxd` inside the data write. */
const reprocessQueue = (db: Connection, person: string | undefined) =>
  Effect.gen(function* () {
    yield* ensureLetterboxdTables(db)
    const people =
      person === undefined ? yield* readPeople : [yield* resolvePerson(person)]
    const slugs = people.map((p) => p.slug)
    const before = yield* queuedIds(db, slugs)
    const rows: LetterboxdRow[] = []
    for (const p of people) rows.push(...(yield* personLetterboxdRows(p)))
    const { resolutions, usedTmdb } = yield* recordTmdbAnswers(db, rows)
    yield* loadLetterboxd(db, resolutions)
    const all = yield* reprocessedItems(db, slugs, before)
    return {
      people: slugs,
      resolved: all.filter((i) => i.status === 'resolved'),
      discarded: all.filter((i) => i.status === 'discarded'),
      queue: all.filter((i) => i.status === 'queued'),
      warnings: yield* (yield* Run).warnings,
      attributions: usedTmdb ? [TMDB_ATTRIBUTION] : [],
    }
  })

/** Asks TMDB again for the queue's items it has not answered, of one
 * Pessoa or of all (`fila reprocessar`). What TMDB already answered comes
 * from the cache, offline. */
export const reprocessLetterboxd = (input: {
  /** Slug, name or alias; every Pessoa when absent. */
  readonly person?: string | undefined
  readonly author: Author
}): Effect.Effect<
  LetterboxdReprocess,
  EngineError | SqliteError | GitError,
  Services | Tmdb | DataStore
> =>
  Effect.gen(function* () {
    const writer = yield* DataStore
    return yield* writer.transaction(
      {
        author: input.author,
        message: `reprocess letterboxd queue${input.person === undefined ? '' : ` ${input.person}`}`,
      },
      (db) => reprocessQueue(db, input.person),
    )
  })

// The Letterboxd resolution queue, shared by every Pessoa (`importar/ fila.py`): what waits there (`fila ver`, with
// TMDB's cached candidates) and the Dono's decisions (`fila confirmar`, `fila descartar`), recorded in
// imports/letterboxd.md. `fila reprocessar` is `reprocessLetterboxd`.

/** A film waiting in the queue, and the Pessoas who have it. */
export interface QueueItem {
  readonly id: string
  readonly name: string
  readonly year: number | null
  readonly reason: string | null
  readonly people: readonly string[]
  /** The Nota each of them gave it in the file, 1 to 10, and where from
   * ("Letterboxd", "TV Time", "CSV notas.csv"), in `people`'s order: only
   * who gave one (#932). */
  readonly ratings: readonly QueueRating[]
  /** TMDB's films with the title, when an earlier search cached them. */
  readonly candidates: readonly QueueCandidate[]
}

/** A Pessoa's Nota of a queued film, as her file gave it. */
export interface QueueRating {
  readonly person: string
  /** 1 to 10. */
  readonly rating: number
  readonly source: string
}

export interface QueueView {
  readonly items: readonly QueueItem[]
  readonly attributions: readonly (typeof TMDB_ATTRIBUTION)[]
}

const text = (value: unknown): string | null =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : null

/** The queue (`fila ver`): offline, the candidates only from the cache. */
export const viewQueue: Effect.Effect<
  QueueView,
  EngineError | SqliteError,
  Environment | Sqlite | Run | Tmdb
> = Effect.gen(function* () {
  const rows = yield* (yield* Sqlite).read((db) =>
    db.all(
      "SELECT id, nome, ano, pessoa, razao, nota, fonte_nota FROM itens_letterboxd WHERE situacao = 'fila' ORDER BY nome, ano, id, pessoa",
    ),
  )
  // Only the items of the Pessoas the Conta sees (#516).
  const access = yield* AccountAccess
  const items = new Map<
    string,
    QueueItem & { people: string[]; ratings: QueueRating[] }
  >()
  for (const row of rows) {
    if (access !== null && !access.people.has(String(row.pessoa))) continue
    const id = String(row.id)
    let found = items.get(id)
    if (found === undefined) {
      found = {
        id,
        name: String(row.nome),
        year: row.ano === null ? null : Number(row.ano),
        reason: text(row.razao),
        people: [],
        ratings: [],
        candidates: [],
      }
      items.set(id, found)
    }
    found.people.push(String(row.pessoa))
    if (row.nota !== null && row.fonte_nota !== null)
      found.ratings.push({
        person: String(row.pessoa),
        rating: Math.round(Number(row.nota) * 2),
        source: String(row.fonte_nota),
      })
  }
  const tmdb = yield* Tmdb
  const all = []
  for (const found of items.values()) {
    if (found.year === null) {
      all.push(found)
      continue
    }
    const films = yield* moviesTitled(tmdb.cachedMovies, found.name, found.year)
    all.push({ ...found, candidates: (films ?? []).map(queueCandidate) })
  }
  return {
    items: all,
    attributions: all.some((i) => i.candidates.length > 0)
      ? [TMDB_ATTRIBUTION]
      : [],
  }
})

/** A candidate with what tells it from its twins (#274). */
export interface DetailedCandidate extends QueueCandidate {
  /** Null when TMDB did not answer. */
  readonly details: TmdbMovie | null
}

export interface DetailedQueueItem extends QueueItem {
  readonly candidates: readonly DetailedCandidate[]
}

export interface DetailedQueueView extends QueueView {
  readonly items: readonly DetailedQueueItem[]
}

/** The queue as the screen shows it (#274): each candidate with its
 * directors, runtime, countries, original language and pt-BR synopsis,
 * asked of TMDB once and then cached like any of its answers. Without
 * TMDB, the details are null and the queue is `viewQueue`'s. */
export const viewQueueDetailed: Effect.Effect<
  DetailedQueueView,
  EngineError | SqliteError,
  Environment | Sqlite | Run | Tmdb
> = Effect.gen(function* () {
  const queue = yield* viewQueue
  const tmdb = yield* Tmdb
  const details = (id: unknown) =>
    tmdb.details(String(id)).pipe(Effect.orElseSucceed(() => null))
  const items: DetailedQueueItem[] = []
  for (const item of queue.items) {
    const candidates: DetailedCandidate[] = []
    for (const candidate of item.candidates)
      candidates.push({ ...candidate, details: yield* details(candidate.tmdb) })
    items.push({ ...item, candidates })
  }
  return { ...queue, items }
})

/** A decision of the Dono on a queued film, as `fila confirmar` and `fila
 * descartar` answer it: what imports/letterboxd.md records (`film` and
 * `input` when confirmed, `discardReason` when discarded), plus whether it
 * is new. */
export interface QueueDecision {
  readonly id: string
  readonly name: string
  readonly year: number | null
  readonly date: string
  readonly source: string
  readonly kind: string
  readonly status: string
  readonly film?: string
  readonly input?: string
  readonly discardReason?: string
  readonly new: boolean
  readonly attributions?: readonly (typeof TMDB_ATTRIBUTION)[]
}

/** The output names of the record's keys. */
const OUTPUT_KEYS: Readonly<Record<string, string>> = {
  discard_reason: 'discardReason',
}

const decisionJson = (resolution: Resolution): Record<string, unknown> =>
  Object.fromEntries(
    [...resolution].map(([key, value]) => [
      OUTPUT_KEYS[key] ?? key,
      yamlToJson(value),
    ]),
  )

type Decided =
  | { readonly film: string; readonly reason?: undefined }
  | { readonly film?: undefined; readonly reason: string }

const IMDB =
  /^(?:https:\/\/(?:www\.)?imdb\.com\/title\/)?(tt[0-9]+)\/?(?:[?#].*)?$/
const TMDB_MOVIE =
  /^https:\/\/(?:www\.)?themoviedb\.org\/movie\/([0-9]+)(?:-[^/?#]+)?\/?(?:[?#].*)?$/

/** The tconst the Dono's input names, and the attributions it took
 * (`_filme`): a tconst or an IMDb link as it is; a TMDB link by the
 * Catalog's Wikidata when it names one tconst, otherwise by asking TMDB. */
const filmOf = (
  db: Connection,
  input: string,
): Effect.Effect<
  { readonly film: string; readonly usedTmdb: boolean },
  EngineError | SqliteError,
  Run | Tmdb
> =>
  Effect.gen(function* () {
    const imdb = IMDB.exec(input)
    if (imdb?.[1] !== undefined) return { film: imdb[1], usedTmdb: false }
    const tmdbId = TMDB_MOVIE.exec(input)?.[1]
    if (tmdbId === undefined)
      return yield* engineError(
        'invalid_usage',
        'use um tconst (tt...) ou um link de filme do IMDb ou do TMDB',
      )
    const ids = yield* db.all(
      'SELECT DISTINCT imdb FROM slugs_letterboxd WHERE tmdb = ? AND imdb IS NOT NULL ORDER BY imdb',
      tmdbId,
    )
    const [only] = ids
    if (ids.length === 1 && only !== undefined)
      return { film: String(only.imdb), usedTmdb: false }
    const converted = yield* (yield* Tmdb).imdbId(tmdbId)
    if (converted) return { film: converted, usedTmdb: true }
    const [warning] = yield* (yield* Run).warnings
    return yield* engineError(
      'film_without_imdb',
      `${warning ?? 'o TMDB não devolveu um ID do IMDb'}. Use o tconst ou o link do IMDb para confirmar.`,
    )
  })

/** No queued item: the same decision as the one recorded answers it
 * again, with `new: false`; anything else is `item_not_queued`. */
const repeatedDecision = (
  id: string,
  decided: Decided,
  resolutions: Resolutions,
): Effect.Effect<QueueDecision, EngineError> => {
  const earlier = resolutions.get(id)
  const same =
    earlier !== undefined &&
    (decided.film === undefined
      ? statusOf(earlier) === 'discarded' &&
        earlier.get('discard_reason') === decided.reason
      : earlier.get('input') === decided.film)
  if (same)
    return Effect.succeed({
      ...decisionJson(earlier),
      new: false,
    } as unknown as QueueDecision)
  return Effect.fail(
    engineError(
      'item_not_queued',
      `'${id}' não está na fila; consulte \`fila ver\``,
    ),
  )
}

/** The resolution's fields for the queued item, and whether the film came
 * through TMDB. */
const decisionFields = (
  db: Connection,
  id: string,
  item: Row,
  decided: Decided,
) =>
  Effect.gen(function* () {
    const year = item.ano === null ? null : Number(item.ano)
    const fields: [string, YamlValue][] = [
      ['id', id],
      ['name', String(item.nome)],
      ['year', year === null ? null : pyInt(year)],
      ['date', (yield* Run).today],
      ['source', 'Dono'],
      ['kind', 'stated'],
    ]
    let usedTmdb = false
    if (decided.film === undefined) {
      const reason = pyStrip(decided.reason)
      if (!reason)
        return yield* engineError(
          'invalid_usage',
          'informe a razão do descarte',
        )
      fields.push(['status', 'discarded'], ['discard_reason', reason])
    } else {
      const found = yield* filmOf(db, decided.film)
      usedTmdb = found.usedTmdb
      fields.push(
        ['status', 'confirmed'],
        ['film', found.film],
        ['input', decided.film],
      )
    }
    return { fields, usedTmdb }
  })

/** `decide` inside the data write. */
const recordDecision = (
  db: Connection,
  id: string,
  decided: Decided,
  onlyPerson?: string,
) =>
  Effect.gen(function* () {
    yield* ensureLetterboxdTables(db)
    // An item of none of the Pessoas the Conta sees is not hers to decide
    // (#516): as if it were not queued.
    const access = yield* AccountAccess
    const rows = yield* db.all(
      'SELECT nome, ano, pessoa, situacao FROM itens_letterboxd WHERE id = ?',
      id,
    )
    const item = rows.find(
      (row) =>
        row.situacao === 'fila' &&
        (access === null || access.people.has(String(row.pessoa))),
    )
    // A confirmation applies globally. Check every import inside the write,
    // including those hidden from this Conta or already matched automatically.
    if (
      onlyPerson !== undefined &&
      (!item || rows.some((row) => row.pessoa !== onlyPerson))
    )
      return yield* engineError(
        'item_not_queued',
        'Este perfil não pode confirmar este filme na fila.',
      )
    const resolutions = yield* readResolutions
    if (item === undefined)
      return yield* repeatedDecision(id, decided, resolutions)
    const { fields, usedTmdb } = yield* decisionFields(db, id, item, decided)
    const resolution: Resolution = new Map(fields)
    resolutions.set(id, resolution)
    yield* loadLetterboxd(db, resolutions)
    yield* saveResolutions(resolutions)
    return {
      ...decisionJson(resolution),
      new: true,
      attributions: usedTmdb ? [TMDB_ATTRIBUTION] : [],
    } as unknown as QueueDecision
  })

/** Records the Dono's decision on a queued film and reloads the Letterboxd
 * Fatos (`decidir`). The same decision again answers what was recorded,
 * with `new: false`. */
const decide = (
  id: string,
  decided: Decided,
  author: Author,
  onlyPerson?: string,
): Effect.Effect<
  QueueDecision,
  EngineError | SqliteError | GitError,
  Environment | Sqlite | Run | Tmdb | DataStore
> =>
  Effect.gen(function* () {
    const writer = yield* DataStore
    const action = decided.film === undefined ? 'discard' : 'confirm'
    return yield* writer.transaction(
      { author, message: `letterboxd queue ${action} ${id}` },
      (db) => recordDecision(db, id, decided, onlyPerson),
    )
  })

/** The Dono says which film a queued item is (`fila confirmar`): a tconst,
 * or an IMDb or TMDB film link. */
export const confirmQueueItem = (input: {
  readonly id: string
  readonly film: string
  readonly author: Author
  /** A native profile may confirm only a film exclusive to its own imports. */
  readonly onlyPerson?: string
}) => decide(input.id, { film: input.film }, input.author, input.onlyPerson)

/** The Dono discards a queued item (`fila descartar`), with the reason
 * ("não é filme", "ignorar"). */
export const discardQueueItem = (input: {
  readonly id: string
  readonly reason: string
  readonly author: Author
}) => decide(input.id, { reason: input.reason }, input.author)

/** The Dono takes back her decision on a film (#274): its resolution
 * leaves imports/letterboxd.md and the Letterboxd Fatos reload, so the film
 * goes back to where the import left it, the queue for a film it could not
 * place. A film with no decision recorded is `item_not_queued`. */
export const reopenQueueItem = (input: {
  readonly id: string
  readonly author: Author
}): Effect.Effect<
  { readonly id: string; readonly name: string; readonly year: number | null },
  EngineError | SqliteError | GitError,
  Environment | Sqlite | Run | Tmdb | DataStore
> =>
  Effect.gen(function* () {
    const writer = yield* DataStore
    return yield* writer.transaction(
      { author: input.author, message: `letterboxd queue reopen ${input.id}` },
      (db) =>
        Effect.gen(function* () {
          yield* ensureLetterboxdTables(db)
          const resolutions = yield* readResolutions
          const earlier = resolutions.get(input.id)
          if (earlier === undefined)
            return yield* engineError(
              'item_not_queued',
              `'${input.id}' não tem decisão para desfazer`,
            )
          resolutions.delete(input.id)
          yield* loadLetterboxd(db, resolutions)
          yield* saveResolutions(resolutions)
          const { name, year } = decisionJson(earlier)
          return {
            id: input.id,
            name: typeof name === 'string' ? name : input.id,
            year: typeof year === 'number' ? year : null,
          }
        }),
    )
  })
