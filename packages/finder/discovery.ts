import { plural } from './personal-words.ts'
import { clearGallery, switchKind } from './title-search.ts'
import { KIND_WORDS } from './kind-choices.ts'
import type { CatalogMemory } from './catalog-memory.ts'
import { INDIVIDUAL_FILTERS } from './filter-fields.ts'
import { useEffect, useState, useRef, type ReactNode } from 'react'
import type { Film } from './screens'
import type { ExploreChrome } from './explore-chrome.ts'

export type Filters = Record<string, string>
export type Option = { value: string; label: string }
type Group = {
  key: string
  title: string
  exclude?: string
  lookup?: boolean
  options: Option[]
}
export type Discovery = {
  films: readonly Film[]
  suggestions?: readonly Film[]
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
function pick(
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

export function DiscoveryFilters({
  groups,
  filters,
  otherFilters,
  memory,
  active,
  change,
  open,
  button,
  found = [],
  excluding = false,
  setExcluding,
}: {
  groups: Group[]
  filters: Filters
  otherFilters?: Filters
  /** Each kind's filters the device kept (#2714). */
  memory?: CatalogMemory
  active?: string
  change: (next: Filters) => void
  open: (key?: string) => void
  button: (
    key: string,
    text: string,
    action: () => void,
    selected: boolean,
    state?: 'include' | 'exclude' | 'none',
  ) => ReactNode
  found?: Option[]
  excluding?: boolean
  setExcluding?: (value: boolean) => void
}) {
  const buttons = [
    button(
      'clear',
      'Limpar filtros',
      () => {
        change(clearGallery(filters))
        open()
      },
      false,
    ),
  ]
  for (const group of groups) {
    const { key, title, exclude } = group
    if (filters.grupo && ['ordem', 'ano', 'lista'].includes(key)) continue
    if (key === 'oferta' && !filters.servico && !filters['sem-servico'])
      continue
    if (filters.grupo && key === 'visto') {
      buttons.push(
        button(
          key,
          'Só o que ninguém viu',
          () => change(pick(filters, group, 'todos')),
          filters.visto !== 'todos',
        ),
      )
      continue
    }
    const included = values(
      filters[key] ??
        (key === 'oferta'
          ? 'assinatura,gratis'
          : key === 'ordem'
            ? 'votos'
            : ''),
    )
    const excluded = exclude ? values(filters[exclude]) : []
    const options = new Map(group.options.map((o) => [o.value, o.label]))
    if (active === key) for (const o of found) options.set(o.value, o.label)
    const name = (v: string) => options.get(v) ?? v
    const summary = [
      ...included.map(name),
      ...excluded.map((v) => 'Sem ' + name(v)),
    ].join(', ')
    buttons.push(
      button(
        key,
        title +
          (summary
            ? ' · ' + summary
            : key === 'tipo'
              ? ' · ' + KIND_WORDS.all
              : ''),
        () => open(active === key ? undefined : key),
        !!filters[key] || !!excluded.length,
      ),
    )
    if (active !== key) continue
    if (exclude && setExcluding)
      buttons.push(
        button(
          key + ':exclude',
          'Excluir',
          () => setExcluding(!excluding),
          excluding,
        ),
      )
    for (const v of [...included, ...excluded])
      if (!options.has(v)) options.set(v, v)
    for (const [value, label] of options) {
      if (filters.grupo && key === 'nota' && value === '6') continue
      const on = included.includes(value)
      const off = excluded.includes(value)
      buttons.push(
        button(
          key + ':' + value,
          label,
          () =>
            change(
              key === 'tipo'
                ? switchKind(filters, on ? undefined : value, {
                    memory,
                    left: otherFilters,
                  })
                : pick(filters, group, value, excluding),
            ),
          on || off,
          exclude ? (on ? 'include' : off ? 'exclude' : 'none') : undefined,
        ),
      )
    }
  }
  return buttons
}

/** Ignore a slow answer after moving to another category or starting a new lookup. */
export function useDiscovery(
  applied: Filters,
  page: Discovery | null,
  find: (field: string, query: string) => Promise<Option[]>,
) {
  const [filters, change] = useState(applied)
  const [excluding, setExcluding] = useState(false)
  const [active, setActive] = useState<string>()
  const [term, setTerm] = useState('')
  const [found, setFound] = useState<Option[]>([])
  const [notice, setNotice] = useState('')
  const generation = useRef(0)
  const lookup = page?.groups.find(
    (group) => group.key === active && group.lookup,
  )
  function open(key?: string) {
    generation.current++
    setExcluding(false)
    setActive(key)
    setTerm('')
    setFound([])
    setNotice('')
  }
  function submit(value = term) {
    if (!lookup) return
    const current = ++generation.current
    setNotice('')
    void find(lookup.key, value.trim()).then(
      (options) => {
        if (current !== generation.current) return
        setFound(options)
        if (!options.length) setNotice('Nenhuma opção encontrada.')
      },
      () => {
        if (current === generation.current)
          setNotice('Não foi possível buscar agora.')
      },
    )
  }
  return {
    excluding,
    setExcluding,
    filters,
    change,
    active,
    open,
    lookup,
    found,
    notice,
    term,
    setTerm,
    submit,
  }
}

export type DiscoveryState = ReturnType<typeof useDiscovery>
