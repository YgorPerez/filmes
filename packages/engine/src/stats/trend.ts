import { monthRange } from './sections/index.ts'

// The line of what she watched per month (#3494, spec #3469, D18): every month of the period, Filmes and Séries de TV
// apart, as in every count.

export interface StatsTrendMonth {
  /** `YYYY-MM`. */
  readonly month: string
  /** Different films, a Reprise in the same month counting once. */
  readonly films: number
  /** Different Séries with an episode in it. */
  readonly shows: number
  readonly episodes: number
}

/** What she saw once, with its day; one without a day is in no month. */
interface Seen {
  readonly title: string
  readonly day: string | null
  readonly episode: boolean
}

/** The months of the period: of a year, all of them up to this one; all
 * time, from her first to her last, as the bars of the years. */
const span = (
  first: string,
  last: string,
  { year, today }: { readonly year: number | null; readonly today: string },
): readonly [from: string, to: string] => {
  if (year === null) return [first, last]
  const over = [`${year}-12`, today.slice(0, 7)].toSorted()[0] ?? last
  // A day ahead of today's, from another time zone, still has its month.
  return [`${year}-01`, over > last ? over : last]
}

/** Every month of the period, one with nothing at zero. */
export const trendOf = (
  watches: ReadonlyArray<Seen>,
  period: { readonly year: number | null; readonly today: string },
): ReadonlyArray<StatsTrendMonth> => {
  const dated = watches.flatMap(({ title, day, episode }) =>
    day === null ? [] : [{ title, month: day.slice(0, 7), episode }],
  )
  const byMonth = Map.groupBy(dated, ({ month }) => month)
  const seen = [...byMonth.keys()].toSorted()
  const [first, last] = [seen[0], seen.at(-1)]
  if (first === undefined || last === undefined) return []
  return monthRange(...span(first, last, period)).map((month) => {
    const [episodes = [], films = []] = [true, false].map((episode) =>
      (byMonth.get(month) ?? []).filter((one) => one.episode === episode),
    )
    const titles = (of: typeof dated) => new Set(of.map((o) => o.title)).size
    return {
      month,
      films: titles(films),
      shows: titles(episodes),
      episodes: episodes.length,
    }
  })
}
