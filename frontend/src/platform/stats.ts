import {
  filmCovers,
  groupYearInReview,
  groupYearsInReview,
  readHousehold,
  readPeople,
  type Engine,
  type GroupReviewWho,
  type GroupYearInReview,
  groupStats,
  type GroupStats,
  type GroupStatsRequest,
  publicStats,
  publicYearInReview,
  type PublicStats,
  type PublicYearInReview,
  compareStats,
  personStats,
  resolvePerson,
  type CompareStats,
  yearsInReview,
  type PersonStats,
  type StatsKind,
  yearInReview,
  type YearInReview,
} from '@filmes/engine'
import { appEngine, logEngineError } from './engine'
import { YearInReviewCard } from '#/ui/year-in-review-card'
import { cardFilms, type CardFormat } from '#/ui/film-declared'
import { currentOwner } from './owners'
import type { FetchImage } from './card-image'
import { serverEnv } from './server-env'

// The Retrospectiva page of a Casa or a group (#625, map #586): the names of who is in it, the engine's
// `groupYearInReview` as the Dono looking sees it, and the posters of the films it tells. Server only.

export interface GroupYearInReviewPage {
  /** Who is in it, in its order (the Casa's members, or the address). */
  readonly people: ReadonlyArray<{
    readonly slug: string
    readonly name: string
  }>
  readonly review: GroupYearInReview
  /** Each film's poster, or null, by IMDb id. */
  readonly covers: Readonly<Record<string, string | null>>
}

/** A year whose Retrospectiva is not offered yet (#927): the page names
 * who it is of and says when it opens, instead of a 404. */
export interface GroupYearInReviewSoon {
  readonly soon: true
  /** The Casa's name; null for a group. */
  readonly household: string | null
  readonly people: ReadonlyArray<{
    readonly slug: string
    readonly name: string
  }>
}

/** The films whose posters the story shows. */
const told = (review: GroupYearInReview): string[] => [
  ...new Set([
    ...review.chosen.map((c) => c.film),
    ...review.mostSwapped.map((s) => s.film),
  ]),
]

/** Codes that are the 404: no Casa, no one or a group she is not in. A
 * year not offered yet (`not_offered`) is the page that says so. */
const MISSING = new Set([
  'unknown_household',
  'unknown_person',
  'invalid_usage',
])

/** Each slug with its Pessoa's name (the slug when the engine says no). */
async function named(engine: Engine, slugs: ReadonlyArray<string>) {
  const listed = await engine.run(readPeople)
  const names = new Map(
    listed.exitCode === 0 ? listed.output.map((p) => [p.slug, p.name]) : [],
  )
  return slugs.map((slug) => ({ slug, name: names.get(slug) ?? slug }))
}

/** Who a Retrospectiva not offered yet is of: the Casa and its members, or
 * the group's Pessoas as the address names them. */
async function soonPage(
  engine: Engine,
  who: GroupReviewWho,
  viewer: string,
): Promise<GroupYearInReviewSoon> {
  if (who.household === undefined)
    return {
      soon: true,
      household: null,
      people: await named(engine, who.people ?? []),
    }
  const found = await engine.run(readHousehold({ household: who.household }), {
    owner: viewer,
  })
  return found.exitCode === 0
    ? {
        soon: true,
        household: found.output.name,
        people: await named(engine, found.output.members),
      }
    : { soon: true, household: who.household, people: [] }
}

/** The Retrospectiva of `who` in `year` as `viewer` sees it: `'unknown'`
 * for the 404, `soon` for a year not offered yet, null when the engine
 * cannot run here. */
export async function groupYearInReviewPage(
  engine: Engine,
  who: GroupReviewWho,
  year: number,
  viewer: string,
): Promise<GroupYearInReviewPage | GroupYearInReviewSoon | 'unknown' | null> {
  const review = await engine.run(groupYearInReview({ ...who, year }), {
    owner: viewer,
  })
  if (review.exitCode !== 0) {
    if (review.output.error.reason === 'not_offered')
      return soonPage(engine, who, viewer)
    if (MISSING.has(review.output.error.code)) return 'unknown'
    logEngineError(review)
    return null
  }
  const [people, covers] = await Promise.all([
    named(engine, review.output.people),
    engine.run(filmCovers({ films: told(review.output) })),
  ])
  return {
    people,
    review: review.output,
    covers: covers.exitCode === 0 ? covers.output : {},
  }
}

/** The years of the Retrospectivas of `who` on offer to `viewer`, the
 * latest first; none when the engine says no (logged when it fails). */
async function groupReviewYears(
  engine: Engine,
  who: GroupReviewWho,
  viewer: string,
): Promise<number[]> {
  const years = await engine.run(groupYearsInReview(who), { owner: viewer })
  if (years.exitCode === 0) return years.output
  if (!MISSING.has(years.output.error.code)) logEngineError(years)
  return []
}

/** The page for the app, on the process's engine. */
export const appGroupYearInReviewPage = (
  who: GroupReviewWho,
  year: number,
  viewer: string,
) => groupYearInReviewPage(appEngine(), who, year, viewer)

// The group stats page (#623, map #586): the names of the Pessoas asked, the engine's `groupStats` of all time as the
// Dono looking sees it, and the posters of the films it lists. Server only.

export interface GroupStatsPage {
  /** In the order asked, each once. */
  readonly people: ReadonlyArray<{
    readonly slug: string
    readonly name: string
  }>
  readonly stats: GroupStats
  /** The name of every Pessoa the stats mention, by slug: a reaction or a
   * Trocar of a Presente outside the group too, so no slug shows (#1233). */
  readonly names: Readonly<Record<string, string>>
  /** Each film's poster, or null, by IMDb id. */
  readonly covers: Readonly<Record<string, string | null>>
  /** The years of the group's Retrospectivas on offer to the viewer
   * (#625): none when she is not in the group. */
  readonly reviewYears: readonly number[]
}

/** The films whose posters the page shows. */
const shown = (stats: GroupStats): string[] => [
  ...new Set([
    ...stats.chosen.map((c) => c.film),
    ...stats.mostSwapped.map((s) => s.film),
  ]),
]

/** Every Pessoa the stats name: the group, each reaction, who pulled a
 * choice and who swapped. */
const mentioned = (stats: GroupStats): Set<string> =>
  new Set([
    ...stats.people,
    ...stats.chosen.flatMap((c) => [
      ...c.reactions.map((r) => r.person),
      ...c.pickedBy,
    ]),
    ...stats.pickedBy.map((p) => p.name),
    ...stats.mostSwapped.flatMap((s) => s.by.map((b) => b.name)),
  ])

/** The stats of `people` as `viewer` sees them: `'unknown'` when a name
 * is no one's or none is given, null when the engine cannot run here. */
async function groupStatsPage(
  engine: Engine,
  people: ReadonlyArray<string>,
  viewer: string,
  year: number | null,
): Promise<GroupStatsPage | 'unknown' | null> {
  if (people.length === 0) return 'unknown'
  return groupStatsView(
    engine,
    { people, period: year === null ? 'all' : { year } },
    viewer,
  )
}

/** The stats of a group or of a Casa (#626) as `viewer` sees them, with
 * names and posters: `'unknown'` when the Pessoa or the Casa is no one's
 * to her, null when the engine cannot run here. */
export async function groupStatsView(
  engine: Engine,
  request: GroupStatsRequest,
  viewer: string,
): Promise<GroupStatsPage | 'unknown' | null> {
  const stats = await engine.run(groupStats(request), { owner: viewer })
  if (stats.exitCode !== 0) {
    const { code } = stats.output.error
    if (code === 'unknown_person' || code === 'unknown_household')
      return 'unknown'
    logEngineError(stats)
    return null
  }
  const [listed, covers, reviewYears] = await Promise.all([
    engine.run(readPeople),
    engine.run(filmCovers({ films: shown(stats.output) })),
    groupReviewYears(
      engine,
      request.household
        ? { household: request.household }
        : { people: stats.output.people },
      viewer,
    ),
  ])
  const names = new Map(
    listed.exitCode === 0 ? listed.output.map((p) => [p.slug, p.name]) : [],
  )
  return {
    people: stats.output.people.map((slug) => ({
      slug,
      name: names.get(slug) ?? slug,
    })),
    stats: stats.output,
    names: Object.fromEntries(
      [...mentioned(stats.output)].flatMap((slug) => {
        const name = names.get(slug)
        return name === undefined ? [] : [[slug, name]]
      }),
    ),
    covers: covers.exitCode === 0 ? covers.output : {},
    reviewYears,
  }
}

/** The page for the app, on the process's engine. */
export const appGroupStatsPage = (
  people: ReadonlyArray<string>,
  viewer: string,
  year: number | null,
) => groupStatsPage(appEngine(), people, viewer, year)

// A Casa's Estatísticas (#626, map #586): the engine's `groupStats` of the Casa for the requested period, as the Dono looking sees
// it, with names and posters as on the group's page (#623). Server only.

/** The stats of Casa `household` as `viewer` sees them; null when the
 * engine cannot run here or the Casa is not one she is in. */
async function householdStats(
  engine: Engine,
  household: string,
  viewer: string,
  year: number | null,
): Promise<GroupStatsPage | null> {
  const view = await groupStatsView(
    engine,
    { household, period: year === null ? 'all' : { year } },
    viewer,
  )
  return view === 'unknown' ? null : view
}

/** The stats for the app, on the process's engine. */
export const appHouseholdStats = (
  household: string,
  viewer: string,
  year: number | null,
) => householdStats(appEngine(), household, viewer, year)

// The Estatísticas and the Retrospectiva on a Perfil (#627, map #586): what `/u/<handle>/estatisticas` and
// `/u/<handle>/retrospectiva/<ano>` show, through the engine's `publicStats` and `publicYearInReview`, which already
// leave out what the visitor may not see. A Perfil she may not see and a year not offered are the 404. Server only.

/** Her Estatísticas of all time or of a year as `viewer` sees them;
 * `'unknown'` where she has no Perfil for him, null when the engine cannot
 * run (logged). */
async function publicStatsPage(
  engine: Engine,
  handle: string,
  viewer: string | null,
  year: number | null,
): Promise<PublicStats | 'unknown' | null> {
  const outcome = await engine.run(
    publicStats({ handle, viewer, period: year === null ? 'all' : { year } }),
  )
  if (outcome.exitCode === 0) {
    const page = outcome.output
    // The visitor's tabs omit private watches. An explicitly requested
    // empty year can still have a review, subject to the same opening date.
    const visible = new Set(page.tabs.years)
    const reviewYears = page.reviewYears.filter((y) => visible.has(y))
    if (year !== null && !reviewYears.includes(year)) {
      const review = await engine.run(
        publicYearInReview({ handle, viewer, year }),
      )
      if (review.exitCode === 0) reviewYears.push(year)
      else if (review.output.error.code === 'not_found') return 'unknown'
    }
    return { ...page, reviewYears }
  }
  if (outcome.output.error.code === 'not_found') return 'unknown'
  logEngineError(outcome)
  return null
}

/** What `/u/<handle>/retrospectiva/<ano>` shows: her story and the
 * posters of the films it tells. */
export interface PublicYearInReviewPage {
  readonly review: PublicYearInReview
  /** Each film's poster, or null, by IMDb id. */
  readonly covers: Readonly<Record<string, string | null>>
}

/** The films whose posters the story shows. */
const publicStatsTold = (review: PublicYearInReview): string[] => [
  ...new Set(
    [review.first, review.last, ...review.milestones, ...review.top].flatMap(
      (film) => (film === null ? [] : [film.filmId]),
    ),
  ),
]

/** Her Retrospectiva of `year` as `viewer` sees it; `'unknown'` where she
 * has no Perfil for him or the year is not offered, null when the engine
 * cannot run (logged). */
async function publicYearInReviewPage(
  engine: Engine,
  handle: string,
  viewer: string | null,
  year: number,
): Promise<PublicYearInReviewPage | 'unknown' | null> {
  const outcome = await engine.run(publicYearInReview({ handle, viewer, year }))
  if (outcome.exitCode !== 0) {
    const { code } = outcome.output.error
    if (code === 'not_found' || code === 'invalid_usage') return 'unknown'
    logEngineError(outcome)
    return null
  }
  const covers = await engine.run(
    filmCovers({ films: publicStatsTold(outcome.output) }),
  )
  return {
    review: outcome.output,
    covers: covers.exitCode === 0 ? covers.output : {},
  }
}

/** `/u/<handle>/estatisticas` for the app. */
export const appPublicStatsPage = (
  handle: string,
  viewer: string | null,
  year: number | null,
) => publicStatsPage(appEngine(), handle, viewer, year)

/** `/u/<handle>/retrospectiva/<ano>` for the app. */
export const appPublicYearInReviewPage = (
  handle: string,
  viewer: string | null,
  year: number,
) => publicYearInReviewPage(appEngine(), handle, viewer, year)

// The Estatísticas page of a Pessoa (#620, map #586): her name and the engine's `personStats` of all time or of a
// year (#621). Server only.

export interface StatsPage {
  readonly name: string
  readonly stats: PersonStats
  /** The years of her Retrospectivas on offer, the latest first (#624). */
  readonly reviewYears: ReadonlyArray<number>
}

/** Her page, `'unknown'` when no Pessoa has that name, or null when the
 * engine cannot run here. */
export async function statsPage(
  engine: Engine,
  person: string,
  /** A year's tab; null or left out is all time. */
  year: number | null = null,
  /** What the page counts (#1085): only those sections are computed. */
  kind: StatsKind = 'all',
): Promise<StatsPage | 'unknown' | null> {
  const [who, stats, years] = await Promise.all([
    engine.run(resolvePerson(person)),
    engine.run(
      personStats({ person, period: year === null ? 'all' : { year }, kind }),
    ),
    engine.run(yearsInReview({ person })),
  ])
  if (who.exitCode !== 0) {
    if (who.output.error.code === 'unknown_person') return 'unknown'
    logEngineError(who)
    return null
  }
  if (stats.exitCode !== 0) {
    logEngineError(stats)
    return null
  }
  return {
    name: who.output.name,
    stats: stats.output,
    reviewYears: years.exitCode === 0 ? years.output : [],
  }
}

/** Her page for the app, on the process's engine. */
export const appStatsPage = (
  person: string,
  year: number | null,
  kind: StatsKind,
) => statsPage(appEngine(), person, year, kind)

/** The comparison of two Pessoas (#622), `'unknown'` when either has no
 * Pessoa or both are one, or null when the engine cannot run here. */
async function comparePage(
  engine: Engine,
  a: string,
  b: string,
): Promise<CompareStats | 'unknown' | null> {
  const outcome = await engine.run(compareStats({ a, b }))
  if (outcome.exitCode === 0) return outcome.output
  const { code } = outcome.output.error
  if (code === 'unknown_person' || code === 'invalid_usage') return 'unknown'
  logEngineError(outcome)
  return null
}

/** The comparison for the app, on the process's engine. */
export const appComparePage = (a: string, b: string) =>
  comparePage(appEngine(), a, b)

// The Retrospectiva page of a Pessoa (#624, map #586): her name, the engine's `yearInReview` and the posters of the
// films it tells. Server only.

export interface YearInReviewPage {
  readonly name: string
  readonly review: YearInReview
  /** Each film's poster, or null, by IMDb id. */
  readonly covers: Readonly<Record<string, string | null>>
}

/** The films whose posters the story shows. */
const yearInReviewTold = (review: YearInReview): string[] => [
  ...new Set([
    ...[review.first, review.last, ...review.milestones, ...review.top].flatMap(
      (film) => (film === null ? [] : [film.filmId]),
    ),
    ...(review.favouriteChoice === null ? [] : [review.favouriteChoice.film]),
  ]),
]

/** A year whose Retrospectiva is not offered yet (#927): the page says
 * when it opens, under her name, instead of a 404. */
export interface YearInReviewSoon {
  readonly name: string
  readonly soon: true
}

/** Her Retrospectiva of `year`: `'unknown'` when no Pessoa has that name,
 * `soon` for a year not offered yet, null when the engine cannot run
 * here. */
export async function yearInReviewPage(
  engine: Engine,
  person: string,
  year: number,
  owner?: string,
): Promise<YearInReviewPage | YearInReviewSoon | 'unknown' | null> {
  const [who, review] = await Promise.all([
    engine.run(resolvePerson(person)),
    engine.run(yearInReview({ person, year }), owner ? { owner } : undefined),
  ])
  if (who.exitCode !== 0) {
    if (who.output.error.code === 'unknown_person') return 'unknown'
    logEngineError(who)
    return null
  }
  if (review.exitCode !== 0) {
    if (review.output.error.reason === 'not_offered')
      return { name: who.output.name, soon: true }
    if (review.output.error.code === 'invalid_usage') return 'unknown'
    logEngineError(review)
    return null
  }
  const covers = await engine.run(
    filmCovers({ films: yearInReviewTold(review.output) }),
  )
  return {
    name: who.output.name,
    review: review.output,
    covers: covers.exitCode === 0 ? covers.output : {},
  }
}

/** Her Retrospectiva for the app, on the process's engine. */
export const appYearInReviewPage = (person: string, year: number) =>
  yearInReviewPage(appEngine(), person, year)

// The Retrospectiva's share image (#628, map #586): `GET /u/<handle>/retrospectiva/<ano>/imagem.png` draws her public
// Retrospectiva (the same `publicYearInReview` the page reads, as the visitor sees it) with `YearInReviewCard` and
// gives it as a PNG, `?formato=story` at 1080×1920 and otherwise at 1200×630, the link's preview. A Perfil the
// visitor may not see, or a year not offered, is the page's 404.
//
// The drawing is the link cards' (`card-image.ts`, #1994): the SVG becomes a PNG in resvg's WebAssembly, the posters
// come from TMDB only, and each image is kept in memory by what it shows (the format, her story and the posters): the
// same Retrospectiva is drawn once, a new Nota or Assistida draws it again, and two requests at once share one
// drawing. The renderer and its WebAssembly load on the first image only. Server only.

/** TMDB's poster at a size for the card (the engine's covers are w185). */
const posterAt = (url: string | null, format: CardFormat) =>
  url?.replace('/w185/', format === 'story' ? '/w342/' : '/w500/') ?? null

interface ImageRequest {
  readonly handle: string
  /** Quem olha: the logged-in Pessoa, null for nobody. */
  readonly viewer: string | null
  readonly year: number
  readonly format: CardFormat
  /** Where the site is (`https://...`), for the address on the card. */
  readonly origin: string | null
  /** The path of her Retrospectiva, written on the card. */
  readonly path: string
}

/** Her Retrospectiva as a PNG; `'unknown'` where the page is the 404, null
 * when the engine cannot run (logged). */
async function yearInReviewImage(
  engine: Engine,
  request: ImageRequest,
  fetchImage: FetchImage,
): Promise<Uint8Array<ArrayBuffer> | 'unknown' | null> {
  const page = await publicYearInReviewPage(
    engine,
    request.handle,
    request.viewer,
    request.year,
  )
  if (page === null || page === 'unknown') return page
  const { review } = page
  const posters = Object.fromEntries(
    cardFilms(review, request.format).map((film) => [
      film.filmId,
      posterAt(page.covers[film.filmId] ?? null, request.format),
    ]),
  )
  const address = `${(request.origin ?? '').replace(/^https?:\/\//, '')}${request.path}`
  const { cardSvg, drawCard } = await import('./card-image')
  const svg = cardSvg(
    YearInReviewCard,
    { review, format: request.format, posters, address },
    'light',
  )
  const { bytes } = await drawCard(svg, { type: 'png', keep: true, fetchImage })
  return bytes
}

/** The response of `GET .../imagem.png`. */
async function yearInReviewImageResponse(
  engine: Engine,
  request: ImageRequest,
  fetchImage: FetchImage,
): Promise<Response> {
  const image = await yearInReviewImage(engine, request, fetchImage)
  const headers = { 'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-store' }
  if (image === 'unknown') return new Response(null, { status: 404, headers })
  if (image === null) return new Response(null, { status: 503, headers })
  return new Response(image, {
    headers: {
      ...headers,
      'Content-Type': 'image/png',
      // A visitor's image is what anyone sees; her own may show more.
      'Cache-Control':
        request.viewer === null ? 'public, max-age=3600' : 'private, no-store',
    },
  })
}

/** The app's image: the logged-in Pessoa as the visitor, the process's
 * engine and TMDB. */
export const serveYearInReviewImage = async (
  request: Request,
  address: { handle: string; year: number; path: string },
) => {
  const owner = await currentOwner(request)
  const format: CardFormat =
    new URL(request.url).searchParams.get('formato') === 'story'
      ? 'story'
      : 'og'
  return yearInReviewImageResponse(
    appEngine(),
    {
      ...address,
      viewer: owner?.person ?? null,
      format,
      origin: serverEnv().APP_ORIGIN ?? null,
    },
    (await import('./card-image')).fetchTmdbImage,
  )
}
