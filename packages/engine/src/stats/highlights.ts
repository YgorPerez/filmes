import { shownNames } from '../catalog/title.ts'
import type { StatsKind } from './kind.ts'
import type { TitleKindMark } from '../catalog/title-kind.ts'
import type { StatsFilm } from './sections/index.ts'

// The highlights of a year (#3321, spec #3290): the story the Retrospectiva tells of a kind, over the same titles and
// watches the Estatísticas of that kind count (`titles.ts`), so both speak of the same year.

/** Every this-many films of the year is a milestone, as Letterboxd. */
const MILESTONE_EVERY = 50
/** How many titles the top of the year has. */
const TOP_SIZE = 5

/** A film or a Série de TV of the year. */
interface HighlightTitle extends StatsFilm, TitleKindMark {}

/** One of the highest Notas, and the last day of the year she saw it on. */
export interface HighlightTop extends HighlightTitle {
  readonly day: string | null
}

/** A film she saw, or a Série she saw an episode of. */
export interface HighlightWatch extends HighlightTitle {
  /** Which film of the year it is, 1 for the first, Reprises included; null
   * for an episode. */
  readonly count: number | null
  /** `YYYY-MM-DD`. */
  readonly date: string
}

export interface YearHighlights {
  /** Her 5 titles of the year with the highest Notas, ties by name: the
   * first of the `top` of `statsTitles`. */
  readonly top: ReadonlyArray<HighlightTop>
  /** The first and the last she saw with a day; null without any. */
  readonly first: HighlightWatch | null
  readonly last: HighlightWatch | null
  /** Her 50th, 100th... film of the year, for the kinds that count every
   * film. */
  readonly milestones: ReadonlyArray<HighlightWatch>
}

/** Something she saw once, as the Estatísticas count it. */
interface Watch {
  readonly title: string
  readonly day: string | null
  readonly episode: boolean
}

type Title = Omit<HighlightTitle, 'filmId'> & { readonly id: string }

const highlightOf = ({
  id,
  title,
  secondTitle,
  year,
  rating,
  kind,
  anime,
}: Title): HighlightTitle => ({
  filmId: id,
  ...shownNames({ title, secondTitle }),
  year,
  rating,
  kind,
  ...(anime && { anime }),
})

/** The highest Nota first, ties by the name. */
const byRating = (a: StatsFilm, b: StatsFilm): number =>
  (b.rating ?? 0) - (a.rating ?? 0) ||
  (a.title ?? a.filmId).localeCompare(b.title ?? b.filmId, 'pt-BR')

/** Whether `count` is a milestone. */
export const isMilestone = (count: number | null) =>
  count !== null && count % MILESTONE_EVERY === 0

/** The rated ones of `titles`, the highest first. */
export const topOf = <T extends StatsFilm>(titles: ReadonlyArray<T>) =>
  titles
    .filter(({ rating }) => rating !== null)
    .toSorted(byRating)
    .slice(0, TOP_SIZE)

const inOrder = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

export const highlightsOf = (
  titles: ReadonlyArray<Title>,
  watches: ReadonlyArray<Watch>,
  kind: StatsKind,
): YearHighlights => {
  const byId = new Map(titles.map((title) => [title.id, highlightOf(title)]))
  const lastDay = new Map<string, string>()
  for (const { title, day } of watches)
    if (day !== null && day > (lastDay.get(title) ?? ''))
      lastDay.set(title, day)
  let films = 0
  const seen = watches
    .flatMap(({ title, day, episode }) => {
      const found = byId.get(title)
      return day === null || !found ? [] : [{ found, date: day, episode }]
    })
    .toSorted(
      (a, b) =>
        inOrder(a.date, b.date) || inOrder(a.found.filmId, b.found.filmId),
    )
    .map(({ found, date, episode }): HighlightWatch => {
      if (!episode) films += 1
      return { ...found, count: episode ? null : films, date }
    })
  return {
    top: topOf([...byId.values()]).map((title) => ({
      ...title,
      day: lastDay.get(title.filmId) ?? null,
    })),
    first: seen[0] ?? null,
    last: seen.at(-1) ?? null,
    // The anime are a cut: the 50th of them is not the 50th of her year.
    milestones:
      kind === 'anime' ? [] : seen.filter(({ count }) => isMilestone(count)),
  }
}
