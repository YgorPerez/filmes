import { useState } from 'react'
import { PROFILE_WORDS, titled } from '@filmes/finder/profile-words'
import { FAVORITES_MAX } from '#/content/person-action'
import type { ProfileFavorite } from '#/platform/favorites'
import type { IconName } from './ds/icons'
import { Poster } from './ds/poster'
import { TargetField } from './film-lookup'
import { ActionForm, ActionForms, IconSubmit, Submit } from './person-parts'

// Where the Favoritos change (#660, #2984): each film moves up or down or leaves, and the Catálogo search adds one at
// the end while there is room. Each change posts the whole new list (`acao=favoritos`, `filmes`). Her Perfil opens it in
// a sheet; a Pessoa's page folds it under the posters.

const words = PROFILE_WORDS.favorites

/** The list with the film at `from` moved to `to`. */
const moved = (films: readonly string[], from: number, to: number) => {
  const list = [...films]
  const [film] = list.splice(from, 1)
  if (film !== undefined) list.splice(to, 0, film)
  return list
}

type EditorProps = {
  slug: string
  favorites: readonly ProfileFavorite[]
}

/** Up, down and out for each film, then the add form or why there is none. */
export function FavoritesEditor({ slug, favorites }: EditorProps) {
  const films = favorites.map((f) => f.film)
  return (
    <div className="flex flex-col gap-5 font-ui text-fg">
      {favorites.length > 0 && (
        <ol className="flex flex-col">
          {favorites.map((favorite, index) => (
            <FavoriteRow
              key={favorite.film}
              slug={slug}
              favorite={favorite}
              index={index}
              films={films}
            />
          ))}
        </ol>
      )}
      {favorites.length < FAVORITES_MAX ? (
        // A new list draws a new form: the film just saved leaves the
        // search, so it is not added twice (#1041).
        <ActionForm
          values={{ filmes: films.join(','), adicionar: 'sim' }}
          key={films.join(',')}
          slug={slug}
          action="favoritos"
          label="Acrescentar Favorito"
          className="flex flex-col gap-group"
        >
          <TargetField name="filme" label="Filme" scope="films" />
          <Submit variant="commit">Pôr nos Favoritos</Submit>
        </ActionForm>
      ) : (
        <p className="text-body-m text-fg-2">{words.full}</p>
      )}
    </div>
  )
}

/** One Favorito: its poster and title, then up, down and out. */
function FavoriteRow({
  slug,
  favorite,
  index,
  films,
}: {
  slug: string
  favorite: ProfileFavorite
  index: number
  films: readonly string[]
}) {
  const { film, title, year, poster } = favorite
  return (
    <li className="flex items-center gap-3 border-line py-2 not-first:border-t">
      <span className="w-11 shrink-0">
        <Poster src={poster} title={title} sizes="44px" />
      </span>
      <span className="line-clamp-3 min-w-0 flex-1 text-title-s">
        {titled(title, year)}
      </span>
      <span className="flex shrink-0">
        {index > 0 && (
          <Change
            slug={slug}
            films={moved(films, index, index - 1)}
            label={words.up(title)}
            icon="chevronDown"
            turned
          />
        )}
        {index < films.length - 1 && (
          <Change
            slug={slug}
            films={moved(films, index, index + 1)}
            label={words.down(title)}
            icon="chevronDown"
          />
        )}
        <Change
          slug={slug}
          films={films.filter((other) => other !== film)}
          label={words.remove(title)}
          icon="close"
        />
      </span>
    </li>
  )
}

/** One button that posts the list as it would be after it. */
function Change({
  slug,
  films,
  label,
  icon,
  turned = false,
}: {
  slug: string
  films: readonly string[]
  label: string
  icon: IconName
  /** Upside down: up is the down chevron. */
  turned?: boolean
}) {
  return (
    <ActionForm
      values={{ filmes: films.join(',') }}
      slug={slug}
      action="favoritos"
      label={label}
      className=""
    >
      <IconSubmit
        icon={icon}
        label={label}
        className={turned ? 'rotate-180' : undefined}
      />
    </ActionForm>
  )
}

/** What her Perfil's sheet holds: the page stays, and `reread` brings the list as it is after each change. */
export function ProfileFavoritesEditor({
  reread,
  ...editor
}: EditorProps & { reread: () => Promise<unknown> }) {
  // Until the new list is in, no other change goes out over the old one.
  const [reading, setReading] = useState(false)
  const stay = () => {
    setReading(true)
    void reread().finally(() => setReading(false))
  }
  return (
    <ActionForms stay={stay}>
      <fieldset disabled={reading} className="contents">
        <FavoritesEditor {...editor} />
      </fieldset>
    </ActionForms>
  )
}
