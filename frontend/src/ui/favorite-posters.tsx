import type { ProfileFavorite } from '#/platform/favorites'
import { titled } from '@filmes/finder/profile-words'
import { titlePath } from '#/content/paths'
import { AppLink } from './ds/button'
import { Poster } from './ds/poster'

// Her Favoritos as she sees them on Meu gosto (#2834) and everyone on her Perfil (#1174): up to 4 posters in her
// order, each a link to the title's page, the title under it. The séries she put aside (#4190) are drawn so too.

export function FavoritePosters({
  favorites,
}: {
  favorites: readonly ProfileFavorite[]
}) {
  return (
    <ul className="grid grid-cols-4 gap-2 min-[560px]:gap-3">
      {favorites.map((favorite) => (
        <li key={favorite.film}>
          <AppLink
            href={titlePath(favorite.film, favorite.kind)}
            className="flex flex-col gap-1.5 rounded-md text-fg no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
          >
            <Poster
              src={favorite.poster}
              title={favorite.title}
              sizes="(min-width: 900px) 104px, (min-width: 720px) 166px, 25vw"
            />
            <span className="line-clamp-3 text-caption text-pretty">
              {titled(favorite.title, favorite.year)}
            </span>
          </AppLink>
        </li>
      ))}
    </ul>
  )
}
