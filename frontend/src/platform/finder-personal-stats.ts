// Estatísticas for the signed-in phone and the TV's active profile (#2367).
import {
  listHouseholds,
  yearsInReview,
  readVisiblePeople,
  type Engine,
  type GroupStats,
  type PersonStats,
} from '@filmes/engine'
import {
  comparePage,
  groupYearInReviewPage,
  yearInReviewPage,
  statsPage,
  groupStatsView,
} from './stats'
import type { StatsKind } from '@filmes/finder/stats-page'
import { KIND_WORDS } from '@filmes/finder/stats-reads'
import type { ChosenFilm } from '@filmes/finder/personal-stats'
import {
  compareSideOf,
  groupReviewValuesOf,
  groupValuesOf,
  pairValuesOf,
  personIn,
  reviewValuesOf,
  statsPerson,
} from '#/content/stats-values'
import {
  householdYearInReviewPath,
  publicYearInReviewPath,
} from '#/content/paths'
import type {
  HouseholdReview,
  HouseholdStats,
  PersonalReview,
  PersonalRank,
  PersonalStats,
} from '@filmes/finder/personal-stats'

/** How many items of each ranking the phone shows. */
const TOP = 5

type Ranked = {
  label: string
  films: number
  mean: number | null
}

const ranks = (items: ReadonlyArray<Ranked>): PersonalRank[] =>
  items.slice(0, TOP).map(({ label, films, mean }) => ({ label, films, mean }))

/** A year's months, or all time's months summed per year. */
function barsOf(
  calendar: PersonStats['calendar'],
  year: number | null,
): PersonalStats['calendar']['bars'] {
  if (year !== null)
    return calendar.months.map(({ month, viewings }) => ({
      key: month,
      viewings,
    }))
  const years = new Map<string, number>()
  for (const { month, viewings } of calendar.months)
    years.set(month.slice(0, 4), (years.get(month.slice(0, 4)) ?? 0) + viewings)
  return [...years].map(([key, viewings]) => ({ key, viewings }))
}

function calendarOf(
  calendar: PersonStats['calendar'],
  year: number | null,
): PersonalStats['calendar'] {
  return {
    streak: calendar.streak && { ...calendar.streak },
    busyDays: calendar.busyDays,
    first: calendar.repeats.first,
    repeats: calendar.repeats.repeats,
    released: calendar.released && { ...calendar.released },
    bars: barsOf(calendar, year),
  }
}

// Drop the reactions and participant identifiers at the device boundary.
function choiceOf({ film, title, date, session }: ChosenFilm): ChosenFilm {
  return { film, title, date, session }
}

/** Whom the one who looks may see here: on a TV, only the profiles that are
 * open. Null when the engine cannot say. */
async function namesFor(engine: Engine, allowed?: ReadonlySet<string>) {
  const visible = await engine.run(readVisiblePeople)
  if (visible.exitCode !== 0) return null
  return new Map(
    visible.output
      .filter(({ slug }) => !allowed || allowed.has(slug))
      .map(({ slug, name }) => [slug, name]),
  )
}

/** What a device draws of several (#3196): who it may not name is no one's
 * line, and what each one said of a film stays on the server. */
const shownTo = (
  names: ReadonlyMap<string, string>,
  covers: Readonly<Record<string, string | null>>,
  viewer?: string,
) => ({
  personOf: personIn(Object.fromEntries(names), viewer),
  covers,
  reactions: false,
})

export async function readHouseholdPeriod(
  engine: Engine,
  self: string,
  household: string,
  year: number | null,
  review: boolean,
  allowed?: ReadonlySet<string>,
): Promise<HouseholdReview | HouseholdStats | 'unknown' | null> {
  const as = { owner: self }
  const who = { household }
  const listed = await engine.run(listHouseholds({}), as)
  if (listed.exitCode !== 0)
    return listed.output.error.reason === 'not_owner' ? 'unknown' : null
  const home = listed.output.households.find((h) => h.household === household)
  if (!home) return 'unknown'
  const name = home.name
  const names = await namesFor(engine, allowed)
  if (!names) return null
  if (review) {
    if (year === null) return 'unknown'
    const page = await groupYearInReviewPage(engine, who, year, self)
    if (!page || page === 'unknown') return page
    if ('soon' in page) return { name, year, soon: true }
    const { sessions, withFeedback, chosen, mostLiked, mostDivided } =
      page.review
    return {
      name,
      year,
      sessions,
      withFeedback,
      chosen: chosen.map(choiceOf),
      mostLiked: mostLiked && choiceOf(mostLiked),
      mostDivided: mostDivided && choiceOf(mostDivided),
      sharePath: householdYearInReviewPath(household, year),
      values: groupReviewValuesOf(page.review, shownTo(names, page.covers)),
      years: page.reviewYears,
    }
  }
  const page = await groupStatsView(
    engine,
    { ...who, period: year === null ? 'all' : { year } },
    self,
  )
  if (!page || page === 'unknown') return page
  const { sessions, withFeedback, chosen } = page.stats
  return {
    household,
    name,
    year,
    years: [...page.reviewYears],
    sessions,
    withFeedback,
    chosen: chosen.map(choiceOf),
    values: groupValuesOf(page.stats, shownTo(names, page.covers)),
  }
}

/** The story of `kind`. An app from before #3323 names none: it reads the
 * films', and shares the one address its QR takes. Without a Conta an
 * unlocked TV profile has no Perfil address to share. */
export async function readReview(
  engine: Engine,
  accountOwner: string | null,
  person: string,
  year: number,
  name: string,
  asked: StatsKind | null,
): Promise<PersonalReview | 'unknown' | null> {
  const kind = asked ?? 'films'
  const page = await yearInReviewPage(
    engine,
    person,
    year,
    kind,
    accountOwner ?? person,
  )
  if (!page || page === 'unknown') return page
  if ('soon' in page) return { year, name, soon: true }
  const { totals, shows, first, last, top, sessions, favouriteChoice } =
    page.review
  return {
    year,
    name,
    totals,
    shows: {
      shows: shows.shows,
      episodes: shows.episodes,
      minutes: shows.minutes,
    },
    first,
    last,
    top: top.map((film) => ({
      ...film,
      poster: page.covers[film.filmId] ?? null,
    })),
    sessions,
    favouriteChoice: favouriteChoice && choiceOf(favouriteChoice),
    values: reviewValuesOf(page.review, page.covers),
    kind,
    ...(person === accountOwner && {
      // The TVs draw a QR of an address with its kind only (`siteQr`,
      // PairingScreen.kt).
      sharePath: `${publicYearInReviewPath(person, year)}?tipo=${KIND_WORDS[asked ?? 'all']}`,
    }),
  }
}

/** The phone's part of her stats. */
export function personalStatsOf(
  stats: PersonStats,
  year: number | null,
): PersonalStats {
  return {
    year,
    years: [...stats.tabs.years],
    totals: { ...stats.totals },
    ratings: {
      count: stats.ratings.count,
      mean: stats.ratings.mean,
      buckets: stats.ratings.buckets.map((bucket) => bucket.count),
      showRatings: stats.ratings.showRatings,
    },
    calendar: calendarOf(stats.calendar, year),
    decades: stats.decades.map(({ decade, films, mean }) => ({
      decade,
      films,
      mean,
    })),
    rankings: {
      genres: ranks(stats.genres.mostWatched),
      countries: ranks(stats.countries.mostWatched),
      directors: ranks(stats.crew.directors.mostWatched),
      cast: ranks(stats.crew.cast.mostWatched),
      languages: ranks(stats.languages.mostWatched),
      tags: ranks(stats.themes.tags.mostWatched),
      moods: ranks(stats.themes.moods.mostWatched),
      writers: ranks(stats.crew.writers.mostWatched),
      cinematographers: ranks(stats.crew.cinematographers.mostWatched),
      producers: ranks(stats.crew.producers.mostWatched),
      composers: ranks(stats.crew.composers.mostWatched),
      studios: ranks(stats.crew.studios.mostWatched),
    },
    shows: {
      shows: stats.shows.shows,
      episodes: stats.shows.episodes,
      minutes: stats.shows.minutes,
      finished: stats.shows.finished.length,
      started: stats.shows.started,
      withoutDuration: stats.shows.withoutDuration,
      mostWatched: stats.shows.mostWatched.map(({ title, episodes }) => ({
        title,
        episodes,
      })),
    },
  }
}

/** The `ano` of a stats read: null for all time, `undefined` when it cannot be a year. */
export function yearOf(url: URL): number | null | undefined {
  const year = url.searchParams.get('ano')
  if (year === null) return null
  return /^\d{4}$/.test(year) ? Number(year) : undefined
}

/** Called on the engine bound to the signed-in account. Validate the entire
 * selection before computing anyone's totals, including the comparison. */
export async function readPersonalStats(
  engine: Engine,
  self: string,
  year: number | null,
  selection: string | null,
  allowed?: ReadonlySet<string>,
  /** Of a Retrospectiva: the kind it tells. */
  review: { readonly kind: StatsKind | null } | null = null,
  pairedHousehold?: string,
): Promise<PersonalStats | PersonalReview | 'unknown' | null> {
  const names = await namesFor(engine, allowed)
  if (!names) return null
  const people = [...names].map(([slug, name]) => ({ slug, name }))
  const selected = [
    ...new Set(selection === null ? [self] : selection.split(',')),
  ]
  if (selected.some((slug) => !names.has(slug))) return 'unknown'
  if (review) {
    const person = selected[0]
    if (!person || selected.length !== 1 || year === null) return 'unknown'
    return readReview(
      engine,
      self,
      person,
      year,
      names.get(person)!,
      review.kind,
    )
  }
  const period = year === null ? 'all' : { year }
  const pages = []
  const sides = []
  for (const person of selected) {
    const result = await statsPage(engine, person, year)
    if (!result || result === 'unknown') return result
    pages.push({
      ...personalStatsOf(result.stats, year),
      name: names.get(person)!,
    })
    const { totals, crew, ...taste } = result.stats
    sides.push(
      compareSideOf(statsPerson(person, names.get(person)!, self), {
        ...taste,
        films: totals.films,
        directors: crew.directors,
      }),
    )
  }
  const stats = comparedPages(pages, people, selected)
  if (!stats) return 'unknown'
  const choices = await reviewChoices(engine, selected, pairedHousehold)
  if (selected.length > 1) {
    const result = await groupStatsView(
      engine,
      { people: selected, period },
      self,
    )
    if (!result || result === 'unknown') return result
    stats.group = groupOf(result.stats, names)
    stats.together = {
      group: groupValuesOf(result.stats, shownTo(names, result.covers, self)),
      compare: { sides, pair: null },
    }
    if (year === null && selected.length === 2) {
      const pair = await comparePage(engine, selected[0]!, selected[1]!)
      if (!pair || pair === 'unknown') return null
      const { bothSeen, shared, agreement, minShared } = pair
      stats.together.compare = { sides, pair: pairValuesOf(pair, pair.covers) }
      stats.comparison = { bothSeen, shared, agreement, minShared }
    }
  }
  return { ...stats, ...choices }
}

async function reviewChoices(
  engine: Engine,
  selected: string[],
  pairedHousehold?: string,
) {
  const [homes, years] = await Promise.all([
    engine.run(listHouseholds({})),
    selected.length === 1
      ? engine.run(yearsInReview({ person: selected[0]! }))
      : null,
  ])
  const households =
    homes.exitCode === 0
      ? homes.output.households
          .filter((h) => !pairedHousehold || h.household === pairedHousehold)
          .map(({ household, name }) => ({ household, name }))
      : []
  return { households, reviewYears: years?.exitCode === 0 ? years.output : [] }
}

function groupOf(
  group: GroupStats,
  names: ReadonlyMap<string, string>,
): PersonalStats['group'] {
  const {
    sessions,
    withFeedback,
    versionsPerSession,
    chosen,
    moods,
    constraints,
    mostSwapped,
    pickedBy,
  } = group
  return {
    sessions,
    withFeedback,
    versionsPerSession,
    chosen: chosen.map(choiceOf),
    moods,
    constraints,
    mostSwapped: mostSwapped.map((c) => ({
      name: c.title ?? c.film,
      count: c.count,
    })),
    bets: group.bets.map(({ person, successes, failures }) => ({
      name: names.get(person)!,
      successes,
      failures,
    })),
    satisfaction: group.satisfaction.map(
      ({ session, date, people: participants }) => ({
        session,
        date,
        people: participants.map(({ person, satisfaction }) => ({
          name: names.get(person)!,
          satisfaction,
        })),
      }),
    ),
    pickedBy: pickedBy.map((c) => ({
      ...c,
      name: names.get(c.name) ?? 'Outro Presente',
    })),
  }
}

function comparedPages(
  pages: PersonalStats[],
  people: { slug: string; name: string }[],
  selected: string[],
): PersonalStats | null {
  const [first, ...others] = pages
  if (!first) return null
  const stats: PersonalStats = {
    ...first,
    people,
    selected,
    others,
    years: [...new Set(pages.flatMap((p) => p.years))].sort((a, b) => a - b),
  }
  return stats
}
