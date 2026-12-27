import { Clock, Effect } from 'effect'
import {
  outsideEntriesOf,
  type OutsideEntry,
} from '../catalog/anime-entries.ts'
import { searchKey } from '../catalog/search-key.ts'
import {
  episodesByTmdbPlace,
  placeKey,
  type TmdbPlace,
} from '../catalog/season-places.ts'
import {
  dateOf,
  invalidUsage,
  required,
  sourceOf,
  writePerson,
  type WrittenBy,
} from '../people/actions.ts'
import { resolvePerson } from '../people/people.ts'
import { Run } from '../runtime/Run.ts'
import { Tmdb } from '../sources/Tmdb.ts'
import { num, numOrNull, text } from '../sqlite/row.ts'
import { Sqlite, type Connection } from '../sqlite/Sqlite.ts'
import { showTitle, defaultShowTitle } from './actions.ts'
import { syncEpisodes } from './facts.ts'
import {
  isOfPart,
  ratingOfPart,
  readPartRatings,
  writePartRatings,
} from './part-ratings.ts'

// The Partes [parts] of a Série de TV (#4189): each entry the anime sites split it in, as a name over the Episódios it
// has. They come from the map (`catalog/anime-entries.ts`) at each read and are never stored, so a change of the map
// moves no mark, Nota or Progresso.
//
// Only what the map resolves is a part, and a show of a single one has none: that part is the show. The map has no
// names. A part that is a season of TMDB, or a piece of one, has the name TMDB gives that season, unless it only counts
// ("Temporada 2"). Any other is called by its place, which says no more than its Episódios do.

export interface ShowPart {
  /** What a screen calls it: `name`, with which piece of it this is, or its place in the show. */
  readonly label: string
  /** The name a source gives; null when `label` is only its place. */
  readonly name: string | null
  /** TV, ONA, OVA...; null when unknown. */
  readonly format: string | null
  /** The anime sites' ids of it. */
  readonly ids: Readonly<Record<string, number>>
  readonly from: TmdbPlace
  readonly to: TmdbPlace
  /** The numbers of `from` and `to` in the whole show. */
  readonly absolute: { readonly from: number; readonly to: number }
  /** The years of its first and last Episódios, when the IMDb says them. */
  readonly year: number | null
  readonly endYear: number | null
  /** Its Episódios (tt...), in watching order: what `markEpisodes` and `ratePart` take. */
  readonly episodes: ReadonlyArray<string>
  /** Her Nota of it, 1 to 10, and the day she gave it; null without one, or with no `person`. */
  readonly rating: { readonly value: number; readonly date: string } | null
}

export interface ShowPartsResult {
  readonly show: string
  /** In watching order; empty in a show with no parts. */
  readonly parts: ReadonlyArray<ShowPart>
  /** TMDB did not answer: another try may bring more parts, or their names. */
  readonly sourceFailed?: true
}

interface Episode extends TmdbPlace {
  readonly id: string
  readonly year: number | null
}

/** A stretch of the run; `at` are the places of its Episódios there. */
interface Stretch {
  readonly entry: OutsideEntry
  readonly at: ReadonlyArray<number>
}

/** The regular Episódios of a show, in watching order. */
const runOf = (db: Connection, show: string) =>
  Effect.map(
    db.all(
      `SELECT min(id) AS id, temporada, numero, min(ano) AS ano FROM episodios
       WHERE serie_id = ? AND temporada > 0 AND numero > 0
       GROUP BY temporada, numero ORDER BY temporada, numero`,
      show,
    ),
    (rows) =>
      rows.map((row): Episode => ({
        id: text(row, 'id'),
        season: num(row, 'temporada'),
        number: num(row, 'numero'),
        year: numOrNull(row, 'ano'),
      })),
  )

/** The places in the run of the Episódios of an entry: the site that says more of them. */
const placesOf = (
  { sites }: OutsideEntry,
  places: ReadonlyMap<string, number>,
) =>
  sites
    .map(({ ranges }) => {
      const at = new Set(
        ranges.flatMap(({ season, from, to }) =>
          season === null || from === null || to === null
            ? []
            : Array.from(
                { length: to - from + 1 },
                (_, n) =>
                  places.get(placeKey({ season, number: from + n })) ?? [],
              ).flat(),
        ),
      )
      return [...at].toSorted((a, b) => a - b)
    })
    .reduce((a, b) => (b.length > a.length ? b : a), [])

/** The stretches of the run, in order. Of two over the same Episódio, as a show and its recut, the series is the part,
 * then the one with more of them. */
const stretchesOf = (
  entries: ReadonlyArray<OutsideEntry>,
  run: ReadonlyArray<Episode>,
): ReadonlyArray<Stretch> => {
  const places = new Map(run.map((episode, n) => [placeKey(episode), n]))
  const taken = new Set<number>()
  const stretches = entries
    .map((entry) => ({ entry, at: placesOf(entry, places) }))
    .filter(({ at }) => at.length > 0)
    .toSorted(
      (a, b) =>
        Number(b.entry.format === 'TV') - Number(a.entry.format === 'TV') ||
        b.at.length - a.at.length ||
        a.at[0]! - b.at[0]!,
    )
    .filter(({ at }) => {
      if (at.some((n) => taken.has(n))) return false
      for (const n of at) taken.add(n)
      return true
    })
    .toSorted((a, b) => a.at[0]! - b.at[0]!)
  return stretches.length < 2 ? [] : stretches
}

/** Which piece of a group of Episódios each stretch is, from 1, when the stretches are all of it and nothing more; 0
 * when one is the whole. */
const piecesOf = (
  stretches: ReadonlyArray<Stretch>,
  group: ReadonlySet<number>,
): ReadonlyMap<Stretch, number> => {
  const inside = stretches.filter(({ at }) => at.some((n) => group.has(n)))
  const places = inside.flatMap(({ at }) => at)
  if (places.length !== group.size || !places.every((n) => group.has(n)))
    return new Map()
  return new Map(
    inside.map((stretch, n) => [stretch, inside.length === 1 ? 0 : n + 1]),
  )
}

const seasonGroups = (run: ReadonlyArray<Episode>) => {
  const groups = Map.groupBy(
    run.map(({ season }, n) => ({ season, n })),
    ({ season }) => season,
  )
  return new Map(
    [...groups].map(([season, all]) => [
      season,
      new Set(all.map(({ n }) => n)),
    ]),
  )
}

/** What a part is called by its place alone. */
const placeLabel = (
  stretch: Stretch,
  stretches: ReadonlyArray<Stretch>,
  run: ReadonlyArray<Episode>,
): string => {
  const seasons = seasonGroups(run)
  const first = run[stretch.at[0]!]!
  const last = run[stretch.at.at(-1)!]!
  const own = [...new Set(stretch.at.map((n) => run[n]!.season))]
  if (own.length > 1) {
    const whole =
      own.reduce((sum, season) => sum + seasons.get(season)!.size, 0) ===
      stretch.at.length
    if (!whole)
      return `T${first.season}E${first.number} a T${last.season}E${last.number}`
    return own.length === 2
      ? `Temporadas ${own.join(' e ')}`
      : `Temporadas ${own[0]} a ${own.at(-1)}`
  }
  const piece = piecesOf(stretches, seasons.get(first.season)!).get(stretch)
  const season = `Temporada ${first.season}`
  if (piece === 0) return season
  const place =
    piece !== undefined
      ? `Parte ${piece}`
      : first.number === last.number
        ? `Episódio ${first.number}`
        : `Episódios ${first.number} a ${last.number}`
  return seasons.size === 1 ? place : `${season}, ${place.toLowerCase()}`
}

/** A season's name that says only which one it is, in Portuguese or English, or has no letter of ours. */
const COUNTED =
  /^(?:(?:temporada|season|serie|series|parte|part|livro|book)?[ \d]*|\d+ ?a? temporada|[^a-z]*)$/

/** The names TMDB gives the parts that are its seasons, or pieces of them. */
const tmdbNames = Effect.fnUntraced(function* (
  show: string,
  title: string,
  stretches: ReadonlyArray<Stretch>,
  run: ReadonlyArray<Episode>,
) {
  const names = new Map<Stretch, { name: string; label: string }>()
  const tmdb = yield* Tmdb
  const seasons = [...(yield* tmdb.seasonNames(show))].filter(
    ([season, name]) => {
      const key = searchKey(name)
      return season > 0 && !COUNTED.test(key) && key !== searchKey(title)
    },
  )
  if (seasons.length === 0) return names
  const places =
    (yield* episodesByTmdbPlace(show)) ?? new Map<string, TmdbPlace>()
  const sizes = yield* tmdb.seasonSizes(show)
  const at = new Map(run.map((episode, n) => [placeKey(episode), n]))
  for (const [season, name] of seasons) {
    const group = new Set(
      [...places].flatMap(([key, place]) =>
        key.startsWith(`${season}:`) ? (at.get(placeKey(place)) ?? []) : [],
      ),
    )
    // One of its episodes has no certain place here.
    if (group.size !== sizes?.get(season)) continue
    for (const [stretch, piece] of piecesOf(stretches, group))
      names.set(stretch, {
        name,
        label: piece === 0 ? name : `${name}, parte ${piece}`,
      })
  }
  return names
})

export interface ShowPartsInput {
  readonly show: string
  /** Whose Notas of the parts come with them. */
  readonly person?: string
}

/** The parts of a Série de TV. It may ask TMDB, so no page waits for it. */
export const showParts = Effect.fnUntraced(function* (input: ShowPartsInput) {
  const { show } = input
  const sqlite = yield* Sqlite
  const { title, run, releases } = yield* sqlite.read((db) =>
    Effect.all({
      title: defaultShowTitle(db, show),
      run: runOf(db, show),
      releases: Effect.succeed(db.releases()),
    }),
  )
  const entries = yield* outsideEntriesOf(show)
  const stretches = stretchesOf(entries, run)
  const failed = yield* (yield* Run).failure
  const result = (
    parts: ReadonlyArray<ShowPart>,
    failure: string | undefined,
  ): ShowPartsResult => ({
    show,
    parts,
    ...(failure !== undefined && { sourceFailed: true }),
  })
  if (stretches.length === 0) return result([], failed)

  const names = yield* tmdbNames(show, title, stretches, run).pipe(
    Effect.catchTag('EngineError', (error) =>
      Effect.as(
        Effect.logWarning(`show parts: ${error.code}`),
        new Map<Stretch, { name: string; label: string }>(),
      ),
    ),
  )
  const ratings =
    input.person === undefined
      ? []
      : (yield* readPartRatings(
          (yield* resolvePerson(input.person)).slug,
        )).filter((rating) => releases.same(rating.show, show))
  return result(
    stretches.map((stretch): ShowPart => {
      const episodes = stretch.at.map((n) => run[n]!)
      const [first, last] = [episodes[0]!, episodes.at(-1)!]
      const ids = episodes.map(({ id }) => id)
      const rating = ratingOfPart(releases, ratings, ids)
      const named = names.get(stretch)
      return {
        label: named?.label ?? placeLabel(stretch, stretches, run),
        name: named?.name ?? null,
        format: stretch.entry.format,
        ids: Object.fromEntries(
          stretch.entry.sites.map(({ site, id }) => [site, id]),
        ),
        from: { season: first.season, number: first.number },
        to: { season: last.season, number: last.number },
        absolute: { from: stretch.at[0]! + 1, to: stretch.at.at(-1)! + 1 },
        year: first.year,
        endYear: last.year,
        episodes: ids,
        rating: rating ? { value: rating.rating, date: rating.date } : null,
      }
    }),
    yield* (yield* Run).failure,
  )
})

export interface RatePartInput extends WrittenBy {
  /** Slug, name or alias. */
  readonly person: string
  /** The Série de TV (tt...). */
  readonly show: string
  /** The Episódios of the part, as `showParts` gives them. */
  readonly episodes: ReadonlyArray<string>
  /** 1 to 10; `null` takes her Nota of the part out. */
  readonly rating: number | null
  readonly source?: string
}

export interface RatePartResult {
  readonly person: string
  readonly show: string
  readonly rating: number | null
  /** Her Nota of the part before. */
  readonly previous: number | null
}

const writePartRating = (
  input: RatePartInput,
  entries: readonly OutsideEntry[],
) =>
  writePerson(
    input,
    `nota de parte ${input.person}: ${input.show}`,
    (maybeDb) =>
      Effect.gen(function* () {
        const { rating } = input
        if (
          rating !== null &&
          !(Number.isInteger(rating) && rating >= 1 && rating <= 10)
        )
          return yield* invalidUsage(
            `nota da parte de 1 a 10: ${String(rating)}`,
          )
        const db = yield* required(maybeDb)
        const { slug } = yield* resolvePerson(input.person)
        yield* showTitle(db, input.show)
        const asked = new Set(input.episodes)
        const run = yield* runOf(db, input.show)
        const part = stretchesOf(entries, run).find(
          ({ at }) =>
            at.length === asked.size && at.every((n) => asked.has(run[n]!.id)),
        )
        const [first, ...others] = part?.at.map((n) => run[n]!.id) ?? []
        if (first === undefined)
          return yield* invalidUsage(
            `episodes são os Episódios de uma parte de ${input.show}, sem os especiais`,
          )
        const episodes = [first, ...others] as const
        const releases = db.releases()
        const all = yield* readPartRatings(slug)
        const hers = all.filter(
          (one) =>
            releases.same(one.show, input.show) &&
            isOfPart(releases, episodes, one),
        )
        const source = yield* sourceOf(input.source ?? 'conversa com o Dono')
        const kept = all.filter((one) => !hers.includes(one))
        const given = rating !== null && {
          show: releases.shown(input.show),
          episodes,
          rating,
          date: yield* dateOf(undefined),
          at: yield* Clock.currentTimeMillis,
          source,
        }
        yield* writePartRatings(slug, given ? [given, ...kept] : kept)
        yield* syncEpisodes(db, slug)
        return {
          person: slug,
          show: input.show,
          rating,
          previous: ratingOfPart(releases, hers, episodes)?.rating ?? null,
        } satisfies RatePartResult
      }),
  )

/** Resolve the map before opening the write transaction since alignment may need TMDB. */
export const ratePart = (input: RatePartInput) =>
  Effect.flatMap(outsideEntriesOf(input.show), (entries) =>
    writePartRating(input, entries),
  )
