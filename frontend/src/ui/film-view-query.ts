import type { FilmPage, FriendsWatched, WatchProviders } from '@filmes/engine'
import { queryOptions } from '@tanstack/react-query'
import {
  filmSearch,
  type FilmNotice,
  type FilmRefusal,
} from '#/content/film-action'
import {
  readFilmPage,
  readFilmSocial,
  readFriendsWatched,
  readWatchProviders,
} from '#/content/film-page'
import type { FilmSocial } from '#/platform/film-page'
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
  friends: FriendsWatched | null
  providers: WatchProviders | null
  /** The Listas it is in and whose Favoritos (#1174). */
  social?: FilmSocial | null
}

export const filmViewQuery = (id: string) =>
  queryOptions({
    queryKey: ['filme', id],
    queryFn: async (): Promise<FilmViewData> => {
      const [page, friends, providers, social] = await Promise.all([
        readFilmPage({ data: id }),
        readFriendsWatched({ data: id }),
        readWatchProviders({ data: id }),
        readFilmSocial({ data: id }),
      ])
      return { page, friends, providers, social }
    },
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
