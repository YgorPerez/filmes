// Reads the page of a studio, a country or a language in the app (#3818), and the Parecidos of a title with its filters
// (#3841).
import { useCallback } from 'react'
import { request } from './app-device'
import { finderClient } from './client'
import type { Filters } from './discovery'
import type { FacetAnswer, FacetTitles } from './facet-titles'
import { pageKey } from './page-cache'
import type { Within } from './similar-list'
import { live, usePageTitles, type ReadFrom } from './use-page-titles'

type Request = typeof request

/** The page, and everyone watching when she is not alone: the youngest child
 * among them limits the titles (#4519). */
type Asked = { within: Within; attendees?: readonly string[] }

const askedOf = (
  { kind, id }: Within,
  attendees: readonly string[] = [],
): Asked => ({
  within: { kind, id } as Within,
  ...(attendees.length > 1 && { attendees }),
})

/** Explorar's reads, all `within` the page. */
const readsWithin = (asked: Asked, ask: Request) =>
  finderClient((action, body) => ask(action, { ...body, ...asked }))

const made = new Map<
  string,
  Record<'kept' | 'live', ReturnType<typeof readsWithin>>
>()

/** The reads of a page, the same ones at each drawing. */
export function facetReads(page: Within, attendees?: readonly string[]) {
  const asked = askedOf(page, attendees)
  const key = JSON.stringify(asked)
  const reads = made.get(key) ?? {
    kept: readsWithin(asked, request),
    live: readsWithin(asked, live),
  }
  made.set(key, reads)
  return reads
}

/** `asked`, whether to read them yet; `before`, the answer the screen had when
 * she left it for its filters; `held`, the titles she left on the TV. */
export function useFacetTitles(
  page: Within,
  person: string,
  filters: Filters,
  {
    asked = true,
    before,
    held,
    attendees,
  }: {
    asked?: boolean
    before?: FacetAnswer
    held?: FacetTitles
    attendees?: readonly string[]
  } = {},
) {
  // In the order `readsWithin` sends them: the kept page's key is this body.
  const read = JSON.stringify({ person, filters, ...askedOf(page, attendees) })
  const ask = useCallback(
    (from: ReadFrom, cursor?: string) => {
      const { person, filters, within, attendees } = JSON.parse(read) as {
        person: string
        filters: Filters
      } & Asked
      return facetReads(within, attendees)[from].explore(person, {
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
    page: page.kind !== 'similar',
    before,
    held,
  })
}
