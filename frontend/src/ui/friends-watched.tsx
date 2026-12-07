import type {
  FriendsWatched as FriendsWatchedData,
  FriendWatched,
} from '@filmes/engine'
import { shortDate } from './dates'
import { excerpt } from './excerpt'
import { FEED } from './follow.copy'
import { FRIENDS_WATCHED } from './friends-watched.copy'

// "Amigos que viram" (#600, map #459), on the film page: the latest public
// Diário entry about the film of each Pessoa she follows (`friendsWatched`),
// newest first, with her Nota, the day, the start of the Resenha (folded
// when it has a Spoiler) and a link to the entry on her Perfil; then the
// average of their Notas, which the engine gives with 2 or more.

export function FriendsWatched({ friends }: { friends: FriendsWatchedData }) {
  return (
    <section
      aria-label={FRIENDS_WATCHED.title}
      className="flex flex-col gap-sm"
    >
      <h2 className="font-display text-label text-ink-2 uppercase">
        {FRIENDS_WATCHED.title}
      </h2>
      {friends.friends.length === 0 ? (
        <p className="text-meta text-ink-2">{FRIENDS_WATCHED.empty}</p>
      ) : (
        <ul className="flex flex-col">
          {friends.friends.map((friend) => (
            <Friend key={friend.entry.id} friend={friend} />
          ))}
        </ul>
      )}
      {friends.average !== null && (
        <p className="text-meta text-ink-2 tabular-nums">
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
    <li className="flex flex-col gap-2xs border-t border-rule py-sm">
      <p className="text-meta text-ink-2">
        <a
          href={`/u/${person.handle}#diario-${entry.id}`}
          className="tap-target font-semibold text-ink underline-offset-3 hover:underline"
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
          className="text-meta text-ink-2 tabular-nums"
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
    <p className="text-evidence text-pretty break-words whitespace-pre-line">
      {excerpt(text)}
    </p>
  )
  if (!spoiler) return body
  return (
    <details className="text-evidence">
      <summary className="min-h-touch cursor-pointer content-center text-ink-2 underline underline-offset-3">
        {FEED.spoiler}
      </summary>
      {body}
    </details>
  )
}
