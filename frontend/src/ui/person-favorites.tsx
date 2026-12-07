import type { ReactNode } from 'react'
import { FAVORITES_MAX } from '#/content/person-action'
import type { FavoriteJson } from '@filmes/engine'
import { FoldRow } from './kit/fold-row'
import { Panel } from './ds/panel'
import { ActionForm, Submit } from './person-parts'
import { TargetField } from './film-lookup'
import { FAVORITES } from './person-favorites.copy'

// Favoritos on the Pessoa page (#660): up to 4 films she picked, in her
// order, numbered. "Editar Favoritos" folds the editor: each film moves up
// or down or leaves, and the Catálogo search adds one at the end while
// there is room. Each change is a plain post of the whole new list
// (`acao=favoritos`, `filmes`), so it works before the JavaScript.

type Favorite = Pick<FavoriteJson, 'film' | 'title' | 'year'>

/** The list with the film at `from` moved to `to`. */
const moved = (films: readonly string[], from: number, to: number) => {
  const list = [...films]
  const [film] = list.splice(from, 1)
  if (film !== undefined) list.splice(to, 0, film)
  return list
}

export function FavoritesSlip({
  slug,
  favorites,
  own,
  open,
  status,
}: {
  slug: string
  favorites: readonly Favorite[]
  /** On her own page (Meu gosto), the lead speaks to her. */
  own: boolean
  /** The editor open from the start: a post of it came back here. */
  open?: boolean
  /** What the last post of this slip did. */
  status?: ReactNode
}) {
  return (
    <Panel
      id="favoritos"
      title={FAVORITES.title}
      aside={`${favorites.length}/${FAVORITES_MAX}`}
      lead={own ? FAVORITES.ownLead : FAVORITES.lead}
    >
      {status}
      {favorites.length === 0 ? (
        <p className="text-ink-2">{FAVORITES.empty}</p>
      ) : (
        <ol className="flex list-decimal flex-col gap-xs pl-xl">
          {favorites.map((f) => (
            <li key={f.film}>{FAVORITES.titled(f.title, f.year)}</li>
          ))}
        </ol>
      )}
      <FoldRow summary={FAVORITES.edit} open={open}>
        <FavoritesEditor slug={slug} favorites={favorites} />
      </FoldRow>
    </Panel>
  )
}

type FavoritesEditorProps = {
  slug: string
  favorites: readonly Favorite[]
}

/** Up, down and out for each film, then the add form or why there is none. */
function FavoritesEditor({ slug, favorites }: FavoritesEditorProps) {
  const films = favorites.map((f) => f.film)
  return (
    <>
      {favorites.length > 0 && (
        <ul className="flex flex-col">
          {favorites.map((f, i) => (
            <FavoriteRow
              key={f.film}
              slug={slug}
              favorite={f}
              index={i}
              films={films}
            />
          ))}
        </ul>
      )}
      {favorites.length < FAVORITES_MAX ? (
        // A new list draws a new form: the film just saved leaves the
        // search, so it is not added twice (#1041).
        <ActionForm
          key={films.join(',')}
          slug={slug}
          action="favoritos"
          label={FAVORITES.add}
        >
          <input type="hidden" name="filmes" value={films.join(',')} />
          <input type="hidden" name="adicionar" value="sim" />
          <TargetField name="filme" label={FAVORITES.film} scope="films" />
          <Submit variant="commit">{FAVORITES.save}</Submit>
        </ActionForm>
      ) : (
        <p className="text-meta text-ink-2">{FAVORITES.full}</p>
      )}
    </>
  )
}

/** One Favorito: its title, then up, down and out. */
function FavoriteRow({
  slug,
  favorite: f,
  index: i,
  films,
}: {
  slug: string
  favorite: Favorite
  index: number
  films: readonly string[]
}) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-sm border-rule py-sm not-first:border-t">
      <span className="min-w-0 flex-1 basis-[200px]">
        {FAVORITES.titled(f.title, f.year)}
      </span>
      <span className="flex flex-wrap gap-xs">
        {i > 0 && (
          <Change
            slug={slug}
            films={moved(films, i, i - 1)}
            label={FAVORITES.up(f.title)}
          >
            ↑
          </Change>
        )}
        {i < films.length - 1 && (
          <Change
            slug={slug}
            films={moved(films, i, i + 1)}
            label={FAVORITES.down(f.title)}
          >
            ↓
          </Change>
        )}
        <Change
          slug={slug}
          films={films.filter((film) => film !== f.film)}
          label={FAVORITES.remove(f.title)}
        >
          {FAVORITES.removeShort}
        </Change>
      </span>
    </li>
  )
}

/** One button that posts the list as it would be after it. */
function Change({
  slug,
  films,
  label,
  children,
}: {
  slug: string
  films: readonly string[]
  label: string
  children: ReactNode
}) {
  return (
    <ActionForm slug={slug} action="favoritos" label={label} className="">
      <input type="hidden" name="filmes" value={films.join(',')} />
      <Submit aria-label={label}>{children}</Submit>
    </ActionForm>
  )
}
