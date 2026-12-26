import type { FavoritesSource } from '@filmes/finder/favorites'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { cursorListQuery, useKeptListPages } from './cursor-list'
import { profileQuery } from './social-queries'

/** The titles offered to `slug` (#3197): what `query` finds, or her Notas. */
export const useFavoriteTitles = (
  slug: string,
  source: FavoritesSource,
  query: string,
) =>
  useKeptListPages(
    cursorListQuery(
      ['favorite-titles', slug, query],
      (after) => source.choices({ ...(query && { query }), after }),
      (page) => page.next,
    ),
  )

/** Reads her own Perfil again after a save, with the page still on. */
export function useRereadProfile(handle: string) {
  const client = useQueryClient()
  const router = useRouter()
  return async () => {
    // Meu gosto shows them too.
    router.clearCache()
    void client.invalidateQueries({ refetchType: 'none' })
    await client.refetchQueries({
      queryKey: profileQuery(handle).queryKey,
      exact: true,
    })
  }
}
