import { ratingText } from './ds/nota'
import { AppLink } from './ds/button'
import type {
  FavoritedBy,
  ListWithFilm,
  FriendsWatched as FriendsWatchedData,
  FriendWatched,
} from '@filmes/engine'
import { useId } from 'react'
import { publicListPath } from '#/content/list-form'
import { watchPagePath } from '#/content/reaction-form'
import { titleListsPath } from '#/content/paths'
import type { FilmSocial as FilmSocialData } from '#/platform/film-page'
import { LinkList } from './ds/link-list'
import { FILM_LIST, FILM_SOCIAL } from './film-declared'
import { shortDate } from './dates'
import { excerpt } from './excerpt'
import { FEED } from './social-labels'
import { SpoilerFold } from './spoiler-fold'

const FRIENDS_WATCHED = {
  title: 'Amigos que viram',
  /** "esta série" on a Série de TV's page (#1043). */
  empty: (kind: 'film' | 'show' = 'film') =>
    `Ninguém que você segue registrou ${kind === 'show' ? 'esta série' : 'este filme'}.`,
  average: (n: number) => `Média dos amigos: ${ratingText(n)}`,
} as const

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

// "Amigos que viram" (#600, map #459), on the film page: the latest watch
// of the film the viewer sees in the Histórico of each Pessoa she follows
// (`friendsWatched`, #1744), newest first, with her Nota, the day, the start
// of what she thought (folded when it has a Spoiler) and a link to the
// watch's page (#1743: its own, the Perfil's Histórico has no anchor per
// watch); then the
// average of their Notas, which the engine gives with 2 or more.
//
// The redesign (#990): the design system's tones; each friend's Nota as a
// number, the one she chose, so plain text, not the app's amber.

export function FriendsWatched({
  friends,
  kind = 'film',
}: {
  friends: FriendsWatchedData
  kind?: 'film' | 'show'
}) {
  return (
    <section aria-label={FRIENDS_WATCHED.title} className="flex flex-col gap-2">
      <h2 className="text-title-m">{FRIENDS_WATCHED.title}</h2>
      {friends.friends.length === 0 ? (
        <p className="text-body-m text-fg-2">{FRIENDS_WATCHED.empty(kind)}</p>
      ) : (
        <ul className="flex flex-col">
          {friends.friends.map((friend) => (
            <Friend key={friend.entry.id} friend={friend} />
          ))}
        </ul>
      )}
      {friends.average !== null && (
        <p className="text-caption text-fg-2 tabular-nums">
          {FRIENDS_WATCHED.average(friends.average)}
        </p>
      )}
    </section>
  )
}

function Friend({ friend }: { friend: FriendWatched }) {
  const { person, entry } = friend
  const who = entry.rewatched
    ? FEED.rewatched(person.name)
    : FEED.watched(person.name)
  return (
    <li className="flex flex-col gap-1 border-t border-line py-3">
      <p className="text-caption text-fg-2">
        <AppLink
          href={watchPagePath(person.handle, entry)}
          className="inline-flex min-h-11 items-center text-control-m text-fg underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
        >
          {who}
        </AppLink>
        {entry.watched !== null && (
          <span className="tabular-nums"> · {shortDate(entry.watched)}</span>
        )}
      </p>
      {entry.rating !== null && (
        <p
          aria-label={FEED.ratingLabel(entry.rating)}
          className="text-control-s text-fg tabular-nums"
        >
          {FEED.rating(entry.rating)}
        </p>
      )}
      {entry.writeup !== null && (
        <Writeup text={entry.writeup} spoiler={entry.spoiler} />
      )}
    </li>
  )
}

/** The start of the Resenha; folded when it has a Spoiler. */
function Writeup({ text, spoiler }: { text: string; spoiler: boolean }) {
  const body = (
    <p className="text-body-m text-pretty break-words whitespace-pre-line">
      {excerpt(text)}
    </p>
  )
  if (!spoiler) return body
  return (
    <SpoilerFold
      className="text-body-m"
      summaryClassName="min-h-11 content-center text-brand-ink underline underline-offset-4"
    >
      {body}
    </SpoilerFold>
  )
}
