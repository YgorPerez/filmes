import { Effect } from 'effect'
import type { Connection, Row } from '../sqlite/Sqlite.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import { genreInPortuguese, tagLabels } from '../catalog/title.ts'
import {
  AwardsToml,
  CuratedListsToml,
} from '../recommendation/signals/index.ts'
import { Environment } from '../runtime/EngineError.ts'
import {
  asJson,
  awardWinners,
  curatedLists,
  startedSeries,
  topRated,
  watchlistFilms,
  type ListInView,
} from './film-set.ts'
import { moodLinks, ownTags, RANKING_LINKS } from './sections/index.ts'

// The whole lists of the Estatísticas (#3194, spec #3166, D26): who and what appears most among the titles she saw,
// and her progress. Each entry keeps the titles behind it, so its count and the posters it opens are one thing, and no
// list is cut: the page asks for more of it, a page at a time. Films and Séries de TV count together, as in the rest
// of the page (`titles.ts`).

/** Who and what her titles link to. */
export type StatsRankingId = keyof typeof RANKING_LINKS | 'themes' | 'moods'

/** Her progress, whole or one kind of it: the curated lists, the winners of
 * each award, the Séries de filmes she started, and her own Listas and
 * watchlist. */
export type StatsProgressId =
  | 'progress'
  | 'lists'
  | 'awards'
  | 'series'
  | 'filmLists'

export type StatsListId = StatsRankingId | StatsProgressId

/** `watched`: the ones with the most titles first; `rated`: with her
 * highest mean, only those with `[stats] min_films_highest_rated` Notas. */
export type StatsListOrder = 'watched' | 'rated'

export interface StatsEntry {
  /** What `statsTitles` takes in `of`: `directors/Q123`. An entry of the
   * progress takes `/seen` or `/left` after it. */
  readonly key: string
  readonly label: string
  /** How many titles she saw of it. */
  readonly titles: number
  /** How many of them she rated. */
  readonly rated: number
  /** The mean of those Notas, 1 to 10; null without any. */
  readonly mean: number | null
  /** Of the progress only. */
  readonly progress: {
    readonly kind: Exclude<StatsProgressId, 'progress'>
    readonly total: number
    /** The owner of someone else's Lista. */
    readonly by: string | null
    /** Of the watchlist: how many are on it now. */
    readonly current: number | null
  } | null
}

/** An entry with the ids of the titles behind it. */
export interface Listed {
  readonly entry: StatsEntry
  readonly seen: ReadonlyArray<string>
  /** What is left of the list, the next to see first. */
  readonly left: ReadonlyArray<string>
}

const PROGRESS_KINDS = ['lists', 'awards', 'series', 'filmLists'] as const

const RANKINGS: ReadonlyArray<StatsRankingId> = [
  ...(Object.keys(RANKING_LINKS) as Array<keyof typeof RANKING_LINKS>),
  'themes',
  'moods',
]

export const isRanking = (of: string): of is StatsRankingId =>
  RANKINGS.some((id) => id === of)

export const isProgress = (of: string): of is StatsProgressId =>
  of === 'progress' || PROGRESS_KINDS.some((id) => id === of)

/** Her Notas of the titles, by id. */
export type Notas = ReadonlyMap<string, number | null>

const marks = (seen: ReadonlyArray<string>, notas: Notas) => {
  const given = seen.flatMap((id) => notas.get(id) ?? [])
  return {
    titles: seen.length,
    rated: given.length,
    mean:
      given.length === 0
        ? null
        : given.reduce((sum, nota) => sum + nota, 0) / given.length,
  }
}

const byLabel = (a: StatsEntry, b: StatsEntry) =>
  a.label.localeCompare(b.label, 'pt-BR') || a.key.localeCompare(b.key)

/** The items of (filme_id, chave, rotulo) rows, each title once; the tags
 * of one label are one theme (#1239). */
const itemsOf = (
  id: StatsRankingId,
  rows: ReadonlyArray<Row>,
  label: (raw: string) => string | undefined,
  notas: Notas,
): ReadonlyArray<Listed> => {
  const found = new Map<
    string,
    { key: string; label: string; titles: Set<string> }
  >()
  for (const row of rows) {
    const key = text(row, 'chave')
    const shown = label(text(row, 'rotulo'))
    if (shown === undefined) continue
    const at = id === 'themes' ? shown : key
    const item = found.get(at) ?? { key, label: shown, titles: new Set() }
    item.titles.add(text(row, 'filme_id'))
    found.set(at, item)
  }
  return [...found.values()].map((item) => {
    const seen = [...item.titles]
    return {
      entry: {
        key: `${id}/${item.key}`,
        label: item.label,
        ...marks(seen, notas),
        progress: null,
      },
      seen,
      left: [],
    }
  })
}

const same = (raw: string) => raw

/** Every item of a ranking over the titles, in no order. */
export const rankingOf = (db: Connection, id: StatsRankingId, notas: Notas) =>
  Effect.gen(function* () {
    const titles = [...notas.keys()]
    const { weights } = yield* Environment
    if (id === 'moods')
      return itemsOf(id, yield* moodLinks(db, titles, weights), same, notas)
    const read = (links: string) => db.allAlone(links, null, asJson(titles))
    if (id === 'themes') {
      const { labels } = yield* tagLabels
      const rows = yield* read(ownTags(weights.mood.genome_own_tags))
      return itemsOf(id, rows, (tag) => labels.get(tag), notas)
    }
    return itemsOf(
      id,
      yield* read(RANKING_LINKS[id]),
      id === 'genres' ? genreInPortuguese : same,
      notas,
    )
  })

/** The rankings with something in them, without computing any: the page
 * offers no empty one. A Clima comes from the genres and the themes. */
export const rankingsPresent = (
  db: Connection,
  titles: ReadonlyArray<string>,
) =>
  Effect.gen(function* () {
    const { weights } = yield* Environment
    const present = Object.entries({
      ...RANKING_LINKS,
      themes: ownTags(weights.mood.genome_own_tags),
    }).map(
      ([id, links]) => `SELECT '${id}' AS lista WHERE EXISTS (${links})`,
    )
    const rows = yield* db.all(
      present.join(' UNION ALL '),
      null,
      asJson(titles),
    )
    const found = new Set(rows.map((row) => text(row, 'lista')))
    if (found.has('genres') || found.has('themes')) found.add('moods')
    return RANKINGS.filter((id) => found.has(id))
  })

/** The entries in the order the page asks for. */
export const ordered = (
  all: ReadonlyArray<Listed>,
  order: StatsListOrder,
  fewest: number,
): ReadonlyArray<Listed> =>
  order === 'rated'
    ? all
        .filter(({ entry }) => entry.rated >= fewest)
        .toSorted(
          ({ entry: a }, { entry: b }) =>
            (b.mean ?? 0) - (a.mean ?? 0) ||
            b.titles - a.titles ||
            byLabel(a, b),
        )
    : all.toSorted(
        ({ entry: a }, { entry: b }) => b.titles - a.titles || byLabel(a, b),
      )

/** A list of titles to see, before anyone's progress on it. */
interface ToSee {
  readonly kind: Exclude<StatsProgressId, 'progress'>
  readonly key: string
  readonly label: string
  readonly by?: string | null
  readonly current?: number
  readonly films: ReadonlyArray<string>
  /** Its titles have an order of their own. */
  readonly inOrder?: boolean
}

const VOTES = `SELECT id, votos FROM filmes
  WHERE id IN (SELECT value FROM json_each(?1))`

/** The key of the highest IMDb ratings, and of her watchlist. */
const TOP_RATED_KEY = 'top-rated'
const WATCHLIST_KEY = 'watchlist'

/** What only she sees of her progress. */
interface Hers {
  readonly person: string
  readonly lists: ReadonlyArray<ListInView>
}

const toSee = (
  db: Connection,
  titles: ReadonlyArray<string>,
  hers: Hers | null,
) =>
  Effect.gen(function* () {
    const environment = yield* Environment
    const config = {
      curatedLists: yield* environment.readConfig(
        'curated_lists',
        CuratedListsToml,
      ),
      awards: yield* environment.readConfig('awards', AwardsToml),
    }
    const best = yield* topRated(db, environment.weights.stats)
    const watchlist =
      hers === null ? null : yield* watchlistFilms(db, hers.person)
    const all: ReadonlyArray<ToSee> = [
      {
        kind: 'lists',
        key: TOP_RATED_KEY,
        label: '',
        films: best,
        inOrder: true,
      },
      ...(yield* curatedLists(db, config)).map(({ item, films }) => ({
        kind: 'lists' as const,
        ...item,
        films,
      })),
      ...(yield* awardWinners(db, config)).map(({ item, films }) => ({
        kind: 'awards' as const,
        ...item,
        films,
      })),
      ...(yield* startedSeries(db, titles)).map((series) => ({
        kind: 'series' as const,
        key: series.key,
        label: series.label,
        films: [...series.seen, ...series.missing].map((film) => film.filmId),
        inOrder: true,
      })),
      ...(hers?.lists ?? []).map(({ list, ownerName }) => ({
        kind: 'filmLists' as const,
        key: list.id,
        label: list.title,
        by: list.owner === hers?.person ? null : ownerName,
        films: list.items.map((item) => item.film),
        inOrder: true,
      })),
      {
        kind: 'filmLists',
        key: WATCHLIST_KEY,
        label: '',
        films: watchlist?.films ?? [],
        current: watchlist?.current,
      },
    ]
    return all.filter(({ films }) => films.length > 0)
  })

/** Unfinished first, the closest to done before; then the finished, then
 * the ones not started. */
const rank = ({ seen, left }: Listed) =>
  seen.length === 0 ? 2 : left.length === 0 ? 1 : 0

const closest = (a: Listed, b: Listed) =>
  rank(a) - rank(b) ||
  b.seen.length / (b.seen.length + b.left.length) -
    a.seen.length / (a.seen.length + a.left.length) ||
  a.left.length - b.left.length ||
  byLabel(a.entry, b.entry)

/** Her progress on every list, the closest to done first; `hers` is null
 * on her Perfil, which shows neither her Listas nor her watchlist. */
export const progressOf = (
  db: Connection,
  notas: Notas,
  hers: Hers | null,
) =>
  Effect.gen(function* () {
    const lists = yield* toSee(db, [...notas.keys()], hers)
    const votes = new Map(
      (yield* db.all(
        VOTES,
        asJson([...new Set(lists.flatMap(({ films }) => films))]),
      )).map((row) => [text(row, 'id'), numOrNull(row, 'votos') ?? 0]),
    )
    return lists
      .map((list): Listed => {
        const seen = list.films.filter((id) => notas.has(id))
        const missing = list.films.filter((id) => !notas.has(id))
        return {
          entry: {
            key: `${list.kind}/${list.key}`,
            label: list.label,
            ...marks(seen, notas),
            progress: {
              kind: list.kind,
              total: list.films.length,
              by: list.by ?? null,
              current: list.current ?? null,
            },
          },
          seen,
          left: list.inOrder
            ? missing
            : missing.toSorted(
                (a, b) => (votes.get(b) ?? 0) - (votes.get(a) ?? 0),
              ),
        }
      })
      .toSorted(closest)
  })

/** The kinds of progress she has something of, in the page's order. */
export const progressKinds = (all: ReadonlyArray<Listed>) =>
  PROGRESS_KINDS.filter((kind) =>
    all.some(
      ({ entry, seen }) =>
        entry.progress?.kind === kind &&
        (seen.length > 0 || kind === 'filmLists'),
    ),
  )
