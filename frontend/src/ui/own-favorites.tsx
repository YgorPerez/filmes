import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { PROFILE_WORDS } from '@filmes/finder/profile-words'
import type { ProfileFavorite } from '#/platform/favorites'
import { Sheet } from './ds/sheet'
import { ProfileFavoritesEditor } from './favorites-editor'
import { ProfileFavorites } from './profile-screen'
import { profileQuery } from './social-queries'

/** Her Favoritos on her own Perfil (#2984), with their editor in a sheet: the page stays, and shows each change. */
export function OwnFavorites({
  handle,
  favorites,
}: {
  handle: string
  favorites: readonly ProfileFavorite[]
}) {
  const client = useQueryClient()
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const reread = async () => {
    // Meu gosto shows them too.
    router.clearCache()
    void client.invalidateQueries({ refetchType: 'none' })
    await client.refetchQueries({
      queryKey: profileQuery(handle).queryKey,
      exact: true,
    })
  }
  const words = PROFILE_WORDS.favorites
  return (
    <>
      <ProfileFavorites favorites={favorites} onEdit={() => setOpen(true)} />
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={words.title}
        description={words.lead}
        size="tall"
      >
        <ProfileFavoritesEditor
          slug={handle}
          favorites={favorites}
          reread={reread}
        />
      </Sheet>
    </>
  )
}
