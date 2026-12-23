import type { FavoritesSource } from '@filmes/finder/favorites'
import { readFavoriteTitles } from '#/content/favorites'
import { personActionSubmit } from '#/content/people-mutations'

/** Where the site reads the titles a Pessoa may pick as Favoritos and saves
 * hers (#3197); `saved` runs after each save, for the page around to show it. */
export const siteFavorites = (
  slug: string,
  saved: () => void,
): FavoritesSource => ({
  choices: (ask) => readFavoriteTitles({ data: { person: slug, ...ask } }),
  save: async (films) => {
    const form = new FormData()
    form.set('acao', 'favoritos')
    form.set('filmes', films.join(','))
    const done = await personActionSubmit(
      `/pessoas/${encodeURIComponent(slug)}/acao`,
      form,
    )
    const to = 'to' in done && typeof done.to === 'string' ? done.to : null
    if (to === null || new URL(to, location.origin).searchParams.has('erro'))
      throw new Error('favoritos not saved')
    saved()
  },
})
