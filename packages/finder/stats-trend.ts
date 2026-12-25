import { MONTH_NAMES, MONTHS } from './dates.ts'
import type { StatsKind } from './stats-kind.ts'
import { STATS_NOUNS } from './stats-lists.ts'
import type { StatsScope, StatsValues } from './stats-page.ts'
import { capitalized, listed, plural } from './words.ts'

// The line of what she watched per month (#3494, spec #3469, D18): its lines, its words and its table, once for every
// client. Each only draws it.

/** What the engine's `trend` says of a month. */
export interface StatsTrendValue {
  /** `YYYY-MM`. */
  readonly month: string
  readonly films: number
  readonly shows: number
  readonly episodes: number
}

type Counted = 'films' | 'shows' | 'episodes'

export interface StatsTrendLine {
  readonly key: Counted
  readonly label: string
  /** One for each of the months. */
  readonly values: ReadonlyArray<number>
}

export interface StatsTrend {
  readonly title: string
  /** Says what is in no month, when something is. */
  readonly lead: string | null
  /** Filmes, then Séries; the ones with something. */
  readonly lines: ReadonlyArray<StatsTrendLine>
  readonly months: ReadonlyArray<{
    /** `YYYY-MM`. */
    readonly key: string
    /** "Março de 2025: 4 filmes e 2 séries". */
    readonly said: string
  }>
  /** The same values as a table, for a screen reader. */
  readonly head: ReadonlyArray<string>
  readonly rows: ReadonlyArray<readonly [string, ...number[]]>
}

const COUNTED: Readonly<
  Record<Counted, readonly [label: string, one: string, many: string]>
> = {
  films: ['Filmes', 'filme', 'filmes'],
  shows: ['Séries', 'série', 'séries'],
  episodes: ['Episódios', 'episódio', 'episódios'],
}

/** What is drawn: titles; of the Séries alone, episodes, as their bars. */
const DRAWN: Readonly<Record<StatsKind, ReadonlyArray<Counted>>> = {
  all: ['films', 'shows'],
  films: ['films'],
  shows: ['episodes'],
  anime: ['films', 'shows'],
}

const nameOf = (month: string) =>
  `${capitalized(MONTH_NAMES[Number(month.slice(5)) - 1] ?? month)} de ${month.slice(0, 4)}`

type Undated = Pick<StatsValues, 'undated' | 'undatedEpisodes'>

/** "3 séries e 5 episódios sem data ficam fora do calendário." */
export const undatedLead = (
  { undated, undatedEpisodes = 0 }: Undated,
  kind: StatsKind,
  of: string,
) => {
  const out = [
    undated > 0 && plural(undated, ...STATS_NOUNS[kind]),
    undatedEpisodes > 0 && plural(undatedEpisodes, 'episódio', 'episódios'),
  ].filter((words) => words !== false)
  return out.length === 0
    ? null
    : `${listed(out)} sem data ${undated + undatedEpisodes === 1 ? 'fica' : 'ficam'} fora ${of}.`
}

/** What the top of the drawing is worth: the most of any month. */
export const mostOf = ({ lines }: Pick<StatsTrend, 'lines'>) =>
  Math.max(...lines.flatMap(({ values }) => values))

/** How many months say their name under the line, at most. */
const NAMED = 5

/** Those months, evenly apart from the first, each with its place in the
 * line. */
export const namedMonths = (
  months: ReadonlyArray<{ readonly key: string }>,
) => {
  const every = Math.ceil(months.length / NAMED)
  return months.flatMap(({ key }, at) =>
    at % every === 0
      ? [
          {
            key,
            at,
            name: `${MONTHS[Number(key.slice(5)) - 1]} ${key.slice(0, 4)}`,
          },
        ]
      : [],
  )
}

/** Null without two months to draw a line between. */
export const trendOf = (
  { trend = [], ...undated }: Pick<StatsValues, 'trend'> & Undated,
  { kind }: Pick<StatsScope, 'kind'>,
): StatsTrend | null => {
  const some = (key: Counted) => trend.some((one) => one[key] > 0)
  const lines = DRAWN[kind].filter(some)
  if (trend.length < 2 || lines.length === 0) return null
  const counted = (['films', 'shows', 'episodes'] as const).filter(some)
  return {
    title: 'Mês a mês',
    lead: undatedLead(undated, kind, 'da linha'),
    lines: lines.map((key) => ({
      key,
      label: COUNTED[key][0],
      values: trend.map((one) => one[key]),
    })),
    months: trend.map((one) => {
      const parts = counted
        // The episodes only tell more of a month with a Série.
        .filter((key) => key !== 'episodes' || one.episodes > 0)
        .map((key) => plural(one[key], COUNTED[key][1], COUNTED[key][2]))
      return { key: one.month, said: `${nameOf(one.month)}: ${listed(parts)}` }
    }),
    head: ['Mês', ...counted.map((key) => COUNTED[key][0])],
    rows: trend.map((one) => [
      nameOf(one.month),
      ...counted.map((key) => one[key]),
    ]),
  }
}
