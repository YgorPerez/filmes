import { AppLink } from '#/ui/app-link'
import type { ProfileFavorite } from '#/platform/profile'
import { titlePath } from '#/content/paths'
import { Poster } from './ds/poster'
import { PROFILE } from './profile.copy'

// Her Favoritos on the Perfil (#1174, map #1173): up to 4 posters in her
// order, each a link to the film's page, the title under it. Public with
// the Perfil, as the engine decides; none, the section does not show.

export function ProfileFavorites({
  favorites,
}: {
  favorites: readonly ProfileFavorite[]
}) {
  if (favorites.length === 0) return null
  return (
    <section
      id="favoritos"
      aria-labelledby="favoritos-titulo"
      className="scroll-mt-4 font-ui text-fg"
    >
      <h2
        id="favoritos-titulo"
        className="mb-2 px-1 text-overline text-fg-2 uppercase"
      >
        {PROFILE.favorites.title}
      </h2>
      <ul className="grid grid-cols-4 gap-2 min-[560px]:gap-3">
        {favorites.map((favorite) => (
          <li key={favorite.film}>
            <AppLink
              href={titlePath(favorite.film, 'film')}
              className="flex flex-col gap-1.5 rounded-md text-fg no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
            >
              <Poster
                src={favorite.poster}
                title={favorite.title}
                sizes="(min-width: 720px) 166px, 25vw"
              />
              <span className="line-clamp-2 text-caption text-pretty">
                {PROFILE.favorites.titled(favorite.title, favorite.year)}
              </span>
            </AppLink>
          </li>
        ))}
      </ul>
    </section>
  )
}
