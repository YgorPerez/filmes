import { attendeeEditSubmit } from '#/content/session-mutations'
import { MutationForm } from '#/ui/post-form'
import { AppLink } from '#/ui/app-link'
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react'
import { RATING_MODE_PATH, ratingModeFor } from '#/content/gallery-rating'
import type { PersonCreateRefusal } from '#/content/person-create'
import { sessionPath } from '#/content/session-paths'
import type { SessionItem, SessionPerson } from '#/platform/sessions'
import { AttendeeCombobox, AttendeeSelect } from './attendee-combobox'
import { SessionFrame } from './session-frame'
import { buttonVariants } from './session-actions'
import { useHydrated } from './mutation-submit'
import { Option } from './ds/option'
import { Alert } from './ds/status'
import { PEOPLE } from './people.copy'
import { Section, ActionTextField } from './person-parts'
import { SESSIONS } from './sessions.copy'
import { BusyLabel } from './ds/busy-label'

/** What "Acrescentar" under the Presentes came back with (#971): the slug
 * of the Pessoa it made, or why not and the name typed. */
export type PersonAdded = {
  person?: string
  refusal?: PersonCreateRefusal
  typed?: string
}

/** The Presentes checked, kept as the Dono checks them: the links of
 * "Poucas Notas" follow them (#971). */
function useChecked(
  people: readonly SessionPerson[],
  selected: readonly string[] | undefined,
) {
  const attending = selected && new Set(selected)
  const starts = (person: SessionPerson) =>
    attending ? attending.has(person.person) : person.owner
  const [checked, setChecked] = useState(
    () => new Set(people.filter(starts).map((p) => p.person)),
  )
  const onChange = (event: FormEvent<HTMLDivElement>) => {
    const input = event.target as HTMLInputElement
    if (input.name !== 'presentes' || input.type !== 'checkbox') return
    setChecked((now) => {
      const next = new Set(now)
      if (input.checked) next.add(input.value)
      else next.delete(input.value)
      return next
    })
  }
  return { starts, checked, onChange }
}

/** The Pessoas the combobox gave, in the order picked (#1156): each
 * becomes a chip, marked by a click of its own, so the form hears it as
 * any other mark. */
function usePicked() {
  const [picked, setPicked] = useState<readonly string[]>([])
  const chips = useRef<HTMLDivElement>(null)
  const marked = useRef(new Set<string>())
  const last = picked.at(-1)
  useEffect(() => {
    if (last === undefined || marked.current.has(last)) return
    marked.current.add(last)
    const input = [
      ...(chips.current?.querySelectorAll<HTMLInputElement>(
        'input[name="presentes"]',
      ) ?? []),
    ].find((chip) => chip.value === last)
    if (input && !input.checked) input.click()
    input?.focus()
  }, [last])
  const pick = (slug: string) =>
    setPicked((now) => (now.includes(slug) ? now : [...now, slug]))
  return { picked, chips, pick }
}

/** The Pessoas apart: the chips (the Dono, the `fixed` ones and whoever
 * the combobox gave, in the order picked) and the rest, who wait in the
 * combobox. */
function splitPeople(
  people: readonly SessionPerson[],
  fixed: ReadonlySet<string>,
  picked: readonly string[],
) {
  const shown = [
    ...people.filter((p) => p.owner || fixed.has(p.person)),
    ...picked.flatMap(
      (slug) =>
        people.find((p) => p.person === slug && !p.owner && !fixed.has(slug)) ??
        [],
    ),
  ]
  const chipped = new Set(shown.map((p) => p.person))
  return { shown, rest: people.filter((p) => !chipped.has(p.person)) }
}

/** A Presente's chip: her name. The Dono looking gets no tag: it is her
 * own chip, and "Dono" is jargon there (#1460). */
function PersonChip({
  person,
  checked,
}: {
  person: SessionPerson
  checked: boolean
}) {
  return (
    <Option name="presentes" value={person.person} defaultChecked={checked}>
      {person.name}
    </Option>
  )
}

type AttendeeOptionsProps = {
  people: readonly SessionPerson[]
  selected?: readonly string[]
  /** The Casa's members, by slug: chips even when not marked. */
  chips?: readonly string[]
  /** The Casas to start from (Nova Sessão). */
  household?: ReactNode
  /** Nova Sessão's "Criar pessoa nova" (#971): a Pessoa made in place.
   * Absent, nobody is made here. */
  add?: PersonAdded
  /** "Acrescentar" is running. */
  busy?: boolean
  /** On Nova Sessão's first step (#1480), whose question is the title:
   * no card nor heading of its own. */
  bare?: boolean
}

/** "Quem vai assistir?" (#1156): the chips are the Dono, the members of
 * the Casa chosen (`chips`), who was already marked and whoever the
 * combobox gave; everyone else of `people` waits in the combobox, a select
 * before the JavaScript. `household` is the Casa's row, at the top. */
export function AttendeeOptions({
  people,
  selected,
  chips: members = [],
  household,
  add,
  busy = false,
  bare = false,
}: AttendeeOptionsProps) {
  const live = useHydrated()
  const { starts, checked, onChange } = useChecked(people, selected)
  const { picked, chips, pick } = usePicked()
  const [creating, setCreating] = useState<string | null>(null)
  const fixed = new Set([...members, ...(selected ?? [])])
  if (add?.person) fixed.add(add.person)
  const { shown, rest } = splitPeople(people, fixed, picked)
  // With nobody left to call, the name field is there at once: a new
  // account has only herself (#971).
  const asksName =
    add && (!live || creating !== null || add.refusal || rest.length === 0)
  const body = (
    <>
      {household}
      <div ref={chips} className="flex flex-wrap gap-sm" onChange={onChange}>
        {shown.map((person) => (
          <PersonChip
            key={person.person}
            person={person}
            checked={starts(person)}
          />
        ))}
      </div>
      {live ? (
        rest.length > 0 && (
          <AttendeeCombobox
            options={rest}
            onPick={pick}
            onCreate={add && ((typed) => setCreating(typed))}
          />
        )
      ) : (
        <AttendeeSelect options={rest} />
      )}
      {asksName && (
        <AddPerson
          key={creating ?? ''}
          add={add}
          typed={creating ?? undefined}
          focus={creating !== null}
          busy={busy}
        />
      )}
      {add && <Added people={people} add={add} />}
      <FewRatings
        people={people.filter((p) => p.ratingMode && checked.has(p.person))}
      />
    </>
  )
  return bare ? (
    <div className="flex flex-col gap-xl">{body}</div>
  ) : (
    <Section id="presentes" title={SESSIONS.form.attendees}>
      {body}
    </Section>
  )
}

/** "Criar pessoa nova" (#971): the name of a Pessoa to make right here, so
 * a new account is not left with only herself to choose. Its button posts
 * the whole form (`acrescentar-pessoa`), which comes back as it was with
 * her checked; a refusal is said under the field, over the name typed. */
function AddPerson({
  add,
  typed,
  focus,
  busy,
}: {
  add: PersonAdded
  /** What the combobox had typed when "Criar pessoa nova" was taken. */
  typed?: string
  focus: boolean
  busy: boolean
}) {
  const copy = SESSIONS.form.addPerson
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (focus) field.current?.focus()
  }, [focus])
  return (
    <div className="flex flex-wrap items-end gap-sm">
      <div className="min-w-0 flex-1 basis-56">
        <ActionTextField
          name="pessoa-nova"
          label={copy.label}
          hint={copy.hint}
          defaultValue={typed || (add.refusal ? add.typed : undefined)}
          refusal={add.refusal && PEOPLE.create.refusals[add.refusal]}
          inputRef={field}
        />
      </div>
      <button
        type="submit"
        name="acrescentar-pessoa"
        value="sim"
        disabled={busy}
        className={buttonVariants({ variant: 'commit' })}
      >
        <BusyLabel busy={busy} label={copy.submit} pending={copy.submitting} />
      </button>
    </div>
  )
}

/** "Pronto: Quim vai assistir.", once the Pessoa was made. */
function Added({
  people,
  add,
}: {
  people: readonly SessionPerson[]
  add: PersonAdded
}) {
  const added = people.find((p) => p.person === add.person)
  if (!added) return null
  return (
    <p role="status" className="text-caption font-semibold">
      {SESSIONS.form.addPerson.added(added.name)}
    </p>
  )
}

/** Under the chips, apart from them (#933), in one block: the Presentes
 * checked below the ruler's minimum, each with the rating mode for her, or
 * for the Dono herself (#571); none for whom is not coming (#971). */
function FewRatings({ people }: { people: readonly SessionPerson[] }) {
  if (people.length === 0) return null
  // Several of them (a Casa's members): one line of names, each still the
  // whole sentence for the screen reader, not a column of sentences taller
  // than the chips above it (#1158).
  const many = people.length > 1
  return (
    <div className="flex flex-col gap-2xs rounded-md border border-line px-md py-sm text-caption">
      <p className="text-fg-2">
        {many ? SESSIONS.form.fewRatingsMany : SESSIONS.form.fewRatings}
      </p>
      <ul className="flex flex-wrap gap-x-xl">
        {people.map((person) => {
          const label = person.owner
            ? SESSIONS.form.ratingModeOwnLabel
            : SESSIONS.form.ratingModeLabel(person.name)
          return (
            <li key={person.person}>
              <AppLink
                href={
                  person.owner
                    ? RATING_MODE_PATH
                    : ratingModeFor(person.person, person.childAge)
                }
                aria-label={many ? label : undefined}
                className={buttonVariants({
                  variant: 'link',
                  className: 'px-0',
                })}
              >
                {many
                  ? person.owner
                    ? SESSIONS.form.ratingModeOwnShort
                    : person.name
                  : label}
              </AppLink>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** A redo form's posting (#1084): the form posts as it is, and until the
 * next page comes its submit is off and a line says the list is being
 * redone. A button with a name of its own ("Salvar como Programa") is
 * not a redo. */
export function useRedoing() {
  const [redoing, setRedoing] = useState(false)
  // Back to this page from the browser's cache: nothing is running.
  useEffect(() => {
    const shown = (event: PageTransitionEvent) => {
      if (event.persisted) setRedoing(false)
    }
    window.addEventListener('pageshow', shown)
    return () => window.removeEventListener('pageshow', shown)
  }, [])
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    const submitter = (event.nativeEvent as SubmitEvent).submitter
    if (!submitter?.hasAttribute('name')) setRedoing(true)
  }
  return { redoing, onSubmit }
}

/** "Refazendo a lista…", while a redo form posts. */
function RedoingStatus({ redoing }: { redoing: boolean }) {
  return (
    <p role="status" className="text-caption text-pretty">
      {redoing ? SESSIONS.editAttendees.redoing : ''}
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
  const { redoing, onSubmit } = useRedoing()
  return (
    <SessionFrame back={copy.back} backTo={path}>
      <h1 className="text-display font-stretch-condensed">{copy.title}</h1>
      {people === null ? (
        <Alert>{SESSIONS.unavailable}</Alert>
      ) : (
        <MutationForm
          submit={attendeeEditSubmit}
          values={{ contada: !session.open ? 'sim' : undefined }}

          action={`${path}/editar-presentes`}
          className="flex flex-col gap-xl"
          onSubmit={session.open ? onSubmit : undefined}
        >
          {refusal && <Alert>{copy.refusals[refusal]}</Alert>}
          <AttendeeOptions
            people={people}
            selected={session.attendees.map((a) => a.person)}
          />
          {/* The screen's one velvet button, as every primary (#1090). */}
          <button
            type="submit"
            disabled={redoing}
            className={buttonVariants({ variant: 'big' })}
          >
            {session.open ? copy.redo : copy.correct}
          </button>
          {session.open && <RedoingStatus redoing={redoing} />}
        </MutationForm>
      )}
    </SessionFrame>
  )
}
