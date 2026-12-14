import type {
  FilmPage,
  WatchProviders,
  FriendsWatched as FriendsWatchedData,
} from '@filmes/engine'
import {
  type FilmNotice,
  type FilmRefusal,
  filmSearch,
} from '#/content/film-action'
import { queryOptions } from '@tanstack/react-query'
import { readTitleBundle } from '#/content/film-page'
import type { FilmSocial as FilmSocialData } from '#/platform/film-page'
import {
  readShowDone,
  showSearch,
  type ShowDone,
} from '#/content/show-progress'

// What the Galeria's film sheet reads (#990): the same reads as the
// film's page, in one query per film, so a poster opened twice opens at
// once. Client-safe.

export type FilmViewData = {
  /** `unknown`: the Catálogo has no such film; null: the engine failed. */
  page: FilmPage | 'unknown' | null
  friends: FriendsWatchedData | null
  providers: WatchProviders | null
  /** The Listas it is in and whose Favoritos (#1174). */
  social?: FilmSocialData | null
}

export const filmViewQuery = (id: string) =>
  queryOptions({
    queryKey: ['filme', id],
    queryFn: (): Promise<FilmViewData> =>
      readTitleBundle({ data: { id, includeFriends: true } }),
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
