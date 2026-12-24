import {
  behindBar,
  type StatsBehind,
  type StatsChart,
  type StatsCount,
  type StatsPage,
  type StatsPerson,
} from './stats-page.ts'
import type { StatsFace, StatsPoster, StatsPosters } from './stats-reads.ts'

// The pages about several Pessoas (#3196, spec #3166, D26): a group's and a Casa's Estatísticas, their Retrospectiva
// and Comparar o gosto, each described once as a list of parts for the site, the phone and the TV. A part is a chart
// of the Estatísticas, lines with a bar, or a row of posters, and a tap on any of them shows the titles behind it, as
// on a Pessoa's own page. Each Pessoa has one colour and is always named beside it.

/** A line with its bar, or a bar for each Pessoa. */
export interface StatsLine {
  readonly id: string
  readonly name: string
  /** Whose line it is, drawn before the name. */
  readonly people: ReadonlyArray<StatsPerson>
  /** At the right of the name. */
  readonly value: string | null
  readonly bars: ReadonlyArray<{
    /** Null for a bar of no one. */
    readonly person: StatsPerson | null
    /** Of the longest, 0 to 1. */
    readonly share: number
    /** Beside a bar that is one of several. */
    readonly said: string | null
  }>
  /** Its accessible name. */
  readonly caption: string
  /** The titles it opens; none for a line that opens nothing. */
  readonly behind: ReadonlyArray<StatsBehind>
}

/** A Pessoa's whole list, as her Estatísticas have it. */
export interface StatsWhole {
  /** The list's key, said to be hers. */
  readonly of: string
  readonly person: StatsPerson
}

interface Headed {
  readonly id: string
  readonly title: string
  readonly lead: string | null
}

export type StatsPart =
  | (Headed & { readonly part: 'chart'; readonly chart: StatsChart })
  | (Headed & {
      readonly part: 'lines'
      /** The list's name, for a screen reader. */
      readonly caption: string
      readonly lines: ReadonlyArray<StatsLine>
      readonly note: string | null
      /** The whole lists the lines are the first of, one of each Pessoa;
       * absent where the lines are all there is. */
      readonly all?: ReadonlyArray<StatsWhole>
    })
  | (Headed & { readonly part: 'shelf' } & StatsBehind)
  | (Headed & { readonly part: 'words' })

/** A page of parts, from the top. */
export interface StatsPartsPage {
  /** The number over the posters behind `of`. */
  readonly hero:
    | (StatsPage['time'] & { readonly of: string; readonly caption: string })
    | null
  readonly counts: ReadonlyArray<StatsCount>
  /** Whose page it is, each with her colour. */
  readonly people: ReadonlyArray<StatsPerson>
  /** Under the numbers. */
  readonly note: string | null
  readonly parts: ReadonlyArray<StatsPart>
  /** The titles that come with the page, by their key. */
  readonly titles: Readonly<Record<string, StatsPosters>>
}

export const isPresent = <T>(value: T | null): value is T => value !== null

/** A whole list, all of it here. */
export const wholeOf = (titles: ReadonlyArray<StatsPoster>): StatsPosters => ({
  total: titles.length,
  titles,
  late: false,
})

/** A poster with nothing of its own to say yet. */
export const posterOf = (
  film: Pick<StatsPoster, 'id' | 'title' | 'poster'> & Partial<StatsPoster>,
): StatsPoster => ({
  rating: null,
  day: null,
  imdb: null,
  times: 1,
  ...film,
})

export const stillCount = (
  key: string,
  value: string,
  label: string,
): StatsCount => ({
  key,
  value,
  label,
  still: true,
  caption: `${value} ${label}`,
  detail: null,
})

/** What is behind a value of one Pessoa of several: her own page's key,
 * said to be hers. */
export const personKey = (person: string, of: string) => `@${person} ${of}`

/** The other way; null for a key of no one's. */
export const personOfKey = (
  key: string,
): { readonly person: string; readonly of: string } | null => {
  const at = key.indexOf(' ')
  return key.startsWith('@') && at > 1
    ? { person: key.slice(1, at), of: key.slice(at + 1) }
    : null
}

/** A page of a Pessoa's whole list, each entry's key said to be hers: it is
 * what opens the entry's titles. */
export const entriesOfPerson = <
  T extends { readonly entries: ReadonlyArray<StatsFace> },
>(
  person: string,
  page: T,
): T => ({
  ...page,
  entries: page.entries.map((entry) => ({
    ...entry,
    key: personKey(person, entry.key),
  })),
})

/** The keys behind what each part opens on, for whoever sends them with
 * the page: a chart's chosen place and the first line that opens. */
export const openingBehind = (
  parts: StatsPartsPage['parts'],
): ReadonlyArray<string> =>
  parts.flatMap((part) => {
    if (part.part === 'lines')
      return (
        part.lines
          .find(({ behind }) => behind.length > 0)
          ?.behind.map(({ of }) => of) ?? []
      )
    if (part.part !== 'chart') return []
    const [{ bars, chosen }] = part.chart.views
    const bar = bars.find(({ key }) => key === chosen)
    return bar ? behindBar(bar).map(({ of }) => of) : []
  })

export const percent = (value: number) => `${Math.round(value * 100)}%`
