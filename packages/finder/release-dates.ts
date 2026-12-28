// When a film opens (#3812), in the words the site, the phone and the TV
// share: Brazil's line over the page and the timeline of every country
// (#4522).
import { shortDate } from './dates.ts'

/** The engine's types of release, in the order the page shows them. */
const TYPES = {
  premiere: 'Pré-estreia',
  limited: 'Limitada',
  theatrical: 'Cinema',
  digital: 'Digital',
  physical: 'Física',
  tv: 'TV',
} as const

/** A release in one country, as the engine's `filmReleases` gives it. */
export type FilmRelease = {
  /** What `CountryFlag` takes. */
  readonly code: string
  readonly country: string
  readonly type: keyof typeof TYPES
  /** `YYYY-MM-DD`. */
  readonly date: string
  /** The country's own label, "PG-13". */
  readonly rating: string | null
}

export const RELEASES = {
  title: 'Estreias em outros países',
  brazil: 'Brasil',
  failed: 'Não deu para carregar as estreias.',
} as const

/** A date that no line breaks. */
const wholeDate = (date: string) => shortDate(date).replaceAll(' ', '\u00a0')

/** "No Brasil: 1 ago 2019 nos cinemas · 3 out 2019 em digital"; none when
 * TMDB has no Brazilian date. */
export function brazilLine({
  cinema,
  digital,
}: {
  cinema: string | null
  digital: string | null
}): string | undefined {
  const dates = [
    cinema && `${wholeDate(cinema)} nos cinemas`,
    digital && `${wholeDate(digital)} em digital`,
  ].filter(Boolean)
  return dates.length ? `No Brasil: ${dates.join(' · ')}` : undefined
}

/** One date of the timeline. */
export type ReleaseDay = {
  /** "19 dez 2001". */
  readonly day: string
  /** On the first date of a year: "2002", or "2021 · 18 anos depois" when it
   * is a year or more after the date before it. */
  readonly year?: string
  /** The next date is a year or more away. */
  readonly breaks: boolean
  /** Whether it opened in Brazil that day. */
  readonly brazil: boolean
  /** "Cinema", or "Cinema 19 · Digital 1" by country. */
  readonly types: string
  /** The codes of the first countries, Brazil before the others. */
  readonly flags: readonly string[]
  /** How many countries have no flag there. */
  readonly more: number
  /** A row per release: a country may have two on one day. */
  readonly countries: readonly {
    readonly code: string
    readonly name: string
    /** "Cinema · PG-13". */
    readonly line: string
  }[]
  /** All of it for a screen reader, to whom a flag says nothing. */
  readonly words: string
}

/** How many flags a date shows, and how many countries its words name. */
const FEW_FLAGS = 4

/** The releases with the same `key`, in the order they come. The app's
 * engine has no `Map.groupBy`. */
function grouped<K>(
  releases: readonly FilmRelease[],
  key: (release: FilmRelease) => K,
) {
  const groups = new Map<K, FilmRelease[]>()
  for (const release of releases) {
    const group = groups.get(key(release))
    if (group) group.push(release)
    else groups.set(key(release), [release])
  }
  return [...groups]
}

const joined = (...words: readonly (string | null)[]) =>
  words.filter(Boolean).join(' · ')

const isBrazil = ({ code }: FilmRelease) => code === 'BR'

/** The whole years from one date to a later one. */
const yearsBetween = (from: string, to: string) =>
  Number(to.slice(0, 4)) -
  Number(from.slice(0, 4)) -
  (to.slice(5) < from.slice(5) ? 1 : 0)

function yearOf(date: string, before: string | undefined) {
  const year = date.slice(0, 4)
  if (!before) return year
  const years = yearsBetween(before, date)
  if (years > 0)
    return `${year} · ${years} ${years === 1 ? 'ano' : 'anos'} depois`
  return year === before.slice(0, 4) ? undefined : year
}

/** "Cinema: Brasil, Alemanha, Áustria, Bélgica e mais 15 países". */
function typeWords([type, group]: readonly [
  FilmRelease['type'],
  readonly FilmRelease[],
]) {
  const names = group.slice(0, FEW_FLAGS).map(({ country }) => country)
  const more = group.length - names.length
  return `${TYPES[type]}: ${names.join(', ')}${
    more ? ` e mais ${more} ${more === 1 ? 'país' : 'países'}` : ''
  }`
}

function releaseDay(
  date: string,
  sameDay: readonly FilmRelease[],
  before: string | undefined,
  next: string | undefined,
): ReleaseDay {
  const all = [
    ...sameDay.filter(isBrazil),
    ...sameDay.filter((release) => !isBrazil(release)),
  ]
  // In the engine's order, whatever Brazil's type is.
  const types = grouped(sameDay, ({ type }) => type).map(
    ([type]) => [type, all.filter((release) => release.type === type)] as const,
  )
  const codes = [...new Set(all.map(({ code }) => code))]
  const day = shortDate(date)
  return {
    day,
    year: yearOf(date, before),
    breaks: next !== undefined && yearsBetween(date, next) > 0,
    brazil: all.some(isBrazil),
    types: joined(
      ...types.map(([type, group]) =>
        types.length > 1 ? `${TYPES[type]} ${group.length}` : TYPES[type],
      ),
    ),
    flags: codes.slice(0, FEW_FLAGS),
    more: Math.max(0, codes.length - FEW_FLAGS),
    countries: all.map(({ code, country, type, rating }) => ({
      code,
      name: country,
      line: joined(TYPES[type], rating),
    })),
    words: [day, ...types.map(typeWords)].map((words) => `${words}.`).join(' '),
  }
}

/** By date, from the film's first. The engine's order stays within a day. */
const byDate = (releases: readonly FilmRelease[]) =>
  [...releases].sort((a, b) => a.date.localeCompare(b.date))

/** `releases`, in the engine's order (type, date, country), as the dates of
 * the timeline. */
export function releaseTimeline(
  releases: readonly FilmRelease[],
): readonly ReleaseDay[] {
  const days = grouped(byDate(releases), ({ date }) => date)
  return days.map(([date, group], at) =>
    releaseDay(date, group, days[at - 1]?.[0], days[at + 1]?.[0]),
  )
}

/** A country of "Ver tudo", for the grid of `country-grid.tsx`. */
export type ReleaseCountry = {
  readonly code: string
  readonly name: string
  /** Its one date, or how many it has. */
  readonly detail: string
  /** "19 dez 2001: Cinema · PG-13". */
  readonly lines: readonly string[]
}

/** The countries by letter, each with all its dates, from the first. */
export const releaseCountries = (
  releases: readonly FilmRelease[],
): readonly ReleaseCountry[] =>
  grouped(byDate(releases), ({ code }) => code)
    .map(([code, group]) => ({
      code,
      name: group[0]!.country,
      detail:
        group.length === 1
          ? shortDate(group[0]!.date)
          : `${group.length} datas`,
      lines: group.map(
        ({ date, type, rating }) =>
          `${shortDate(date)}: ${joined(TYPES[type], rating)}`,
      ),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
