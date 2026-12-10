import type { ReactNode } from 'react'
import type { FieldProblem } from '#/content/person-action'
import { Panel } from './ds/panel'
import { ActionForm, Submit, ActionTextField } from './person-parts'
import { PERSON_CHILD_AGE } from './person-child-age.copy'

// Idade (#1116): the year a child was born, on her page, for who cares
// for her (never on a Dono, never on a Perfil). The Sessão with her among
// the Presentes takes the child Restrição at her age by itself. The forms
// are the Pessoa page's (`nascimento`), so a refusal shows in place.

export function ChildAgeSlip({
  slug,
  name,
  birthYear,
  age,
  status,
  problem,
}: {
  slug: string
  name: string
  /** Her year, when set. */
  birthYear?: number
  /** Her age today as the Restrição reads it; null from 18 on. */
  age?: number | null
  status?: ReactNode
  problem?: FieldProblem | null
}) {
  const copy = PERSON_CHILD_AGE
  return (
    <Panel
      id="idade"
      title={copy.title}
      lead={copy.lead(name, birthYear !== undefined && age != null)}
    >
      {status}
      {birthYear !== undefined && (
        <p>{age == null ? copy.grown(name) : copy.age(name, age)}</p>
      )}
      <ActionForm
        slug={slug}
        action="nascimento"
        label={copy.title}
        busy={copy.saving}
        problem={problem}
        className="flex flex-col gap-md"
      >
        <ActionTextField
          name="ano"
          type="number"
          min={1900}
          max={2100}
          label={copy.label}
          hint={copy.hint}
          defaultValue={birthYear === undefined ? undefined : String(birthYear)}
        />
        <Submit variant="commit">{copy.save}</Submit>
      </ActionForm>
      {birthYear !== undefined && (
        <ActionForm
          slug={slug}
          action="nascimento"
          label={copy.remove}
          busy={copy.saving}
        >
          <input type="hidden" name="tirar" value="sim" />
          <Submit variant="link">{copy.remove}</Submit>
        </ActionForm>
      )}
    </Panel>
  )
}
