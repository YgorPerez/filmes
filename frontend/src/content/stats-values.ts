import type {
  CompareSide,
  CompareStats,
  GroupStats,
  GroupYearInReview,
  HighlightWatch,
  YearInReview,
} from '@filmes/engine'
import { personColors } from '@filmes/engine/person-colors'
import type {
  CompareSideValues,
  CompareValues,
} from '@filmes/finder/stats-compare'
import type { GroupValues } from '@filmes/finder/stats-group'
import type { StatsPerson } from '@filmes/finder/stats-page'
import type { ReviewValues } from '@filmes/finder/stats-review'

// What the engine says of several Pessoas and of a year, as the pages of `packages/finder/stats-parts.ts` read it
// (#3196). The site's screens and the app's reads on the server take it from here, so both draw the same.

/** The Dono who looks, among the names (#1233). */
const YOU = 'Você'
/** Someone this client does not name. */
const SOMEONE = 'Outro Presente'

/** Each poster, or null, by the film's id. */
type Covers = Readonly<Record<string, string | null>>

/** A Pessoa as a chart shows her: one colour by her slug, on every page. */
export const statsPerson = (
  slug: string,
  name: string,
  viewer?: string,
): StatsPerson => ({
  key: slug,
  name: slug === viewer ? YOU : name,
  color: personColors([slug]).get(slug) ?? 1,
  initial: name.charAt(0).toUpperCase(),
})

/** Who a slug is to this client; null for someone it does not name. */
export type PersonOf = (slug: string) => StatsPerson | null

/** The names it has, the one who looks as "Você". */
export const personIn = (
  names: Readonly<Record<string, string>>,
  viewer?: string,
): PersonOf => {
  return (slug) => {
    const name = Object.hasOwn(names, slug) ? names[slug] : undefined
    return name === undefined ? null : statsPerson(slug, name, viewer)
  }
}

type Shown = {
  readonly personOf: PersonOf
  readonly covers: Covers
  /** Whether what each one said of a film is shown. */
  readonly reactions: boolean
}

const named = (slug: string, personOf: PersonOf) =>
  personOf(slug)?.name ?? SOMEONE

const chosenOf = (
  chosen: GroupStats['chosen'],
  { personOf, covers, reactions }: Shown,
): GroupValues['chosen'] =>
  chosen.map((one) => ({
    session: one.session,
    date: one.date,
    film: one.film,
    title: one.title,
    poster: covers[one.film] ?? null,
    pickedBy: one.pickedBy.filter((slug) => personOf(slug) !== null),
    moods: one.moods,
    constraints: one.constraints,
    reactions: reactions
      ? one.reactions.flatMap(({ person, rating, reaction }) => {
          const who = personOf(person)
          return who ? [{ person: who, rating, reaction }] : []
        })
      : [],
  }))

type Together = Pick<
  GroupStats,
  | 'people'
  | 'sessions'
  | 'withFeedback'
  | 'chosen'
  | 'pickedBy'
  | 'mostSwapped'
  | 'satisfaction'
  | 'bets'
>

/** What a group's year and all of its time have alike. Whoever is not named
 * here has no line of her own: neither her Satisfação nor her Apostas. */
const togetherOf = (stats: Together, shown: Shown) => {
  const { personOf, covers } = shown
  return {
    people: stats.people.flatMap((slug) => personOf(slug) ?? []),
    sessions: stats.sessions,
    told: stats.withFeedback,
    chosen: chosenOf(stats.chosen, shown),
    pickedBy: stats.pickedBy.map(({ name, count }) => ({
      name: named(name, personOf),
      person: personOf(name),
      count,
    })),
    swapped: stats.mostSwapped.map(({ film, title, count, by }) => ({
      film,
      title,
      poster: covers[film] ?? null,
      count,
      by: [...new Set(by.map((one) => named(one.name, personOf)))],
    })),
    satisfaction: stats.satisfaction.map(
      ({ session, date, people, disagreement }) => {
        const shownPeople = people.filter(
          ({ person }) => personOf(person) !== null,
        )
        return {
          session,
          date,
          people: Object.fromEntries(
            shownPeople.map(({ person, satisfaction }) => [
              person,
              satisfaction,
            ]),
          ),
          // Between two, it would tell the one who is not named.
          disagreement:
            shownPeople.length === people.length ? disagreement : null,
        }
      },
    ),
    bets: stats.bets
      .filter(({ person }) => personOf(person) !== null)
      .map(({ person, successes, failures }) => ({
        person,
        successes,
        failures,
      })),
  }
}

/** The 10 most swapped films (#1428). */
const MOST_SWAPPED = 10

export const groupValuesOf = (
  stats: GroupStats,
  shown: Shown,
): GroupValues => ({
  ...togetherOf(
    { ...stats, mostSwapped: stats.mostSwapped.slice(0, MOST_SWAPPED) },
    shown,
  ),
  versionsPerSession: stats.versionsPerSession,
  moods: stats.moods,
  constraints: stats.constraints,
  compatibility: stats.compatibility.flatMap(
    ({ people: [a, b], agreement, shared }) =>
      a !== undefined &&
      b !== undefined &&
      shown.personOf(a) !== null &&
      shown.personOf(b) !== null
        ? [{ people: [a, b] as const, agreement, shared }]
        : [],
  ),
})

export const groupReviewValuesOf = (
  review: GroupYearInReview,
  shown: Shown,
): GroupValues => {
  const { satisfaction, mostLiked, mostDivided } = review
  return {
    ...togetherOf(
      { ...review, satisfaction: satisfaction === null ? [] : [satisfaction] },
      shown,
    ),
    moods: [],
    constraints: [],
    compatibility: [],
    review: {
      liked: mostLiked && {
        session: mostLiked.session,
        mean: mostLiked.liking * 10,
      },
      divided: mostDivided && { session: mostDivided.session },
    },
  }
}

const topOf = (
  items: ReadonlyArray<{
    readonly key: string
    readonly label: string
    readonly films: number
  }>,
) => items.map(({ key, label, films }) => ({ key, label, films }))

export const compareSideOf = (
  person: StatsPerson,
  side: Pick<
    CompareSide,
    'films' | 'ratings' | 'genres' | 'directors' | 'decades'
  >,
): CompareSideValues => ({
  person,
  films: side.films,
  mean: side.ratings.mean,
  buckets: side.ratings.buckets.map(({ count }) => count),
  genres: topOf(side.genres.mostWatched),
  directors: topOf(side.directors.mostWatched),
  decades: side.decades.map(({ decade, films }) => ({ decade, films })),
})

/** The films two share, with their posters. */
export const pairValuesOf = (
  stats: Omit<CompareStats, 'people'>,
  covers: Covers,
): NonNullable<CompareValues['pair']> => {
  const films = (list: CompareStats['bothLoved']) =>
    list.map(({ filmId, title, mine, theirs }) => ({
      id: filmId,
      title,
      poster: covers[filmId] ?? null,
      ratings: [mine, theirs] as const,
    }))
  const { agreement, bothSeen, shared, minShared } = stats
  return {
    agreement,
    bothSeen,
    shared,
    minShared,
    bothLoved: films(stats.bothLoved),
    disagreements: films(stats.disagreements),
  }
}

/** Two Pessoas side by side, as the one who looks sees them. */
export const compareValuesOf = (
  { people, ...pair }: CompareStats,
  covers: Covers,
  viewer?: string,
): CompareValues => ({
  sides: people.map((side) =>
    compareSideOf(statsPerson(side.person, side.name, viewer), side),
  ),
  pair: pairValuesOf(pair, covers),
})

/** The titles a year's story names. */
export const reviewFilms = ({
  highlights: { first, last, milestones, top },
  favouriteChoice,
}: Pick<YearInReview, 'highlights'> &
  Partial<Pick<YearInReview, 'favouriteChoice'>>): string[] => [
  ...new Set([
    ...[first, last, ...milestones, ...top].flatMap(
      (title) => title?.filmId ?? [],
    ),
    ...(favouriteChoice ? [favouriteChoice.film] : []),
  ]),
]

/** Her year's story of the kind asked for; a Perfil's has no Sessões. */
export const reviewValuesOf = (
  review: Pick<YearInReview, 'highlights'> &
    Partial<Pick<YearInReview, 'sessions' | 'favouriteChoice'>>,
  covers: Covers,
): ReviewValues => {
  const rated = ({
    filmId,
    title,
    rating,
    kind,
  }: Pick<HighlightWatch, 'filmId' | 'title' | 'rating' | 'kind'>) => ({
    filmId,
    title,
    rating,
    kind,
    poster: covers[filmId] ?? null,
  })
  const seen = (film: HighlightWatch) => ({
    ...rated(film),
    count: film.count,
    date: film.date,
  })
  const { highlights, favouriteChoice: choice } = review
  return {
    top: highlights.top.map((film) => ({ ...rated(film), day: film.day })),
    first: highlights.first && seen(highlights.first),
    last: highlights.last && seen(highlights.last),
    milestones: highlights.milestones.map(seen),
    ...(review.sessions !== undefined && {
      sessions: review.sessions,
      favourite: choice
        ? {
            film: choice.film,
            title: choice.title,
            poster: covers[choice.film] ?? null,
            date: choice.date,
          }
        : null,
    }),
  }
}
