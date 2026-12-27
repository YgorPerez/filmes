// Reads the page of a studio, a country or a language in the app (#3818), and the Parecidos of a title with its filters
// (#3841).
import { useCallback } from 'react'
import { request } from './app-device'
import { finderClient } from './client'
import type { Filters } from './discovery'
import type { FacetAnswer } from './facet-titles'
import { pageKey } from './page-cache'
import type { Within } from './similar-list'
import { live, usePageTitles, type ReadFrom } from './use-page-titles'

type Request = typeof request

/** Explorar's reads, all `within` the page. */
const readsWithin = (facet: Within, ask: Request) =>
  finderClient((action, body) => ask(action, { ...body, within: facet }))

const made = new Map<
  string,
  Record<'kept' | 'live', ReturnType<typeof readsWithin>>
>()

/** The reads of a page, the same ones at each drawing. */
export function facetReads({ kind, id }: Within) {
  const key = `${kind}/${id}`
  const facet = { kind, id } as Within
  const reads = made.get(key) ?? {
    kept: readsWithin(facet, request),
    live: readsWithin(facet, live),
  }
  made.set(key, reads)
  return reads
}

/** `asked`, whether to read them yet; `before`, the answer the screen had when
 * she left it for its filters. */
export function useFacetTitles(
  { kind, id }: Within,
  person: string,
  filters: Filters,
  asked = true,
  before?: FacetAnswer,
) {
  const read = JSON.stringify({ person, filters, within: { kind, id } })
  const ask = useCallback(
    (from: ReadFrom, cursor?: string) => {
      const { person, filters, within } = JSON.parse(read) as {
        person: string
        filters: Filters
        within: Within
      }
      return facetReads(within)[from].explore(person, {
        ...filters,
        ...(cursor && { cursor }),
      }) as Promise<FacetAnswer>
    },
    [read],
  )
  return usePageTitles({
    read,
    key: pageKey('explorar', JSON.parse(read) as Record<string, unknown>),
    ask,
    asked,
    page: kind !== 'similar',
    before,
  })
}
