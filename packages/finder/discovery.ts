import { EXPLORE_WORDS } from './explore-words.ts'
import { plural } from './words.ts'
import { nextTriState } from './filter-cycle.ts'
import { INDIVIDUAL_FILTERS } from './filter-fields.ts'
import { useEffect } from 'react'
import type { Film } from './screens'
import type { ExploreChrome } from './explore-chrome.ts'
import type { SentSection } from './release-list.ts'

export type Filters = Record<string, string>
export type Option = {
  value: string
  label: string
  /** What it joins (#3372): a language's variants, by their own names. */
  also?: readonly { readonly value: string; readonly label: string }[]
}
export type Group = {
  key: string
  title: string
  exclude?: string
  /** What the second tap fills in a filter of one value (#3173). Apart from
   * `exclude`, which an app from before it reads as a list of values: without
   * it, that app keeps one value at a time. */
  opposite?: string
  /** Several values at once, though none can be excluded: Gênero and Onde
   * assistir in Lançamentos (#3176). */
  many?: boolean
  lookup?: boolean
  /** A long list of names (#3372): the ones with the most titles, then all
   * of them by letter. */
  letters?: boolean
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
  animeCalendar?: boolean
  /** The Lançamentos' two parts (#4086), over `films` in their order. */
  sections?: readonly SentSection[]
}

export const resultCount = (total: number) =>
  plural(total, 'resultado', 'resultados')

export function discoveryStatus(page: Discovery) {
  const notice = [
    ...(page.warnings ?? []),
    page.computing && EXPLORE_WORDS.computing,
  ]
    .filter(Boolean)
    .join(' ')
  if (!page.films.length)
    return {
      notice,
      title: page.next
        ? 'Nenhum resultado até aqui'
        : 'Nenhum título encontrado.',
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

/** The field of what a filter excludes, if it excludes. */
export const excludeOf = (group: Group) => group.exclude ?? group.opposite

const values = (field?: string) => (field ? field.split(',') : [])

/** The gallery's comma lists. A press takes a value of a facet that excludes
 * one step along the cycle, and turns any other on or off. */
export function pick(filters: Filters, group: Group, value: string) {
  const { cursor: _, ...next } = filters
  const { key } = group
  const exclude = excludeOf(group)
  const had = values(next[key]).includes(value)
  const write = (field: string, add: boolean) => {
    const list = values(next[field]).filter((item) => item !== value)
    if (add) list.push(value)
    if (list.length) next[field] = list.join(',')
    else delete next[field]
  }
  if (exclude) {
    // A link may name a value on both sides: it reads as excluded.
    const excluded = values(next[exclude]).includes(value)
    const state = nextTriState(excluded ? 'exclude' : had ? 'include' : 'none')
    if (group.opposite) {
      delete next[key]
      delete next[exclude]
    }
    write(key, state === 'include')
    write(exclude, state === 'exclude')
  } else if (group.many || key === 'grupo' || key === 'oferta') {
    if (key === 'oferta') next[key] ??= 'assinatura,gratis'
    write(key, !values(next[key]).includes(value))
  } else if (had || (key === 'ordem' && value === 'votos')) delete next[key]
  else next[key] = value
  if (!next.servico && !next['sem-servico']) delete next.oferta
  if (!next.grupo && next.visto === 'todos') delete next.visto
  if (next.grupo) {
    for (const field of INDIVIDUAL_FILTERS) delete next[field]
    if (next.visto === 'sim') delete next.visto
    for (const field of ['nota', 'sem-nota'])
      if (next[field] === '6') delete next[field]
  }
  return next
}
