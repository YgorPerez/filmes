import { shortDate } from './dates.ts'
import {
  isPresent,
  posterOf,
  wholeOf,
  type StatsPart,
  type StatsPartsPage,
} from './stats-parts.ts'
import type {
  StatsCount,
  StatsKind,
  StatsScope,
  StatsValues,
} from './stats-page.ts'
import type { StatsPoster } from './stats-reads.ts'
import { plural } from './words.ts'

// The Retrospectiva of a Pessoa, once for the site, the phone and the TV (#3196, spec #3166, D26): the year's own
// story, as parts, over the charts of her Estatísticas of that year. A Perfil's comes without her Sessões. Every kind has
// its story, and the years on offer stand over it (#3321, spec #3290).

interface ReviewFilm {
  readonly filmId: string
  readonly title: string | null
  readonly rating: number | null
  readonly poster: string | null
  /** The page it opens; a film's when absent. */
  readonly kind?: 'film' | 'show'
}

interface ReviewSeen extends ReviewFilm {
  /** Its place among the films of the year, 1 for the first; null for an
   * episode of a Série. */
  readonly count: number | null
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
  started: 'Séries começadas',
  finished: 'Séries terminadas',
  first: 'O primeiro',
  last: 'O último',
  sessions: 'Sessões',
  favourite: 'O Filme escolhido de que mais gostou',
  inYear: (n: number) =>
    n === 0
      ? 'Nenhuma Sessão no ano.'
      : `${plural(n, 'Sessão', 'Sessões')} no ano.`,
} as const

const filmPoster = (
  { filmId, title, rating, poster, kind }: ReviewFilm,
  more: Partial<StatsPoster> = {},
) => posterOf({ id: filmId, title, rating, poster, kind, ...more })

const seenPoster = (seen: ReviewSeen, place: string): StatsPoster =>
  filmPoster(seen, {
    day: seen.date,
    under: [place, shortDate(seen.date, Number(seen.date.slice(0, 4)))],
  })

const isSame = (a: ReviewSeen | null, b: ReviewSeen | null) =>
  a?.filmId === b?.filmId && a?.date === b?.date && a?.count === b?.count

/** The first of the year, every fiftieth and the last, each once. */
const marksOf = ({ first, last, milestones }: ReviewValues) =>
  [
    first && seenPoster(first, WORDS.first),
    ...milestones
      .filter((seen) => !isSame(seen, last))
      .map((seen) =>
        seenPoster(seen, `${(seen.count ?? 0).toLocaleString('pt-BR')}º`),
      ),
    last && !isSame(last, first) ? seenPoster(last, WORDS.last) : null,
  ].filter(isPresent)

/** The Sessões choose films: no other kind has them. */
const WITH_SESSIONS: ReadonlySet<StatsKind> = new Set<StatsKind>([
  'all',
  'films',
])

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

/** The numbers of her Estatísticas the story tells, each with its key and
 * the part it is. */
const TOLD = [
  ['started', 'comecadas'],
  ['finished', 'terminadas'],
] as const

/** The keys behind the story's own shelves of the Estatísticas, for whoever
 * sends their titles with the page. */
export const reviewBehind = (numbers: StatsValues['numbers']) =>
  TOLD.map(([key]) => key).filter((key) =>
    numbers.some((number) => number.key === key),
  )

/** The facts of the calendar the story has not told already. */
export const reviewFacts = (facts: ReadonlyArray<StatsCount>) =>
  facts.filter(({ key }) => !TOLD.some(([told]) => told === key))

/** The parts of the year's own story for a kind. `numbers` are those of her
 * Estatísticas of the same cut. */
export const reviewParts = (
  values: ReviewValues,
  kind: StatsKind,
  numbers: StatsValues['numbers'] = [],
): Pick<StatsPartsPage, 'parts' | 'titles'> => {
  const { top, favourite } = values
  const marks = marksOf(values)
  const shelf = (
    id: string,
    of: string,
    title: string,
    lead: string | null = null,
  ): StatsPart => ({ part: 'shelf', id, title, lead, of, caption: title })
  return {
    parts: [
      top.length > 0 ? shelf('maiores-notas', 'top', WORDS.top) : null,
      marks.length > 0 ? shelf('marcos', 'marks', WORDS.marks) : null,
      ...TOLD.map(([key, id]) => {
        const found = numbers.find((number) => number.key === key)
        return found
          ? shelf(id, key, WORDS[key], plural(found.titles, 'série', 'séries'))
          : null
      }),
      WITH_SESSIONS.has(kind) ? sessionsPart(values) : null,
    ].filter(isPresent),
    titles: {
      top: wholeOf(top.map((film) => filmPoster(film))),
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

const COUNTED: Readonly<Record<StatsKind, string>> = {
  all: 'pelos filmes e pelas séries',
  films: 'pelos filmes',
  shows: 'pelas séries',
  anime: 'pelos animes',
}

/** Under the page's title: what the year is told by. */
export const reviewLead = ({ own, name, kind, year }: StatsScope) =>
  own
    ? `O seu ${year}, contado ${COUNTED[kind]} que você viu com data.`
    : `O ${year} de ${name}, contado ${COUNTED[kind]} que viu com data.`

/** The years over the page, the latest first: the ones on offer and the one
 * shown. One alone is no choice. */
export const reviewYears = (
  open: ReadonlyArray<number>,
  year: number,
): ReadonlyArray<number> => {
  const years = [...new Set([...open, year])].sort((a, b) => b - a)
  return years.length > 1 ? years : []
}
