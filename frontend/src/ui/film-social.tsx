import { AppLink } from '#/ui/app-link'
import type { FavoritedBy, ListWithFilm } from '@filmes/engine'
import { useId } from 'react'
import { publicListPath } from '#/content/list-form'
import { titleListsPath } from '#/content/paths'
import type { FilmSocial as FilmSocialData } from '#/platform/film-page'
import { LinkList } from './ds/link-list'
import { FILM_LIST } from './film-list.copy'
import { FILM_SOCIAL } from './film-social.copy'

// "Em N Listas" and "Nos Favoritos de" (#1174, map #1173), on the film
// page: the public Listas that hold the film, the ones of whom she follows
// first, each a row to the Lista's page, with the way to all of them when
// there are more; and the Pessoas who have the film among their Favoritos,
// under the tabs Amigos (whom she follows) and Todos, each a link to her
// Perfil. The engine already left out what she may not see. A part with
// nothing does not show. The tabs are two radios and CSS, so they work
// before the JavaScript, like the rest of the film page.

type Kind = 'film' | 'show'

export function FilmSocial({
  social,
  kind = 'film',
}: {
  social: FilmSocialData
  kind?: Kind
}) {
  const { lists, favorites } = social
  return (
    <>
      {lists.total > 0 && (
        <section className="flex flex-col gap-2">
          <FilmListRows
            title={FILM_SOCIAL.lists.title(lists.total)}
            lists={lists.lists}
          />
          {lists.more && (
            <AppLink
              href={titleListsPath(lists.film, kind)}
              className="inline-flex min-h-11 items-center self-start text-control-s text-brand-ink underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
            >
              {FILM_SOCIAL.lists.all(lists.total)}
            </AppLink>
          )}
        </section>
      )}
      {favorites.total > 0 && (
        <FavoritedPeople favorites={favorites} kind={kind} />
      )}
    </>
  )
}

/** The Listas as rows: the title, whose it is and how many films. */
export function FilmListRows({
  title,
  lists,
}: {
  title?: string
  lists: readonly ListWithFilm[]
}) {
  return (
    <LinkList
      title={title}
      items={lists.map((list) => ({
        href: publicListPath(list.owner.handle, list.id),
        label: list.title,
        hint: [
          FILM_SOCIAL.lists.by(list.owner.name),
          FILM_LIST.films(list.films),
          list.ranked && FILM_LIST.ranked,
        ]
          .filter(Boolean)
          .join(' · '),
      }))}
    />
  )
}

const TAB =
  'flex min-h-10 flex-1 cursor-pointer items-center justify-center rounded-sm px-3 text-control-s text-fg-2 transition-colors duration-(--duration-state) hover:text-fg has-checked:bg-lifted has-checked:font-bold has-checked:text-fg has-focus-visible:outline-2 has-focus-visible:outline-brand-ink'

/** Who has the film among the Favoritos, under Amigos and Todos; Amigos
 * opens first when she follows one of them. */
function FavoritedPeople({
  favorites,
  kind,
}: {
  favorites: FavoritedBy
  kind: Kind
}) {
  const name = useId()
  const { title, tabs, noFriends, more } = FILM_SOCIAL.favorites
  const friendsFirst = favorites.friends.length > 0
  const rest = favorites.total - favorites.everyone.length
  return (
    <section aria-label={title} className="group flex flex-col gap-3">
      <h2 className="text-title-m">{title}</h2>
      <div
        role="radiogroup"
        aria-label={title}
        className="inline-flex w-full rounded-md bg-sunken p-1 font-ui"
      >
        <label className={TAB}>
          <input
            type="radio"
            name={name}
            data-tab="friends"
            defaultChecked={friendsFirst}
            className="sr-only"
          />
          {tabs.friends}
        </label>
        <label className={TAB}>
          <input
            type="radio"
            name={name}
            data-tab="everyone"
            defaultChecked={!friendsFirst}
            className="sr-only"
          />
          {tabs.everyone}
        </label>
      </div>
      <div className="hidden flex-col gap-2 group-has-[[data-tab=friends]:checked]:flex">
        {favorites.friends.length === 0 ? (
          <p className="text-body-m text-fg-2">{noFriends(kind)}</p>
        ) : (
          <People label={tabs.friends} people={favorites.friends} />
        )}
      </div>
      <div className="hidden flex-col gap-2 group-has-[[data-tab=everyone]:checked]:flex">
        <People label={tabs.everyone} people={favorites.everyone} />
        {rest > 0 && <p className="text-caption text-fg-2">{more(rest)}</p>}
      </div>
    </section>
  )
}

function People({
  label,
  people,
}: {
  label: string
  people: FavoritedBy['everyone']
}) {
  return (
    <ul aria-label={label} className="flex flex-wrap gap-2">
      {people.map((person) => (
        <li key={person.handle}>
          <AppLink
            href={`/u/${person.handle}`}
            className="inline-flex min-h-11 items-center rounded-full border border-line bg-raised px-4 text-control-s text-fg no-underline transition-[background-color] duration-(--duration-state) hover:bg-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
          >
            {person.name}
          </AppLink>
        </li>
      ))}
    </ul>
  )
}
