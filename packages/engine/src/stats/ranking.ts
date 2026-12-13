// A ranking of the Estatísticas (#615, map #586): the items her films link
// to (a genre, a country, a director...), the most watched by how many of
// her films each has, and the highest rated by the mean of her Notas on
// them, among the items with at least `[stats] min_films_highest_rated`
// rated films. Each item keeps the films behind it.

import { Effect } from 'effect'
import { displayTitleSql } from '../catalog/title.ts'
import type { Weights } from '../runtime/Weights.ts'
import type { Connection, Row, SqliteError } from '../sqlite/Sqlite.ts'
import { numOrNull, text, textOrNull } from '../sqlite/row.ts'
import { asJson, type FilmSet } from './film-set.ts'
import { scaleRatingOf } from './sections/ratings.ts'

/** A film of the set behind an item. */
export interface StatsFilm {
  readonly filmId: string
  readonly title: string | null
  readonly year: number | null
  /** Her Nota on 1 to 10; null when she gave none. */
  readonly rating: number | null
}

export interface StatsItem {
  /** The IMDb genre, the entity's QID or the language's QID. */
  readonly key: string
  readonly label: string
  /** How many films of the set it has. */
  readonly films: number
  /** How many of them she rated. */
  readonly rated: number
  /** The mean of those Notas on 1 to 10; null when she rated none. */
  readonly mean: number | null
  /** Its films, her highest Notas first, at most `[stats] max_films`. */
  readonly titles: ReadonlyArray<StatsFilm>
}

export interface StatsRanking {
  /** The `[stats] top` items with the most films. */
  readonly mostWatched: ReadonlyArray<StatsItem>
  /** The `[stats] top` items with the highest mean, ties by films. */
  readonly highestRated: ReadonlyArray<StatsItem>
}

export type RankingTuning = Weights['stats']

/** A query of (filme_id, chave, rotulo), one row per film and item, over
 * the films bound as `?2` (`?1` is her slug). */
export type Links = string

const linked = (set: FilmSet, links: Links) => `
SELECT l.filme_id, l.chave, l.rotulo, ${displayTitleSql('f')} AS titulo, f.ano,
       ${scaleRatingOf(set, 'l.filme_id')} AS nota
FROM (${links}) l
LEFT JOIN filmes f ON f.id = l.filme_id
`

interface Group {
  readonly key: string
  readonly label: string
  readonly films: Array<StatsFilm>
}

/** A row of (filme_id, titulo, ano, nota) as a film of the set. */
export const statsFilm = (row: Row): StatsFilm => {
  const rating = numOrNull(row, 'nota')
  return {
    filmId: text(row, 'filme_id'),
    title: textOrNull(row, 'titulo'),
    year: numOrNull(row, 'ano'),
    rating: rating === null ? null : rating * 2,
  }
}

/** Turns the stored label into the one shown; undefined leaves the item
 * out. */
export type Label = (raw: string) => string | undefined

/** By key; with `byShown`, by the label shown, so two keys of one label
 * are one item, each film once (the themes' tags, #1239), keyed by the
 * first. */
const grouped = (
  rows: ReadonlyArray<Row>,
  label: Label,
  byShown = false,
): ReadonlyArray<Group> => {
  const groups = new Map<string, Group>()
  for (const row of rows) {
    const raw = text(row, 'chave')
    const shown = byShown
      ? label(text(row, 'rotulo'))
      : (groups.get(raw)?.label ?? label(text(row, 'rotulo')))
    if (shown === undefined) continue
    const at = byShown ? shown : raw
    const group = groups.get(at) ?? { key: raw, label: shown, films: [] }
    const film = statsFilm(row)
    if (byShown && group.films.some((f) => f.filmId === film.filmId)) continue
    group.films.push(film)
    groups.set(at, group)
  }
  return [...groups.values()]
}

const highestFirst = (a: StatsFilm, b: StatsFilm): number =>
  (b.rating ?? -1) - (a.rating ?? -1) ||
  (a.title ?? a.filmId).localeCompare(b.title ?? b.filmId, 'pt-BR')

export const filmSummary = (films: readonly StatsFilm[], maxFilms: number) => {
  const ratings = films.flatMap((f) => (f.rating === null ? [] : [f.rating]))
  const sum = ratings.reduce((total, r) => total + r, 0)
  return {
    films: films.length,
    rated: ratings.length,
    mean: ratings.length === 0 ? null : sum / ratings.length,
    titles: films.toSorted(highestFirst).slice(0, maxFilms),
  }
}

const byLabel = (a: StatsItem, b: StatsItem): number =>
  a.label.localeCompare(b.label, 'pt-BR')

/** The ranking of rows of (filme_id, chave, rotulo, titulo, ano, nota),
 * one per film and item. */
export const rankRows = (
  rows: ReadonlyArray<Row>,
  tuning: RankingTuning,
  label: Label = (raw) => raw,
  byShown = false,
): StatsRanking => {
  const items = grouped(rows, label, byShown).map(({ key, label, films }) => ({
    key,
    label,
    ...filmSummary(films, tuning.max_films),
  }))
  return {
    mostWatched: items
      .toSorted((a, b) => b.films - a.films || byLabel(a, b))
      .slice(0, tuning.top),
    highestRated: items
      .filter((i) => i.rated >= tuning.min_films_highest_rated)
      .toSorted(
        (a, b) =>
          (b.mean ?? 0) - (a.mean ?? 0) || b.films - a.films || byLabel(a, b),
      )
      .slice(0, tuning.top),
  }
}

/** Every film of the set as a row of (filme_id, titulo, ano, nota), for
 * items the engine finds outside SQL. */
export const filmRows = (
  db: Connection,
  set: FilmSet,
): Effect.Effect<ReadonlyArray<Row>, SqliteError> =>
  db.all(
    linked(
      set,
      'SELECT value AS filme_id, NULL AS chave, NULL AS rotulo FROM json_each(?2)',
    ),
    set.person,
    asJson(set.films),
  )

/** The ranking of the items `links` ties her films to. */
export const ranking = (
  db: Connection,
  set: FilmSet,
  links: Links,
  tuning: RankingTuning,
  label?: Label,
  byShown = false,
): Effect.Effect<StatsRanking, SqliteError> =>
  Effect.map(
    db.all(linked(set, links), set.person, asJson(set.films)),
    (rows) => rankRows(rows, tuning, label, byShown),
  )
