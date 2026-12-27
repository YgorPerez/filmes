import type { AddedEpisode } from '../data/catalog-additions.ts'
import { searchKey } from '../catalog/search-key.ts'
import type { TmdbEpisode } from '../sources/Tmdb.ts'

// The Episódios TMDB gives an added show (#4083, ADR 0018). IMDb wins: TMDB fills only what the Catálogo lacks.
//
// One with no IMDb id has a provisional id [provisional id]: `tt0` and TMDB's number of the episode in nine digits.
// IMDb pads its ids with zeros only up to seven digits, so none of ten starts with a zero, and everything that reads a
// tconst (the histories, the installed app, an image the deploy goes back to) takes it. TMDB's number does not change
// with the episode's place, so neither does the id, in a rebuild or not.
//
// Once an IMDb id is known it takes the provisional one's place, and `episodes/move.ts` moves what a Pessoa has under
// it. A wrong match is worse than a mark left where it is, so a place matches only when nothing says that the two
// sources split the show in another way.

const PROVISIONAL = /^tt0\d{9}$/

/** Whether the id is one of ours, which no source outside knows. */
export const isProvisional = (episode: string): boolean =>
  PROVISIONAL.test(episode)

const HIGHEST = 999_999_999

const provisionalId = ({ tmdbId }: Pick<AddedEpisode, 'tmdbId'>) =>
  `tt0${String(tmdbId).padStart(9, '0')}`

/** The id the Episódio goes by. */
export const episodeId = (e: AddedEpisode): string =>
  e.tconst ?? provisionalId(e)

/** What TMDB puts where it has no name: "Episódio 2", "Episode 2". */
const PLACEHOLDER = /^(episodio|episode|capitulo|chapter) [\d ]+$/

/** The name TMDB gives an episode; empty for one that only counts it. */
export const nameOf = (title: string | undefined): string =>
  title === undefined || PLACEHOLDER.test(searchKey(title)) ? '' : title

/** The Episódios of a show after TMDB's `answer`: each keeps the IMDb id it
 * had, and one TMDB no longer lists stays as `gone`. An empty answer about a
 * show that had some says nothing. */
export const afterAnswer = (
  before: ReadonlyArray<AddedEpisode>,
  answer: ReadonlyArray<TmdbEpisode>,
  imdbIds: ReadonlyMap<number, string> = new Map(),
): ReadonlyArray<AddedEpisode> => {
  const listed = answer.filter(({ tmdbId }) => tmdbId <= HIGHEST)
  if (listed.length === 0) return before
  const had = new Map(before.map((e) => [e.tmdbId, e]))
  const now = new Set(listed.map(({ tmdbId }) => tmdbId))
  return [
    ...listed.map(
      ({ tmdbId, season, number, title, date, runtime }): AddedEpisode => ({
        tmdbId,
        tconst: had.get(tmdbId)?.tconst ?? imdbIds.get(tmdbId) ?? null,
        season,
        number,
        title: nameOf(title) || null,
        date,
        runtime,
      }),
    ),
    ...before
      .filter(({ tmdbId }) => !now.has(tmdbId))
      .map((e): AddedEpisode => ({ ...e, gone: true })),
  ]
}

/** An Episódio the Catálogo has of the show, IMDb's or one of these. */
export interface CatalogRow {
  readonly id: string
  readonly season: number | null
  readonly number: number | null
  readonly year: number | null
}

interface Place {
  readonly season: number | null
  readonly number: number | null
}
const placeOf = ({ season, number }: Place) => `${season}.${number}`

/** Why a mark stays under its provisional id. */
export type LeftReason =
  | 'TMDB no longer lists it'
  | 'IMDb has another episode in its place'
  | 'IMDb splits the seasons in another way'

export interface PlacedEpisodes {
  /** The same Episódios, with the IMDb ids found by place. */
  readonly episodes: ReadonlyArray<AddedEpisode>
  /** Those the Catálogo takes from TMDB. */
  readonly fromTmdb: ReadonlyArray<AddedEpisode>
  /** The ids that changed, old to new. */
  readonly moves: ReadonlyMap<string, string>
  /** The ids that are neither in the Catálogo nor moved. */
  readonly left: ReadonlyMap<string, LeftReason>
}

const sameYears = (row: CatalogRow, { date }: AddedEpisode) =>
  row.year === null ||
  date === null ||
  // An episode of the turn of the year has one in each source.
  Math.abs(row.year - Number(date.slice(0, 4))) <= 1

/** The live Episódio that took the place of a gone one, when TMDB wrote it
 * again: the same place on the same day. */
const heirOf = (
  gone: AddedEpisode,
  episodes: ReadonlyArray<AddedEpisode>,
): AddedEpisode | undefined =>
  gone.date === null
    ? undefined
    : episodes.find(
        (e) => !e.gone && placeOf(e) === placeOf(gone) && e.date === gone.date,
      )

/** What each old id of these Episódios is now, by what the list says. */
export const movesOf = (
  episodes: ReadonlyArray<AddedEpisode>,
): ReadonlyMap<string, string> => {
  const moves = new Map<string, string>()
  for (const e of episodes) {
    const now = episodeId((e.gone && heirOf(e, episodes)) || e)
    for (const old of [provisionalId(e), episodeId(e)])
      if (old !== now) moves.set(old, now)
  }
  return moves
}

/** From each id to the one it has in `episodes`, `listed` once placed. */
const allMoves = (
  listed: ReadonlyArray<AddedEpisode>,
  episodes: ReadonlyArray<AddedEpisode>,
) => {
  const moves = new Map(movesOf(episodes))
  listed.forEach((before, at) => {
    const now = episodeId(episodes[at]!)
    const old = episodeId(before)
    // An IMDb id the Catálogo has no more: IMDb gave the place to another.
    if (old !== now) moves.set(old, now)
  })
  return moves
}

/** Places the Episódios of a show among `rows`, the ones the Catálogo has of
 * it: first by the IMDb id, then by season and number. */
export const placeEpisodes = (
  rows: ReadonlyArray<CatalogRow>,
  listed: ReadonlyArray<AddedEpisode>,
): PlacedEpisodes => {
  const imdb = rows.filter(({ id }) => !isProvisional(id))
  const inCatalog = new Set(imdb.map(({ id }) => id))
  const live = listed.filter((e) => !e.gone)
  const isThere = ({ tconst }: AddedEpisode) =>
    tconst !== null && inCatalog.has(tconst)
  const taken = new Set(live.filter(isThere).map(episodeId))
  const numbered = imdb.filter((row) => row.season! > 0 && row.number! > 0)
  const rowsAt = Map.groupBy(numbered, placeOf)
  const placesListed = new Set(live.map(placeOf))
  /** The seasons with an episode of IMDb's that TMDB does not have. */
  const strays = new Set(
    numbered
      .filter((row) => !taken.has(row.id) && !placesListed.has(placeOf(row)))
      .map((row) => row.season!),
  )
  /** The seasons with one of TMDB's that IMDb does not have. */
  const extras = new Set(
    live
      .filter((e) => !isThere(e) && !rowsAt.has(placeOf(e)))
      .map(({ season }) => season),
  )
  /** The number means the same episode while every earlier season has the same
   * ones on both sides. */
  const sameNumbers = (season: number) =>
    ![...strays, ...extras].some((other) => other < season)

  const byPlace = (e: AddedEpisode): AddedEpisode => {
    if (e.gone || isThere(e)) return e
    const [row, ...others] = rowsAt.get(placeOf(e)) ?? []
    return row !== undefined &&
      others.length === 0 &&
      !taken.has(row.id) &&
      sameNumbers(e.season) &&
      sameYears(row, e)
      ? { ...e, tconst: row.id }
      : e
  }
  const episodes = listed.map(byPlace)
  const reasonAgainst = (e: AddedEpisode): LeftReason | undefined => {
    if (e.gone) return 'TMDB no longer lists it'
    if (rowsAt.has(placeOf(e))) return 'IMDb has another episode in its place'
    return [...strays].some((season) => season !== e.season)
      ? 'IMDb splits the seasons in another way'
      : undefined
  }
  const moves = allMoves(listed, episodes)
  const fromTmdb: AddedEpisode[] = []
  const left = new Map<string, LeftReason>()
  for (const e of episodes) {
    if (isThere(e) || moves.has(episodeId(e))) continue
    const reason = reasonAgainst(e)
    if (reason === undefined) fromTmdb.push(e)
    else left.set(episodeId(e), reason)
  }
  return { episodes, fromTmdb, moves, left }
}
