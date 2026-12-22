import { plural } from './personal-words.ts'
import { INDIVIDUAL_FILTERS } from './filter-fields.ts'
import { useEffect } from 'react'
import type { Film } from './screens'
import type { ExploreChrome } from './explore-chrome.ts'

export type Filters = Record<string, string>
export type Option = { value: string; label: string }
export type Group = {
  key: string
  title: string
  exclude?: string
  lookup?: boolean
  options: Option[]
}
export type Discovery = {
  films: readonly Film[]
  groups: Group[]
  total: number | null
  warnings?: readonly string[]
  streaming?: { looked: number; stopped: boolean }
  computing?: boolean
  next: string | null
  /** Explorar's chips (#2154): sort, quick, logos and what is on. */
  chrome?: ExploreChrome
}

export const resultCount = (total: number) =>
  plural(total, 'resultado', 'resultados')

export function discoveryStatus(page: Discovery) {
  const notice = [
    ...(page.warnings ?? []),
    page.computing &&
      'Calculando suas Notas previstas. Enquanto isso, os mais votados.',
  ]
    .filter(Boolean)
    .join(' ')
  if (!page.films.length)
    return {
      notice,
      title: page.next
        ? 'Nenhum resultado até aqui'
        : 'Nenhum filme ou série encontrado.',
    }
  return {
    notice,
    title: page.total === null ? 'Resultados' : resultCount(page.total),
  }
}

/** Keep the provisional page visible and never overlap prediction reads. */
export function usePredictionRetry(
  computing: boolean,
  refresh: () => Promise<void>,
) {
  useEffect(() => {
    if (!computing) return
    let pending = false
    const timer = setInterval(() => {
      if (pending) return
      pending = true
      void refresh()
        .catch(() => {})
        .finally(() => {
          pending = false
        })
    }, 5000)
    return () => clearInterval(timer)
  }, [computing, refresh])
}

const values = (field?: string) => (field ? field.split(',') : [])

/** The gallery's comma lists. Press again to remove an included or excluded value. */
export function pick(
  filters: Filters,
  group: Group,
  value: string,
  excluding = false,
) {
  const { cursor: _, ...next } = filters
  const { key, exclude } = group
  const had = values(next[key]).includes(value)
  const excluded = exclude && values(next[exclude]).includes(value)
  const write = (field: string, add: boolean) => {
    const list = values(next[field]).filter((item) => item !== value)
    if (add) list.push(value)
    if (list.length) next[field] = list.join(',')
    else delete next[field]
  }
  if (exclude || key === 'grupo' || key === 'oferta') {
    if (key === 'oferta') next[key] ??= 'assinatura,gratis'
    const add = !excluded && !values(next[key]).includes(value)
    write(key, add && !(exclude && excluding))
    if (exclude) write(exclude, add && excluding)
  } else if (had || (key === 'ordem' && value === 'votos')) delete next[key]
  else next[key] = value
  if (!next.servico && !next['sem-servico']) delete next.oferta
  if (!next.grupo && next.visto === 'todos') delete next.visto
  if (next.grupo) {
    for (const field of INDIVIDUAL_FILTERS) delete next[field]
    if (next.visto === 'sim') delete next.visto
    if (next.nota === '6') delete next.nota
  }
  return next
}
