// The Séries de filmes of the progress (#617): each film series she
// started (a film of it in her set), complete when she saw every film of it
// in the Catalog, almost complete when one is missing. Only a series of
// films counts, as in the Série na ordem (#165); a franchise does not, nor
// a series with a single film in the Catalog. A series is named in
// Portuguese, Wikidata's `pt-br` or `pt`; without one, by its first film:
// "O Poderoso Chefão e sequências" (#1362), never Wikidata's English.

import type { ProgressFilm } from './catalog.ts'
import { Effect } from 'effect'
import { portugueseLabelSql } from '../../catalog/genre-label.ts'
import { displayTitleSql } from '../../catalog/title.ts'
import type { Connection, SqliteError } from '../../sqlite/Sqlite.ts'
import { numOrNull, text, textOrNull } from '../../sqlite/row.ts'
import { asJson, type FilmSet } from '../film-set.ts'

const FILM_SERIES = 'Q24856'

export interface SeriesFilm {
  readonly filmId: string
  readonly title: string
  readonly year: number | null
}

export interface SeriesProgress {
  /** The series' QID. */
  readonly key: string
  readonly label: string
  readonly seen: number
  readonly total: number
  readonly titles: readonly ProgressFilm[]
}

export interface StatsSeries {
  readonly complete: ReadonlyArray<SeriesProgress>
  readonly almostComplete: ReadonlyArray<
    SeriesProgress & { readonly missing: SeriesFilm }
  >
}

const SERIES = `
SELECT DISTINCT a.entidade_id AS serie,
       CASE WHEN ${portugueseLabelSql('e')}
            THEN COALESCE(NULLIF(r.pt_br, ''), NULLIF(r.pt, ''), e.rotulo) END AS rotulo,
       a.filme_id, ${displayTitleSql('f')} AS titulo, f.ano,
       a.filme_id IN (SELECT value FROM json_each(?1)) AS visto
FROM arestas a
JOIN filmes f ON f.id = a.filme_id
JOIN entidades e ON e.id = a.entidade_id
LEFT JOIN rotulos_wikidata r ON r.item = e.id
WHERE a.predicado = 'serie'
  AND a.entidade_id IN (SELECT item FROM series_de_filmes WHERE raiz = ?2)
  AND a.entidade_id IN (
    SELECT entidade_id FROM arestas
    WHERE predicado = 'serie' AND filme_id IN (SELECT value FROM json_each(?1)))
ORDER BY a.entidade_id, f.ano, a.filme_id
`

interface Series {
  readonly key: string
  readonly label: string
  readonly seen: Array<SeriesFilm>
  readonly missing: Array<SeriesFilm>
}

const byLabel = (a: SeriesProgress, b: SeriesProgress): number =>
  a.label.localeCompare(b.label, 'pt-BR')

const progressOf = (series: Series, maxFilms: number): SeriesProgress => ({
  key: series.key,
  label: series.label,
  seen: series.seen.length,
  titles: [
    ...series.missing.map((f) => ({ ...f, seen: false })),
    ...series.seen.slice(0, maxFilms).map((f) => ({ ...f, seen: true })),
  ],
  total: series.seen.length + series.missing.length,
})

const summary = (all: ReadonlyArray<Series>, maxFilms: number): StatsSeries => {
  const started = all.filter((s) => s.seen.length + s.missing.length > 1)
  return {
    complete: started
      .filter((s) => s.missing.length === 0)
      .map((s) => progressOf(s, maxFilms))
      .toSorted(byLabel),
    almostComplete: started
      .flatMap((s) =>
        s.missing.length === 1
          ? [{ ...progressOf(s, maxFilms), missing: s.missing[0]! }]
          : [],
      )
      .toSorted(byLabel),
  }
}

export const seriesProgress = (
  db: Connection,
  set: FilmSet,
  maxFilms: number,
): Effect.Effect<StatsSeries, SqliteError> =>
  Effect.map(db.all(SERIES, asJson(set.films), FILM_SERIES), (rows) => {
    const series = new Map<string, Series>()
    for (const row of rows) {
      const key = text(row, 'serie')
      // The rows come by year: the first is the series' first film.
      const entry: Series = series.get(key) ?? {
        key,
        label:
          textOrNull(row, 'rotulo') ?? `${text(row, 'titulo')} e sequências`,
        seen: [],
        missing: [],
      }
      const films = row['visto'] === 1 ? entry.seen : entry.missing
      films.push({
        filmId: text(row, 'filme_id'),
        title: text(row, 'titulo'),
        year: numOrNull(row, 'ano'),
      })
      series.set(key, entry)
    }
    return summary([...series.values()], maxFilms)
  })
