import { AppLink } from '#/ui/app-link'
import type { ReactNode } from 'react'
import { personColors } from '@filmes/engine/person-colors'
import { InlineIcon as Icon } from './ds/icons'
import { Avatar } from './ds/avatar'
import { AddedNotes, HandNote, ShelfLabel } from './session-marks'
import { buttonVariants } from './session-actions'
import { weekdayDate } from './dates'

/** A Presente by her slug and her name. */
type Named = { readonly slug: string; readonly name: string }

/** A Presente as the avatar takes her: her colour by her slug among the
 * Session's (The One Color Per Person Rule, #1224), her initial. */
const asPerson = (person: Named, colors: ReadonlyMap<string, number>) => ({
  color: colors.get(person.slug) ?? 1,
  initial: person.name.slice(0, 1).toUpperCase(),
  name: person.name,
})

/** The Presentes' avatars side by side, so every initial shows (#272);
 * decoration beside their names, so a screen reader skips them. */
export function Avatars({ people }: { people: readonly Named[] }) {
  const colors = personColors(people.map((p) => p.slug))
  return (
    <span aria-hidden="true" className="inline-flex shrink-0 gap-0.5">
      {people.map((person) => (
        <Avatar key={person.slug} person={asPerson(person, colors)} />
      ))}
    </span>
  )
}

/** One Presente's avatar, in her colour among `people`, the Session's. */
export function PersonAvatar({
  person,
  people,
}: {
  person: Named
  people: readonly string[]
}) {
  return (
    <span aria-hidden="true" className="inline-flex">
      <Avatar person={asPerson(person, personColors(people))} />
    </span>
  )
}

/** A Session's day as every Session screen says it (#272): "sex, 20
 * nov", on one line (#1359): beside the Cartaz's kind it broke as
 * "Qui, 10 / dez". */
export function SessionDate({ date }: { date: string }) {
  return (
    <time dateTime={date} className="whitespace-nowrap">
      {weekdayDate(date)}
    </time>
  )
}

/** "Nova Sessão": the screen's main action, with the drawn +. */
export function NewSessionLink({
  children,
  quiet = false,
}: {
  children: ReactNode
  /** An outline, for a screen that already has its orange button (#272). */
  quiet?: boolean
}) {
  return (
    <AppLink
      href="/sessoes/nova"
      className={buttonVariants({ variant: quiet ? 'option' : 'primary' })}
    >
      <Icon name="plus" className="size-[18px]" />
      {children}
    </AppLink>
  )
}

/** The night's request: its items on the shelf label, with the Dono's
 * words on the yellow paper; with no items, the paper alone, so an empty
 * rail never shows. */
export function NightRequest({
  items,
  note,
  added = [],
}: {
  items: readonly string[]
  note: string | null
  /** What the Dono added from the Cartaz since, in order (#272). */
  added?: readonly string[]
}) {
  if (items.length > 0)
    return <ShelfLabel items={items} note={note} added={added} />
  if (!note && added.length === 0) return null
  return (
    <div className="flex flex-col items-start gap-xs">
      {note && <HandNote>{note}</HandNote>}
      <AddedNotes added={added} />
    </div>
  )
}
