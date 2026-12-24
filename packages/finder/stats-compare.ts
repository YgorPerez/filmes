import {
  percent,
  isPresent,
  personKey,
  posterOf,
  stillCount,
  wholeOf,
  type StatsLine,
  type StatsPart,
  type StatsPartsPage,
} from './stats-parts.ts'
import {
  namesOf,
  type StatsBar,
  type StatsBehind,
  type StatsChart,
  type StatsPerson,
} from './stats-page.ts'
import { COMPARE } from './stats-words.ts'
import { HALVES, meanStarsLabel } from './stars.ts'
import { plural } from './words.ts'

// Comparar o gosto, once for the site, the phone and the TV (#3196, spec #3166, D26), as `StatsPartsPage`: how much
// two agree, their Notas side by side, the films both rated high and the ones they disagree on, and each one's genres,
// decades and directors. Everything is a share of each one's films, on one scale, so a Pessoa with fifty times the
// films does not drown the other (#1233). A tap shows the films of each, from her own Estatísticas.

interface Ranked {
  /** The engine's: a genre's or a person's id. */
  readonly key: string
  readonly label: string
  readonly films: number
}

export interface CompareSideValues {
  readonly person: StatsPerson
  readonly films: number
  readonly mean: number | null
  /** How many Notas of 1 to 10. */
  readonly buckets: ReadonlyArray<number>
  readonly genres: ReadonlyArray<Ranked>
  readonly directors: ReadonlyArray<Ranked>
  readonly decades: ReadonlyArray<{
    readonly decade: number
    readonly films: number
  }>
}

export interface CompareFilm {
  readonly id: string
  readonly title: string | null
  readonly poster: string | null
  /** The Nota of each, in the order of the sides. */
  readonly ratings: readonly [number, number]
}

export interface CompareValues {
  readonly sides: ReadonlyArray<CompareSideValues>
  /** What two share, of all time. */
  readonly pair: {
    readonly agreement: number | null
    readonly bothSeen: number
    readonly shared: number
    readonly minShared: number
    readonly bothLoved: ReadonlyArray<CompareFilm>
    readonly disagreements: ReadonlyArray<CompareFilm>
  } | null
}

const films = (n: number) => plural(n, 'filme', 'filmes')

const shareOf = (side: CompareSideValues, n: number) =>
  side.films > 0 ? n / side.films : 0

/** What each has of a value, for the ones with something in it. */
const behindOf = (
  sides: CompareValues['sides'],
  of: string,
  name: string,
  countOf: (side: CompareSideValues) => number,
): ReadonlyArray<StatsBehind> =>
  sides.flatMap((side) => {
    const n = countOf(side)
    return n === 0
      ? []
      : [
          {
            of: personKey(side.person.key, of),
            caption: `${side.person.name}, ${name}: ${films(n)}`,
          },
        ]
  })

/** The value where they are furthest apart, the latest on a tie: the one a
 * chart opens on. */
const furthest = (bars: ReadonlyArray<StatsBar>) => {
  const apart = ({ parts = [] }: StatsBar) => {
    const values = parts.map((part) => part.value ?? 0)
    return Math.max(...values) - Math.min(...values)
  }
  return [...bars].sort((a, b) => apart(a) - apart(b)).at(-1)?.key ?? ''
}

const chartOf = (
  sides: CompareValues['sides'],
  { title, lead, head }: { title: string; lead: string; head: string },
  values: ReadonlyArray<{
    readonly key: string
    readonly shareOf: (side: CompareSideValues) => number
    readonly countOf: (side: CompareSideValues) => number
  }>,
): StatsChart => {
  const people = sides.map(({ person }) => person)
  const bars = values.map((one): StatsBar => {
    const [label, name] = namesOf(one.key)
    const parts = sides.map((side) => {
      const share = one.shareOf(side)
      return {
        value: share === 0 ? null : share * 100,
        said: share === 0 ? COMPARE.noFilm : COMPARE.share(share),
      }
    })
    return {
      key: one.key,
      label,
      value: Math.max(...parts.map((part) => part.value ?? 0)),
      caption: `${name}: ${people.map((person, i) => `${person.name} ${parts[i]?.said}`).join(', ')}`,
      detail: null,
      parts,
      behind: behindOf(sides, one.key, name, one.countOf),
    }
  })
  return {
    title,
    lead,
    views: [
      {
        id: 'shares',
        label: title,
        people,
        bars,
        chosen: furthest(bars),
        head: [head, ...people.map(({ name }) => name)],
        rows: bars.map((bar) => [
          namesOf(bar.key)[1],
          ...(bar.parts ?? []).map((part) => part.said),
        ]),
      },
    ],
  }
}

const ratingsPart = ({ sides }: CompareValues): StatsPart => {
  const { title, lead, none } = COMPARE.ratings
  const all = sides.map(({ buckets }) => buckets.reduce((a, b) => a + b, 0))
  if (all.every((n) => n === 0))
    return { part: 'words', id: 'notas', title, lead: none }
  const countIn = (n: number) => (side: CompareSideValues) =>
    side.buckets[n - 1] ?? 0
  return {
    part: 'chart',
    id: 'notas',
    title,
    lead,
    chart: chartOf(
      sides,
      { title, lead, head: 'Nota' },
      HALVES.map((n) => ({
        key: `rating:${n}`,
        countOf: countIn(n),
        shareOf: (side) =>
          countIn(n)(side) / Math.max(1, all[sides.indexOf(side)] ?? 1),
      })),
    ),
  }
}

/** A decade under this share of everyone's films is left out (#1362): a
 * bar of 0 to 1% says nothing. */
const MIN_DECADE_SHARE = 0.02

const decadesPart = ({ sides }: CompareValues): StatsPart | null => {
  const inDecade = (decade: number) => (side: CompareSideValues) =>
    side.decades.find((one) => one.decade === decade)?.films ?? 0
  const decades = [
    ...new Set(sides.flatMap((side) => side.decades.map((d) => d.decade))),
  ]
    .sort((a, b) => a - b)
    .filter((decade) =>
      sides.some(
        (side) => shareOf(side, inDecade(decade)(side)) >= MIN_DECADE_SHARE,
      ),
    )
  if (decades.length < 2) return null
  const { id, title } = COMPARE.sections[1]
  const lead = COMPARE.shareLead
  return {
    part: 'chart',
    id,
    title,
    lead,
    chart: chartOf(
      sides,
      { title, lead, head: 'Década' },
      decades.map((decade) => ({
        key: `decade:${decade}`,
        countOf: inDecade(decade),
        shareOf: (side) => shareOf(side, inDecade(decade)(side)),
      })),
    ),
  }
}

/** The most lines of a ranking, its biggest shares first. */
const MOST_LINES = 5
/** A share from which a line says something about her films. */
const NOTABLE_SHARE = 0.1

/** The genres or the directors of all, the biggest share first; null when
 * none stands out (#1428). */
const rankedPart = (
  { sides }: CompareValues,
  { id, part, title }: (typeof COMPARE.sections)[0 | 2],
): StatsPart | null => {
  const found = new Map(
    sides.flatMap((side) => side[part].map((one) => [one.key, one] as const)),
  )
  // Null outside her most watched, whose count the page does not have.
  const countOf = (key: string) => (side: CompareSideValues) =>
    side[part].find((one) => one.key === key)?.films ?? null
  const rows = [...found.values()]
    .map(({ key, label }) => {
      const shares = sides.map((side) => {
        const n = countOf(key)(side)
        return n === null ? null : shareOf(side, n)
      })
      const known = shares.filter((share) => share !== null)
      return {
        key,
        label,
        shares,
        top: Math.max(...known),
        sum: known.reduce((a, b) => a + b, 0),
      }
    })
    .sort(
      (a, b) =>
        b.top - a.top ||
        b.sum - a.sum ||
        a.label.localeCompare(b.label, 'pt-BR'),
    )
    .slice(0, MOST_LINES)
  const known = rows.flatMap(({ shares }) => shares.filter((s) => s !== null))
  const most = Math.max(0, ...known)
  if (most < NOTABLE_SHARE || new Set(known).size < 2) return null
  return {
    part: 'lines',
    id,
    title,
    lead: COMPARE.shareLead,
    caption: COMPARE.caption(title),
    note: null,
    lines: rows.map(({ key, label, shares }): StatsLine => {
      const said = shares.map((share) =>
        share === null ? COMPARE.outside : COMPARE.share(share),
      )
      return {
        id: key,
        name: label,
        people: [],
        value: null,
        bars: sides.map(({ person }, i) => {
          const share = shares[i] ?? null
          return {
            person,
            share: (share ?? 0) / most,
            said: share === null ? COMPARE.emptyMark : COMPARE.share(share),
          }
        }),
        caption: `${label}: ${sides.map(({ person }, i) => `${person.name} ${said[i]}`).join(', ')}`,
        behind: behindOf(
          sides,
          `${part}/${key}`,
          label,
          (side) => countOf(key)(side) ?? 0,
        ),
      }
    }),
  }
}

/** Each one's films and mean. */
const eachPart = ({ sides }: CompareValues): StatsPart => {
  const most = Math.max(1, ...sides.map((side) => side.films))
  return {
    part: 'lines',
    id: 'cada-pessoa',
    title: COMPARE.eachOne,
    lead: null,
    caption: COMPARE.eachOne,
    note: null,
    lines: sides.map((side): StatsLine => {
      const { person, films: n, mean } = side
      const value = `${films(n)}${mean === null ? '' : `, média ${meanStarsLabel(mean)}`}`
      const caption = `${person.name}: ${value}`
      return {
        id: person.key,
        name: person.name,
        people: [person],
        value,
        bars: [{ person, share: n / most, said: null }],
        caption,
        behind:
          n === 0 ? [] : [{ of: personKey(person.key, 'total'), caption }],
      }
    }),
  }
}

const filmsPart = (
  id: string,
  { title, lead }: { readonly title: string; readonly lead: string },
  of: string,
  list: ReadonlyArray<CompareFilm>,
  none: string,
): StatsPart =>
  list.length === 0
    ? { part: 'words', id, title, lead: none }
    : { part: 'shelf', id, title, lead, of, caption: title }

export const comparePage = (values: CompareValues): StatsPartsPage => {
  const { sides, pair } = values
  const postersOf = (list: ReadonlyArray<CompareFilm>) =>
    wholeOf(
      list.map(({ ratings, ...film }) =>
        posterOf({
          ...film,
          said: sides.slice(0, 2).map(({ person }, i) => ({
            person,
            rating: ratings[i] ?? null,
            words: null,
          })),
        }),
      ),
    )
  const { bothLoved, disagreements, tiles, sections } = COMPARE
  return {
    hero: null,
    counts:
      pair === null
        ? []
        : [
            pair.agreement === null
              ? null
              : stillCount(
                  'agreement',
                  percent(pair.agreement),
                  tiles.agreement,
                ),
            stillCount(
              'bothSeen',
              pair.bothSeen.toLocaleString('pt-BR'),
              tiles.bothSeen(pair.bothSeen),
            ),
            stillCount(
              'shared',
              pair.shared.toLocaleString('pt-BR'),
              tiles.shared(pair.shared),
            ),
          ].filter(isPresent),
    // Each one's line is the first part.
    people: [],
    note: null,
    parts: [
      eachPart(values),
      ratingsPart(values),
      ...(pair === null
        ? []
        : [
            filmsPart(
              'adorados-em-comum',
              bothLoved,
              'loved',
              pair.bothLoved,
              bothLoved.none,
            ),
            filmsPart(
              'discordam',
              disagreements,
              'apart',
              pair.disagreements,
              disagreements.none(pair.minShared),
            ),
          ]),
      rankedPart(values, sections[0]),
      decadesPart(values),
      rankedPart(values, sections[2]),
    ].filter(isPresent),
    titles: pair
      ? {
          loved: postersOf(pair.bothLoved),
          apart: postersOf(pair.disagreements),
        }
      : {},
  }
}
