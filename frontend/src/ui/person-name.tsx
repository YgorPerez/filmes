import type { ReactNode } from 'react'
import type {
  FieldProblem,
  PersonNotice,
  PersonRefusal,
} from '#/content/person-action'
import { Panel } from './ds/panel'
import {
  ActionForm,
  Alert,
  PlainNotice,
  Submit,
  ActionTextField,
} from './person-parts'
import { PERSON } from './person.copy'
import { PERSON_NAME } from './person-name.copy'

// Mudar nome (#926): the name she goes by, prefilled with the one she has.
// Meu gosto's Conta holds it in a slip; the Guia de início asks it of a
// new account, whose name came from Google (or the e-mail's local part).
// The form is the Pessoa page's (`renomear`), so a refusal shows in place.

/** The field and its button; from the guide (`back="inicio"`), the answer
 * comes back home. */
export function NameForm({
  slug,
  name,
  back,
  problem,
}: {
  slug: string
  name: string
  back?: 'inicio'
  /** The field the server refused, before the JavaScript. */
  problem?: FieldProblem | null
}) {
  return (
    <ActionForm
      slug={slug}
      action="renomear"
      label={PERSON_NAME.title}
      busy={PERSON_NAME.saving}
      problem={problem}
      className="flex flex-col gap-md"
    >
      {back && <input type="hidden" name="voltar" value={back} />}
      <ActionTextField
        name="nome"
        label={PERSON_NAME.label}
        defaultValue={name}
      />
      <Submit>{PERSON_NAME.save}</Submit>
    </ActionForm>
  )
}

/** Meu gosto's "Seu nome": what the name is for, what the last post did
 * (`status`) and the form. */
export function NameSlip({
  slug,
  name,
  status,
  problem,
}: {
  slug: string
  name: string
  status?: ReactNode
  problem?: FieldProblem | null
}) {
  return (
    <Panel id="nome" title={PERSON_NAME.title} lead={PERSON_NAME.lead}>
      {status}
      <NameForm slug={slug} name={name} problem={problem} />
    </Panel>
  )
}

/** The Guia de início's first question (#926): her name, prefilled with
 * Google's, and what the last post of it did, back home. */
export function GuideName({
  slug,
  name,
  notice,
  refusal,
  problem,
}: {
  slug: string
  name: string
  notice?: PersonNotice
  refusal?: PersonRefusal
  problem?: FieldProblem
}) {
  return (
    <div className="flex flex-col gap-sm border-b border-dashed border-rule pb-lg">
      <h3 className="font-display text-row-title">{PERSON_NAME.guide}</h3>
      <p className="text-meta text-ink-2">{PERSON_NAME.guideLead}</p>
      {refusal && refusal !== 'pedido' && (
        <Alert>{PERSON.refusals(name)[refusal]}</Alert>
      )}
      {!refusal && notice && (
        <PlainNotice>
          {notice === 'gravado'
            ? PERSON_NAME.saved
            : PERSON.notices(name)[notice]}
        </PlainNotice>
      )}
      <NameForm slug={slug} name={name} back="inicio" problem={problem} />
    </div>
  )
}
