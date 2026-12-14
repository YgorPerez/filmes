import { AppLink } from './ds/button'
import { personCreateSubmit } from '#/content/people-mutations'
import { MutationForm } from './post-form'
import {
  useMutationSubmit,
  refusalOn,
  useRefusalInPlace,
} from './mutation-submit'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  isPersonCreateRefusal,
  type PersonCreateRefusal,
  type TypedPerson,
  type FieldProblem,
  type PersonNotice,
  type PersonRefusal,
} from '#/content/person-action'
import type { PersonEntry } from '#/platform/people'
import type { PeopleRefusal } from '#/content/gallery-search'
import { personPath } from '#/content/paths'
import { HOUSEHOLDS_PATH } from '#/content/household-form'
import { formButtonClass } from './ds/button-class'
import { PEOPLE, PERSON } from './people-labels'
import { OwnerTag } from './owner-tag'
import {
  Alert,
  Disclosure,
  Meta,
  PlainNotice,
  PostFailed,
  Submit,
  ActionTextField,
  ActionForm,
} from './person-parts'
import { RowArrow } from './ds/row-arrow'
import { Panel } from './ds/panel'
import { PERSON_NAME } from './taste-labels'

/** The create form as it comes back: why it was refused, what was typed. */
export type CreateState = {
  refusal?: PersonCreateRefusal
  typed: TypedPerson
}

/** The field a refusal is about, said under it (#347); the others (a
 * name or a nickname taken, the engine down) go over the form. */
type Field = 'nome' | 'email' | 'nascimento'

const FIELD_OF: Partial<Record<PersonCreateRefusal, Field>> = {
  nome: 'nome',
  reservado: 'nome',
  existe: 'nome',
  email: 'email',
  'email-usado': 'email',
  nascimento: 'nascimento',
}

/** The logged-in Dono first; the others in the engine's order. */
const selfFirst = (people: PersonEntry[], self?: string) => [
  ...people.filter((p) => p.person === self),
  ...people.filter((p) => p.person !== self),
]

/** Her aliases on her row: on the logged-in Dono's, "eu", how she says
 * herself in the chat, is no name to show beside "Meu gosto" (#273). */
const aliasesOf = (aliases: readonly string[], self: boolean) =>
  self
    ? aliases.filter((alias) => alias.trim().toLowerCase() !== 'eu')
    : aliases

/** What the filmes knows of her, on her row (#273): "4 Notas · 1 Veto",
 * or "falta conhecer". Without a database, only the Vetos. */
const knownOf = ({ ratings, vetoes }: PersonEntry) => {
  const parts = [
    ratings ? PEOPLE.ratings(ratings) : null,
    vetoes > 0 ? PEOPLE.vetoes(vetoes) : null,
  ].filter((part) => part !== null)
  return parts.length > 0 || ratings === null ? parts : [PEOPLE.unknown]
}

/** A Pessoa on the list: a link to her page, with how much the filmes
 * knows of her. */
function PersonRow({ entry, mine }: { entry: PersonEntry; mine: boolean }) {
  const { person, name, owner } = entry
  const aliases = aliasesOf(entry.aliases, mine)
  return (
    <li>
      <AppLink
        href={personPath(person, mine)}
        className="flex min-h-[52px] items-stretch overflow-hidden rounded-nav-row border border-rule bg-surface text-ink no-underline hover:bg-surface-2"
      >
        <span className="flex min-w-0 flex-1 flex-col justify-center gap-2xs py-sm pl-xl">
          <span className="flex flex-wrap items-center gap-x-sm gap-y-2xs">
            <span className="font-display text-row-title">{name}</span>
            {owner && <OwnerTag />}
          </span>
          <Meta
            parts={[
              mine ? PEOPLE.myTaste : null,
              aliases.length > 0 ? PEOPLE.aliases(aliases) : null,
              entry.childAge === undefined
                ? null
                : PEOPLE.child(entry.childAge),
              ...knownOf(entry),
            ]}
          />
        </span>
        <span className="flex items-center px-xl">
          <RowArrow />
        </span>
      </AppLink>
    </li>
  )
}

/** `/pessoas`: every Pessoa of filmes-dados, each a link to her page with
 * how much the filmes knows of her; the logged-in Dono (`self`) first, to
 * Meu gosto. `people` is null when the engine cannot run on this server.
 * `admin` sees what a new Dono needs in Google Cloud. */
export function PeopleList({
  people,
  self,
  gone,
  removed = false,
  admin = false,
  create,
}: {
  people: PersonEntry[] | null
  self?: string
  /** Why the page came back: a form's Pessoa is gone, or a download's. */
  gone?: PeopleRefusal
  /** A Pessoa was just taken out. */
  removed?: boolean
  admin?: boolean
  create?: CreateState
}) {
  return (
    // The column of a Pessoa's page (#273): from the list to one of them,
    // the left edge stays; the list itself keeps a reading width in it.
    <main className="mx-auto flex max-w-[720px] flex-col gap-3xl px-2xl py-3xl min-[900px]:max-w-[1040px] min-[900px]:*:max-w-[656px]">
      <div className="flex flex-col gap-sm">
        <h1 className="font-display text-page-title">{PEOPLE.title}</h1>
        <p className="text-ink-2">{PEOPLE.lead}</p>
      </div>
      {/* The Casas are groups of Pessoas (#487): their way in is here, so
          the bar keeps its four tabs. */}
      <AppLink
        href={HOUSEHOLDS_PATH}
        className={formButtonClass({
          variant: 'option',
          className: 'self-start',
        })}
      >
        {PEOPLE.households}
      </AppLink>
      {gone && <Alert>{PEOPLE.gone[gone]}</Alert>}
      {removed && <PlainNotice>{PEOPLE.removed}</PlainNotice>}
      {!people ? (
        <Alert>{PEOPLE.unavailable}</Alert>
      ) : people.length === 0 ? (
        <p className="text-ink-2">{PEOPLE.empty}</p>
      ) : (
        <ul className="flex flex-col gap-xs" aria-label={PEOPLE.title}>
          {selfFirst(people, self).map((entry) => (
            <PersonRow
              key={entry.person}
              entry={entry}
              mine={entry.person === self}
            />
          ))}
        </ul>
      )}
      {people && <CreateForm state={create} admin={admin} />}
    </main>
  )
}

/** The post by `fetch`. A refusal about one field is said under it, the
 * field marked and focused; typing takes the mark away (#347). */
function useCreatePost(refusal: CreateState['refusal']) {
  const { refused, refusals, alert, onAnswer } = useRefusalInPlace(
    refusal,
    refusalOn(isPersonCreateRefusal),
  )
  const post = useMutationSubmit(onAnswer)
  const field = refused === undefined ? undefined : FIELD_OF[refused]
  const [clearedAt, setClearedAt] = useState<number | null>(null)
  const focused = useRef<HTMLInputElement>(null)
  // Again at each refusal by `fetch`, even of the same field.
  const focusAt = field === undefined ? null : refusals
  useEffect(() => {
    if (focusAt !== null) focused.current?.focus()
  }, [focusAt])
  const fieldProps = (name: Field) => ({
    refusal:
      clearedAt !== refusals && refused !== undefined && field === name
        ? PEOPLE.create.refusals[refused]
        : undefined,
    onInput: () => setClearedAt(refusals),
    inputRef: field === name ? focused : undefined,
  })
  return { refused, field, alert, fieldProps, ...post }
}

/** "É Dono", in the kit's 20px box, as the import page's consent
 * (#273). */
function OwnerBox({ checked }: { checked: boolean | undefined }) {
  return (
    <label className="flex min-h-touch cursor-pointer items-center gap-md">
      <input
        type="checkbox"
        name="dono"
        value="sim"
        defaultChecked={checked}
        className="size-5 shrink-0 accent-ink"
      />
      <span className="font-semibold">{PEOPLE.create.owner}</span>
    </label>
  )
}

/** "Acrescentar Pessoa": a plain POST, so it works before the JavaScript.
 * Open, with what was typed and why not, when the server refused it. With
 * the JavaScript (#235), it posts by `fetch`: a refusal shows in place,
 * over what was typed, and the new Pessoa's page opens without reloading. */
function CreateForm({ state, admin }: { state?: CreateState; admin: boolean }) {
  const { create } = PEOPLE
  const typed = state?.typed ?? {}
  const { refused, field, alert, onSubmit, busy, failed, fieldProps } =
    useCreatePost(state?.refusal)
  return (
    <Disclosure summary={create.title} open={state?.refusal !== undefined}>
      <MutationForm
        submit={personCreateSubmit}
        action="/pessoas/nova/enviar"
        aria-label={create.title}
        onSubmit={onSubmit}
        className="group/new flex flex-col gap-xl"
      >
        {refused && field === undefined && (
          <div ref={alert}>
            <Alert>{create.refusals[refused]}</Alert>
          </div>
        )}
        <PostFailed failed={failed} />
        <ActionTextField
          name="nome"
          label={create.name}
          required
          defaultValue={typed.name}
          {...fieldProps('nome')}
        />
        <ActionTextField
          name="apelidos"
          label={create.aliases}
          hint={create.aliasesHint}
          defaultValue={typed.aliases}
        />
        {/* A child's birth year (#1222), only while "É Dono" is not
            marked: a Dono is no child. */}
        <div className="flex flex-col group-has-checked/new:hidden">
          <ActionTextField
            name="nascimento"
            type="number"
            min={1900}
            max={2100}
            label={create.birthYear}
            hint={create.birthYearHint}
            defaultValue={typed.birthYear}
            {...fieldProps('nascimento')}
          />
        </div>
        <OwnerBox checked={typed.owner} />
        {/* A Dono's e-mail, only once "É Dono" is marked: CSS, so it
            works before the JavaScript (#273). */}
        <div className="hidden flex-col gap-xl group-has-checked/new:flex">
          <ActionTextField
            name="email"
            type="email"
            label={create.email}
            hint={create.emailHint}
            defaultValue={typed.email}
            {...fieldProps('email')}
          />
          {admin && <p className="text-meta text-ink-2">{create.testUsers}</p>}
        </div>
        <Submit variant="primary" disabled={busy !== null}>
          {busy === null ? create.submit : create.submitting}
        </Submit>
      </MutationForm>
    </Disclosure>
  )
}

// Mudar nome (#926): the name she goes by, prefilled with the one she has.
// Meu gosto's Conta holds it in a slip; the Guia de início asks it of a
// new account, whose name came from Google (or the e-mail's local part).
// The form is the Pessoa page's (`renomear`), so a refusal shows in place.

/** The field and its button; from the guide (`back="inicio"`), the answer
 * comes back home. */
function NameForm({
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
      values={{ voltar: back ? back : undefined }}
      slug={slug}
      action="renomear"
      label={PERSON_NAME.title}
      busy={PERSON_NAME.saving}
      problem={problem}
      className="flex flex-col gap-md"
    >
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
    <div className="flex flex-col gap-sm border-b border-rule pb-lg">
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
