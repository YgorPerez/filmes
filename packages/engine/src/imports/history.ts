import { Effect } from 'effect'
import {
  type ImportedEpisode,
  mergeImportedEpisodes,
} from '../episodes/facts.ts'
import { Run } from '../runtime/Run.ts'
import type { EngineError, Environment } from '../runtime/EngineError.ts'
import { Tmdb, TMDB_ATTRIBUTION } from '../sources/Tmdb.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import {
  type Connection,
  type Row,
  type SqliteError,
  Sqlite,
} from '../sqlite/Sqlite.ts'
import {
  type TvTimeEpisode,
  type TvTimeShow,
  type TvTimeShows,
  keptTvTimeBackup,
  readTvTimeBackup,
  readTvTimeShows,
  TVTIME_KIND,
  tvTimeZip,
} from './tvtime-backup.ts'
import {
  attempt,
  inCatalog,
  leftOutFilm,
  type LeftOutFilm,
  storedImports,
  storeImport,
  tasteChange,
  tasteSnapshot,
  type TasteChange,
  filmsByTitle,
  titledKey,
} from './stored.ts'
import { basename } from 'node:path'
import { DataStore, ENGINE_AUTHOR, type Author } from '../data/DataStore.ts'
import { joinTitles, titlesToJoin } from '../catalog/additions.ts'
import type { GitError } from '../data/git.ts'
import { readPeople, resolvePerson } from '../people/people.ts'
import type { Person } from '../people/Person.ts'
import {
  ensureLetterboxdTables,
  letterboxdReport,
  factDifference,
  letterboxdTconsts,
  loadJoining,
  loadLetterboxd,
  recordTmdbAnswers,
  type FactCounts,
  type LetterboxdReport,
  countFacts,
  personLetterboxdRows,
} from './letterboxd.ts'
import {
  rowKey,
  type LetterboxdRow,
  NETFLIX_KIND,
  readNetflixHistory,
  type NetflixHistory,
  simklFactCounts,
  simklLeftOut,
  simklTconsts,
  reloadPersonSimkl,
  type SimklFactCounts,
} from './backups.ts'
import {
  type SecondTitle,
  titleColumnsSql,
  titlesOfRow,
} from '../catalog/title.ts'
import {
  CSV_KIND,
  csvText,
  decodeCsvDocument,
  encodeCsvDocument,
  letterboxdRowOf,
  newestByName,
  readCsvDocument,
  type CsvDocument,
  type CsvMappedRow,
  type CsvMapping,
  imdbFactCounts,
  imdbLeftOut,
  imdbTconsts,
  reloadPersonImdb,
  type ImdbFactCounts,
} from './ratings.ts'
import { isMapping, pyStrValue, type YamlValue } from '../data/yaml.ts'
import {
  requireImportTables,
  traktFactCounts,
  traktLeftOut,
  traktTconsts,
  reloadPersonTrakt,
  type TraktFactCounts,
} from './trakt.ts'

// The Séries de TV of a TV Time backup in the Catálogo (#517, research #508). A show resolves by the Liberator's
// IMDb id, else by its TheTVDB id through Wikidata's P4835, offline, else through TMDB's /find; what none places is
// reported. An episode resolves by the Liberator's IMDb id of it under that show, else by the show with the season
// and the number in `episodios`, as the Trakt ZIP's (#514). One per episode: the first day she watched it, and her
// rating.

/** A show none of the routes placed. */
interface TvTimeUnresolvedShow {
  readonly name: string | null
  readonly tvdb: string | null
}

/** An episode the Catálogo did not place. */
interface TvTimeUnresolvedEpisode {
  readonly show: string | null
  readonly tvdb: string | null
  readonly season: number | null
  readonly number: number | null
}

interface TvTimeShowsResolved {
  /** The show's tconst by its TheTVDB id, for the kept copy. */
  readonly byTvdb: ReadonlyMap<string, string>
  /** Shows of the backup the Catálogo has. */
  readonly resolved: number
  readonly unresolved: readonly TvTimeUnresolvedShow[]
}

const showKey = (show: TvTimeShow) =>
  show.tvdb ?? show.resolved ?? show.imdb ?? show.name ?? ''

const isShow = (db: Connection, tconst: string | null) =>
  tconst === null
    ? Effect.succeed(false)
    : Effect.map(
        db.get("SELECT 1 FROM filmes WHERE id = ? AND kind = 'show'", tconst),
        (row) => row !== undefined,
      )

/** The one show of the Catálogo Wikidata gives the TheTVDB id. */
export const byP4835 = (db: Connection, tvdb: string) =>
  Effect.map(
    db.all(
      `SELECT DISTINCT f.id FROM metadados_wikidata t
       CROSS JOIN metadados_wikidata i ON i.item = t.item AND i.propriedade = 'P345'
       CROSS JOIN filmes f ON f.id = i.valor AND f.kind = 'show'
       WHERE t.propriedade = 'P4835' AND t.valor = ?`,
      tvdb,
    ),
    (rows) => (rows.length === 1 ? text(rows[0]!, 'id') : null),
  )

const resolveShow = (
  db: Connection,
  show: TvTimeShow,
): Effect.Effect<
  string | null,
  EngineError | SqliteError,
  Sqlite | DataStore | Tmdb | Run
> =>
  Effect.gen(function* () {
    for (const tconst of [show.resolved, show.imdb])
      if (yield* isShow(db, tconst)) return tconst
    const wikidata = show.tvdb === null ? null : yield* byP4835(db, show.tvdb)
    if (wikidata !== null) return wikidata
    const tmdb =
      show.tvdb === null
        ? show.imdb
        : ((yield* (yield* Tmdb).showImdbId(show.tvdb)) ?? show.imdb)
    if (tmdb !== null) yield* joinTitles(db, yield* titlesToJoin([tmdb]))
    return (yield* isShow(db, tmdb)) ? tmdb : null
  })

const showsOf = ({ episodes, listed }: TvTimeShows) =>
  [...episodes, ...listed].map((e) => e.show)

/** Each show of the backup, placed once. */
const resolveTvTimeShows = (
  db: Connection,
  backup: TvTimeShows,
): Effect.Effect<
  TvTimeShowsResolved & { readonly byKey: ReadonlyMap<string, string> },
  EngineError | SqliteError,
  Sqlite | DataStore | Tmdb | Run
> =>
  Effect.gen(function* () {
    const byKey = new Map<string, string | null>()
    const unresolved: TvTimeUnresolvedShow[] = []
    for (const show of showsOf(backup)) {
      const key = showKey(show)
      if (byKey.has(key)) continue
      const tconst = yield* resolveShow(db, show)
      byKey.set(key, tconst)
      if (tconst === null) unresolved.push({ name: show.name, tvdb: show.tvdb })
    }
    const found = new Map(
      [...byKey].flatMap(([k, v]) => (v === null ? [] : [[k, v] as const])),
    )
    const byTvdb = new Map<string, string>()
    for (const show of showsOf(backup)) {
      const tconst = found.get(showKey(show))
      if (show.tvdb !== null && tconst !== undefined)
        byTvdb.set(show.tvdb, tconst)
    }
    return {
      byKey: found,
      byTvdb,
      resolved: new Set(found.values()).size,
      unresolved,
    }
  })

const SELECT = `SELECT e.id, e.serie_id, e.temporada, e.numero, e.titulo,
  f.titulo AS serie FROM episodios e
  JOIN filmes f ON f.id = e.serie_id AND f.kind = 'show'`

const findEpisode = (
  db: Connection,
  show: string,
  e: TvTimeEpisode,
): Effect.Effect<Row | undefined, SqliteError> =>
  Effect.gen(function* () {
    if (e.imdb !== null) {
      const direct = yield* db.get(
        `${SELECT} WHERE e.id = ? AND e.serie_id = ?`,
        e.imdb,
        show,
      )
      if (direct !== undefined) return direct
    }
    if (e.season === null || e.number === null) return undefined
    const placed = yield* db.all(
      `${SELECT} WHERE e.serie_id = ? AND e.temporada = ? AND e.numero = ?`,
      show,
      e.season,
      e.number,
    )
    return placed.length === 1 ? placed[0] : undefined
  })

const labelOf = (found: Row): string => {
  const season = numOrNull(found, 'temporada')
  const number = numOrNull(found, 'numero')
  const title = text(found, 'titulo')
  return season === null || number === null
    ? title
    : `T${season}E${number} ${title}`
}

/** One episode from its watches: the first day, else no day (`today`,
 * undated), and the latest rating. */
const merged = (
  found: Row,
  watches: readonly TvTimeEpisode[],
  today: string,
): ImportedEpisode => {
  const dated = watches
    .map((w) => w.date)
    .filter((d): d is string => d !== null)
    .sort()
  const byTime = [...watches].sort((a, b) =>
    (a.date ?? '').localeCompare(b.date ?? ''),
  )
  return {
    show: text(found, 'serie_id'),
    showLabel: text(found, 'serie'),
    episode: text(found, 'id'),
    episodeLabel: labelOf(found),
    date: dated[0] ?? today,
    undated: dated.length === 0,
    rating: byTime.findLast((w) => w.rating !== null)?.rating ?? null,
  }
}

/** The backup's episodes the Catálogo has, each once, and the ones it does
 * not, each once. */
const resolveTvTimeEpisodes = (
  db: Connection,
  episodes: readonly TvTimeEpisode[],
  shows: ReadonlyMap<string, string>,
  today: string,
): Effect.Effect<
  {
    readonly episodes: readonly ImportedEpisode[]
    readonly unresolved: readonly TvTimeUnresolvedEpisode[]
  },
  SqliteError
> =>
  Effect.gen(function* () {
    const found = new Map<string, { row: Row; watches: TvTimeEpisode[] }>()
    const unresolved = new Map<string, TvTimeUnresolvedEpisode>()
    for (const e of episodes) {
      const show = shows.get(showKey(e.show))
      const row =
        show === undefined ? undefined : yield* findEpisode(db, show, e)
      if (row === undefined) {
        const missing = {
          show: e.show.name,
          tvdb: e.show.tvdb,
          season: e.season,
          number: e.number,
        }
        unresolved.set(JSON.stringify(missing), missing)
        continue
      }
      const id = text(row, 'id')
      const entry = found.get(id) ?? { row, watches: [] }
      entry.watches.push(e)
      found.set(id, entry)
    }
    return {
      episodes: [...found.values()].map((e) => merged(e.row, e.watches, today)),
      unresolved: [...unresolved.values()],
    }
  })

// The TV Time import (#300): a Pessoa's backup, the GDPR export or the TV Time Liberator's (`tvtime-backup.ts`).
// Its films go through the Letterboxd import's loader: a GDPR film resolves by title and year through the same
// chain and waits in the same queue, so the Dono's decision on a film is one for every Pessoa and either import; a
// Liberator film names its tconst and loads when the Catálogo has it.
//
// The Fatos have a `tvtime:...` fato_id and Fonte "TV Time de <name>": Já visto for each watch, Nota for the rating
// (on the latest watch, read on the Pessoa's Escala like any Nota) and the watchlist. The kept copy holds only the
// film and show files. The Letterboxd loader redoes them with its own, so the rebuild and the app's reload need no
// step of their own.
//
// Its Séries de TV (#517) are placed when the backup is imported (`tvtime-shows.ts`): the episodes go into her
// episode history (#513) with the same Fonte, so an episode seen in two imports, or marked by hand, is one Fato; a
// show on her watchlist is a row of the kept copy, which holds the show's tconst, and loads with the films.
// Removing the backup takes the watchlist and keeps the history, which is her file's.

/** The rows of every backup the Pessoa has stored, in record order. */
const personTvTimeRows = (
  person: Person,
): Effect.Effect<LetterboxdRow[], EngineError, Environment | DataStore> =>
  Effect.map(
    storedImports(person, TVTIME_KIND, (path, content) =>
      attempt(() => readTvTimeBackup(basename(path), content)),
    ),
    (files) => files.flat(),
  )

/** A film named by its tconst that the Catálogo does not have. */
export interface TvTimeOutside {
  readonly film: string
  readonly title: string | null
}

const outsideCatalog = (
  db: Connection,
  rows: readonly LetterboxdRow[],
): Effect.Effect<TvTimeOutside[], SqliteError> =>
  Effect.gen(function* () {
    const outside = new Map<string, TvTimeOutside>()
    for (const row of rows)
      if (
        row.imdb &&
        !outside.has(row.imdb) &&
        !(yield* inCatalog(db, row.imdb))
      )
        outside.set(row.imdb, { film: row.imdb, title: row.name || null })
    return [...outside.values()]
  })

/** The films of all her backups named by a tconst the Catálogo does not
 * have (#348); the rest went through the queue. */
const tvTimeLeftOut = (
  db: Connection,
  person: Person,
): Effect.Effect<
  LeftOutFilm[],
  EngineError | SqliteError,
  Environment | DataStore
> =>
  Effect.gen(function* () {
    const rows = yield* personTvTimeRows(person)
    const years = new Map(rows.map((row) => [row.imdb, row.year]))
    return (yield* outsideCatalog(db, rows)).map(({ film, title }) =>
      leftOutFilm({ name: title, year: years.get(film), imdb: film }),
    )
  })

/** Her TV Time Fatos on titles of one kind. */
const countKind = (
  db: Connection,
  slug: string,
  table: 'notas' | 'ja_visto' | 'declarados' | 'watchlist',
  kind: 'film' | 'show',
) =>
  Effect.map(
    db.get(
      `SELECT count(*) AS n FROM ${table} WHERE pessoa = ? AND fato_id LIKE ?
       AND (${table === 'declarados' ? 'alvo' : 'filme_id'}
            IN (SELECT id FROM filmes WHERE kind = 'show')) = ?`,
      slug,
      `${TVTIME_KIND}:%`,
      kind === 'show' ? 1 : 0,
    ),
    (row) => Number(row?.n ?? 0),
  )

/** Her TV Time Fatos on films: a Série de TV is not a film (#517). */
const tvTimeFactCounts = (
  db: Connection,
  slug: string,
): Effect.Effect<FactCounts, SqliteError> =>
  Effect.gen(function* () {
    return {
      ratings: yield* countKind(db, slug, 'notas', 'film'),
      seen: yield* countKind(db, slug, 'ja_visto', 'film'),
      stated: yield* countKind(db, slug, 'declarados', 'film'),
      watchlist: yield* countKind(db, slug, 'watchlist', 'film'),
    }
  })

/** Her TV Time Fatos on Séries de TV: TV Time never rated a show, so only
 * the watchlist. */
type TvTimeShowCounts = Readonly<Record<'watchlist', number>>

const tvTimeShowCounts = (
  db: Connection,
  slug: string,
): Effect.Effect<TvTimeShowCounts, SqliteError> =>
  Effect.map(countKind(db, slug, 'watchlist', 'show'), (watchlist) => ({
    watchlist,
  }))

/** What the Pessoa's TV Time films became: the resolution report of those
 * the chain took, and the Fatos. */
export interface TvTimeImport extends LetterboxdReport {
  /** The kept copy, relative to filmes-dados. */
  readonly file: string
  /** False when the same backup had been imported before. */
  readonly newFile: boolean
  readonly facts: FactCounts
  readonly newFacts: FactCounts
  /** What she sees on her Notas: new, changed and repeated Notas (#274). */
  readonly changes: TasteChange
  /** Films named by a tconst the Catálogo does not have, from all her
   * backups. */
  readonly outsideCatalog: readonly TvTimeOutside[]
  /** The Séries de TV of this backup, apart from the films (#517). */
  readonly shows: {
    readonly resolved: number
    readonly unresolved: readonly TvTimeUnresolvedShow[]
  }
  readonly showFacts: TvTimeShowCounts
  readonly newShowFacts: TvTimeShowCounts
  /** What this backup gave to her episode history. */
  readonly episodes: {
    /** Episodes that came into her history. */
    readonly new: number
    /** Episode ratings set or changed. */
    readonly rated: number
    readonly unresolved: readonly TvTimeUnresolvedEpisode[]
  }
  readonly warnings: readonly string[]
  readonly attributions: readonly (typeof TMDB_ATTRIBUTION)[]
}

export interface TvTimeImportInput {
  /** Limit the resolution report to this upload. */
  readonly reportFile?: boolean
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** The file's name as uploaded: the messages and the record show it. */
  readonly original: string
  /** The ZIP's bytes, or the Liberator's `movies.json` when `original`
   * ends in `.json`. */
  readonly content: Uint8Array
  /** Who asked: the commit's author. */
  readonly author: Author
}

/** Imports a Pessoa's TV Time backup: places its shows, keeps its film and
 * show files, asks TMDB for what Wikidata did not resolve, reloads the
 * import Fatos and puts its episodes into her history. */
export const importTvTime = (
  input: TvTimeImportInput,
): Effect.Effect<
  TvTimeImport,
  EngineError | SqliteError | GitError,
  Environment | Sqlite | Run | Tmdb | DataStore
> =>
  Effect.gen(function* () {
    const zip = yield* attempt(() => tvTimeZip(input.original, input.content))
    // Read first: a file that does not read is refused before anything.
    yield* attempt(() => readTvTimeBackup(input.original, zip))
    const shows = yield* attempt(() => readTvTimeShows(input.original, zip))
    const { today } = yield* Run
    const writer = yield* DataStore
    return yield* writer.transaction(
      {
        author: input.author,
        message: `import ${TVTIME_KIND} ${input.person}: ${input.original}`,
      },
      (db) =>
        Effect.gen(function* () {
          yield* ensureLetterboxdTables(db)
          const person = yield* resolvePerson(input.person)
          const before = yield* tvTimeFactCounts(db, person.slug)
          const showsBefore = yield* tvTimeShowCounts(db, person.slug)
          const taste = yield* tasteSnapshot(db, person.slug)
          const placed = yield* resolveTvTimeShows(db, shows)
          const kept = yield* attempt(() =>
            keptTvTimeBackup(input.original, zip, placed.byTvdb),
          )
          const rows = yield* attempt(() =>
            readTvTimeBackup(input.original, kept),
          )
          const all = [...(yield* personTvTimeRows(person)), ...rows]
          const { resolutions, usedTmdb } = yield* recordTmdbAnswers(db, all)
          const stored = yield* storeImport(
            person,
            TVTIME_KIND,
            input.original,
            kept,
            'zip',
          )
          yield* loadJoining(db, person.slug, resolutions)
          const episodes = yield* resolveTvTimeEpisodes(
            db,
            shows.episodes,
            placed.byKey,
            today,
          )
          const merged = yield* mergeImportedEpisodes(
            db,
            person.slug,
            `TV Time de ${person.name}`,
            episodes.episodes,
          )
          const after = yield* tvTimeFactCounts(db, person.slug)
          const showsAfter = yield* tvTimeShowCounts(db, person.slug)
          const reported = input.reportFile ? rows : all
          const ids = new Set(reported.filter((r) => !r.imdb).map(rowKey))
          const outside = yield* outsideCatalog(db, reported)
          const report = yield* letterboxdReport(
            db,
            person.slug,
            ids,
            input.reportFile ? { rows: reported, outside } : undefined,
          )
          return {
            ...report,
            file: stored.file,
            newFile: stored.new,
            facts: after,
            changes: yield* tasteChange(db, person.slug, TVTIME_KIND, taste),
            newFacts: factDifference(after, before),
            outsideCatalog: outside,
            shows: { resolved: placed.resolved, unresolved: placed.unresolved },
            showFacts: showsAfter,
            newShowFacts: {
              watchlist: showsAfter.watchlist - showsBefore.watchlist,
            },
            episodes: {
              new: merged.added,
              rated: merged.rated,
              unresolved: episodes.unresolved,
            },
            warnings: yield* (yield* Run).warnings,
            attributions:
              usedTmdb || report.resolved.tmdb > 0 ? [TMDB_ATTRIBUTION] : [],
          }
        }),
    )
  })

// The generic CSV import (#645): the Pessoa uploads a CSV and maps its columns (`csv-mapped-file.ts`). `dryRun`
// reads it and resolves its first rows offline, writing nothing, for the preview she checks before importing. The
// import keeps the document, asks TMDB for the titles the Catálogo and Wikidata did not resolve, and reloads the
// Fatos of Letterboxd's loader, which takes the CSVs' rows too, so the rebuild and the app's reload need no step of
// their own.
//
// Fatos have a `csv:...` fato_id and Fonte "CSV <file name> de <name>". The newest import of the same file name
// replaces the earlier ones.

/** How many rows the preview shows. */
export const PREVIEW_ROWS = 20

export type PreviewStatus = 'resolved' | 'queued' | 'outside'

export interface PreviewRow extends CsvMappedRow {
  /** The Catálogo's film; null when it waits for the queue or is outside. */
  readonly film:
    | ({
        readonly id: string
        /** The main name its reader chose. */
        readonly title: string
        /** The original title when it differs from `title`. */
        readonly originalTitle: string | null
        readonly year: number | null
      } & SecondTitle)
    | null
  /** `queued`: no film yet by its title; Wikidata, TMDB or the Dono may
   * still find it. `outside`: an IMDb id the Catálogo does not have. */
  readonly status: PreviewStatus
}

export interface CsvPreview {
  /** The first `PREVIEW_ROWS` rows. */
  readonly rows: readonly PreviewRow[]
  /** Every row that names a film. */
  readonly total: number
  readonly counts: Readonly<Record<PreviewStatus, number>>
}

/** A film named by an IMDb id the Catálogo does not have. */
export interface CsvOutside {
  readonly film: string
  readonly title: string | null
}

export interface CsvImported extends LetterboxdReport {
  readonly dryRun: false
  readonly preview: CsvPreview
  /** The kept copy, relative to filmes-dados. */
  readonly file: string
  /** False when the same file, with the same mapping, had been imported
   * that day. */
  readonly newFile: boolean
  readonly facts: FactCounts
  readonly newFacts: FactCounts
  /** What she sees on her Notas: new, changed and repeated Notas (#274). */
  readonly changes: TasteChange
  readonly outsideCatalog: readonly CsvOutside[]
  readonly warnings: readonly string[]
  readonly attributions: readonly (typeof TMDB_ATTRIBUTION)[]
}

export interface CsvDryRun {
  readonly dryRun: true
  readonly preview: CsvPreview
}

export interface CsvImportInput {
  /** Limit the resolution report to this upload. */
  readonly reportFile?: boolean
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** The file's name as uploaded: the Fonte's, and the one a newer import
   * replaces. */
  readonly original: string
  readonly content: Uint8Array
  readonly mapping: CsvMapping
  /** Who asked: the commit's author. */
  readonly author: Author
  /** Only the preview: nothing written. */
  readonly dryRun?: boolean | undefined
}

/** The film by the display rule of `catalog/title.ts`: the Brazilian
 * title, and the original when it differs. */
const filmOf = (db: Connection, id: string) =>
  Effect.map(
    Effect.all([
      db.get(
        `SELECT f.id, f.ano, ${titleColumnsSql('f')} FROM filmes f WHERE f.id = ?`,
        id,
      ),
      db.titleNames,
    ]),
    ([row, names]) =>
      row && {
        id: String(row.id),
        ...titlesOfRow(row, names),
        year: row.ano === null ? null : Number(row.ano),
      },
  )

/** Each row's film by its id or its title, offline. */
const previewRows = (
  db: Connection,
  rows: readonly CsvMappedRow[],
): Effect.Effect<PreviewRow[], SqliteError> =>
  Effect.gen(function* () {
    const titled = rows.flatMap((row) =>
      row.imdb === null && row.title !== null && row.year !== null
        ? [{ title: row.title, year: row.year }]
        : [],
    )
    const byTitle = yield* filmsByTitle(db, titled)
    return yield* Effect.forEach(rows, (row) =>
      Effect.gen(function* () {
        const id =
          row.imdb ??
          (row.title !== null && row.year !== null
            ? byTitle.get(titledKey({ title: row.title, year: row.year }))
            : undefined)
        const film = id === undefined ? null : yield* filmOf(db, id)
        const status: PreviewStatus =
          film !== null && film !== undefined
            ? 'resolved'
            : row.imdb === null
              ? 'queued'
              : 'outside'
        return { ...row, film: film ?? null, status }
      }),
    )
  })

const previewOf = (
  db: Connection,
  rows: readonly CsvMappedRow[],
): Effect.Effect<CsvPreview, SqliteError> =>
  Effect.map(previewRows(db, rows), (all) => ({
    rows: all.slice(0, PREVIEW_ROWS),
    total: all.length,
    counts: {
      resolved: all.filter((r) => r.status === 'resolved').length,
      queued: all.filter((r) => r.status === 'queued').length,
      outside: all.filter((r) => r.status === 'outside').length,
    },
  }))

const outsideOf = (
  db: Connection,
  rows: readonly CsvMappedRow[],
): Effect.Effect<CsvOutside[], SqliteError> =>
  Effect.gen(function* () {
    const outside = new Map<string, CsvOutside>()
    for (const row of rows)
      if (
        row.imdb &&
        !outside.has(row.imdb) &&
        !(yield* inCatalog(db, row.imdb))
      )
        outside.set(row.imdb, { film: row.imdb, title: row.title })
    return [...outside.values()]
  })

/** Keeps the document and reloads the Fatos of Letterboxd's loader. */
const write = (
  input: CsvImportInput,
  document: CsvDocument,
  rows: readonly CsvMappedRow[],
): Effect.Effect<
  CsvImported,
  EngineError | SqliteError | GitError,
  Environment | Sqlite | Run | Tmdb | DataStore
> =>
  Effect.flatMap(DataStore, (writer) =>
    writer.transaction(
      {
        author: input.author,
        message: `import ${CSV_KIND} ${input.person}: ${input.original}`,
      },
      (db) =>
        Effect.gen(function* () {
          yield* ensureLetterboxdTables(db)
          const person = yield* resolvePerson(input.person)
          const before = yield* countFacts(db, person.slug, CSV_KIND)
          const taste = yield* tasteSnapshot(db, person.slug)
          const fresh = rows.map((row) => letterboxdRowOf(row, document))
          const all = [...(yield* personLetterboxdRows(person)), ...fresh]
          const { resolutions, usedTmdb } = yield* recordTmdbAnswers(db, all)
          const stored = yield* storeImport(
            person,
            CSV_KIND,
            input.original,
            encodeCsvDocument(document),
            'json',
          )
          yield* loadJoining(db, person.slug, resolutions)
          const after = yield* countFacts(db, person.slug, CSV_KIND)
          const ids = new Set(fresh.filter((r) => !r.imdb).map(rowKey))
          const outside = yield* outsideOf(db, rows)
          const report = yield* letterboxdReport(
            db,
            person.slug,
            ids,
            input.reportFile ? { rows: fresh, outside } : undefined,
          )
          return {
            ...report,
            dryRun: false as const,
            preview: yield* previewOf(db, rows),
            file: stored.file,
            newFile: stored.new,
            facts: after,
            newFacts: factDifference(after, before),
            changes: yield* tasteChange(db, person.slug, CSV_KIND, taste),
            outsideCatalog: outside,
            warnings: yield* (yield* Run).warnings,
            attributions:
              usedTmdb || report.resolved.tmdb > 0 ? [TMDB_ATTRIBUTION] : [],
          }
        }),
    ),
  )

/** Imports a Pessoa's CSV as she mapped it, or, with `dryRun`, only shows
 * its first rows resolved. */
export const importMappedCsv = (
  input: CsvImportInput,
): Effect.Effect<
  CsvImported | CsvDryRun,
  EngineError | SqliteError | GitError,
  Environment | Sqlite | Run | Tmdb | DataStore
> =>
  Effect.gen(function* () {
    const document: CsvDocument = {
      name: input.original,
      mapping: input.mapping,
      importedOn: (yield* Run).today,
      text: csvText(input.content),
    }
    const rows = yield* attempt(() => readCsvDocument(document))
    if (!input.dryRun) return yield* write(input, document, rows)
    yield* resolvePerson(input.person)
    const preview = yield* (yield* Sqlite).read((db) => previewOf(db, rows))
    return { dryRun: true as const, preview }
  })

/** The films of all her CSVs named by an IMDb id the Catálogo does not
 * have (#348); the titles went through the queue. */
const csvLeftOut = (
  db: Connection,
  person: Person,
): Effect.Effect<
  LeftOutFilm[],
  EngineError | SqliteError,
  Environment | DataStore
> =>
  Effect.gen(function* () {
    const documents = yield* storedImports(person, CSV_KIND, (path, content) =>
      attempt(() => decodeCsvDocument(basename(path), content)),
    )
    const rows = yield* attempt(() =>
      newestByName(documents).flatMap(readCsvDocument),
    )
    const years = new Map(rows.map((row) => [row.imdb, row.year]))
    return (yield* outsideOf(db, rows)).map(({ film, title }) =>
      leftOutFilm({ name: title, year: years.get(film), imdb: film }),
    )
  })

// The Netflix import (#644): a profile's viewing history (`netflix-history.ts`). Its films go through the
// Letterboxd import's loader: a title one film of the Catálogo has whole, folded, is that film; any other waits in
// the same queue, so the Dono's decision on a title is one for every Pessoa and every import.
//
// The Fatos are Já vistos with a `netflix:...` fato_id and Fonte "Netflix de <name>", one per viewing day, with no
// Nota. The file holds the profile's whole history, so the newest one she imported replaces the earlier ones. The
// Letterboxd loader redoes them with its own, so the rebuild and the app's reload need no step of their own.

/** Her Netflix Fatos, and the series rows her newest file left out. */
export interface NetflixFactCounts extends FactCounts {
  readonly series: number
}

/** Her newest Netflix history, the one in force; null without one. */
const newestHistory = (
  person: Person,
): Effect.Effect<NetflixHistory | null, EngineError, Environment | DataStore> =>
  Effect.map(
    storedImports(person, NETFLIX_KIND, (path, content) =>
      attempt(() => readNetflixHistory(basename(path), content)),
    ),
    (files) => files.at(-1) ?? null,
  )

const netflixFactCounts = (
  db: Connection,
  person: Person,
): Effect.Effect<
  NetflixFactCounts,
  EngineError | SqliteError,
  Environment | DataStore
> =>
  Effect.gen(function* () {
    const facts = yield* countFacts(db, person.slug, NETFLIX_KIND)
    const history = yield* newestHistory(person)
    return { ...facts, series: history?.series ?? 0 }
  })

/** What the file gave: the resolution report of its titles and the
 * Fatos. */
export interface NetflixImport extends LetterboxdReport {
  /** The kept copy, relative to filmes-dados. */
  readonly file: string
  /** False when the same file had been imported before. */
  readonly newFile: boolean
  readonly facts: FactCounts
  readonly newFacts: FactCounts
  /** What she sees on her Notas: films seen for the first time (#274). */
  readonly changes: TasteChange
  /** The series rows the file left out. */
  readonly series: number
  readonly warnings: readonly string[]
}

export interface NetflixImportInput {
  readonly reportFile?: boolean
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** The file's name as uploaded: the messages and the record show it. */
  readonly original: string
  readonly content: Uint8Array
  /** Who asked: the commit's author. */
  readonly author: Author
}

/** Imports a Pessoa's Netflix history: keeps the file and reloads the
 * import Fatos, with this file's Já vistos in place of the earlier
 * file's. Nothing is asked of TMDB: a title without a year is the Dono's
 * to decide in the queue. */
export const importNetflix = (
  input: NetflixImportInput,
): Effect.Effect<
  NetflixImport,
  EngineError | SqliteError | GitError,
  Environment | Sqlite | Run | Tmdb | DataStore
> =>
  Effect.gen(function* () {
    const history = yield* attempt(() =>
      readNetflixHistory(input.original, input.content),
    )
    const writer = yield* DataStore
    return yield* writer.transaction(
      {
        author: input.author,
        message: `import ${NETFLIX_KIND} ${input.person}: ${input.original}`,
      },
      (db) =>
        Effect.gen(function* () {
          yield* ensureLetterboxdTables(db)
          const person = yield* resolvePerson(input.person)
          const before = yield* countFacts(db, person.slug, NETFLIX_KIND)
          const taste = yield* tasteSnapshot(db, person.slug)
          const { resolutions } = yield* recordTmdbAnswers(db, history.rows)
          const stored = yield* storeImport(
            person,
            NETFLIX_KIND,
            input.original,
            input.content,
            'csv',
          )
          yield* loadJoining(db, person.slug, resolutions)
          const after = yield* countFacts(db, person.slug, NETFLIX_KIND)
          const ids = new Set(history.rows.map(rowKey))
          return {
            ...(yield* letterboxdReport(
              db,
              person.slug,
              ids,
              input.reportFile
                ? { rows: history.rows, outside: [] }
                : undefined,
            )),
            file: stored.file,
            newFile: stored.new,
            facts: after,
            newFacts: factDifference(after, before),
            changes: yield* tasteChange(db, person.slug, NETFLIX_KIND, taste),
            series: history.series,
            warnings: yield* (yield* Run).warnings,
          }
        }),
    )
  })

// A Pessoa's imports as a screen shows them (#117): the files she has imported, what her Letterboxd films became
// (resolved, discarded, queued) and how many Trakt, IMDb, Simkl and TV Time Fatos she has. Read only. Python had no
// such command: `importar` printed the report once, after an import.

/** An import recorded in the Pessoa's file. */
export interface ImportRecord {
  /** `letterboxd`, `letterboxd-rss`, `trakt`, `imdb`, `simkl`, `tvtime`
   * `csv` or `netflix`. */
  readonly kind: string
  /** The kept copy, relative to filmes-dados: `removeImport` takes it. */
  readonly file: string
  readonly date: string
  /** The uploaded file's name, or the RSS address. */
  readonly original: string
}

export interface PersonImports {
  readonly person: string
  readonly name: string
  /** In the order she imported them. */
  readonly imports: readonly ImportRecord[]
  readonly letterboxd: LetterboxdReport
  readonly trakt: TraktFactCounts
  readonly imdb: ImdbFactCounts
  readonly simkl: SimklFactCounts
  /** Her TV Time Fatos; the films that needed resolving are in
   * `letterboxd`, which holds every film of the resolution queue. */
  readonly tvtime: FactCounts
  /** Her generic CSVs' Fatos (#645); their queued films are in
   * `letterboxd` too. */
  readonly csv: FactCounts
  /** Her Netflix Já vistos (#644), with the series rows her newest file
   * left out; its queued titles are in `letterboxd` too. */
  readonly netflix: NetflixFactCounts
  /** What each of the other sites gave, film by film, the way the notice
   * of its import counts (#274). */
  readonly films: Readonly<Record<FilmSource, SourceFilms>>
  /** Each site's films the Catálogo does not have, from all her files of
   * it (#348): what the notice of each import said was left out. */
  readonly leftOut: Readonly<Record<FilmSource, readonly LeftOutFilm[]>>
}

/** The sites whose Fatos `films` counts by film. */
export type FilmSource =
  | 'trakt'
  | 'imdb'
  | 'simkl'
  | 'tvtime'
  | 'csv'
  | 'netflix'

/** A site's films (#274): with a Nota from it, seen in it without one, and
 * only on its watchlist. A rated film is not a Já visto too, though some
 * sites (the Trakt history, TV Time) write both: the Fato counts say what
 * the site holds, these what her Notas list shows. */
export interface SourceFilms {
  readonly rated: number
  readonly seen: number
  readonly watchlist: number
}

/** Her films of the source whose Fatos' ids start with `kind:`; her
 * Séries de TV are not counted. */
const sourceFilms = (
  db: Connection,
  slug: string,
  kind: FilmSource,
): Effect.Effect<SourceFilms, SqliteError> =>
  Effect.gen(function* () {
    const prefix = `${kind}:%`
    // Films only: a Série de TV is not a film (#514).
    const of = (table: string) =>
      `SELECT filme_id FROM ${table} WHERE pessoa = ? AND fato_id LIKE ?
       AND filme_id NOT IN (SELECT id FROM filmes WHERE kind = 'show')`
    const count = (sql: string, ...params: string[]) =>
      Effect.map(db.get(sql, ...params), (row) => Number(row?.n ?? 0))
    return {
      rated: yield* count(
        `SELECT count(DISTINCT filme_id) AS n FROM (${of('notas')})`,
        slug,
        prefix,
      ),
      seen: yield* count(
        `SELECT count(DISTINCT filme_id) AS n FROM (${of('ja_visto')})
         WHERE filme_id NOT IN (${of('notas')})`,
        slug,
        prefix,
        slug,
        prefix,
      ),
      watchlist: yield* count(
        `SELECT count(DISTINCT filme_id) AS n FROM (${of('watchlist')})
         WHERE filme_id NOT IN (${of('notas')})
           AND filme_id NOT IN (${of('ja_visto')})`,
        slug,
        prefix,
        slug,
        prefix,
        slug,
        prefix,
      ),
    }
  })

const field = (record: ReadonlyMap<string, YamlValue>, key: string) => {
  const value = record.get(key)
  return value === undefined || value === null ? '' : pyStrValue(value)
}

/** The Pessoa's imports and what they gave. */
export const personImports = (
  name: string,
): Effect.Effect<
  PersonImports,
  EngineError | SqliteError,
  Environment | Sqlite | DataStore
> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(name)
    const imports = person.imports.filter(isMapping).map((record) => ({
      kind: field(record, 'kind'),
      file: field(record, 'file'),
      date: field(record, 'date'),
      original: field(record, 'original'),
    }))
    return yield* (yield* Sqlite).read((db) =>
      Effect.gen(function* () {
        yield* requireImportTables(db)
        return {
          person: person.slug,
          name: person.name,
          imports,
          letterboxd: yield* letterboxdReport(db, person.slug),
          trakt: yield* traktFactCounts(db, person.slug),
          imdb: yield* imdbFactCounts(db, person.slug),
          simkl: yield* simklFactCounts(db, person.slug),
          tvtime: yield* tvTimeFactCounts(db, person.slug),
          csv: yield* countFacts(db, person.slug, CSV_KIND),
          netflix: yield* netflixFactCounts(db, person),
          films: {
            trakt: yield* sourceFilms(db, person.slug, 'trakt'),
            imdb: yield* sourceFilms(db, person.slug, 'imdb'),
            simkl: yield* sourceFilms(db, person.slug, 'simkl'),
            tvtime: yield* sourceFilms(db, person.slug, 'tvtime'),
            csv: yield* sourceFilms(db, person.slug, 'csv'),
            netflix: yield* sourceFilms(db, person.slug, 'netflix'),
          },
          leftOut: {
            trakt: yield* traktLeftOut(db, person),
            imdb: yield* imdbLeftOut(db, person),
            simkl: yield* simklLeftOut(db, person),
            tvtime: yield* tvTimeLeftOut(db, person),
            csv: yield* csvLeftOut(db, person),
            // Its titles have no id: none is left out, all are queued.
            netflix: [],
          },
        }
      }),
    )
  })

/** Every tconst the Pessoa's stored imports name. */
const importedTconsts = (db: Connection, person: Person) =>
  Effect.map(
    Effect.all([
      traktTconsts(person),
      imdbTconsts(person),
      simklTconsts(person),
      letterboxdTconsts(db, person),
    ]),
    (lists) => lists.flat(),
  )

/** `joinImported` for one Pessoa. */
const joinImportedOf = (person: Person) =>
  Effect.gen(function* () {
    const sqlite = yield* Sqlite
    const store = yield* DataStore
    const titles = yield* titlesToJoin(
      yield* sqlite.read((db) => importedTconsts(db, person)),
      Infinity,
    )
    if (titles.length === 0) return 0
    return yield* store.transaction(
      {
        author: ENGINE_AUTHOR,
        message: `catalog add from imports of ${person.slug}`,
      },
      (db) =>
        Effect.gen(function* () {
          const added = yield* joinTitles(db, titles)
          if (added === 0) return 0
          // As her file is now: TMDB's answers took their time.
          const current = yield* resolvePerson(person.slug)
          yield* reloadPersonTrakt(db, current)
          yield* reloadPersonImdb(db, current)
          yield* reloadPersonSimkl(db, current)
          yield* loadLetterboxd(db)
          return added
        }),
    )
  })

/** Joins to the Catálogo what the imports of every Pessoa name and it still
 * lacks (#4185): the ones of before, and what an import left for later. The
 * app runs it each day; what TMDB did not know is answered by the cache. How
 * many titles joined. A Pessoa whose imports fail goes to the log, and the
 * others go on. */
export const joinImported: Effect.Effect<
  number,
  EngineError | SqliteError,
  Environment | Sqlite | Run | Tmdb | DataStore
> = Effect.gen(function* () {
  let joined = 0
  for (const person of yield* readPeople)
    joined += yield* joinImportedOf(person).pipe(
      Effect.catch((error) =>
        Effect.as(
          Effect.logWarning(
            `imports: no title joined the Catálogo (${error._tag})`,
          ),
          0,
        ),
      ),
    )
  return joined
})
