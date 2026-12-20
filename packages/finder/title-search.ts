import type { ReactNode } from 'react'

import type { tvTitleSearch } from './tv-title-search'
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

export function pressSearchKey(field: TitleSearchField, key: string) {
  if (key === 'Buscar') return field.search()
  if (key === 'Limpar') return field.change('')
  if (key === 'Apagar')
    return field.change(Array.from(field.value).slice(0, -1).join(''))
  if (field.value.length < 120)
    field.change(field.value + (key === 'Espaço' ? ' ' : key))
}
