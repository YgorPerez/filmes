import { RATING_MODE_PATH, ratingModeHref } from '#/content/gallery-rating'
import { sessionPath } from '#/content/session-paths'
import type { SessionItem, SessionPerson } from '#/platform/sessions'
import { ImportsFrame } from './imports'
import { buttonVariants } from './kit/button-variants'
import { Option } from './kit/option'
import { OwnerTag } from './kit/owner-tag'
import { Alert } from './kit/status'
import { Section, Submit } from './person-parts'
import { SESSIONS } from './sessions.copy'

export function AttendeeOptions({
  people,
  selected,
}: {
  people: readonly SessionPerson[]
  selected?: readonly string[]
}) {
  const attending = selected && new Set(selected)
  return (
    <Section id="presentes" title={SESSIONS.form.attendees}>
      <div className="flex flex-wrap gap-sm">
        {people.map((person) => (
          <Option
            key={person.person}
            name="presentes"
            value={person.person}
            defaultChecked={
              attending ? attending.has(person.person) : person.owner
            }
          >
            <span className="flex items-center gap-sm">
              {person.name}
              {person.owner && <OwnerTag />}
            </span>
          </Option>
        ))}
      </div>
      <FewRatings people={people.filter((p) => p.ratingMode)} />
    </Section>
  )
}

/** Under the chips, apart from them (#933): the Presentes below the
 * ruler's minimum, each with the rating mode for her, or for the Dono
 * herself (#571). */
function FewRatings({ people }: { people: readonly SessionPerson[] }) {
  if (people.length === 0) return null
  return (
    <p className="flex flex-wrap items-center gap-x-md text-meta text-ink-2">
      {SESSIONS.form.fewRatings}
      {people.map((person) => (
        <a
          key={person.person}
          href={
            person.owner
              ? RATING_MODE_PATH
              : ratingModeHref({ pessoa: person.person })
          }
          className={buttonVariants({ variant: 'link', className: 'px-0' })}
        >
          {person.owner
            ? SESSIONS.form.ratingModeOwnLabel
            : SESSIONS.form.ratingModeLabel(person.name)}
        </a>
      ))}
    </p>
  )
}

export function SessionAttendees({
  session,
  people,
  refusal,
}: {
  session: SessionItem
  people: readonly SessionPerson[] | null
  refusal?: 'vazio' | 'falha'
}) {
  const path = sessionPath(session.id)
  const copy = SESSIONS.editAttendees
  return (
    <ImportsFrame back={copy.back} backTo={path}>
      <h1 className="font-display text-counter-title">{copy.title}</h1>
      {people === null ? (
        <Alert>{SESSIONS.unavailable}</Alert>
      ) : (
        <form
          method="post"
          action={`${path}/editar-presentes`}
          className="flex flex-col gap-xl"
        >
          {!session.open && <input type="hidden" name="contada" value="sim" />}
          {refusal && <Alert>{copy.refusals[refusal]}</Alert>}
          <AttendeeOptions
            people={people}
            selected={session.attendees.map((a) => a.person)}
          />
          <Submit variant="primary" className="self-start">
            {session.open ? copy.redo : copy.correct}
          </Submit>
        </form>
      )}
    </ImportsFrame>
  )
}
