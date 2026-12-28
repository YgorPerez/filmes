import { Effect } from 'effect'
import { groupLimit } from '../households/child-limit.ts'
import { Guardian, type GuardianHeadline } from '../sources/Guardian.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import { Sqlite, type Connection } from '../sqlite/Sqlite.ts'
import { aboutFilm, possibleTitles, type FilmNames } from './film-headlines.ts'
import { searchKey } from './search-key.ts'

// Notícias (#3850): the Guardian's headlines about a film, on its page. The page asks only `filmNewsOffered`, which
// reads the database and what is kept; the Guardian is asked when she comes near the section. Not Evidência nor Fato: the
// Recomendação never reads it, and the MCP has no tool for it.

/** The most headlines a page shows. */
const SHOWN = 10

export interface FilmNewsRequest {
  /** The film's Catalog id (tt...). */
  readonly film: string
  /** Who reads; null for a visitor. */
  readonly viewer: string | null
}

const labelled = (row: Record<string, unknown>, columns: readonly string[]) =>
  columns
    .map((column) => row[column])
    .filter((title): title is string => typeof title === 'string' && !!title)

/** The titles, each once by its key. */
const eachOnce = (titles: readonly string[]) => [
  ...new Map(titles.map((title) => [searchKey(title), title])).values(),
]

/** The titles of the film in English: the IMDb's, Wikidata's (which has the
 * British one of a film the IMDb lists by the American) and the original
 * when it only makes the first longer ("Dune: Part One"). */
const titlesOf = (db: Connection, film: string) =>
  Effect.gen(function* () {
    const row = yield* db.get(
      `SELECT f.titulo, f.titulo_original, f.ano, w.en, w.mul FROM filmes f
         LEFT JOIN metadados_wikidata m ON m.propriedade = 'P345' AND m.valor = f.id
         LEFT JOIN rotulos_wikidata w ON w.item = m.item
        WHERE f.id = ? AND f.kind = 'film' ORDER BY m.item LIMIT 1`,
      film,
    )
    const year = row && numOrNull(row, 'ano')
    if (!row || !year) return null
    const title = text(row, 'titulo')
    const longer = labelled(row, ['titulo_original']).filter((original) =>
      searchKey(original).startsWith(`${searchKey(title)} `),
    )
    return {
      year,
      titles: eachOnce([title, ...longer, ...labelled(row, ['en', 'mul'])]),
    }
  })

/** A name of two parts, and the other way round: Wikidata's "Joon-Ho Bong"
 * is the press's "Bong Joon-Ho". */
const bothOrders = (name: string) => {
  const [first, last, ...more] = name.split(' ')
  return last && more.length === 0 ? [name, `${last} ${first}`] : [name]
}

const DIRECTORS = `SELECT e.rotulo FROM arestas a JOIN entidades e ON e.id = a.entidade_id
  WHERE a.filme_id = ? AND a.predicado = 'diretor' ORDER BY e.rotulo`

const directorsOf = (db: Connection, film: string) =>
  Effect.map(db.all(DIRECTORS, film), (rows) =>
    rows.flatMap((row) => bothOrders(text(row, 'rotulo'))),
  )

/** The other films of its series and of its TMDB collection. */
const seriesOf = (db: Connection, film: string) =>
  Effect.map(
    db.all(
      `SELECT DISTINCT f.titulo FROM filmes f WHERE f.id <> ?1 AND f.id IN (
         SELECT b.filme_id FROM arestas a
           JOIN arestas b ON b.entidade_id = a.entidade_id AND b.predicado = 'serie'
          WHERE a.filme_id = ?1 AND a.predicado = 'serie'
            AND a.entidade_id IN (SELECT item FROM series_de_filmes)
         UNION
         SELECT b.filme_id FROM colecoes_tmdb a
           JOIN colecoes_tmdb b ON b.colecao_id = a.colecao_id
          WHERE a.filme_id = ?1)`,
      film,
    ),
    (rows) => rows.map((row) => text(row, 'titulo')),
  )

const namesakesOf = (db: Connection, film: string, titles: readonly string[]) =>
  Effect.gen(function* () {
    const rows = yield* db.all(
      `SELECT DISTINCT b.filme_id, b.ano FROM titulos_busca b
        WHERE b.chave IN (SELECT value FROM json_each(?)) AND b.filme_id <> ?`,
      JSON.stringify(titles.map(searchKey)),
      film,
    )
    return yield* Effect.forEach(rows, (row) =>
      Effect.map(directorsOf(db, text(row, 'filme_id')), (directors) => ({
        directors,
        year: numOrNull(row, 'ano'),
      })),
    )
  })

/** What tells the film in a headline; null with no year or no director, by
 * which nothing could be told, and for a Série de TV. */
const filmNames = (db: Connection, film: string) =>
  Effect.gen(function* () {
    const named = yield* titlesOf(db, film)
    const directors = yield* directorsOf(db, film)
    if (named === null || directors.length === 0) return null
    const { titles, year } = named
    const own = new Set(titles.map(searchKey))
    return {
      titles,
      year,
      directors,
      // Its production and festivals come before the year it opens.
      from: `${year - 1}-06-01`,
      series: (yield* seriesOf(db, film)).filter(
        (title) => !own.has(searchKey(title)),
      ),
      namesakes: yield* namesakesOf(db, film, titles),
    } satisfies FilmNames
  })

/** Those of `keys` that are the title of another film. */
const knownTitles = (db: Connection, film: string, keys: readonly string[]) =>
  Effect.map(
    db.all(
      `SELECT DISTINCT chave FROM titulos_busca
        WHERE chave IN (SELECT value FROM json_each(?)) AND filme_id <> ?`,
      JSON.stringify(keys),
      film,
    ),
    (rows) => new Set(rows.map((row) => text(row, 'chave'))),
  )

const CAN_BE_TOLD = `SELECT 1 FROM filmes f
  WHERE f.id = ? AND f.kind = 'film' AND f.ano IS NOT NULL
    AND EXISTS (SELECT 1 FROM arestas a WHERE a.filme_id = f.id AND a.predicado = 'diretor')`

/** The film the section is offered on to `viewer`; null for a child, whose
 * age nobody checked the headlines for, and where nothing can be asked. */
const offered = ({ film, viewer }: FilmNewsRequest) =>
  Effect.gen(function* () {
    if (!(yield* Guardian).hasKey) return null
    if (viewer !== null && (yield* groupLimit([viewer]))) return null
    return yield* (yield* Sqlite).read((db) => {
      const id = db.releases().shown(film)
      return Effect.map(db.get(CAN_BE_TOLD, id), (told) => (told ? id : null))
    })
  })

/** Whether the film's page has the section: false when what is kept says the
 * Guardian has nothing. It never asks the Guardian. */
export const filmNewsOffered = (request: FilmNewsRequest) =>
  Effect.gen(function* () {
    const film = yield* offered(request)
    if (film === null) return false
    const kept = yield* (yield* Guardian).kept(film)
    return kept === undefined || kept.length > 0
  })

/** The Guardian's headlines about the film, the newest first; none when
 * there is none, to a child, past the limit or when it did not answer. */
export const filmNews = (request: FilmNewsRequest) =>
  Effect.gen(function* () {
    const film = yield* offered(request)
    if (film === null) return []
    const guardian = yield* Guardian
    const kept = yield* guardian.kept(film)
    if (kept !== undefined) return kept
    const sqlite = yield* Sqlite
    const names = yield* sqlite.read((db) => filmNames(db, film))
    if (names === null) return []
    const articles = yield* guardian.search(film, names)
    if (articles === null) return []
    const known = yield* sqlite.read((db) =>
      knownTitles(db, film, possibleTitles(articles, names)),
    )
    const headlines: GuardianHeadline[] = aboutFilm(articles, names, known)
      .slice(0, SHOWN)
      .map(({ headline, byline, date, url, photo }) => ({
        headline,
        byline,
        date,
        url,
        photo,
      }))
      .toSorted((a, b) => b.date.localeCompare(a.date))
    yield* guardian.keep(film, headlines)
    return headlines
  })
