import { AppLink } from '#/ui/app-link'
import { Fragment } from 'react'
import { personPath } from '#/content/paths'
import { Avatars } from './session-parts'
import { SESSIONS } from './sessions.copy'

// Who is in the Session, on a line of its own under the Cartaz's date
// (#1090): every name whole at 390px, wrapping instead of cut, the Dono
// who looks as "Você", and each name a link to her page (Meu gosto for
// the Dono herself). A Presente whose page the Conta cannot open (another
// Conta's Pessoa, #516) is her name alone: a link there would be the 404.

/** One Presente: her slug and name, her label on the Cartaz ("Você" for
 * the Dono who looks) and whether she is that Dono. */
export type HeadPerson = {
  readonly slug: string
  readonly name: string
  readonly label: string
  readonly self: boolean
}

const LINK =
  'font-semibold text-fg underline decoration-line underline-offset-2 hover:decoration-fg'

export function SessionPeople({
  people,
  pages,
}: {
  people: readonly HeadPerson[]
  /** The slugs whose page the Conta opens; absent, every one. */
  pages?: readonly string[]
}) {
  const opens = (person: HeadPerson) =>
    person.self || pages === undefined || pages.includes(person.slug)
  return (
    <p className="flex items-start gap-sm text-caption text-fg-2">
      <Avatars people={people} />
      <span className="min-w-0">
        <span className="sr-only">{SESSIONS.session.attendeesLabel} </span>
        {people.map((person, index) => (
          <Fragment key={person.slug}>
            {separator(index, people.length)}
            {opens(person) ? (
              <AppLink
                href={personPath(person.slug, person.self)}
                className={LINK}
              >
                {spokenLabel(person, index)}
              </AppLink>
            ) : (
              <span className="text-fg">{spokenLabel(person, index)}</span>
            )}
          </Fragment>
        ))}
      </span>
    </p>
  )
}

/** "Você, Iara e Teo": a comma between, "e" before the last. */
const separator = (index: number, count: number) =>
  index === 0 ? '' : index === count - 1 ? ' e ' : ', '

/** "Iara e você", as the Cartaz says it (#277). */
const spokenLabel = (person: HeadPerson, index: number) =>
  person.self && index > 0 ? person.label.toLowerCase() : person.label
