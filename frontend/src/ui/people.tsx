import { personCreateSubmit } from '#/content/people-mutations'
import { MutationForm } from '#/ui/post-form'
import { AppLink } from '#/ui/app-link'
import { useEffect, useRef, useState } from 'react'
import {
  isPersonCreateRefusal,
  type PersonCreateRefusal,
  type TypedPerson,
} from '#/content/person-create'
import type { PersonEntry } from '#/platform/people'
import type { PeopleRefusal } from '#/content/people-search'
import { personPath } from '#/content/paths'
import { HOUSEHOLDS_PATH } from '#/content/household-form'
import { formButtonClass } from './ds/button-class'
import { PEOPLE } from './people.copy'
import { useMutationSubmit } from './mutation-submit'
import { OwnerTag } from './owner-tag'
import { refusalOn, useRefusalInPlace } from './refusal-in-place'
import {
  Alert,
  Disclosure,
  Meta,
  PlainNotice,
  PostFailed,
  Submit,
  ActionTextField,
} from './person-parts'
import { RowArrow } from './ds/row-arrow'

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
