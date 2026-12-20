import { childRating, type Profile } from './client.ts'
import type { Discovery, Filters } from './discovery'
import type { Film } from './screens'
import { type Search, searchable, searchesCatalog } from './title-search.ts'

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
    return [...unique.values()]
  }
  return async (query: string) => {
    const chars = searchable(query)
    if (searchesCatalog(chars)) {
      return client.search(person, query.trim(), attendees)
    }
    initial ??= selection().catch((error) => {
      initial = undefined
      throw error
    })
    const films = await initial
    return chars.length
      ? films.filter((card) =>
          searchable(card.title + ' ' + (card.originalTitle ?? '')).includes(
            chars[0],
          ),
        )
      : films
  }
}

// Only the screen that started this read may receive its answer, even
// when a later edit or another viewer has requested the same text.
export function searchRequest<T extends object>(screen: T, input: Search) {
  const pending = {
    ...screen,
    search: { ...input, status: 'pending' as const },
  }
  const slow = { ...screen, search: { ...input, status: 'slow' as const } }
  return {
    pending,
    slow,
    finish<U>(this: void, current: U, result: Search) {
      return Object.is(current, pending) || Object.is(current, slow)
        ? { ...screen, search: result }
        : current
    },
  }
}

export const searchScope = (query: string) =>
  searchesCatalog(searchable(query))
    ? 'Todo o Catálogo'
    : 'Populares e lançamentos'
