import { queryOptions } from '@tanstack/react-query'
import type { FilmPage } from '@filmes/engine'
import type { TitlePage } from '@filmes/finder/title-page'
import type { ShowDone } from '#/content/person-action'
import { readShowDone } from '#/content/show-done'
import {
  type FilmNotice,
  type FilmRefusal,
  filmSearch,
} from '#/content/film-search'
import { showSearch } from '#/content/show-search'
import { readTitleBundle } from '#/content/film-page'

// What the Galeria's film sheet reads (#990): the same reads as the film's page, in one query per film, so a poster
// opened twice opens at once. Client-safe.

export type FilmViewData = {
  /** `unknown`: the Catálogo has no such film; null: the engine failed. */
  page: FilmPage | 'unknown' | null
  /** The title page's view model (#2153): Onde assistir, Amigos que
   * viram, the Listas; null when the page is not there. */
  view: TitlePage | null
}

export const filmViewQuery = (id: string) =>
  queryOptions({
    queryKey: ['filme', id],
    queryFn: (): Promise<FilmViewData> =>
      readTitleBundle({ data: { id, includeFriends: true } }),
    // The film's sheet is a screen: one slow to open is a Falha (#3167).
    meta: { screen: true },
  })

/** What an action's answer says (a film action's notice or refusal, a
 * show marking's `done`), when it comes back to the title's own page
 * (`/filme/<id>` or `/serie/<id>`); null when it goes elsewhere. */
export function answerOf(
  to: string,
  id: string,
): { notice?: FilmNotice; refusal?: FilmRefusal; done?: ShowDone } | null {
  const url = new URL(to, 'https://filmes.invalid')
  const own = [`/filme/${id}`, `/serie/${id}`].map((path) => encodeURI(path))
  if (!own.includes(url.pathname)) return null
  const query = Object.fromEntries(url.searchParams)
  const { feito, erro } = filmSearch(query)
  return { notice: feito, refusal: erro, done: readShowDone(showSearch(query)) }
}
