// When a film opens (#3812), in the words the site, the phone and the TV
// share: Brazil's line over the page and, on the site and the phone, the
// other countries by type of release or by country.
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

/** A release out of Brazil, as the engine's `filmReleases` gives it. */
export type ForeignRelease = {
  readonly country: string
  readonly type: keyof typeof TYPES
  /** `YYYY-MM-DD`. */
  readonly date: string
  /** The country's own label, "PG-13". */
  readonly rating: string | null
}

export type ReleaseOrder = 'date' | 'country'

export const RELEASES = {
  title: 'Estreias em outros países',
  order: 'Ordem das estreias',
  orders: [
    { value: 'date', label: 'Por data' },
    { value: 'country', label: 'Por país' },
  ],
  failed: 'Não deu para carregar as estreias.',
} as const satisfies {
  orders: readonly { value: ReleaseOrder; label: string }[]
  [word: string]: unknown
}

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

export type ReleaseSection = {
  /** The type of release; none on the one list of countries. */
  readonly title?: string
  readonly rows: readonly {
    readonly name: string
    readonly lines: readonly string[]
  }[]
}

const dayOf = ({ date, rating }: ForeignRelease) =>
  [shortDate(date), rating].filter(Boolean).join(' · ')

/** "Limitada: 1 jun 2012 · PG-13". */
export const releaseLine = (release: ForeignRelease) =>
  `${TYPES[release.type]}: ${dayOf(release)}`

/** The releases with the same `key`, in the order they come. The app's
 * engine has no `Map.groupBy`. */
function grouped<K>(
  releases: readonly ForeignRelease[],
  key: (release: ForeignRelease) => K,
) {
  const groups = new Map<K, ForeignRelease[]>()
  for (const release of releases) {
    const group = groups.get(key(release))
    if (group) group.push(release)
    else groups.set(key(release), [release])
  }
  return [...groups]
}

/** `releases`, in the engine's order (type, date, country), as `order` lays
 * them out. */
export function releaseSections(
  releases: readonly ForeignRelease[],
  order: ReleaseOrder,
): ReleaseSection[] {
  if (order === 'date')
    return grouped(releases, ({ type }) => type).map(([type, group]) => ({
      title: TYPES[type],
      rows: group.map((release) => ({
        name: release.country,
        lines: [dayOf(release)],
      })),
    }))
  const rows = grouped(releases, ({ country }) => country)
    .map(([name, group]) => ({
      name,
      lines: group.map(releaseLine),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
  return rows.length ? [{ rows }] : []
}
