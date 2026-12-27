import {
  releaseTitleKind,
  titleWord,
  type ReleaseKind,
} from '@filmes/engine/title-word'
import { singleKind, type KindFields } from './kind-choices.ts'
import { newSeasonText, type CardRelease } from './title-card.ts'

// How the Lançamentos are said (#4084, #4086): their two sections and where
// each title opens, the same on the site, the phone and the TV. The site
// lays them out from the engine's list; the server lays them out for the app.
// Client-safe.

const WORDS = {
  titles: {
    /** With films alone, all of them are in cinemas (#4084). */
    cinema: 'Nos cinemas',
    now: 'Já estreou',
    coming: 'Chegando',
  },
  empty: {
    cinema: 'Nada nos cinemas agora.',
    now: 'Nada estreou nas últimas semanas.',
    coming: 'Nada estreando nos próximos meses.',
  },
} as const

/** The cinema as the place a title opens, on a cover and in Onde assistir. */
export const CINEMA = 'Cinema'

/** A title the Catálogo has no page of: TMDB has one. */
export const AT_TMDB = {
  link: 'no TMDB',
  label: (title: string) => `${title} no TMDB`,
  /** Where no browser can open it, as on the TV. */
  none: 'Este título ainda não tem página no Finder.',
} as const

/** What Explorar asks for. `shows`: this app has the shows, the seasons and
 * the sections of the Lançamentos; one from before #4086 does not say so, and
 * gets the films alone. */
export const exploreBody = (
  person: string,
  filters: Record<string, string>,
) => ({
  person,
  filters,
  ...(filters.destaque === 'lancamentos' && { shows: true }),
})

/** A title's card in the app's list: with its opening, and with TMDB's
 * address when the Catálogo has no page of it. */
export type ReleaseCard = {
  readonly release?: CardRelease
  readonly outside?: string
}

/** A section as the server sends it: how many of the list's titles, in its
 * order, are its. */
export type SentSection = Omit<ReleaseSection<never>, 'items'> & {
  readonly films: number
}

/** The titles of each section the server sent; none for a list with no
 * sections. */
export function sectionsOf<T>(
  films: readonly T[],
  sections: readonly SentSection[] = [],
) {
  let from = 0
  return sections.map((section) => ({
    ...section,
    films: films.slice(from, (from += section.films)),
  }))
}

/** The query's part that says what the list holds. */
type Asked = KindFields & { readonly onde?: string }

/** The one kind of title the query's list holds; undefined with more. In
 * cinemas there are films alone. */
export const listKind = (search: Asked) =>
  search.onde === 'cinema' ? 'filme' : singleKind(search)

/** Whether every release of the query is in the cinemas' lists. */
export const onlyFilms = (search: Asked) => listKind(search) === 'filme'

const nounOf = (search: Asked) => {
  const kind = listKind(search)
  if (kind === 'filme') return ['filme', 'filmes']
  return kind === 'serie' ? ['série', 'séries'] : ['título', 'títulos']
}

export type ReleaseSectionKey = keyof typeof WORDS.titles

export type ReleaseSection<T> = {
  readonly key: ReleaseSectionKey
  readonly title: string
  /** "12 filmes"; none with nothing in it, which `empty` says. */
  readonly count?: string
  readonly empty: string
  readonly items: readonly T[]
}

/** What has opened, on `today` or before, then what is coming, each in the
 * order it came. */
export function releaseSections<T extends { readonly date: string }>(
  items: readonly T[],
  today: string,
  search: Asked,
): readonly [ReleaseSection<T>, ReleaseSection<T>] {
  const [one, many] = nounOf(search)
  const section = (
    key: ReleaseSectionKey,
    held: readonly T[],
  ): ReleaseSection<T> => ({
    key,
    title: WORDS.titles[key],
    ...(held.length > 0 && {
      count: `${held.length} ${held.length === 1 ? one : many}`,
    }),
    empty: WORDS.empty[key],
    items: held,
  })
  return [
    section(
      onlyFilms(search) ? 'cinema' : 'now',
      items.filter((item) => item.date <= today),
    ),
    section(
      'coming',
      items.filter((item) => item.date > today),
    ),
  ]
}

/** Where a release opens, as its cover says it: the cinema or the service;
 * a show TMDB names no service for says what it is. A season says which it
 * is (#4085). */
export const placeOf = (item: {
  readonly kind: ReleaseKind
  readonly anime?: boolean
  readonly season?: number
  readonly where?: 'cinema' | { readonly name: string } | null
}): string =>
  newSeasonText({ newSeason: item.season }) ??
  (item.where === 'cinema'
    ? CINEMA
    : (item.where?.name ??
      titleWord({ ...item, kind: releaseTitleKind(item.kind) })))
