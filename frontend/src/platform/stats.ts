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
  peoplePhotos,
  publicReviewYears,
  publicStatsEntries,
  publicStatsTitles,
  publicStatsValues,
  publicYearInReview,
  type PublicYearInReview,
  compareStats,
  personStats,
  resolvePerson,
  statsEntries,
  statsTitles,
  statsValues,
  type CompareStats,
  yearsInReview,
  type PersonStats,
  type StatsEntries,
  type StatsEntriesPage,
  type StatsEntry,
  type StatsKind,
  type StatsPeriod,
  type StatsProgressId,
  type StatsTitle,
  type StatsTitles,
  type StatsTitlesPage,
  type StatsValues,
  yearInReview,
  type YearInReview,
} from '@filmes/engine'
import { isOfPeople } from '@filmes/finder/stats-lists'
import {
  openingLists,
  openingValues,
  STATS_ROW,
  statsPage as described,
} from '@filmes/finder/stats-page'
import { comparePage as compared } from '@filmes/finder/stats-compare'
import { openingBehind, personOfKey } from '@filmes/finder/stats-parts'
import { reviewBehind } from '@filmes/finder/stats-review'
import { compareValuesOf, reviewFilms } from '#/content/stats-values'
import { appEngine, logEngineError } from './engine'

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
  /** The years on offer to the one who looks, the latest first (#3325). */
  readonly reviewYears: ReadonlyArray<number>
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
  const [people, covers, reviewYears] = await Promise.all([
    named(engine, review.output.people),
    engine.run(filmCovers({ films: told(review.output) })),
    groupReviewYears(engine, who, viewer),
  ])
  return {
    people,
    review: review.output,
    covers: covers.exitCode === 0 ? covers.output : {},
    reviewYears,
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

// What opens a page of Estatísticas (#3193, spec #3166, D26): the numbers, the first of each list the page opens on
// (#3194) and, with their posters, the first titles behind the time, the chosen part of each chart and the first of
// each list. The others come as she chooses them. Server only.

/** Whose Estatísticas are asked for: the Pessoa's as a Dono sees them, or
 * her Perfil's as `viewer` does. */
export type StatsSubject =
  | { readonly person: string }
  | { readonly handle: string; readonly viewer: string | null }

export interface StatsPoster extends StatsTitle {
  readonly poster: string | null
}

export interface StatsPosters {
  readonly total: number
  readonly titles: ReadonlyArray<StatsPoster>
  /** The posters took too long, and the page did not wait for them. */
  readonly late: boolean
}

/** An entry with the photo of the person it is, when TMDB has one. */
export interface StatsFace extends StatsEntry {
  readonly photo: string | null
}

export interface StatsFaces {
  readonly total: number
  readonly entries: ReadonlyArray<StatsFace>
  /** Of the progress: its kinds with something to show. */
  readonly kinds: ReadonlyArray<Exclude<StatsProgressId, 'progress'>>
  /** The photos took too long, and the page did not wait for them. */
  readonly late: boolean
}

export interface StatsOpening {
  readonly values: StatsValues
  /** By the `of` of `statsTitles`. */
  readonly titles: Readonly<Record<string, StatsPosters>>
  /** By the `of` of `statsEntries`, the most seen first. */
  readonly lists: Readonly<Record<string, StatsFaces>>
}

/** What a list shows before "Ver todos": the rings are the most. */
const FIRST_ENTRIES = 8

/** How long the page waits for posters TMDB has not answered yet, in ms. */
const POSTER_WAIT = 800

type Asked = { readonly period: StatsPeriod; readonly kind: StatsKind }

const periodOf = (year: number | null): StatsPeriod =>
  year === null ? 'all' : { year }

const askTitles = (
  engine: Engine,
  subject: StatsSubject,
  asked: Asked & StatsTitlesPage,
) =>
  'person' in subject
    ? engine.run(statsTitles({ ...asked, ...subject }))
    : engine.run(publicStatsTitles({ ...asked, ...subject }))

const askEntries = (
  engine: Engine,
  subject: StatsSubject,
  asked: Asked & StatsEntriesPage,
) =>
  'person' in subject
    ? engine.run(statsEntries({ ...asked, ...subject }))
    : engine.run(publicStatsEntries({ ...asked, ...subject }))

/** The pictures asked for, or null after `wait` ms. */
async function pictures(
  asked: Promise<
    | { exitCode: 0; output: Readonly<Record<string, string | null>> }
    | { exitCode: 1 | 2; output: unknown }
  >,
  wait?: number,
): Promise<Readonly<Record<string, string | null>> | null> {
  let timer: NodeJS.Timeout | undefined
  const found = await (wait === undefined
    ? asked
    : Promise.race([
        asked,
        new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), wait)
        }),
      ]))
  clearTimeout(timer)
  if (found === null) return null
  return found.exitCode === 0 ? found.output : {}
}

/** A list with its posters, or without them after `wait` ms. */
async function withPosters(
  engine: Engine,
  { total, titles }: StatsTitles,
  wait?: number,
): Promise<StatsPosters> {
  const posters = await pictures(
    engine.run(filmCovers({ films: titles.map(({ id }) => id) })),
    wait,
  )
  return {
    total,
    titles: titles.map((title) => ({
      ...title,
      poster: posters?.[title.id] ?? null,
    })),
    late: posters === null,
  }
}

/** A person's id in the key of her entry: `directors/Q123`. */
const personOf = ({ key }: StatsEntry) => key.slice(key.indexOf('/') + 1)

/** A list with the photos of its people, or without them after `wait`. */
async function withPhotos(
  engine: Engine,
  { of, total, entries, kinds }: StatsEntries,
  wait?: number,
): Promise<StatsFaces> {
  const photos = isOfPeople(of)
    ? await pictures(
        engine.run(peoplePhotos({ people: entries.map(personOf) })),
        wait,
      )
    : {}
  return {
    total,
    entries: entries.map((entry) => ({
      ...entry,
      photo: photos?.[personOf(entry)] ?? null,
    })),
    kinds,
    late: photos === null,
  }
}

/** The titles behind the first of a list: of the progress, what is left. */
const behindFirst = ([first]: ReadonlyArray<StatsEntry>) => {
  if (first === undefined) return []
  if (first.progress === null) return [first.key]
  return first.titles === 0 ? [] : [`${first.key}/left`, `${first.key}/seen`]
}

/** Null when the engine cannot run here, or she has no such page. `whole`
 * brings the lists too; without them the screen opens and asks for each.
 * `also` names more values whose titles the page opens on. */
export async function statsOpening(
  engine: Engine,
  subject: StatsSubject,
  year: number | null,
  kind: StatsKind,
  whole: boolean,
  also: (values: StatsValues) => ReadonlyArray<string> = () => [],
): Promise<StatsOpening | null> {
  const asked: Asked = { period: periodOf(year), kind }
  const values = await ('person' in subject
    ? engine.run(statsValues({ ...asked, ...subject }))
    : engine.run(publicStatsValues({ ...asked, ...subject })))
  if (values.exitCode !== 0) {
    const { code } = values.output.error
    if (code !== 'unknown_person' && code !== 'not_found')
      logEngineError(values)
    return null
  }
  const page = described(values.output, { own: true, name: '', kind, year })
  const titlesOf = async (of: string) => {
    const list = await askTitles(engine, subject, {
      ...asked,
      of,
      limit: STATS_ROW,
    })
    return list.exitCode === 0
      ? [[of, await withPosters(engine, list.output, POSTER_WAIT)] as const]
      : []
  }
  const listOf = async (of: StatsEntries['of']) => {
    const list = await askEntries(engine, subject, {
      ...asked,
      of,
      limit: FIRST_ENTRIES,
    })
    if (list.exitCode !== 0) return { lists: [], titles: [] }
    const [faces, ...titles] = await Promise.all([
      withPhotos(engine, list.output, POSTER_WAIT),
      ...behindFirst(list.output.entries).map(titlesOf),
    ])
    return { lists: [[of, faces] as const], titles: titles.flat() }
  }
  const [titles, lists] = await Promise.all([
    Promise.all([...openingValues(page), ...also(values.output)].map(titlesOf)),
    Promise.all((whole ? openingLists(page) : []).map(listOf)),
  ])
  return {
    values: values.output,
    titles: Object.fromEntries([
      ...titles.flat(),
      ...lists.flatMap((list) => list.titles),
    ]),
    lists: Object.fromEntries(lists.flatMap((list) => list.lists)),
  }
}

/** More titles behind a value of the page, null when they cannot be read:
 * no such value or no such page to who looks, or the engine cannot run. */
export async function moreStatsTitles(
  engine: Engine,
  subject: StatsSubject,
  year: number | null,
  kind: StatsKind,
  page: StatsTitlesPage,
): Promise<StatsPosters | null> {
  const asked = { period: periodOf(year), kind, ...page }
  const list = await askTitles(engine, subject, asked)
  return list.exitCode === 0 ? withPosters(engine, list.output) : null
}

/** More of a list of the page (#3194), null when it cannot be read. */
export async function moreStatsEntries(
  engine: Engine,
  subject: StatsSubject,
  year: number | null,
  kind: StatsKind,
  page: StatsEntriesPage,
): Promise<StatsFaces | null> {
  const asked = { period: periodOf(year), kind, ...page }
  const list = await askEntries(engine, subject, asked)
  return list.exitCode === 0 ? withPhotos(engine, list.output) : null
}

type Subjected<Page> = [
  subject: StatsSubject,
  year: number | null,
  kind: StatsKind,
  page: Page,
]

/** Both for the site, on the process's engine. */
export const appStatsTitles = (...asked: Subjected<StatsTitlesPage>) =>
  moreStatsTitles(appEngine(), ...asked)
export const appStatsEntries = (...asked: Subjected<StatsEntriesPage>) =>
  moreStatsEntries(appEngine(), ...asked)

// The Estatísticas and the Retrospectiva on a Perfil (#627, map #586): what `/u/<handle>/estatisticas` and
// `/u/<handle>/retrospectiva/<ano>` show, through the engine's public operations, which already
// leave out what the visitor may not see. A Perfil she may not see and a year not offered are the 404. Server only.

/** A page of Estatísticas, hers or her Perfil's. */
export interface StatsSitePage {
  readonly name: string
  /** The years of her Retrospectivas on offer, the latest first (#624). */
  readonly reviewYears: ReadonlyArray<number>
  readonly opening: StatsOpening
}

/** Her Estatísticas of all time or of a year as `viewer` sees them;
 * `'unknown'` where she has no Perfil for him, null when the engine cannot
 * run (logged). */
async function publicStatsPage(
  engine: Engine,
  handle: string,
  viewer: string | null,
  year: number | null,
  kind: StatsKind,
  whole: boolean,
): Promise<StatsSitePage | 'unknown' | null> {
  const [who, opening] = await Promise.all([
    engine.run(publicReviewYears({ handle, viewer })),
    statsOpening(engine, { handle, viewer }, year, kind, whole),
  ])
  if (who.exitCode !== 0) {
    if (who.output.error.code === 'not_found') return 'unknown'
    logEngineError(who)
    return null
  }
  if (opening === null) return null
  // The visitor's years omit private watches. An explicitly requested
  // empty year can still have a review, subject to the same opening date.
  const visible = new Set(opening.values.periods)
  const reviewYears = who.output.reviewYears.filter((y) => visible.has(y))
  if (year !== null && !reviewYears.includes(year)) {
    const review = await engine.run(
      publicYearInReview({ handle, viewer, year }),
    )
    if (review.exitCode === 0) reviewYears.push(year)
    else if (review.output.error.code === 'not_found') return 'unknown'
  }
  return { name: who.output.name, reviewYears, opening }
}

/** Her story on her Perfil and the posters of the films it tells. */
export interface PublicYearInReviewPage {
  readonly review: PublicYearInReview
  /** Each film's poster, or null, by IMDb id. */
  readonly covers: Readonly<Record<string, string | null>>
}

/** What a page of her Retrospectiva shows (#3196): her story over the
 * charts of the year, which read what her Estatísticas do. */
type WithOpening<Page> = Page & {
  readonly opening: StatsOpening
  /** The years on offer to who looks (#3321), the latest first. */
  readonly reviewYears: ReadonlyArray<number>
}

export type PublicYearInReviewSitePage = WithOpening<PublicYearInReviewPage>

/** Her Retrospectiva of `year` as `viewer` sees it, with the story of
 * `kind`; `'unknown'` where she has no Perfil for him or the year is not offered, null when the engine
 * cannot run (logged). */
async function publicYearInReviewPage(
  engine: Engine,
  handle: string,
  viewer: string | null,
  year: number,
  kind: StatsKind,
): Promise<PublicYearInReviewPage | 'unknown' | null> {
  const outcome = await engine.run(
    publicYearInReview({ handle, viewer, year, kind }),
  )
  if (outcome.exitCode !== 0) {
    const { code } = outcome.output.error
    if (code === 'not_found' || code === 'invalid_usage') return 'unknown'
    logEngineError(outcome)
    return null
  }
  const covers = await engine.run(
    filmCovers({ films: reviewFilms(outcome.output) }),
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
  kind: StatsKind,
  whole: boolean,
) => publicStatsPage(appEngine(), handle, viewer, year, kind, whole)

/** What the share image tells (#3324): the story of the kind, the time and
 * the counts of the same cut, and the posters behind the time. */
interface YearInReviewImagePage extends PublicYearInReviewPage {
  readonly values: StatsValues
  /** Of what she saw, the ones she liked most first. */
  readonly wall: ReadonlyArray<string>
}

/** What the image of `/u/<handle>/retrospectiva/<ano>` tells of `kind`, only
 * through her Perfil's reads: `viewer` opens a Perfil or not, and never adds
 * to it. */
export async function yearInReviewImagePage(
  engine: Engine,
  handle: string,
  viewer: string | null,
  year: number,
  kind: StatsKind,
): Promise<YearInReviewImagePage | 'unknown' | null> {
  const page = await publicYearInReviewPage(engine, handle, viewer, year, kind)
  if (page === null || page === 'unknown') return page
  const subject = { handle, viewer }
  const asked: Asked = { period: periodOf(year), kind }
  const [values, seen] = await Promise.all([
    engine.run(publicStatsValues({ ...asked, ...subject })),
    askTitles(engine, subject, { ...asked, of: 'total', limit: STATS_ROW }),
  ])
  if (values.exitCode !== 0) {
    logEngineError(values)
    return null
  }
  const { titles } =
    seen.exitCode === 0
      ? await withPosters(engine, seen.output)
      : { titles: [] }
  return {
    ...page,
    values: values.output,
    wall: titles.flatMap(({ poster }) => poster ?? []),
  }
}

/** The image for the site, on the process's engine. */
export const appYearInReviewImagePage = (
  handle: string,
  viewer: string | null,
  year: number,
  kind: StatsKind,
) => yearInReviewImagePage(appEngine(), handle, viewer, year, kind)

/** `page` with the charts of the year and the years on offer. */
async function withOpening<Page extends object>(
  engine: Engine,
  page: Page,
  subject: StatsSubject,
  year: number,
  kind: StatsKind,
  whole: boolean,
): Promise<WithOpening<Page> | null> {
  const [opening, reviewYears] = await Promise.all([
    statsOpening(engine, subject, year, kind, whole, ({ numbers }) =>
      reviewBehind(numbers),
    ),
    yearsOnOffer(engine, subject),
  ])
  if (opening === null) return null
  // Of a Perfil, a year with only private watches would tell of them.
  const visible = new Set(opening.values.periods)
  return {
    ...page,
    opening,
    reviewYears: reviewYears.filter((one) => visible.has(one)),
  }
}

/** The years of her Retrospectivas on offer, none when they cannot be
 * read. */
async function yearsOnOffer(
  engine: Engine,
  subject: StatsSubject,
): Promise<ReadonlyArray<number>> {
  if ('person' in subject) {
    const years = await engine.run(yearsInReview(subject))
    return years.exitCode === 0 ? years.output : []
  }
  const years = await engine.run(publicReviewYears(subject))
  return years.exitCode === 0 ? years.output.reviewYears : []
}

/** `/u/<handle>/retrospectiva/<ano>` with the charts of the year. */
export async function publicYearInReviewSitePage(
  engine: Engine,
  handle: string,
  viewer: string | null,
  year: number,
  kind: StatsKind,
  whole = true,
) {
  const page = await publicYearInReviewPage(engine, handle, viewer, year, kind)
  if (page === null || page === 'unknown') return page
  return withOpening(engine, page, { handle, viewer }, year, kind, whole)
}

/** The page for the site, on the process's engine. */
export const appPublicYearInReviewSitePage = (
  handle: string,
  viewer: string | null,
  year: number,
  kind: StatsKind,
  whole: boolean,
) => publicYearInReviewSitePage(appEngine(), handle, viewer, year, kind, whole)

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

/** Her page for the site, on the process's engine; the same answers as
 * `statsPage`'s for no one and for no engine. */
export async function appStatsPage(
  person: string,
  year: number | null,
  kind: StatsKind,
  whole: boolean,
): Promise<StatsSitePage | 'unknown' | null> {
  const engine = appEngine()
  const [who, years, opening] = await Promise.all([
    engine.run(resolvePerson(person)),
    engine.run(yearsInReview({ person })),
    statsOpening(engine, { person }, year, kind, whole),
  ])
  if (who.exitCode !== 0) {
    if (who.output.error.code === 'unknown_person') return 'unknown'
    logEngineError(who)
    return null
  }
  if (opening === null) return null
  return {
    name: who.output.name,
    reviewYears: years.exitCode === 0 ? years.output : [],
    opening,
  }
}

/** The comparison and the posters of the films it lists. */
export interface ComparePage extends CompareStats {
  /** Each film's poster, or null, by IMDb id. */
  readonly covers: Readonly<Record<string, string | null>>
  /** The titles behind what the page opens on, by their key. */
  readonly opening: Readonly<Record<string, StatsPosters>>
}

/** The titles behind what a comparison opens on, each from the
 * Estatísticas of the Pessoa they are of. */
async function compareOpening(
  engine: Engine,
  stats: CompareStats,
): Promise<ComparePage['opening']> {
  const { parts } = compared(compareValuesOf(stats, {}))
  const read = await Promise.all(
    openingBehind(parts).map(async (key) => {
      const hers = personOfKey(key)
      if (hers === null) return []
      const list = await engine.run(
        statsTitles({
          ...hers,
          period: 'all',
          kind: 'films',
          limit: STATS_ROW,
        }),
      )
      return list.exitCode === 0
        ? [[key, await withPosters(engine, list.output, POSTER_WAIT)] as const]
        : []
    }),
  )
  return Object.fromEntries(read.flat())
}

/** The comparison of two Pessoas (#622), `'unknown'` when either has no
 * Pessoa or both are one, or null when the engine cannot run here. */
export async function comparePage(
  engine: Engine,
  a: string,
  b: string,
): Promise<ComparePage | 'unknown' | null> {
  const outcome = await engine.run(compareStats({ a, b }))
  if (outcome.exitCode === 0) {
    const { bothLoved, disagreements } = outcome.output
    const films = [...bothLoved, ...disagreements].map((film) => film.filmId)
    const [covers, opening] = await Promise.all([
      engine.run(filmCovers({ films: [...new Set(films)] })),
      compareOpening(engine, outcome.output),
    ])
    return {
      ...outcome.output,
      opening,
      covers: covers.exitCode === 0 ? covers.output : {},
    }
  }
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

export type YearInReviewSitePage = WithOpening<YearInReviewPage>

/** A year whose Retrospectiva is not offered yet (#927): the page says
 * when it opens, under her name, instead of a 404. */
export interface YearInReviewSoon {
  readonly name: string
  readonly soon: true
}

/** Her Retrospectiva of `year`, with the story of `kind`: `'unknown'` when no Pessoa has that name,
 * `soon` for a year not offered yet, null when the engine cannot run
 * here. */
export async function yearInReviewPage(
  engine: Engine,
  person: string,
  year: number,
  kind: StatsKind,
  owner?: string,
): Promise<YearInReviewPage | YearInReviewSoon | 'unknown' | null> {
  const [who, review] = await Promise.all([
    engine.run(resolvePerson(person)),
    engine.run(
      yearInReview({ person, year, kind }),
      owner ? { owner } : undefined,
    ),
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
    filmCovers({ films: reviewFilms(review.output) }),
  )
  return {
    name: who.output.name,
    review: review.output,
    covers: covers.exitCode === 0 ? covers.output : {},
  }
}

/** Her Retrospectiva for the site, with the charts of the year. */
export async function yearInReviewSitePage(
  engine: Engine,
  person: string,
  year: number,
  kind: StatsKind,
  whole = true,
) {
  const page = await yearInReviewPage(engine, person, year, kind)
  if (page === null || page === 'unknown' || 'soon' in page) return page
  return withOpening(engine, page, { person }, year, kind, whole)
}

/** The page for the site, on the process's engine. */
export const appYearInReviewPage = (
  person: string,
  year: number,
  kind: StatsKind,
  whole: boolean,
) => yearInReviewSitePage(appEngine(), person, year, kind, whole)
