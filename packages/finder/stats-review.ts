import { shortDate } from './dates.ts'
import {
  isPresent,
  posterOf,
  wholeOf,
  type StatsPart,
  type StatsPartsPage,
} from './stats-parts.ts'
import type { StatsKind } from './stats-page.ts'
import type { StatsPoster } from './stats-reads.ts'
import { plural } from './words.ts'

// The Retrospectiva of a Pessoa, once for the site, the phone and the TV (#3196, spec #3166, D26): the year's own
// story, as parts, over the charts of her Estatísticas of that year. A Perfil's comes without her Sessões.

interface ReviewFilm {
  readonly filmId: string
  readonly title: string | null
  readonly rating: number | null
  readonly poster: string | null
}

interface ReviewSeen extends ReviewFilm {
  /** Its place in the year, 1 for the first. */
  readonly count: number
  readonly date: string
}

export interface ReviewValues {
  readonly top: ReadonlyArray<ReviewFilm>
  readonly first: ReviewSeen | null
  readonly last: ReviewSeen | null
  readonly milestones: ReadonlyArray<ReviewSeen>
  /** Absent on a Perfil. */
  readonly sessions?: number
  readonly favourite?: {
    readonly film: string
    readonly title: string | null
    readonly poster: string | null
    readonly date: string
  } | null
}

const WORDS = {
  top: 'As maiores Notas',
  marks: 'Marcos do ano',
  first: 'O primeiro',
  last: 'O último',
  sessions: 'Sessões',
  favourite: 'O Filme escolhido de que mais gostou',
  inYear: (n: number) =>
    n === 0
      ? 'Nenhuma Sessão no ano.'
      : `${plural(n, 'Sessão', 'Sessões')} no ano.`,
} as const

const seenPoster = (seen: ReviewSeen, place: string): StatsPoster =>
  posterOf({
    id: seen.filmId,
    title: seen.title,
    rating: seen.rating,
    poster: seen.poster,
    day: seen.date,
    under: [place, shortDate(seen.date, Number(seen.date.slice(0, 4)))],
  })

/** The first of the year, every fiftieth and the last. */
const marksOf = ({ first, last, milestones }: ReviewValues) =>
  [
    first && seenPoster(first, WORDS.first),
    ...milestones
      .filter(({ count }) => count !== last?.count)
      .map((seen) =>
        seenPoster(seen, `${seen.count.toLocaleString('pt-BR')}º`),
      ),
    last && last.count !== first?.count ? seenPoster(last, WORDS.last) : null,
  ].filter(isPresent)

const sessionsPart = ({
  sessions,
  favourite,
}: ReviewValues): StatsPart | null => {
  if (sessions === undefined) return null
  const head = {
    id: 'sessoes',
    title: WORDS.sessions,
    lead: WORDS.inYear(sessions),
  }
  return favourite
    ? { part: 'shelf', ...head, of: 'favourite', caption: WORDS.favourite }
    : { part: 'words', ...head }
}

/** The parts of the year's own story; of the Séries alone there are none. */
export const reviewParts = (
  values: ReviewValues,
  kind: StatsKind,
): Pick<StatsPartsPage, 'parts' | 'titles'> => {
  if (kind === 'shows' || kind === 'anime') return { parts: [], titles: {} }
  const { top, favourite } = values
  const marks = marksOf(values)
  const shelf = (id: string, of: string, title: string): StatsPart => ({
    part: 'shelf',
    id,
    title,
    lead: null,
    of,
    caption: title,
  })
  return {
    parts: [
      top.length > 0 ? shelf('maiores-notas', 'top', WORDS.top) : null,
      marks.length > 0 ? shelf('marcos', 'marks', WORDS.marks) : null,
      sessionsPart(values),
    ].filter(isPresent),
    titles: {
      top: wholeOf(
        top.map(({ filmId, ...film }) => posterOf({ ...film, id: filmId })),
      ),
      marks: wholeOf(marks),
      favourite: wholeOf(
        favourite
          ? [
              posterOf({
                id: favourite.film,
                title: favourite.title,
                poster: favourite.poster,
                day: favourite.date,
                under: [shortDate(favourite.date)],
              }),
            ]
          : [],
      ),
    },
  }
}
