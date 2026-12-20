import type { ReactNode } from 'react'

import { childRating, type Profile } from './client.ts'
import type { Discovery, Filters } from './discovery'
import type { Film } from './screens'

export type Search = {
  live?: ReturnType<typeof tvTitleSearch>
  filters?: Filters
  results?: Discovery
  offered?: Discovery
  editing?: boolean
  fromHome?: boolean
  query: string
  films?: readonly Film[]
  status?: 'pending' | 'slow' | 'failed' | 'short'
}

export type TitleSearchField = {
  label: string
  placeholder: string
  value: string
  change: (text: string) => void
  search: (text?: string) => void
}

export function TitleSearch({
  value,
  change,
  submit,
  children,
}: {
  value: string
  change: (text: string) => void
  submit: (text: string) => void
  children: (field: TitleSearchField) => ReactNode
}) {
  return children({
    label: 'Buscar no Catálogo',
    placeholder: 'Buscar um título',
    value,
    change,
    search: (text = value) => submit(text.trim()),
  })
}

/** Only the first tap from Home requests the keyboard. TV has its own Buscar in the rail. */
export function searchEntry(search: Search, television: boolean) {
  if (search.filters && television) return 'shortcut'
  if (search.filters) return search.fromHome ? 'focus' : 'field'
  return !search.films?.length && !search.query ? 'focus' : 'field'
}

const searchable = (text: string): string[] =>
  text
    .normalize('NFD')
    .toLowerCase()
    .match(/[\p{L}\p{N}]/gu) ?? []

export function tvTitleSearch(
  person: string,
  client: {
    explore(person: string, filters: Filters): Promise<Pick<Discovery, 'films'>>
    search(person: string, query: string): Promise<readonly Film[]>
  },
  others: readonly Pick<Profile, 'person' | 'child'>[] = [],
) {
  const limit = childRating(others)
  const child =
    limit && others.find((viewer) => viewer.child?.maxRating === limit)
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
    if (chars.length >= 2) {
      const read = client.search(person, query.trim())
      if (!child) return read
      // Keep the active viewer's order and personal marks within the group's limit.
      const [cards, permitted] = await Promise.all([
        read,
        client.search(child.person, query.trim()),
      ])
      const allowed = new Set(permitted.map((card) => card.id))
      return cards.filter((card) => allowed.has(card.id))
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
  searchable(query).length >= 2 ? 'Todo o Catálogo' : 'Populares e lançamentos'
