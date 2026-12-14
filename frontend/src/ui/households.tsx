import { householdCreateSubmit } from '#/content/household-mutations'
import { AppLink } from '#/ui/app-link'
import { useId } from 'react'
import {
  NEW_HOUSEHOLD_PATH,
  NEW_HOUSEHOLD_POST,
  householdPath,
  type HouseholdRefusal,
} from '#/content/household-form'
import type { HouseholdEntry, HouseholdPerson } from '#/platform/households'
import { HOUSEHOLDS } from './households.copy'
import { buttonClass } from './ds/button-class'
import { FIELD } from './ds/field-class'
import { FieldLabel } from './ds/field-label'
import { Screen } from './ds/screen'
import { YOU_BACK } from './tab-landings.copy'
import { ValidatedForm } from './post-form'
import { RowArrow } from './ds/row-arrow'
import { Alert, PlainNotice } from './ds/status'
import { BusyLabel } from './ds/busy-label'

// The Casas (#487): the list of the Dono's (`/casas`) and the new-Casa form
// (`/casas/nova`). A Casa's own page is `household.tsx`. Casas live under
// Você (#994), and the way back goes there.

/** A Casa on the list: a link to its page, with who is in it. */
function HouseholdRow({ entry }: { entry: HouseholdEntry }) {
  return (
    <li>
      <AppLink
        href={householdPath(entry.household)}
        className="flex min-h-[52px] items-stretch overflow-hidden rounded-nav-row border border-rule bg-surface text-ink no-underline hover:bg-surface-2"
      >
        <span className="flex min-w-0 flex-1 flex-col justify-center gap-2xs py-sm pl-xl">
          <span className="font-display text-row-title">{entry.name}</span>
          <span className="text-meta text-ink-2">
            {HOUSEHOLDS.members(entry.members.map((m) => m.name))}
          </span>
        </span>
        <span className="flex items-center px-xl">
          <RowArrow />
        </span>
      </AppLink>
    </li>
  )
}

/** `/casas`: the Casas the Dono is in, each a link to its page, and "Nova
 * Casa", the screen's orange. `households` is null when the engine cannot
 * run on this server. */
export function HouseholdList({
  households,
  deleted = false,
  gone = false,
}: {
  households: HouseholdEntry[] | null
  /** A Casa was just deleted. */
  deleted?: boolean
  /** The Casa a form was about is gone, or she is no longer in it. */
  gone?: boolean
}) {
  return (
    <Screen title={HOUSEHOLDS.title} lead={HOUSEHOLDS.lead} back={YOU_BACK}>
      {deleted && <PlainNotice>{HOUSEHOLDS.deleted}</PlainNotice>}
      {gone && <Alert>{HOUSEHOLDS.gone}</Alert>}
      {households === null ? (
        <Alert>{HOUSEHOLDS.unavailable}</Alert>
      ) : (
        <>
          {households.length === 0 ? (
            <p className="text-ink-2">{HOUSEHOLDS.empty}</p>
          ) : (
            <ul className="flex flex-col gap-xs" aria-label={HOUSEHOLDS.title}>
              {households.map((entry) => (
                <HouseholdRow key={entry.household} entry={entry} />
              ))}
            </ul>
          )}
          <AppLink
            href={NEW_HOUSEHOLD_PATH}
            className={buttonClass({ className: 'self-start' })}
          >
            {HOUSEHOLDS.create}
          </AppLink>
        </>
      )}
    </Screen>
  )
}

/** A Pessoa to check, in a 24px box (#970), on a 44px row that is all
 * its target. */
function PersonBox({ person }: { person: HouseholdPerson }) {
  return (
    <label className="flex min-h-touch cursor-pointer items-center gap-md">
      <input
        type="checkbox"
        name="pessoas"
        value={person.person}
        className="size-6 shrink-0 accent-ink"
      />
      <span className="font-semibold">{person.name}</span>
    </label>
  )
}

/** `/casas/nova`: the name and who else is in it; the Dono always is. A
 * plain POST that posts by `fetch` once the JavaScript is in; refused, it
 * comes back with why and the name typed. `people` is null when the engine
 * cannot run. */
/** Who the new Casa starts with: a box per Pessoa. */
function WhoField({ people }: { people: HouseholdPerson[] }) {
  const copy = HOUSEHOLDS.new
  return (
    <fieldset className="flex flex-col">
      <legend className="mb-xs font-display text-field-label">
        {copy.who}
      </legend>
      {people.length === 0 ? (
        <p className="text-meta text-ink-2">{copy.nobody}</p>
      ) : (
        people.map((person) => (
          <PersonBox key={person.person} person={person} />
        ))
      )}
    </fieldset>
  )
}

/** The new Casa's name, with why it was refused. */
function NameField({
  name,
  refusal,
}: {
  name?: string
  refusal?: HouseholdRefusal
}) {
  const copy = HOUSEHOLDS.new
  const problem = useId()
  const nameRefused = refusal === 'nome' || refusal === 'nome-longo'
  return (
    <FieldLabel
      label={copy.name}
      hint={copy.nameHint}
      error={
        nameRefused
          ? { id: problem, text: HOUSEHOLDS.refusals[refusal] }
          : undefined
      }
    >
      <input
        type="text"
        name="nome"
        required
        maxLength={60}
        defaultValue={name}
        autoComplete="off"
        aria-invalid={nameRefused || undefined}
        aria-describedby={nameRefused ? problem : undefined}
        className={`${FIELD} w-full`}
      />
    </FieldLabel>
  )
}

export function NewHousehold({
  people,
  refusal,
  name,
}: {
  people: HouseholdPerson[] | null
  refusal?: HouseholdRefusal
  name?: string
}) {
  const copy = HOUSEHOLDS.new
  const nameRefused = refusal === 'nome' || refusal === 'nome-longo'
  return (
    <Screen
      title={copy.title}
      lead={copy.lead}
      back={{ href: '/casas', label: copy.back }}
    >
      {people === null ? (
        <Alert>{HOUSEHOLDS.unavailable}</Alert>
      ) : (
        <ValidatedForm
          submit={householdCreateSubmit}
          action={NEW_HOUSEHOLD_POST}
          label={copy.title}
          className="flex flex-col gap-xl"
        >
          {(busy) => (
            <>
              {refusal && !nameRefused && (
                <Alert>{HOUSEHOLDS.refusals[refusal]}</Alert>
              )}
              <NameField name={name} refusal={refusal} />
              <WhoField people={people} />
              <button
                type="submit"
                disabled={busy}
                className={buttonClass({ className: 'self-start' })}
              >
                <BusyLabel
                  busy={busy}
                  label={copy.submit}
                  pending={copy.submitting}
                />
              </button>
            </>
          )}
        </ValidatedForm>
      )}
    </Screen>
  )
}
