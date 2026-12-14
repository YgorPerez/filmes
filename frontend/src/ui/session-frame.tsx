import { AppLink } from './ds/button'
import type { ReactNode } from 'react'
import { Icon, InlineIcon } from './ds/icons'
import { personColors } from '@filmes/engine/person-colors'
import { Avatar } from './ds/avatar'
import { AddedNotes, HandNote, ShelfLabel } from './session-marks'
import { buttonVariants } from './session-actions'
import { weekdayDate } from './dates'

// The page of a Hoje screen in the Sala de cinema (#991): the room's tone
// edge to edge, the page's column with a 16px gutter on the phone, and the
// way back first, a link with the back arrow, 44px tall. Nova Sessão,
// Contar como foi, Editar o pedido and Editar Presentes have it; a screen
// with its own action bar keeps this way back on the phone, and ends on
// that bar: no room of the page's under it, which read as an empty band
// between the bar and the footer (#1427). The frame and its column take
// the window's height left (`data-fill`), so a form that fills the column
// (`STEP_FORM`) keeps its bar at the window's foot on a short step of
// Pedir filme too, where `sticky` alone left it mid-screen (#1532).

export function SessionFrame({
  back,
  backTo,
  wide = false,
  backAction,
  children,
}: {
  /** In place of the link: the way back of a step of Pedir filme
   * (#1480), which goes back one step. */
  backAction?: ReactNode
  /** From 900px the wide column: the Cartaz, so a card's Evidência reads
   * beside the poster in long lines (#1093), and the Sessões list, in two
   * columns of cards (#1427). */
  wide?: boolean
  /** Where the way back leads, in words ("Sessões"). */
  back: string
  backTo: string
  children: ReactNode
}) {
  return (
    <div
      data-fill=""
      className="flex flex-1 flex-col bg-canvas font-ui text-fg"
    >
      <main
        className={`mx-auto flex w-full max-w-page flex-1 flex-col gap-6 px-4 pt-2 pb-10 has-[[data-action-bar]]:pb-0 min-[900px]:pt-6 ${wide ? 'min-[900px]:max-w-wide' : ''}`}
      >
        {backAction ?? (
          <AppLink
            href={backTo}
            className="-ml-2 inline-flex min-h-11 items-center gap-1 self-start rounded-sm px-2 text-control-m text-brand-ink no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
          >
            <Icon name="back" size={20} />
            {back}
          </AppLink>
        )}
        {children}
      </main>
    </div>
  )
}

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
      <InlineIcon name="plus" className="size-[18px]" />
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
