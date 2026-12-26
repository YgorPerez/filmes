import type { SQLOutputValue } from 'node:sqlite'
import { Effect } from 'effect'
import { pyRepr } from '../compat/text.ts'
import type { EngineError, Environment } from '../runtime/EngineError.ts'
import { Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'
import { resolvePerson } from '../people/people.ts'
import { ownSignIn } from '../runtime/Run.ts'
import type { DataStore } from '../data/DataStore.ts'
import { listGet } from '../social/lists.ts'
import type { Viewer } from '../social/visibility.ts'

// CSV as Python's `csv.writer` writes it with the default `excel` dialect: fields joined by commas, a field quoted
// only when it holds a comma, a quote or a line break (quotes doubled inside), and every row ended by "\r\n".

const NEEDS_QUOTES = /[",\r\n]/

const field = (text: string): string =>
  NEEDS_QUOTES.test(text) ? `"${text.replaceAll('"', '""')}"` : text

/** One row, with its line ending. A row of one empty field is `""`, so a
 * reader sees a row and not a blank line. */
export const csvRow = (fields: ReadonlyArray<string>): string =>
  (fields.length === 1 && fields[0] === ''
    ? '""'
    : fields.map(field).join(',')) + '\r\n'

/** One row of a file for Letterboxd's importer
 * (letterboxd.com/about/importing-data): a field with a comma, a quote or a
 * line break goes in quotes, as in `csvRow`, but a quote inside is escaped
 * with a backslash, as that page asks. */
const letterboxdRow = (fields: ReadonlyArray<string>): string =>
  fields
    .map((text) =>
      NEEDS_QUOTES.test(text) ? `"${text.replaceAll('"', '\\"')}"` : text,
    )
    .join(',') + '\r\n'

// What every export format gives back, and how it reads a column.

interface ExportFile {
  /** How many Notas went into the file. */
  readonly ratings: number
  /** How many films went into the file (#1301). */
  readonly films: number
  /** How many of its films are outside the Catálogo. */
  readonly outsideCatalog: number
  /** The file, as UTF-8 text. */
  readonly content: string
}

/** The file of the Pessoa with this slug. */
type FileWriter = (
  slug: string,
) => Effect.Effect<ExportFile, EngineError | SqliteError, Sqlite>

/** From 0.5 to 5 stars to 1 to 10: a half star becomes an exact integer. */
const tenScale = (rating: number): number => Math.trunc(rating * 2 + 0.5)

type Value = SQLOutputValue | undefined

const text = (value: Value): string => (typeof value === 'string' ? value : '')

/** Python's `str()` of an INTEGER column, blank for NULL. */
const integer = (value: Value): string =>
  typeof value === 'number' || typeof value === 'bigint'
    ? String(value)
    : text(value)

/** Python's `str()` of a REAL column ("8.0"), blank for NULL. */
const real = (value: Value): string =>
  typeof value === 'number' ? pyRepr(value) : text(value)

// The IMDb ratings CSV ("Your Ratings" > Export), the one format the MovieLens import takes (movielens.org, Import
// or Export Data).
//
// Each film goes with its current Nota (the latest), doubled to IMDb's 1 to 10 scale. What the Catálogo lacks stays
// blank; a film outside it has only its tconst, the rating, the date and the URL.

export const IMDB_HEADER = [
  'Const',
  'Your Rating',
  'Date Rated',
  'Title',
  'Original Title',
  'URL',
  'Title Type',
  'IMDb Rating',
  'Runtime (mins)',
  'Year',
  'Genres',
  'Num Votes',
  'Release Date',
  'Directors',
] as const

const RATINGS = `
SELECT n.filme_id AS film, n.nota AS rating, n.data AS date, f.id AS in_catalog,
       f.titulo AS title, f.nota_imdb AS imdb_rating, f.duracao_min AS runtime,
       f.ano AS year, f.votos AS votes,
       (SELECT group_concat(genero, ', ') FROM
            (SELECT genero FROM generos_imdb WHERE filme_id = n.filme_id ORDER BY ordem)) AS genres,
       (SELECT group_concat(rotulo, ', ') FROM
            (SELECT e.rotulo FROM arestas a JOIN entidades e ON e.id = a.entidade_id
             WHERE a.filme_id = n.filme_id AND a.predicado = 'diretor' ORDER BY e.rotulo)) AS directors
FROM notas_vigentes n LEFT JOIN filmes f ON f.id = n.filme_id
WHERE n.pessoa = ?
ORDER BY n.data DESC, n.filme_id
`

/** The current Notas of the Pessoa with this slug. */
const imdbFile: FileWriter = (slug) =>
  Effect.gen(function* () {
    const sqlite = yield* Sqlite
    const rows = yield* sqlite.read((db) => db.all(RATINGS, slug))
    let content = csvRow(IMDB_HEADER)
    let outsideCatalog = 0
    for (const row of rows) {
      const film = text(row['film'])
      const inCatalog = row['in_catalog'] !== null
      if (!inCatalog) outsideCatalog++
      content += csvRow([
        film,
        String(tenScale(Number(row['rating']))),
        text(row['date']),
        text(row['title']),
        '',
        `https://www.imdb.com/title/${film}/`,
        inCatalog ? 'Movie' : '',
        real(row['imdb_rating']),
        integer(row['runtime']),
        integer(row['year']),
        text(row['genres']),
        inCatalog ? integer(row['votes']) : '',
        '',
        text(row['directors']),
      ])
    }
    return { ratings: rows.length, films: rows.length, outsideCatalog, content }
  })

// The CSV Letterboxd's importer reads (letterboxd.com/about/importing-data, #286), so what a Pessoa rated and saw
// in filmes reaches her diary.
//
// One row per film she has a Nota or a Já visto of:
// - imdbID, by which Letterboxd finds the film; Title and Year from the
//   Catálogo, blank outside it.
// - Rating10: her current Nota (from an import, the Feedback, the Cartaz or
//   the conversation), doubled to 1 to 10; blank with only a Já visto.
// - WatchedDate: the last day she watched it, or the day of the Nota when
//   filmes has no Já visto of it. Letterboxd makes it a diary entry, and a
//   row with the date of an entry she has updates that entry, so exporting
//   again adds none.
// - Review: what she last said of the film (the Feedback's comment, the
//   Cartaz's "achou"), but not what came from her Letterboxd itself, which
//   is there already.
//
// Newest first, as the IMDb CSV.

const LETTERBOXD_HEADER = [
  'imdbID',
  'Title',
  'Year',
  'Rating10',
  'WatchedDate',
  'Review',
] as const

const FILMS = `
WITH films AS (
    SELECT filme_id FROM notas_vigentes WHERE pessoa = ?1
    UNION SELECT filme_id FROM ja_visto WHERE pessoa = ?1
), dated AS (
    SELECT f.filme_id AS film, c.id AS in_catalog, c.titulo AS title, c.ano AS year,
           n.nota AS rating,
           coalesce((SELECT max(substr(j.data, 1, 10)) FROM ja_visto j
                     WHERE j.pessoa = ?1 AND j.filme_id = f.filme_id),
                    substr(n.data, 1, 10)) AS watched,
           (SELECT d.texto FROM declarados d
            WHERE d.pessoa = ?1 AND d.alvo = f.filme_id AND d.especifico = 1
              AND d.fato_id NOT LIKE 'letterboxd:%'
            ORDER BY d.data DESC, d.fato_id DESC LIMIT 1) AS review
    FROM films f
    LEFT JOIN filmes c ON c.id = f.filme_id
    LEFT JOIN notas_vigentes n ON n.pessoa = ?1 AND n.filme_id = f.filme_id
)
SELECT * FROM dated ORDER BY watched DESC, film
`

/** The Notas and Já vistos of the Pessoa with this slug. */
const letterboxdFile: FileWriter = (slug) =>
  Effect.gen(function* () {
    const sqlite = yield* Sqlite
    const rows = yield* sqlite.read((db) => db.all(FILMS, slug))
    let content = letterboxdRow(LETTERBOXD_HEADER)
    let ratings = 0
    let outsideCatalog = 0
    for (const row of rows) {
      const rated = row['rating'] !== null
      if (rated) ratings++
      if (row['in_catalog'] === null) outsideCatalog++
      content += letterboxdRow([
        text(row['film']),
        text(row['title']),
        integer(row['year']),
        rated ? String(tenScale(Number(row['rating']))) : '',
        text(row['watched']),
        text(row['review']),
      ])
    }
    return { ratings, films: rows.length, outsideCatalog, content }
  })

// Her Watchlist as the CSV Letterboxd's watchlist importer reads (letterboxd.com/about/importing-data, #1301): the
// films on her current Watchlist, of any source (the latest import of each, the Lista do Finder), without the ones
// she saw, as Só das listas reads it. One row per film: imdbID, by which Letterboxd finds it, and Title and Year
// from the Catálogo, blank outside it. The latest entry first.

const HEADER = ['imdbID', 'Title', 'Year'] as const

const LetterboxdWatchlistFILMS = `
SELECT w.filme_id AS film, f.id AS in_catalog, f.titulo AS title, f.ano AS year,
       max(w.data) AS listed
FROM watchlist w LEFT JOIN filmes f ON f.id = w.filme_id
WHERE w.pessoa = ?1
  AND NOT EXISTS (
      SELECT 1 FROM ja_vistos j WHERE j.pessoa = ?1 AND j.filme_id = w.filme_id)
GROUP BY w.filme_id
ORDER BY listed DESC, w.filme_id
`

/** The current Watchlist of the Pessoa with this slug, without what she
 * saw. */
const letterboxdWatchlistFile: FileWriter = (slug) =>
  Effect.gen(function* () {
    const sqlite = yield* Sqlite
    const rows = yield* sqlite.read((db) =>
      db.all(LetterboxdWatchlistFILMS, slug),
    )
    let content = letterboxdRow(HEADER)
    let outsideCatalog = 0
    for (const row of rows) {
      if (row['in_catalog'] === null) outsideCatalog++
      content += letterboxdRow([
        text(row['film']),
        text(row['title']),
        integer(row['year']),
      ])
    }
    return { ratings: 0, films: rows.length, outsideCatalog, content }
  })

// A Pessoa's Notas in another service's file (`filmes/exportar/imdb.py`, #286). Each format is a file of this
// folder that writes the text:
//
// - imdb: the IMDb ratings CSV, the one format the MovieLens import takes.
// - letterboxd: the CSV Letterboxd's importer reads, for her diary.
// - letterboxd-watchlist: her current Watchlist, for Letterboxd's
//   watchlist importer (#1301).
//
// The result carries the file's text, not a path: the web app and the MCP hand it to whoever asked for it.

export const EXPORT_FORMATS = [
  'imdb',
  'letterboxd',
  'letterboxd-watchlist',
] as const
export type ExportFormat = (typeof EXPORT_FORMATS)[number]

export interface ExportResult extends ExportFile {
  /** The Pessoa's slug. */
  readonly person: string
  readonly format: ExportFormat
}

const FILES: Record<ExportFormat, FileWriter> = {
  imdb: imdbFile,
  letterboxd: letterboxdFile,
  'letterboxd-watchlist': letterboxdWatchlistFile,
}

/** The Notas of the Pessoa named `person` (slug, name or alias), in
 * `format`. */
export const exportRatings = (
  person: string,
  format: ExportFormat,
): Effect.Effect<
  ExportResult,
  EngineError | SqliteError,
  Environment | Sqlite | DataStore
> =>
  Effect.gen(function* () {
    yield* ownSignIn
    const { slug } = yield* resolvePerson(person)
    const file = yield* FILES[format](slug)
    return { person: slug, format, ...file }
  })

// One of her Listas as the CSV Letterboxd's list importer reads (letterboxd.com/about/importing-data, #1301):
// imdbID, by which Letterboxd finds each film, Title and Year from the Catálogo, the note of the film in the Review
// column, which the importer keeps as the entry's note, and, on a numbered Lista, its Position first. The films in
// her order.
//
// The Lista is read as `listGet` reads it: one the viewer may not see is `not_found`, as one that does not exist.

export interface FilmListExportInput {
  /** The Lista's id. */
  readonly id: string
  /** Quem olha: the logged-in Pessoa, `null` for nobody. */
  readonly viewer: Viewer
}

export interface FilmListExport {
  readonly id: string
  readonly title: string
  /** How many films went into the file. */
  readonly films: number
  /** The file, as UTF-8 text. */
  readonly content: string
}

const CATALOG = `
SELECT id, titulo AS title, ano AS year FROM filmes
WHERE id IN (SELECT value FROM json_each(?))
`

/** The Lista `id` as Letterboxd's list CSV. */
export const exportFilmList = (
  input: FilmListExportInput,
): Effect.Effect<
  FilmListExport,
  EngineError | SqliteError,
  DataStore | Sqlite | Environment
> =>
  Effect.gen(function* () {
    yield* ownSignIn
    const list = yield* listGet(input)
    const sqlite = yield* Sqlite
    const rows = yield* sqlite.read((db) =>
      db.all(CATALOG, JSON.stringify(list.items.map((i) => i.film))),
    )
    const catalog = new Map(rows.map((row) => [text(row['id']), row]))
    const header = ['imdbID', 'Title', 'Year', 'Review']
    let content = letterboxdRow(list.ranked ? ['Position', ...header] : header)
    list.items.forEach((item, index) => {
      const row = catalog.get(item.film)
      const fields = [
        item.film,
        text(row?.['title']),
        integer(row?.['year']),
        item.note ?? '',
      ]
      content += letterboxdRow(
        list.ranked ? [String(index + 1), ...fields] : fields,
      )
    })
    return {
      id: list.id,
      title: list.title,
      films: list.items.length,
      content,
    }
  })
