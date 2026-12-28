import { childRating, type finderClient, type Profile } from './client.ts'
import type { Discovery, Filters } from './discovery'
import { viewerFilters } from './filter-fields.ts'
import type { Film } from './screens'
import { type Search, searchable, searchesCatalog } from './title-search.ts'

export type TvSuggestion = { label: string; filters: Filters }

export function suggestedSearches(
  query: string,
  films: readonly Film[],
  options: readonly TvSuggestion[],
): { label: string; filters?: Filters }[] {
  if (!searchable(query).length) return options.slice(0, 2)
  const titles = [...new Set(films.map((film) => film.title))]
    .filter((title) => title.length <= 120 && title !== query.trim())
    .map((label) => ({ label }))
  return [...titles.slice(0, 1), ...options, ...titles.slice(1)].slice(0, 2)
}

export async function tvSuggestions(
  client: Pick<ReturnType<typeof finderClient>, 'options' | 'tags'>,
  viewers: readonly Pick<Profile, 'person'>[],
  query: string,
): Promise<TvSuggestion[]> {
  const [first, ...others] = viewers
  const chars = searchable(query)
  if (!chars.length) {
    const { top } = await client.tags(first.person, viewerFilters(viewers), {
      limit: 2,
    })
    return top
      .slice(0, 2)
      .map(({ label, value }) => ({ label, filters: { tag: value } }))
  }
  if (!searchesCatalog(chars)) return []
  const attendees = others.map(({ person }) => person)
  const names = await client.options(
    first.person,
    'sugestoes',
    query,
    undefined,
    attendees,
  )
  return names
    .slice(0, 2)
    .map(({ label, value }) => ({ label, filters: { com: value } }))
}

export function tvTitleSearch(
  person: string,
  client: {
    explore(person: string, filters: Filters): Promise<Pick<Discovery, 'films'>>
    search(
      person: string,
      query: string,
      attendees?: string[],
    ): Promise<readonly Film[]>
  },
  others: readonly Pick<Profile, 'person' | 'child'>[] = [],
) {
  const limit = childRating(others)
  const attendees = others.length
    ? [person, ...others.map((viewer) => viewer.person)]
    : undefined
  // Keep only this visit's authorized pages, including a read still in flight.
  let initial: Promise<readonly Film[]> | undefined
  let ready: readonly Film[] | undefined
  async function selection() {
    const pages = await Promise.all(
      ['votos', 'ano'].flatMap((ordem) =>
        [
          { ordem, tipo: 'filme' },
          { ordem, tipo: 'serie' },
        ].map(
          async (filters) =>
            (
              await client.explore(
                person,
                limit ? { ...filters, classificacao: limit } : filters,
              )
            ).films,
        ),
      ),
    )
    const unique = new Map<string, Film>()
    for (let i = 0; i < 6; i++)
      for (const page of pages) {
        const card = page[i]
        if (card) unique.set(card.id, card)
      }
    ready = [...unique.values()]
    return ready
  }
  async function read(query: string, suggestion?: Filters) {
    if (suggestion) {
      const filters = {
        ...suggestion,
        ...viewerFilters([{ person }, ...others]),
      }
      return (await client.explore(person, filters)).films
    }
    const chars = searchable(query)
    if (searchesCatalog(chars)) {
      return client.search(person, query.trim(), attendees)
    }
    initial ??= selection().catch((error) => {
      initial = undefined
      throw error
    })
    return narrow(await initial, chars)
  }
  function narrow(films: readonly Film[], chars: string[]) {
    return chars.length
      ? films.filter((card) =>
          searchable(
            [card.title, card.secondTitle, card.originalTitle].join(' '),
          ).includes(chars[0]),
        )
      : films
  }
  // A settled selection needs no intervening skeleton or second screen commit.
  read.local = (query: string) => {
    const chars = searchable(query)
    if (ready && !searchesCatalog(chars)) return narrow(ready, chars)
  }
  return read
}

let requests = 0

// Only the screen that started this read may receive its answer, even
// when a later edit or another viewer has requested the same text. The read
// is known by its id, not by the screen object, so a screen that came newer
// around it (her shelves refreshed on the way back from the background)
// still takes its answer or its failure (#2711).
export function searchRequest<T extends object>(screen: T, input: Search) {
  const request = ++requests
  const pending = {
    ...screen,
    search: { ...input, request, status: 'pending' as const },
  }
  const waiting = (current: unknown): current is typeof pending => {
    const search =
      current instanceof Object && 'search' in current
        ? (current.search as Search | undefined)
        : undefined
    return search?.request === request && search.status === 'pending'
  }
  return {
    pending,
    finish<U>(this: void, current: U, result: Search): U {
      if (!waiting(current)) return current
      // Lista can finish behind an open calendar or its title sheet.
      const { calendar, broadcast } = current.search
      const search = calendar ? { ...result, calendar, broadcast } : result
      return { ...current, search } as U
    },
  }
}

export const searchScope = (query: string) =>
  searchesCatalog(searchable(query))
    ? 'Todo o Catálogo'
    : 'Populares e lançamentos'
