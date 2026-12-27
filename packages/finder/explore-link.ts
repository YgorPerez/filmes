import { nameGridSearch, type NameSearch } from './name-search.ts'
import type { Filters } from './discovery'
import { EXPLORE_HIGHLIGHTS } from './explore-chrome.ts'
import { facetGallery } from './facet-page.ts'
import { facetSearch } from './facet-search.ts'
import { discoverySearch } from './filter-query.ts'
import { kindFields } from './kind-choices.ts'

// The query of a link to Explorar (#2868), read by the site's own rules
// (`discoverySearch` is `gallerySearch` without the personal lists), so the
// app opens what the site would. A query the app cannot show whole is null,
// and the browser opens it: no filter goes missing unsaid.

/** A value as the site's router writes it: JSON, so the text "2001" comes
 * in quotes, or the text itself. */
function valueOf(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

const decoded = (text: string) => decodeURIComponent(text.replaceAll('+', ' '))

/** The query's fields, a repeated one as a list; it throws on a malformed
 * escape. By hand: React Native has no full URLSearchParams. */
function fieldsOf(
  query: string,
  order: 'votos' | 'ano' = 'votos',
): Record<string, unknown> {
  const read = new Map<string, string[]>()
  for (const part of query.split('&')) {
    if (!part) continue
    const at = part.includes('=') ? part.indexOf('=') : part.length
    const key = decoded(part.slice(0, at))
    const value = decoded(part.slice(at + 1))
    // An empty field asks for nothing, and the default order says nothing.
    if (value === '' || (key === 'ordem' && value === order)) continue
    read.set(key, [...(read.get(key) ?? []), value])
  }
  return Object.fromEntries(
    [...read].map(([key, values]) => [
      key,
      values.length === 1 ? valueOf(values[0]!) : values,
    ]),
  )
}

const texts = (search: object): Filters =>
  Object.fromEntries(
    Object.entries(search).map(([key, value]) => [key, String(value)]),
  )

/** What a link to the page of a studio, a country or a language asks for
 * (#3818), in Explorar's query, where its own order is written; null as
 * below. */
export function facetLinkFilters(query: string): Filters | null {
  try {
    const fields = fieldsOf(query, 'ano')
    const search = facetSearch(fields)
    return Object.keys(fields).every((key) => Object.hasOwn(search, key))
      ? texts(facetGallery(search))
      : null
  } catch {
    // A malformed escape: the browser says what it makes of it.
    return null
  }
}

/** The filters of a link to a person's page (#4518). As on the site, what the
 * page does not know, or cannot read, is left out. */
export function nameLinkFilters(query: string): NameSearch {
  try {
    return nameGridSearch(fieldsOf(query, 'ano'))
  } catch {
    // A malformed escape: the page opens whole.
    return {}
  }
}

/** The filters a link's query asks for: empty for none, null when the app
 * has no place for one of them (Dar notas, a Lista, the Lançamentos'
 * filters, one a newer site has) or the query is malformed. `/buscar`
 * (`only`) takes the text alone, as on the site. */
export function linkFilters(query: string, only?: 'q'): Filters | null {
  let fields: Record<string, unknown>
  try {
    fields = fieldsOf(query)
  } catch {
    return null
  }
  const keys = Object.keys(fields)
  if (only && keys.some((key) => key !== only)) return null
  const highlight = EXPLORE_HIGHLIGHTS.find((key) => key === fields.destaque)
  if (highlight) {
    // The Lançamentos keep the kinds (#4086), and none of their filters here.
    const asked: Filters = {
      destaque: highlight,
      ...(highlight === 'lancamentos' && kindFields(fields)),
    }
    return keys.every((key) => Object.hasOwn(asked, key)) ? asked : null
  }
  const search: Record<string, unknown> = discoverySearch(fields)
  if (!keys.every((key) => Object.hasOwn(search, key))) return null
  return texts(search)
}
