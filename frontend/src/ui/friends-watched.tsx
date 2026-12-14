import type {
  FriendsWatched as FriendsWatchedData,
  FriendWatched,
} from '@filmes/engine'
import { watchPagePath } from '#/content/reaction-form'
import { shortDate } from './dates'
import { excerpt } from './excerpt'
import { FEED } from './follow.copy'
import { FRIENDS_WATCHED } from './friends-watched.copy'
import { SpoilerFold } from './kit/spoiler-fold'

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
            <Friend key={friend.entry.id} friend={friend} film={friends.film} />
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

function Friend({ friend, film }: { friend: FriendWatched; film: string }) {
  const { person, entry } = friend
  const who = entry.rewatched
    ? FEED.rewatched(person.name)
    : FEED.watched(person.name)
  return (
    <li className="flex flex-col gap-1 border-t border-line py-3">
      <p className="text-caption text-fg-2">
        <a
          href={watchPagePath(person.handle, { ...entry, film })}
          className="inline-flex min-h-11 items-center text-control-m text-fg underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
        >
          {who}
        </a>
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
