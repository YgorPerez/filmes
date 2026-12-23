import { LAST_SESSION, type HomeAttendee } from '@filmes/finder/home-sessions'
import { cx } from './ds/cx'
import { Stars } from './ds/stars'

/** Who was there and, once told, what she gave: "Você ★ 3". */
function Attendee({ person }: { person: HomeAttendee }) {
  const level = LAST_SESSION.level(person)
  return (
    <li className="flex items-baseline gap-1">
      {person.name}
      {person.rating !== undefined && <Stars rating={person.rating} />}
      {person.rating === undefined && level && (
        <span className="text-fg-2">{level}</span>
      )}
    </li>
  )
}

/** The Presentes of a Sessão, each with her stars: Início's last one and
 * every row of the Sessões list. */
export function Attendees({
  people,
  className,
}: {
  people: readonly HomeAttendee[]
  className?: string
}) {
  return (
    <ul
      aria-label={LAST_SESSION.people}
      className={cx('flex flex-wrap gap-x-4 gap-y-1 text-body-m', className)}
    >
      {people.map((person) => (
        <Attendee key={person.person} person={person} />
      ))}
    </ul>
  )
}
