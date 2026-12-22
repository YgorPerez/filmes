import { AppLink, Button, BusyLabel } from './ds/button'
import { personCreateSubmit } from '#/content/people-mutations'
import { MutationForm, PostAnswers, ValidatedForm } from './post-form'
import {
  useMutationSubmit,
  refusalOn,
  useRefusalInPlace,
  usePostedFeedback,
} from './mutation-submit'
import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  createContext,
  useContext,
  type KeyboardEvent,
  useId,
  type Ref,
} from 'react'
import {
  isPersonCreateRefusal,
  type PersonCreateRefusal,
  type TypedPerson,
  type FieldProblem,
  type PersonNotice,
  type PersonRefusal,
  FAVORITES_MAX,
  CHOICE_PATH,
  choicePathOf,
  type ShowDone,
} from '#/content/person-action'
import { audioProfilePathOf } from '#/content/paths'
import type { PersonEntry, PersonPage } from '#/platform/people'
import {
  type PeopleRefusal,
  RATING_MODE_PATH,
  ratingModeFor,
  TRAKT_PATH,
  refusedForm,
  type ChangedRating,
  type ImportForm as FormName,
  type ImportNotice,
  type ImportRefusal,
  type CsvPreviewer,
  type ImportSource,
} from '#/content/gallery-search'
import {
  personPath,
  type MyTasteTab,
  MY_TASTE_TABS,
  myTastePath,
  type MyTastePart,
  comparePath,
  imdbCsvPath,
  letterboxdCsvPath,
  importsPath,
  QUEUE_PATH,
  RATINGS_PATH,
  statsPath,
  sessionPath,
  ACCOUNT_DELETION_PAGE,
  exportPath,
} from '#/content/paths'
import { HOUSEHOLDS_PATH } from '#/content/session-request'
import { formButtonClass, buttonClass, FIELD } from './ds/button-class'
import {
  PEOPLE,
  PERSON,
  PERSON_NAME,
  MY_START,
  PERSON_CHILD_AGE,
  COMPATIBILITY,
  ROW_ACTION,
} from './account-labels'
import {
  OwnerTag,
  Alert,
  Disclosure,
  Meta,
  PlainNotice,
  PostFailed,
  Submit,
  ActionTextField,
  ActionForm,
  Item,
  ActionForms,
  Items,
  RemoveForm,
  SelectField,
  useRefusedInPlace,
  Section,
} from './person-parts'
import { RowArrow, Breakable } from './ds/avatar'
import { Panel, ScreenBackLink, Screen } from './ds/page-head'
import type { SetupView } from '#/platform/sessions'
import { ConnectorBody, CopyAddress, StepList } from './home-guide'
import { guideSteps, isSkipped } from './session-actions'
import { SegmentedLinks } from './ds/segmented'
import type {
  Compatibility,
  CompatibilityFilm,
  FavoriteJson,
  Keeper,
  TasteAnalysis,
  TasteItem,
  TasteSummary,
  FilmSource,
  PersonImports,
  SourceFilms,
} from '@filmes/engine'
import { FoldRow } from './ds/fold-row'
import { ratingFromFive } from './ds/nota'
import { TargetField, type Target } from './film-lookup'
import { useHydrated } from '@tanstack/react-router'
import type { PushSettingsView } from '#/platform/push'
import type { ShowsView } from '#/platform/film-page'
import { ShowProgress } from './stale-sessions'
import { InlineIcon, InlineIcon as Icon } from './ds/icons'
import { Notice } from './ds/notice'
import { YOU_BACK, shortDate, weekdayDate } from './dates'
import { RatingScale } from './rating-scale'
import { ClaimLinkRow } from './login'
import { MyDataDownload, DeleteAccountLink, PushSettings } from './my-data'
import { StrengthMark } from './ds/film-header'
import { FilmTitle } from './ds/film-cover'
import { importActionSubmit } from '#/content/operations'
import { FieldLabel } from './ds/chip'
import { FilePicker } from './ds/file-picker'
import { useBack } from './came-from'
import {
  CsvMapper,
  ServiceGuides,
  TraktReadNow,
  TraktSync,
  type TraktLinkView,
  type ExportList,
} from './imports'
import { PERSON_IMPORTS as COPY, rssUser, type Resolved } from './import-status'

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

// Mudar nome (#926): the name she goes by, prefilled with the one she has. Meu gosto's Conta holds it in a slip; the
// Guia de início asks it of a new account, whose name came from Google (or the e-mail's local part). The form is the
// Pessoa page's (`renomear`), so a refusal shows in place.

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
function NameSlip({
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

/** What Meu gosto shows of the setup guide: where she stands (null when
 * the engine cannot say) and the connector's address (null without
 * `APP_ORIGIN`). */
type MyStart = { setup: SetupView | null; mcpUrl: string | null }

/** Meu gosto's part of the guide, after her Notas: the steps she skipped,
 * each with its "Retomar", and the connector's address. A skipped
 * connector shows its address behind its "Retomar", so the address is on
 * the page once. */
function MyStartSections({
  start: { setup, mcpUrl },
  person,
}: {
  start: MyStart
  person: string
}) {
  const skipped = setup ? guideSteps(setup).filter(isSkipped) : []
  const connector = setup?.steps.find((s) => s.step === 'connector')
  return (
    <>
      {mcpUrl && !(connector && isSkipped(connector)) && (
        <Connector url={mcpUrl} done={connector?.done ?? false} />
      )}
      {setup && skipped.length > 0 && (
        <Panel
          id="pulados"
          title={MY_START.skipped.title}
          lead={MY_START.skipped.lead}
        >
          <StepList setup={setup} person={person} mcpUrl={mcpUrl} skippedOnly />
        </Panel>
      )}
    </>
  )
}

/** The connector's address, always there to copy: for a new phone, or
 * when the Claude app lost it. */
function Connector({ url, done }: { url: string; done: boolean }) {
  const { connector } = MY_START
  return (
    <Panel
      id="conector"
      title={connector.title}
      aside={done ? connector.state.done : connector.state.pending}
      lead={connector.lead}
    >
      <ConnectorBody url={url} done={done} />
      {done && <p className="text-evidence">{connector.done}</p>}
      <div className="flex flex-wrap items-center gap-xs">
        <CopyAddress url={url} label={MY_START.copyAddress} />
      </div>
    </Panel>
  )
}

const MY_TASTE_TABS_COPY = {
  label: 'Partes de Meu gosto',
  tabs: {
    gosto: 'Gosto',
    // "O que você disse" (#1300), short enough for the tabs to fit a
    // 390px phone.
    disse: 'Você disse',
  } satisfies Record<MyTasteTab, string>,
} as const

// Meu gosto's tabs (#926, #1419): Gosto and O que você disse (#1300); Dados and Conta are pages of their own, reached
// from Você. Each tab is a link (`?aba=`), so switching works without the JavaScript, as the Estatísticas' year tabs;
// with it, the router opens them (`data-route`, #1041). The one open is marked, `aria-current`. A segmented control
// that scrolls sideways on the phone (#1044): wrapped in two rows, the tabs read as buttons.

function MyTasteTabs({ current }: { current: MyTasteTab }) {
  return (
    <SegmentedLinks
      label={MY_TASTE_TABS_COPY.label}
      scroll
      route
      options={MY_TASTE_TABS.map((tab) => ({
        href: myTastePath(tab),
        label: MY_TASTE_TABS_COPY.tabs[tab],
        current: tab === current,
      }))}
    />
  )
}

// Idade (#1116): the year a child was born, on her page, for who cares for her (never on a Dono, never on a Perfil).
// The Sessão with her among the Presentes takes the child Restrição at her age by itself. The forms are the Pessoa
// page's (`nascimento`), so a refusal shows in place.

type ChildAgeSlipProps = {
  slug: string
  name: string
  /** Her year, when set. */
  birthYear?: number
  /** Her age today as the Restrição reads it; null from 18 on. */
  age?: number | null
  status?: ReactNode
  problem?: FieldProblem | null
}

function ChildAgeSlip({
  slug,
  name,
  birthYear,
  age,
  status,
  problem,
}: ChildAgeSlipProps) {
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
          values={{ tirar: 'sim' }}
          slug={slug}
          action="nascimento"
          label={copy.remove}
          busy={copy.saving}
        >
          <Submit variant="link">{copy.remove}</Submit>
        </ActionForm>
      )}
    </Panel>
  )
}

// The Compatibilidade on the Pessoa page (#403, map #395): each other Pessoa that shares enough rated films with her,
// most agreement first, with the films where the two agree and diverge most, folded (#1364).

type CompatibilitySectionProps = {
  /** Hers, the Pessoa of the page. */
  name: string
  /** The logged-in Dono's slug: her own page is Meu gosto. */
  viewer: string
  compatibility: Compatibility
}

function CompatibilitySection({
  name,
  viewer,
  compatibility,
}: CompatibilitySectionProps) {
  const { person, others, minShared } = compatibility
  // Her own page speaks to her (#972).
  const own = person === viewer
  const said = own ? null : name
  return (
    <Panel
      id="compatibilidade"
      title={COMPATIBILITY.title}
      aside={others.length > 0 ? String(others.length) : undefined}
      lead={others.length > 0 ? COMPATIBILITY.lead(said) : undefined}
    >
      {others.length === 0 ? (
        <p className="text-ink-2">{COMPATIBILITY.none(said, minShared)}</p>
      ) : (
        <TopOthers
          others={others}
          row={(other) => (
            <OtherRow
              key={other.person}
              other={other}
              person={person}
              viewer={viewer}
              said={said}
            />
          )}
        />
      )}
    </Panel>
  )
}

type Other = Compatibility['others'][number]

/** Up to this many Pessoas show open; the rest fold behind "Ver todos"
 * (#1364): with their films, each ran hundreds of pixels. */
const OTHERS_OPEN = 5

function TopOthers({
  others,
  row,
}: {
  others: readonly Other[]
  row: (other: Other) => ReactNode
}) {
  const first = others.slice(0, OTHERS_OPEN)
  const rest = others.slice(OTHERS_OPEN)
  return (
    <>
      <ul className="flex flex-col">{first.map(row)}</ul>
      {rest.length > 0 && (
        <FoldRow summary={COMPATIBILITY.seeAll(others.length)}>
          <ul className="flex flex-col">{rest.map(row)}</ul>
        </FoldRow>
      )}
    </>
  )
}

/** One Pessoa: her name, the agreement, Comparar, and, folded (#1364), the
 * films where the two agree and diverge most. */
function OtherRow({
  other,
  person,
  viewer,
  said,
}: {
  other: Other
  person: string
  viewer: string
  said: string | null
}) {
  // The Dono who looks is "Você" on another's page too (#1299).
  const theirs = other.person === viewer ? COMPATIBILITY.you : other.name
  const names = [said ?? COMPATIBILITY.you, theirs] as const
  return (
    <li className="flex flex-col border-rule py-sm not-first:border-t">
      <p className="flex flex-wrap items-center gap-x-sm">
        <AppLink
          href={personPath(other.person, other.person === viewer)}
          className="inline-flex min-h-11 items-center font-semibold text-ink"
        >
          {theirs}
        </AppLink>
        <Meta
          parts={[
            COMPATIBILITY.agreement(other.agreement),
            COMPATIBILITY.shared(other.shared),
          ]}
        />
        <AppLink
          href={comparePath(person, other.person)}
          aria-label={COMPATIBILITY.compareLabel(other.name)}
          className="inline-flex min-h-11 min-w-11 items-center text-meta text-ink underline"
        >
          {COMPATIBILITY.compare}
        </AppLink>
      </p>
      {other.agree.length + other.diverge.length > 0 && (
        <FoldRow summary={COMPATIBILITY.films}>
          <Films
            title={COMPATIBILITY.agree}
            films={other.agree}
            names={names}
          />
          <Films
            title={COMPATIBILITY.diverge}
            films={other.diverge}
            names={names}
          />
        </FoldRow>
      )}
    </li>
  )
}

function Films({
  title,
  films,
  names: [mine, theirs],
}: {
  title: string
  films: readonly CompatibilityFilm[]
  names: readonly [string, string]
}) {
  if (films.length === 0) return null
  return (
    <div className="flex flex-col gap-2xs">
      <h3 className="text-meta-strong text-ink-2">{title}</h3>
      <ul className="flex flex-col gap-2xs">
        {films.map((film) => (
          <li key={film.filmId} className="flex flex-wrap gap-x-sm">
            <span>{COMPATIBILITY.film(film.title, film.year)}</span>
            <Meta
              parts={[
                COMPATIBILITY.ratings(mine, film.mine, theirs, film.theirs),
              ]}
            />
          </li>
        ))}
      </ul>
    </div>
  )
}

const FAVORITES = {
  title: 'Favoritos',
  lead: 'Até 4 filmes, na ordem escolhida. Não mexem na Recomendação.',
  ownLead: 'Até 4 filmes, na sua ordem. Não mexem na Recomendação.',
  empty: 'Nenhum Favorito ainda.',
  edit: 'Editar Favoritos',
  add: 'Acrescentar Favorito',
  full: 'Já são 4 Favoritos: tire um para pôr outro.',
  film: 'Filme',
  save: 'Pôr nos Favoritos',
  up: (title: string) => `Subir ${title}`,
  down: (title: string) => `Descer ${title}`,
  remove: (title: string) => `Tirar ${title} dos Favoritos`,
  removeShort: 'Tirar',
  titled: (title: string, year: number | null) =>
    year === null ? title : `${title} (${year})`,
} as const

// Meu gosto's "Quem cuida de você" (#518): the Contas that kept her before she claimed her Pessoa.

const KEEPERS = {
  title: (n: number) => `Quem cuida de você (${n})`,
  lead: 'Estas contas criaram ou cuidavam da sua Pessoa antes de você entrar. Elas veem e editam o seu gosto e as Sessões em que vocês estiveram juntos.',
  remove: 'Tirar',
  warning: (name: string) =>
    `${name} deixa de ver e editar a sua Pessoa e as suas Notas.`,
  confirm: (name: string) => `Tirar ${name}`,
  busy: 'Tirando…',
} as const

/** A Nota or a mean of 0,5 to 5, on the scale of 1 to 10, with one
 * decimal at most: "8,5". */

const films = (n: number) =>
  n === 1 ? '1 filme' : `${n.toLocaleString('pt-BR')} filmes`

const TASTE_ANALYSIS = {
  title: (own: boolean, name: string) =>
    own ? 'Do que você mais gosta' : `Do que ${name} mais gosta`,
  /** What the slip holds and the median it measures from. */
  lead: (own: boolean, name: string, median: number, ratings: number) => {
    const who = own ? 'você dá' : `${name} dá`
    return `Gêneros, diretores, atores e décadas a que ${who} nota acima da própria mediana (${ratingFromFive(median)}), nas ${ratings.toLocaleString('pt-BR')} Notas.`
  },
  empty:
    'Nenhum gênero, diretor, ator ou década passa da mediana em dois filmes ou mais.',
  groups: {
    genres: 'Gêneros',
    directors: 'Diretores',
    actors: 'Atores',
    decades: 'Décadas',
  },
  decade: (year: string) => `Anos ${year}`,
  /** The fold of the items past the first five (#1364). */
  seeAll: (n: number) => `Ver todos (${n.toLocaleString('pt-BR')})`,
  /** An item's fold: "Drama · média 9 em 3 filmes". */
  item: (label: string, mean: number, count: number) =>
    `${label} · média ${ratingFromFive(mean)} em ${films(count)}`,
  film: (title: string, year: number | null) =>
    year === null ? title : `${title} (${year})`,
  rating: (rating: number) => `nota ${ratingFromFive(rating)}`,
  /** Under the list, the films an item has beyond the ones shown. */
  more: (n: number) => `e mais ${films(n)}`,
}

// Favoritos on the Pessoa page (#660): up to 4 films she picked, in her order, numbered. "Editar Favoritos" folds the
// editor: each film moves up or down or leaves, and the Catálogo search adds one at the end while there is room. Each
// change is a plain post of the whole new list (`acao=favoritos`, `filmes`), so it works before the JavaScript.

type Favorite = Pick<FavoriteJson, 'film' | 'title' | 'year'>

/** The list with the film at `from` moved to `to`. */
const moved = (films: readonly string[], from: number, to: number) => {
  const list = [...films]
  const [film] = list.splice(from, 1)
  if (film !== undefined) list.splice(to, 0, film)
  return list
}

function FavoritesSlip({
  slug,
  favorites,
  own,
  open,
  status,
}: {
  slug: string
  favorites: readonly Favorite[]
  /** On her own page (Meu gosto), the lead speaks to her. */
  own: boolean
  /** The editor open from the start: a post of it came back here. */
  open?: boolean
  /** What the last post of this slip did. */
  status?: ReactNode
}) {
  return (
    <Panel
      id="favoritos"
      title={FAVORITES.title}
      aside={`${favorites.length}/${FAVORITES_MAX}`}
      lead={own ? FAVORITES.ownLead : FAVORITES.lead}
    >
      {status}
      {favorites.length === 0 ? (
        <p className="text-ink-2">{FAVORITES.empty}</p>
      ) : (
        <ol className="flex list-decimal flex-col gap-xs pl-xl">
          {favorites.map((f) => (
            <li key={f.film}>{FAVORITES.titled(f.title, f.year)}</li>
          ))}
        </ol>
      )}
      <FoldRow summary={FAVORITES.edit} open={open}>
        <FavoritesEditor slug={slug} favorites={favorites} />
      </FoldRow>
    </Panel>
  )
}

type FavoritesEditorProps = {
  slug: string
  favorites: readonly Favorite[]
}

/** Up, down and out for each film, then the add form or why there is none. */
function FavoritesEditor({ slug, favorites }: FavoritesEditorProps) {
  const films = favorites.map((f) => f.film)
  return (
    <>
      {favorites.length > 0 && (
        <ul className="flex flex-col">
          {favorites.map((f, i) => (
            <FavoriteRow
              key={f.film}
              slug={slug}
              favorite={f}
              index={i}
              films={films}
            />
          ))}
        </ul>
      )}
      {favorites.length < FAVORITES_MAX ? (
        // A new list draws a new form: the film just saved leaves the
        // search, so it is not added twice (#1041).
        <ActionForm
          values={{ filmes: films.join(','), adicionar: 'sim' }}
          key={films.join(',')}
          slug={slug}
          action="favoritos"
          label={FAVORITES.add}
        >
          <TargetField name="filme" label={FAVORITES.film} scope="films" />
          <Submit variant="commit">{FAVORITES.save}</Submit>
        </ActionForm>
      ) : (
        <p className="text-meta text-ink-2">{FAVORITES.full}</p>
      )}
    </>
  )
}

/** One Favorito: its title, then up, down and out. */
function FavoriteRow({
  slug,
  favorite: f,
  index: i,
  films,
}: {
  slug: string
  favorite: Favorite
  index: number
  films: readonly string[]
}) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-sm border-rule py-sm not-first:border-t">
      <span className="min-w-0 flex-1 basis-[200px]">
        {FAVORITES.titled(f.title, f.year)}
      </span>
      <span className="flex flex-wrap gap-xs">
        {i > 0 && (
          <Change
            slug={slug}
            films={moved(films, i, i - 1)}
            label={FAVORITES.up(f.title)}
          >
            ↑
          </Change>
        )}
        {i < films.length - 1 && (
          <Change
            slug={slug}
            films={moved(films, i, i + 1)}
            label={FAVORITES.down(f.title)}
          >
            ↓
          </Change>
        )}
        <Change
          slug={slug}
          films={films.filter((film) => film !== f.film)}
          label={FAVORITES.remove(f.title)}
        >
          {FAVORITES.removeShort}
        </Change>
      </span>
    </li>
  )
}

/** One button that posts the list as it would be after it. */
function Change({
  slug,
  films,
  label,
  children,
}: {
  slug: string
  films: readonly string[]
  label: string
  children: ReactNode
}) {
  return (
    <ActionForm
      values={{ filmes: films.join(',') }}
      slug={slug}
      action="favoritos"
      label={label}
      className=""
    >
      <Submit aria-label={label}>{children}</Submit>
    </ActionForm>
  )
}

// "Quem cuida de você" (#518, map #458), on Meu gosto only: the Contas that keep her Pessoa (`keeper`), kept after
// she claimed it, each with a "Tirar" that asks first. None, no fold: only what the last post did, since taking the
// last one away empties it.

function KeepersFold({
  slug,
  keepers,
  open,
  status,
}: {
  slug: string
  keepers: readonly Keeper[]
  /** Open from the start: a form of it just posted. */
  open?: boolean
  /** What the last post of it did. */
  status?: ReactNode
}) {
  if (keepers.length === 0) return status ?? null
  return (
    <FoldRow id="cuidam" summary={KEEPERS.title(keepers.length)} open={open}>
      <div className="flex flex-col gap-md">
        {status}
        <p className="text-meta text-ink-2">{KEEPERS.lead}</p>
        <ul className="flex flex-col gap-sm">
          {keepers.map((keeper) => (
            <li
              key={keeper.person}
              className="flex flex-wrap items-start justify-between gap-sm"
            >
              <span className="min-h-touch content-center">{keeper.name}</span>
              <details className="group">
                <summary
                  className={buttonClass({
                    variant: 'secondary',
                    className:
                      'list-none group-open:border-2 group-open:border-ink [&::-webkit-details-marker]:hidden',
                  })}
                >
                  {KEEPERS.remove}
                </summary>
                <div className="mt-sm flex max-w-[360px] flex-col gap-sm rounded-field bg-surface-2 p-lg">
                  <p className="text-meta">{KEEPERS.warning(keeper.name)}</p>
                  <ActionForm
                    values={{ cuidador: keeper.person }}
                    slug={slug}
                    action="tirar-cuidador"
                    label={KEEPERS.confirm(keeper.name)}
                    busy={KEEPERS.busy}
                  >
                    <Submit>{KEEPERS.confirm(keeper.name)}</Submit>
                  </ActionForm>
                </div>
              </details>
            </li>
          ))}
        </ul>
      </div>
    </FoldRow>
  )
}

// The mark of the rating screens (#148): a Nota on the orange disc of the chosen Nota. The Força's dots are
// `StrengthMark` (`ds/evidence-line.tsx`, #1216).

/** A Nota already given, on the orange disc of the chosen Nota. */
export function RatingDisc({ children }: { children: number }) {
  return (
    <span
      aria-hidden="true"
      className="inline-grid size-9 shrink-0 place-items-center rounded-round bg-sticker-orange font-display text-rating-disc text-on-sticker tabular-nums"
    >
      {children}
    </span>
  )
}

// The taste analysis on the Pessoa page (#404), next to her Notas and the prediction error: the genres, directors,
// actors and decades she rates above her own median, each a fold with the films and Notas behind it; the first five
// open, the rest behind "Ver todos" (#1364).

const GROUPS = ['genres', 'directors', 'actors', 'decades'] as const

function TasteAnalysisSlip({
  analysis,
  own,
  name,
}: {
  analysis: TasteAnalysis
  /** Meu gosto speaks to her. */
  own: boolean
  name: string
}) {
  const copy = TASTE_ANALYSIS
  const entries = GROUPS.flatMap((group) =>
    analysis[group].map((item) => ({ group, item })),
  )
  const first = entries.slice(0, ITEMS_OPEN)
  const rest = entries.slice(ITEMS_OPEN)
  return (
    <Panel
      id="analise-do-gosto"
      title={copy.title(own, name)}
      lead={copy.lead(own, name, analysis.median, analysis.ratings)}
    >
      {entries.length === 0 && <p className="text-ink-2">{copy.empty}</p>}
      <Groups entries={first} at="" />
      {rest.length > 0 && (
        <FoldRow summary={copy.seeAll(entries.length)}>
          <Groups entries={rest} at="-mais" />
        </FoldRow>
      )}
    </Panel>
  )
}

/** Up to this many items show open, across the groups; the rest fold
 * behind "Ver todos" (#1364). */
const ITEMS_OPEN = 5

type Entry = { group: (typeof GROUPS)[number]; item: TasteItem }

/** The entries under their group's heading; `at` keeps the headings' ids
 * apart when a group goes on inside the fold. */
function Groups({ entries, at }: { entries: readonly Entry[]; at: string }) {
  const copy = TASTE_ANALYSIS
  return GROUPS.map((group) => {
    const items = entries.filter((entry) => entry.group === group)
    if (items.length === 0) return null
    const id = `analise-${group}${at}`
    return (
      <section key={group} aria-labelledby={id} className="flex flex-col">
        <h3 id={id} className="font-display text-label text-ink-2 uppercase">
          {copy.groups[group]}
        </h3>
        {items.map(({ item }, i) => (
          <TasteFold
            key={item.key}
            item={item}
            label={group === 'decades' ? copy.decade(item.label) : item.label}
            first={i === 0}
          />
        ))}
      </section>
    )
  })
}

/** One item: its mean and count on the fold, its films inside. */
function TasteFold({
  item,
  label,
  first,
}: {
  item: TasteItem
  label: string
  first: boolean
}) {
  const copy = TASTE_ANALYSIS
  const hidden = item.count - item.films.length
  return (
    <FoldRow summary={copy.item(label, item.mean, item.count)} rule={!first}>
      <ul className="flex flex-col">
        {item.films.map((film) => (
          <Item key={film.filmId}>
            <span>{copy.film(film.title ?? film.filmId, film.year)}</span>
            <Meta parts={[copy.rating(film.rating)]} />
          </Item>
        ))}
      </ul>
      {hidden > 0 && (
        <p className="text-meta text-ink-2">{copy.more(hidden)}</p>
      )}
    </FoldRow>
  )
}

type Statement = PersonPage['stated'][number]
type Reaction = keyof typeof PERSON.reactions

const REACTION_OPTIONS = [
  { value: '', label: PERSON.noReaction },
  ...Object.entries(PERSON.reactions).map(([value, label]) => ({
    value,
    label,
  })),
]

/** What the last form did and where (#273): the ficha that posted says it
 * inside, where the Dono's eyes are, not under the h1. */
type Posted = {
  spot?: string
  notice?: PersonNotice
  refusal?: PersonRefusal
  problem?: FieldProblem
  name: string
  own: boolean
}

const PostedAt = createContext<Posted>({ name: '', own: false })

/** The field the server refused in the form of ficha `id`, when it came
 * back refused there. */
function useRefusedField(id: string): FieldProblem | null {
  const { spot, refusal, problem } = useContext(PostedAt)
  return spot === id && refusal === 'pedido' && problem ? problem : null
}

/** What a save or a Tirar did, by the ficha that posted it: "Veto
 * gravado.". */
const noticeIn = (
  spot: string | undefined,
  notice: PersonNotice,
): string | undefined => {
  if (spot === undefined) return undefined
  const words: Partial<Record<string, Partial<Record<PersonNotice, string>>>> =
    PERSON.savedIn
  return words[spot]?.[notice]
}

/** The hint of a form's Fonte: on her own page, what she says counts as
 * said by her (#274). */
function useSourceHint(fallback: string) {
  const { own } = useContext(PostedAt)
  return own ? PERSON.ownSourceHint : PERSON.sourceHint(fallback)
}

/** The words of a notice or a refusal, for her. */
function useAnswerText() {
  const { name, spot, problem } = useContext(PostedAt)
  return {
    notice: (notice: PersonNotice) =>
      noticeIn(spot, notice) ?? PERSON.notices(name)[notice],
    refusal: (refusal: PersonRefusal) =>
      refusal === 'pedido' && problem
        ? PERSON.fieldProblem(problem)
        : PERSON.refusals(name)[refusal],
  }
}

/** What the last form did, inside the ficha `id` that posted it. */
function SpotStatus({ id }: { id: string }) {
  const { spot, notice, refusal } = useContext(PostedAt)
  const stale = useRefusedInPlace()
  const text = useAnswerText()
  const { saved } = useContext(Editing)
  if (stale || spot === undefined || spot !== id) return null
  // An edit says it beside its item (#330).
  if (notice === 'editado' && saved !== undefined && !refusal) return null
  if (refusal) return <Alert>{text.refusal(refusal)}</Alert>
  return notice ? <PlainNotice>{text.notice(notice)}</PlainNotice> : null
}

/** Her Trakt connection, as Meu gosto's Notas say it (#274). */
type TraktState = 'connected' | 'disconnected' | null

type PersonScreenProps = {
  slug: string
  page: PersonPage | 'unknown' | null
  notice?: PersonNotice
  refusal?: PersonRefusal
  spot?: string
  problem?: FieldProblem
  /** Meu gosto's part of the setup guide; only on her own page. */
  start?: MyStart
  /** On Meu gosto, her Trakt connection; null when the server has no
   * Trakt. */
  trakt?: TraktState
  /** On Meu gosto, the films of her imports that wait in the queue. */
  pending?: number
  /** On Meu gosto, her genres and directors. */
  taste?: TasteSummary | null
  /** On Meu gosto, the switch of her Perfil (#594); none without a Conta. */
  profile?: ReactNode
  /** Meu gosto's "Seus dados" with what the page adds (#642). */
  myData?: ReactNode
  /** On Meu gosto, "Avisos neste aparelho" (#582): her browsers, null
   * when the engine could not read them. */
  push?: PushSettingsView | null
  /** Before the JavaScript, the item open for editing (`?editar=`). */
  editing?: string
  /** The item an edit just saved (`?item=`), marked in its place. */
  saved?: string
  /** Her shows in progress and finished (#520); null when the engine
   * cannot say. */
  shows?: ShowsView | null
  /** What the last marking of an episode did. */
  showDone?: ShowDone
  /** On Meu gosto, her own Programas (#635). */
  programs?: ReactNode
  /** What other screens add on top of Meu gosto: the notice of her
   * hidden Perfil (#604). */
  banner?: ReactNode
  /** What other screens add at the foot of Meu gosto: Bloqueados (#604). */
  children?: ReactNode
  /** On Meu gosto, the tab open (#926), or the page Dados or Conta
   * (#1419). */
  tab?: MyTastePart
}

/** `/pessoas/<slug>`, or Meu gosto for the Dono's own. Another Pessoa's
 * opens with how much the filmes knows of her and the one next step
 * (#273); then her Sessões and Notas on the left, and on the right what
 * the Dono acts on: the open questions, the Vetos, and "Afinar" folded
 * (Declarados, Relatos, Como o app escolhe, Acesso). Meu gosto opens with its
 * glance and the setup guide's leftovers (`start`). Every form is a plain
 * POST that comes back to the ficha that posted it (`spot`, `#<spot>`),
 * which says what happened (`notice`, `refusal`, the refused field in
 * `problem`); with the JavaScript, it goes by `fetch` and reloads the
 * page in place (`ActionForm`). `page` is null when the engine cannot run
 * on this server. */
export function PersonScreen({
  slug,
  page,
  notice,
  refusal,
  spot,
  problem,
  start,
  trakt = null,
  pending = 0,
  taste = null,
  profile,
  myData,
  push,
  editing,
  saved,
  shows = null,
  showDone,
  programs,
  banner,
  children,
  tab = 'gosto',
}: PersonScreenProps) {
  if (page === 'unknown') return <UnknownPerson />
  const own = page !== null && page.person === page.viewer.person
  const shown = page === null ? null : askable(page)
  return (
    // Meu gosto is one column at every width (#926): two columns of
    // fichas of different heights never ended together.
    <main
      className={`ds-bridge mx-auto flex max-w-page flex-col gap-6 bg-canvas px-4 pt-2 pb-10 font-ui text-fg min-[900px]:pt-6 ${own ? '' : 'min-[900px]:max-w-wide'}`}
    >
      {banner}
      <ScreenBackLink
        back={own ? YOU_BACK : { href: '/pessoas', label: PERSON.back }}
      />
      {shown === null ? (
        <Alert>{PERSON.unavailable}</Alert>
      ) : (
        <PostedAt.Provider
          value={{ spot, notice, refusal, problem, name: shown.name, own }}
        >
          <ActionForms name={shown.name}>
            <EditingItem initial={editing} saved={saved}>
              <PersonHeader slug={slug} page={shown} own={own} part={tab} />
              {own && (tab === 'gosto' || tab === 'disse') && (
                <MyTasteTabs current={tab} />
              )}
              <PersonColumns
                slug={slug}
                page={shown}
                own={own}
                tab={tab}
                start={start}
                trakt={trakt}
                pending={pending}
                taste={taste}
                shows={
                  shows && (
                    <ShowProgress
                      shows={shows}
                      where="pessoa"
                      done={showDone}
                      finished
                      slip={own}
                    />
                  )
                }
                programs={programs}
                profile={profile}
                myData={myData}
                push={push}
              >
                {own && children}
              </PersonColumns>
            </EditingItem>
          </ActionForms>
        </PostedAt.Provider>
      )}
      {!own && children}
    </main>
  )
}

/** A child under 13 is not asked the taste questions (#1299): she does
 * not read them, and a Dono answering for her would only guess. */
function askable(page: PersonPage): PersonPage {
  return page.childAge != null && page.childAge < 13
    ? { ...page, openQuestions: [] }
    : page
}

type PersonColumnsProps = {
  slug: string
  page: PersonPage
  own: boolean
  start?: MyStart
  trakt: TraktState
  pending: number
  taste: TasteSummary | null
  /** Continuar assistindo (#520). */
  shows: ReactNode
  programs?: ReactNode
  profile?: ReactNode
  /** Meu gosto's "Seus dados" with what the page adds (#642). */
  myData?: ReactNode
  push?: PushSettingsView | null
  /** Meu gosto's tab (#926), or the page Dados or Conta (#1419). */
  tab: MyTastePart
  /** What Meu gosto's route adds to Conta: Bloqueados (#604). */
  children?: ReactNode
}

/** Another Pessoa's page from 900px: two columns in the order a phone
 * reads them (#273), what the Dono acts on at the left (her Favoritos, the
 * open questions, the Vetos, the Já vistos) and her Sessões and Notas at
 * the right, her Compatibilidade (#403) after the Notas. Then, the whole
 * width, "Afinar", the claim link and "Remover Pessoa": the DOM, the focus
 * and the screen go the same way at every width. Meu gosto is one column,
 * split in tabs (#926): `OwnTab`. */
function PersonColumns({
  slug,
  page,
  own,
  start,
  trakt,
  pending,
  taste,
  shows,
  programs,
  profile,
  myData,
  push,
  tab,
  children,
}: PersonColumnsProps) {
  const { spot } = useContext(PostedAt)
  const posted = spot
  const favorites = (
    <FavoritesSlip
      slug={slug}
      favorites={page.favorites}
      own={own}
      open={posted === 'favoritos' || undefined}
      status={<SpotStatus id="favoritos" />}
    />
  )
  const notes = (
    <NotesAndCompatibility
      slug={slug}
      page={page}
      own={own}
      pending={pending}
      trakt={trakt}
    />
  )
  if (own)
    return (
      <OwnTab
        tab={tab}
        slug={slug}
        page={page}
        start={start}
        pending={pending}
        taste={taste}
        favorites={favorites}
        notes={notes}
        shows={shows}
        programs={programs}
        profile={profile}
        myData={myData}
        push={push}
        keepers={
          page.keepers && (
            <KeepersFold
              slug={slug}
              keepers={page.keepers}
              open={posted === 'cuidam' || undefined}
              status={<SpotStatus id="cuidam" />}
            />
          )
        }
      >
        {children}
      </OwnTab>
    )
  return (
    <>
      <div className="grid gap-2xl min-[900px]:grid-cols-2 min-[900px]:items-start">
        <div className={column}>
          {favorites}
          {!page.owner && (
            <ChildAgeSlip
              slug={slug}
              name={page.name}
              birthYear={page.birthYear}
              age={page.childAge}
              status={<SpotStatus id="idade" />}
            />
          )}
          <Taste slug={slug} page={page} />
        </div>
        <div className={column}>
          {shows}
          <SessionsWith page={page} />
          {notes}
        </div>
      </div>
      <Refine
        slug={slug}
        page={page}
        open={posted !== undefined && REFINE.has(posted)}
      />
      {!page.owner && <ClaimLinkRow slug={slug} name={page.name} />}
      <RemovePerson slug={slug} page={page} />
    </>
  )
}

const column = 'flex min-w-0 flex-col gap-2xl'

type OwnTabProps = {
  tab: MyTastePart
  slug: string
  page: PersonPage
  start?: MyStart
  pending: number
  taste: TasteSummary | null
  favorites: ReactNode
  notes: ReactNode
  shows: ReactNode
  programs?: ReactNode
  profile?: ReactNode
  /** Meu gosto's "Seus dados" with what the page adds (#642). */
  myData?: ReactNode
  push?: PushSettingsView | null
  keepers: ReactNode
  children?: ReactNode
}

/** Meu gosto's tab (#926), one column. Gosto: the glance, the contents,
 * her Favoritos, her Notas, the open questions and Já vistos,
 * then her Programas. O que você disse: her Vetos, Declarados and Relatos,
 * open, with the way to Como o app escolhe (#1300). Dados e apps: the connector and the steps she skipped
 * and her package. Conta: her name, her Perfil, her browsers' Avisos
 * (#1364), who keeps her, whom she blocks, and last, apart, Excluir minha
 * conta. */
function OwnTab(props: OwnTabProps) {
  const { tab, slug, page, start, myData } = props
  switch (tab) {
    case 'gosto':
      return <TasteTab {...props} />
    case 'disse':
      return (
        <div className={column}>
          <ChoiceSettingsRow page={page} />
          <Vetoes slug={slug} page={page} />
          <RefineParts slug={slug} page={page} />
        </div>
      )
    case 'dados':
      return (
        <div className={column}>
          {start && <MyStartSections start={start} person={slug} />}
          {myData ?? <MyDataDownload />}
        </div>
      )
    case 'conta':
      return <AccountTab {...props} name={page.name} />
  }
}

/** Meu gosto's Gosto (#926). */
function TasteTab({
  slug,
  page,
  pending,
  taste,
  favorites,
  notes,
  programs,
}: OwnTabProps) {
  // Her shows are Hoje's Continuar assistindo, not here too (#1419).
  return (
    <div className={column}>
      <Glance page={page} pending={pending} taste={taste} />
      <Contents page={page} />
      {favorites}
      {notes}
      <Taste slug={slug} page={page} vetoes={false} />
      {programs}
    </div>
  )
}

/** Meu gosto's Conta (#926), with her Avisos (#1364): Excluir minha conta
 * closes it, apart. */
function AccountTab({
  slug,
  name,
  profile,
  push,
  keepers,
  children,
}: OwnTabProps & { name: string }) {
  const problem = useRefusedField('nome')
  return (
    <div className={column}>
      <NameSlip
        slug={slug}
        name={name}
        status={<SpotStatus id="nome" />}
        problem={problem}
      />
      {profile}
      {push !== undefined && <PushSettings initial={push} />}
      {keepers}
      {children}
      <DeleteAccountLink href={ACCOUNT_DELETION_PAGE} />
    </div>
  )
}

/** Her Notas, the reading of her taste, then her Compatibilidade
 * (#403). */
function NotesAndCompatibility({
  slug,
  page,
  own,
  pending,
  trakt,
}: {
  slug: string
  page: PersonPage
  own: boolean
  pending: number
  trakt: TraktState
}) {
  return (
    <>
      <Notes
        slug={slug}
        own={own}
        page={page}
        pending={own ? pending : 0}
        trakt={own ? trakt : null}
      />
      {page.tasteAnalysis && (
        <TasteAnalysisSlip
          analysis={page.tasteAnalysis}
          own={own}
          name={page.name}
        />
      )}
      {page.compatibility && (
        <CompatibilitySection
          name={page.name}
          viewer={page.viewer.person}
          compatibility={page.compatibility}
        />
      )}
    </>
  )
}

/** Meu gosto's line of her Trakt connection, in the Notas (#274): whether
 * it is connected, and the way to the connection. */
function TraktStatus({ state }: { state: 'connected' | 'disconnected' }) {
  const { trakt } = PERSON.notes
  return (
    <p className="text-meta text-ink-2">
      {trakt.state(state === 'connected')} ·{' '}
      <AppLink
        href={TRAKT_PATH}
        className="text-ink underline underline-offset-3"
      >
        {trakt.link(state === 'connected')}
      </AppLink>
    </p>
  )
}

/** No Pessoa has the address's slug (#273): the route's 404. */
export function UnknownPerson() {
  const { unknown } = PERSON
  return (
    // The Pessoa route is `wide`, so the bar is: the block takes its
    // column too (#273).
    <main className="mx-auto flex max-w-[720px] flex-col gap-xl px-2xl py-3xl min-[900px]:max-w-[1040px]">
      <div className="flex flex-col gap-xs">
        <h1 className="font-display text-page-title">{unknown.title}</h1>
        <p className="max-w-[60ch] text-ink-2">{unknown.lead}</p>
      </div>
      <AppLink
        href="/pessoas"
        className={buttonClass({
          variant: 'secondary',
          className: 'self-start',
        })}
      >
        {unknown.back}
      </AppLink>
    </main>
  )
}

/** Her name (on Meu gosto, the page's name, then the name the Sessões give
 * her) and aliases; on another Pessoa's, how much the filmes knows of her
 * and the next step. What the last form did shows here only when no ficha
 * posted it (a new Pessoa). */
function PersonHeader({
  slug,
  page,
  own,
  part,
}: {
  slug: string
  page: PersonPage
  own: boolean
  /** On her own page, the part: Dados and Conta are pages of their own,
   * with their own title (#1419). */
  part: MyTastePart
}) {
  const { spot, notice, refusal } = useContext(PostedAt)
  const text = useAnswerText()
  // A form's refusal in place says what the last post did now.
  const stale = useRefusedInPlace()
  const here = spot === undefined && !stale
  return (
    <>
      <div className="flex flex-col gap-xs">
        {/* The sticker beside the h1, not in it: the heading is her name
            alone (#273). */}
        <div className="flex flex-wrap items-center gap-sm">
          <h1 className="text-display text-balance font-stretch-condensed min-[900px]:text-display-wide">
            {own ? ownTitle(part) : page.name}
          </h1>
          {!own && page.owner && <OwnerTag />}
        </div>
        {own ? (
          ownTitle(part) === PERSON.myTaste && (
            <Meta parts={[PERSON.ownName(page.name, page.aliases)]} />
          )
        ) : (
          <Summary slug={slug} page={page} />
        )}
      </div>
      {here && refusal && (
        <Alert>
          {text.refusal(refusal)}
          {refusal === 'exportar' && <DownloadAgain slug={slug} />}
        </Alert>
      )}
      {here && notice && <PlainNotice>{text.notice(notice)}</PlainNotice>}
    </>
  )
}

/** Her own page's title: Meu gosto, or the page Dados or Conta (#1419). */
const ownTitle = (part: MyTastePart) =>
  part === 'dados'
    ? PERSON.myDataPage
    : part === 'conta'
      ? PERSON.accountPage
      : PERSON.myTaste

/** After a CSV that did not come, the two downloads again, inside the
 * alert that says so (#276). */
function DownloadAgain({ slug }: { slug: string }) {
  const { notes } = PERSON
  const link = 'text-ink underline underline-offset-3'
  return (
    <span className="mt-xs block">
      {notes.retry}{' '}
      <AppLink href={imdbCsvPath(slug)} className={link}>
        {notes.retryImdb}
      </AppLink>
      {' · '}
      <AppLink href={letterboxdCsvPath(slug)} className={link}>
        {notes.retryLetterboxd}
      </AppLink>
    </span>
  )
}

/** Another Pessoa at a glance (#273): "também Quinzinho · 4 Notas · 1
 * Veto", or "falta conhecer"; what her Notas say she likes; and the one
 * next step, the page's orange button: when she has no Nota, rating what
 * she saw if a Dono keeps her (#1101) or else her history; else the open
 * questions, else a first Veto, else a film with her. */
function summaryCounts(page: PersonPage) {
  const { summary } = PERSON
  // Her scale's count, as Meu gosto and the Pessoas say it (#1230).
  const notes = page.progress?.rated ?? page.ratings?.length ?? 0
  return [
    notes > 0 ? summary.notes(notes) : null,
    page.vetoes.length > 0 ? summary.vetoes(page.vetoes.length) : null,
    page.openQuestions.length > 0
      ? summary.questions(page.openQuestions.length)
      : null,
    page.sessions.total > 0 ? summary.sessions(page.sessions.total) : null,
  ].filter((part) => part !== null)
}

function Summary({ slug, page }: { slug: string; page: PersonPage }) {
  const { summary } = PERSON
  const counts = summaryCounts(page)
  const next = nextStep(slug, page)
  const likes = likesOf(page)
  return (
    <>
      <Meta
        parts={[
          page.aliases.length > 0 ? PERSON.aliases(page.aliases) : null,
          page.childAge == null ? null : summary.child(page.childAge),
          ...(counts.length > 0 ? counts : [summary.unknown]),
        ]}
      />
      {likes && <p className="max-w-[60ch]">{likes}</p>}
      {next && <NextStep step={next[0]} href={next[1]} />}
    </>
  )
}

/** The page's one next step (#273): its label, and its button. On another
 * Pessoa's page it is the screen's velvet; in Meu gosto's glance, a ficha
 * among the page's own, it is the secondary (#1350). */
function NextStep({
  step,
  href,
  variant = 'primary',
}: {
  step: string
  href: string
  variant?: 'primary' | 'secondary'
}) {
  return (
    <div className="mt-sm flex flex-col items-start gap-xs">
      <span className="font-display text-label text-ink-2 uppercase">
        {PERSON.summary.next}
      </span>
      <AppLink href={href} className={buttonClass({ variant })}>
        {step}
      </AppLink>
    </div>
  )
}

/** A Nota from 4 of 5 (8 of 10) on is a high one, as the engine's
 * `tasteSummary` reads it. */
const HIGH_NOTE = 4

/** What her Notas say she likes (#273): her genres and directors, or,
 * when the films she liked have none, the titles of her highest Notas;
 * null when no Nota is high. */
function likesOf(page: PersonPage): string | null {
  const { summary } = PERSON
  const { genres = [], directors = [] } = page.likes ?? {}
  if (genres.length + directors.length > 0)
    return summary.likes(page.name, genres, directors)
  const titles = (page.ratings ?? [])
    .filter((r) => r.rating >= HIGH_NOTE && r.title !== null)
    .toSorted((a, b) => b.rating - a.rating)
    .slice(0, 3)
    .map((r) => r.title ?? '')
  return titles.length > 0 ? summary.liked(page.name, titles) : null
}

/** Another Pessoa's next step and where it goes (#273), or none while
 * the open questions ask. A Veto is offered only while she has none: once
 * saved, the step moves on. */
function nextStep(slug: string, page: PersonPage): [string, string] | null {
  const { steps } = PERSON.summary
  // Without an account (no Dono) and without history (#1101): someone
  // keeps her, and rates what she saw for her.
  if (page.ratings?.length === 0 && page.ratingMode && !page.imported)
    return [
      steps.rate(page.name),
      ratingModeFor(slug, page.childAge ?? undefined),
    ]
  if (page.ratings?.length === 0)
    return [steps.import(page.name), importsPath(slug, false)]
  // The open questions are the first ficha right below, with their own
  // answers: a button to them would be a second call for the same thing.
  if (page.openQuestions.length > 0) return null
  if (page.vetoes.length === 0)
    return [steps.veto(page.name), '#acrescentar-veto']
  const attendees = new URLSearchParams({
    presentes: [page.viewer.person, slug].join(','),
  })
  return [steps.ask(page.name), `/sessoes/nova?${attendees.toString()}`]
}

/** The Sessões she was in (#273): her Satisfação in words, and the latest
 * three, each a link to its page. Only once there is one. */
function SessionsWith({ page }: { page: PersonPage }) {
  const { sessions: copy } = PERSON
  const { total, recent, satisfaction } = page.sessions
  if (total === 0) return null
  return (
    <Panel
      id="sessoes"
      title={copy.title(page.name)}
      aside={String(total)}
      lead={
        satisfaction === null
          ? copy.noReaction(page.name)
          : copy.satisfaction(
              page.name,
              satisfaction.value,
              satisfaction.sessions,
            )
      }
    >
      <ul className="flex flex-col">
        {recent.map((s) => (
          <li key={s.id} className="border-rule not-first:border-t">
            <AppLink
              href={sessionPath(s.id)}
              className="flex min-h-touch flex-col justify-center gap-0.5 py-sm text-ink no-underline hover:underline"
            >
              <span className="font-semibold">
                {s.chosen === null
                  ? copy.nothingChosen
                  : (s.chosen.title ?? copy.outsideCatalog)}
              </span>
              <Meta
                parts={[
                  weekdayDate(s.date),
                  s.chosen ? copy.reaction(s.reaction) : null,
                ]}
              />
            </AppLink>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

type NotesProps = {
  slug: string
  own: boolean
  page: PersonPage
  pending: number
  trakt: TraktState
}

/** Her Notas and where they come and go: Dar notas (only on Meu gosto: the
 * screen writes for the Dono logged in), the rating mode for a Pessoa she
 * keeps below the ruler's minimum (#571), her import, and, folded, the CSVs
 * once she has a Nota. The list itself opens on demand: it can be long. */
function Notes({ slug, own, page, pending, trakt }: NotesProps) {
  const { notes } = PERSON
  const { ratings } = page
  return (
    <Panel
      id="notas"
      title={notes.title}
      aside={notesCount(page)}
      lead={notesApart(page, own)}
    >
      {pending > 0 && <Pending pending={pending} />}
      <NotesStatus page={page} own={own} />
      <NotesLinks slug={slug} own={own} page={page} />
      {trakt && <TraktStatus state={trakt} />}
      {ratings !== null && ratings.length > 0 && (
        <NotesList slug={slug} own={own} page={page} ratings={ratings} />
      )}
    </Panel>
  )
}

/** The count beside Notas: her scale's, as the glance and the Notas
 * screen say it (#923, #1044). */
function notesCount(page: PersonPage) {
  if (page.ratings === null) return undefined
  return String(page.progress?.rated ?? page.ratings.length)
}

/** Why the rest of her Notas in force are apart from her scale's. */
function notesApart(page: PersonPage, own: boolean) {
  const scale = page.progress?.rated
  if (page.ratings === null || scale === undefined) return undefined
  if (page.ratings.length - scale <= 0) return undefined
  return PERSON.notes.apart(page.ratings.length, scale, own ? null : page.name)
}

/** What her Notas say before the list: no database, none yet, and how far
 * off the prediction is for her. */
function NotesStatus({ page, own }: { page: PersonPage; own: boolean }) {
  const { notes } = PERSON
  const { ratings, predictionError } = page
  return (
    <>
      {ratings === null && <p className="text-ink-2">{notes.noDatabase}</p>}
      {ratings?.length === 0 && (
        <p className="text-ink-2">{notes.empty(own, page.name)}</p>
      )}
      {predictionError && (
        <p className="text-meta text-ink-2">
          {notes.predictionError(
            predictionError.meanAbsoluteError,
            predictionError.films,
            own ? null : page.name,
          )}
        </p>
      )}
    </>
  )
}

/** Where her Notas come from and go: Dar notas, the rating mode, the
 * Diário, the import and her Estatísticas. */
function NotesLinks({
  slug,
  own,
  page,
}: {
  slug: string
  own: boolean
  page: PersonPage
}) {
  const { notes } = PERSON
  const option = buttonClass({ variant: 'secondary' })
  // Meu gosto keeps Dar notas and the import (#1419, #1456): the Diário
  // and the Estatísticas are rows of Você, which has one door here.
  if (own)
    return (
      <div className="flex flex-wrap items-center gap-xs">
        {/* An option: the glance's next step is the page's own button. */}
        <AppLink href={RATING_MODE_PATH} className={option}>
          {notes.rate}
        </AppLink>
        <AppLink href={importsPath(slug, true)} className={option}>
          {notes.import}
        </AppLink>
      </div>
    )
  return (
    <div className="flex flex-wrap items-center gap-xs">
      {page.ratingMode && (
        <AppLink
          href={ratingModeFor(slug, page.childAge ?? undefined)}
          className={option}
        >
          {notes.ratingMode(page.name)}
        </AppLink>
      )}
      <AppLink href={importsPath(slug, own)} className={option}>
        {notes.import}
      </AppLink>
      <AppLink href={statsPath(slug)} className={option}>
        {notes.stats}
      </AppLink>
    </div>
  )
}

/** The films of her imports that wait in the queue, with the way there. */
function Pending({ pending }: { pending: number }) {
  const { notes } = PERSON
  return (
    // A plain notice, not an orange pill (#1299): orange is no state here.
    <Notice>
      <span>{notes.pending(pending)}</span>{' '}
      <AppLink
        href={QUEUE_PATH}
        className="text-fg underline underline-offset-3"
      >
        {notes.resolve}
      </AppLink>
    </Notice>
  )
}

/** Her Notas, folded: the list can be long. On Meu gosto each one can be
 * changed on Dar notas (a newer Nota is the one in force); one her file
 * holds (Dar notas, a Já visto with a Nota) can be taken out, and the one
 * it covered, if any, counts again. An imported one leaves with its
 * import (#274). */
function NotesList({
  slug,
  own,
  page,
  ratings,
}: {
  slug: string
  own: boolean
  page: PersonPage
  ratings: NonNullable<PersonPage['ratings']>
}) {
  const { notes } = PERSON
  const items = new Map(page.items?.map((item) => [item.target, item]))
  const inFile = new Set(page.seen.map((s) => s.factId))
  return (
    <FoldRow summary={notes.list}>
      <ul className="flex flex-col">
        {ratings.map((r) => {
          const item = items.get(r.filmId)
          const title = item?.title ?? r.title ?? r.filmId
          return (
            <Item
              key={r.factId}
              actions={
                <span className="flex shrink-0 items-center gap-xs">
                  {own && (
                    <AppLink
                      href={`${RATINGS_PATH}?filme=${encodeURIComponent(r.filmId)}`}
                      aria-label={notes.changeLabel(title)}
                      className={buttonClass({ variant: 'secondary' })}
                    >
                      {notes.change}
                    </AppLink>
                  )}
                  {inFile.has(r.factId) && (
                    <RemoveForm
                      slug={slug}
                      what="seen"
                      id={r.factId}
                      label={notes.removeWhat(title)}
                    />
                  )}
                </span>
              }
            >
              <FilmTitle title={title} />
              <Meta
                parts={[
                  PERSON.ratingText(r.rating),
                  shortDate(r.date),
                  (item?.derived ?? r.factId.startsWith('notas_de_episodios:'))
                    ? 'Nota calculada pelos episódios'
                    : PERSON.ratingSource(r.rating, r.source, page.name),
                ]}
              />
            </Item>
          )
        })}
      </ul>
    </FoldRow>
  )
}

/** A Nota of the rating screen is a Já visto too; the Notas list shows it,
 * so Já vistos leaves it out. The engine's `RATING_SCREEN_SOURCE`. A "Vi,
 * sem nota" of the Galeria's rating mode (#569) has no Nota: it stays. */
const SITE_RATINGS = 'notas no site'

/** The Já vistos her page lists: what she said she saw, not her Notas. */
const seenOf = (page: PersonPage) =>
  page.seen.filter((s) => s.source !== SITE_RATINGS || s.rating === null)

/** Relatos have a ficha where a form can add one or one was told: not on
 * the Dono's own page until another Dono tells something. */
const hasReports = (page: PersonPage) =>
  page.person !== page.viewer.person || page.reports.length > 0

/** The fichas of her taste with how many each holds: what Meu gosto's
 * glance and contents count. */
function tasteParts(page: PersonPage) {
  return [
    ['perguntas', PERSON.questions.title, page.openQuestions.length],
    ['vetos', PERSON.vetoes.title, page.vetoes.length],
    ['declarados', PERSON.stated.title, page.stated.length],
    ...(hasReports(page)
      ? [['relatos', PERSON.reports.title, page.reports.length] as const]
      : []),
    ['vistos', PERSON.seen.title, seenOf(page).length],
  ] as const
}

/** The one next step of Meu gosto's opening ficha, and where it leads:
 * the queue, then Notas to the goal, then the open questions, else a
 * Sessão. The connector is not here (#1044): someone who comes to log
 * films would read it as the page's main step. Dados e apps offers it. */
function nextStepOf(
  page: PersonPage,
  pending: number,
  notes: number,
  goal: number | undefined,
): readonly [string, string] {
  const { steps } = PERSON.glance
  if (pending > 0) return [steps.queue(pending), QUEUE_PATH]
  if (goal !== undefined && notes < goal) return [steps.rate, RATING_MODE_PATH]
  if (page.openQuestions.length > 0) return [steps.questions, '#perguntas']
  return [steps.ask, '/sessoes/nova']
}

/** How many Notas she has, and how many to the goal while short of it. */
function NotesCount({ notes, goal }: { notes: number; goal?: number }) {
  const { glance } = PERSON
  return (
    <p className="font-display text-step-title">
      {glance.notes(notes)}
      {goal !== undefined && notes > 0 && notes < goal && (
        <span className="font-body text-meta font-normal text-ink-2">
          {' · '}
          {glance.toGoal(notes, goal)}
        </span>
      )}
    </p>
  )
}

/** Meu gosto's opening ficha: how many Notas (and how many to the goal), what
 * they say she likes, and the one next step. What she said of her taste is
 * the row of counts under it, not a line here too (#1364). */
function Glance({
  page,
  pending,
  taste,
}: {
  page: PersonPage
  pending: number
  taste: TasteSummary | null
}) {
  const { glance } = PERSON
  // The count of her scale, as every screen says it (#923).
  const notes = page.progress?.rated ?? page.ratings?.length ?? 0
  const goal = page.progress?.needed
  const [step, href] = nextStepOf(page, pending, notes, goal)
  return (
    <Panel id="olhada" title={glance.title}>
      <NotesCount notes={notes} goal={goal} />
      {taste && taste.genres.length + taste.directors.length > 0 && (
        <p>{glance.likes(taste.genres, taste.directors)}</p>
      )}
      <NextStep step={step} href={href} variant="secondary" />
    </Panel>
  )
}

/** Meu gosto's fichas that hold something, as a row of links with how
 * many: the page is long, and the Dono comes for one of them. The Vetos,
 * Declarados and Relatos are in O que você disse (#1300). */
function Contents({ page }: { page: PersonPage }) {
  const entries = contentsOf(page)
  if (entries.length === 0) return null
  return (
    <nav aria-label={PERSON.contents}>
      <ul className="flex flex-wrap gap-xs">
        {entries.map(([id, title, n]) => (
          <li key={id}>
            <AppLink
              href={id === 'disse' ? myTastePath('disse') : `#${id}`}
              className="inline-flex min-h-touch items-center gap-xs rounded-pill border-(length:--border-width-stroke) border-rule bg-surface px-lg font-display text-control text-ink no-underline hover:bg-surface-2"
            >
              {title} <span className="text-ink-2 tabular-nums">{n}</span>
            </AppLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}

/** Gosto's row of what holds something: the fichas of this tab, and
 * what she said (Vetos, Declarados, Relatos) as one "O que você disse",
 * the tab they are in (#1419). */
function contentsOf(page: PersonPage) {
  const parts = tasteParts(page).filter(([, , n]) => n > 0)
  const said = parts
    .filter(([id]) => SAID.has(id))
    .reduce((sum, [, , n]) => sum + n, 0)
  const here: (readonly [string, string, number])[] = parts.filter(
    ([id]) => !SAID.has(id),
  )
  return said > 0 ? [...here, ['disse', PERSON.said, said] as const] : here
}

/** The fichas the Afinar fold holds. */
const REFINE = new Set(['declarados', 'relatos', 'acesso'])

/** The fichas of Meu gosto's O que você disse (#1300). */
const SAID = new Set(['vetos', 'declarados', 'relatos'])

/** What the Dono acts on, in that order (#273): the open questions (only
 * when there is one), the Vetos (always: the strongest thing she can say;
 * on Meu gosto, in O que você disse), the Já vistos without a Nota. */
function Taste({
  slug,
  page,
  vetoes = true,
}: {
  slug: string
  page: PersonPage
  vetoes?: boolean
}) {
  const { spot } = useContext(PostedAt)
  const posted = spot
  return (
    <>
      {/* Only with a question, or right after the last one left: it
          says so there. */}
      {(page.openQuestions.length > 0 || posted === 'perguntas') && (
        <OpenQuestions slug={slug} page={page} />
      )}
      {vetoes && <Vetoes slug={slug} page={page} />}
      {/* A plain slip even while empty, like the Vetos: its add fold is
          the one step to a Já visto (#273). */}
      <Seen slug={slug} page={page} />
    </>
  )
}

/** "Afinar", folded: the Declarados, Relatos, Como o app escolhe and
 * Acesso, each with how many it holds on the fold's summary. */
function Refine({
  slug,
  page,
  open,
}: {
  slug: string
  page: PersonPage
  open: boolean
}) {
  const own = page.person === page.viewer.person
  const access = !own && page.viewer.admin && page.access !== undefined
  const reports = hasReports(page)
  const refine: readonly (readonly [string, number])[] = [
    [PERSON.stated.title, page.stated.length],
    ...(reports ? [[PERSON.reports.title, page.reports.length] as const] : []),
    ...(access ? [[PERSON.access.title, 0] as const] : []),
  ]
  return (
    <FoldRow
      id="afinar"
      summary={PERSON.refine(
        refine.map(([title, n]) => (n > 0 ? `${title} (${n})` : title)),
      )}
      open={open || undefined}
    >
      <div className="grid gap-2xl min-[900px]:grid-cols-2 min-[900px]:items-start">
        <RefineParts slug={slug} page={page} />
      </div>
    </FoldRow>
  )
}

/** The Declarados, the Relatos and, for an admin on another Pessoa's page,
 * the Acesso: inside Afinar's fold there, with the way to her Como o app
 * escolhe, and in Meu gosto's O que você disse (#1300). */
function RefineParts({ slug, page }: Part) {
  const own = page.person === page.viewer.person
  const access = !own && page.viewer.admin && page.access !== undefined
  return (
    <>
      {!own && <ChoiceSettingsRow page={page} />}
      <div className="flex min-w-0 flex-col gap-2xl">
        <Statements
          slug={slug}
          kind="stated"
          own={own}
          items={page.stated}
          source={PERSON.stated.source}
        />
        {hasReports(page) && (
          <Statements
            slug={slug}
            kind="report"
            own={own}
            items={page.reports}
            source={own ? null : PERSON.reports.source(page.viewer.name)}
          />
        )}
        {access && <Access slug={slug} page={page} />}
      </div>
    </>
  )
}

type Part = { slug: string; page: PersonPage }

/** The way to Como o app escolhe, where the elo weights took the place of
 * the Ajustes (#1300): hers on Meu gosto, another Pessoa's on her page.
 * The link is its own line after the text, which an inline 44px link
 * broke around (#1456). */
function ChoiceSettingsRow({ page }: { page: PersonPage }) {
  const own = page.person === page.viewer.person
  const { choice } = PERSON
  return (
    <div className="flex flex-col items-start">
      <p className="text-meta text-pretty text-ink-2">
        {own ? choice.ownText : choice.text(page.name)}
      </p>
      <AppLink
        href={own ? CHOICE_PATH : choicePathOf(page.person)}
        className="inline-flex min-h-touch items-center text-meta text-ink underline underline-offset-3"
      >
        {choice.link}
      </AppLink>
      <AppLink
        href={audioProfilePathOf(own ? undefined : page.person)}
        className="inline-flex min-h-touch items-center text-meta text-ink underline underline-offset-3"
      >
        Ajustar reprodução
      </AppLink>
    </div>
  )
}

/** How many a ficha holds, on its stub. */
const countOf = (items: readonly unknown[]) => String(items.length)

/** Each open question: one tap says whether she likes what it asks about
 * ("Curte", "Não curte"), which becomes a Declarado; "Pular" leaves it for
 * later; a longer answer opens in words. */
function OpenQuestions({ slug, page }: Part) {
  const { questions } = PERSON
  return (
    <Panel
      id="perguntas"
      title={questions.title}
      aside={countOf(page.openQuestions)}
    >
      <SpotStatus id="perguntas" />
      <Items empty={questions.empty}>
        {page.openQuestions.map((q) => (
          <Question key={q.factId} slug={slug} name={page.name} q={q} />
        ))}
      </Items>
    </Panel>
  )
}

type OpenQuestion = PersonPage['openQuestions'][number]

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** One tap's answer to a question: "Curte" or "Não curte". */
function QuickAnswer({
  slug,
  q,
  reaction,
}: {
  slug: string
  q: OpenQuestion
  reaction: 'like' | 'dislike'
}) {
  const { questions } = PERSON
  const about = q.label ?? null
  const like = reaction === 'like'
  return (
    <ActionForm
      values={{
        pergunta: q.factId,
        texto: like
          ? questions.likesText(about)
          : questions.dislikesText(about),
        reacao: q.subject?.startsWith('Q') === true ? reaction : undefined,
      }}
      slug={slug}
      action="responder"
      className="flex"
      label={`${like ? questions.likes : questions.dislikes}: ${q.text}`}
    >
      <Submit className="">
        {like ? questions.likes : questions.dislikes}
      </Submit>
    </ActionForm>
  )
}

/** An open question: the quick answers, "Pular" and, folded, the answer
 * in words. */
function Question({
  slug,
  name,
  q,
}: {
  slug: string
  name: string
  q: OpenQuestion
}) {
  const { questions } = PERSON
  return (
    <Item>
      {/* The engine words it as a phrase ("o Quim curte…?"): here it
          starts the line. */}
      <span>{sentence(q.text)}</span>
      <Meta parts={[questions.skips(q.skips), shortDate(q.date)]} />
      <div className="mt-sm flex flex-col gap-sm">
        <div className="flex flex-wrap gap-xs">
          <QuickAnswer slug={slug} q={q} reaction="like" />
          <QuickAnswer slug={slug} q={q} reaction="dislike" />
          <ActionForm
            values={{
              texto: q.text,
              assunto: q.subject ? q.subject : undefined,
            }}
            slug={slug}
            action="pular"
            className="flex"
            busy={questions.skipping}
          >
            <Submit className="" aria-label={`${questions.skip}: ${q.text}`}>
              {questions.skip}
            </Submit>
          </ActionForm>
        </div>
        <LongAnswer slug={slug} name={name} q={q} />
      </div>
    </Item>
  )
}

/** The answer in words, folded, with the reaction when the question is
 * about an entity. */
function LongAnswer({
  slug,
  name,
  q,
}: {
  slug: string
  name: string
  q: OpenQuestion
}) {
  const { questions } = PERSON
  return (
    <FoldRow summary={questions.answer}>
      <ActionForm
        values={{ pergunta: q.factId }}
        slug={slug}
        action="responder"
        label={`${questions.answer}: ${q.text}`}
      >
        <ActionTextField
          name="texto"
          label={questions.answerText(name)}
          required
        />
        {q.subject?.startsWith('Q') === true && (
          <SelectField
            name="reacao"
            label={PERSON.reaction}
            hint={q.label ?? q.subject ?? undefined}
            options={REACTION_OPTIONS}
          />
        )}
        <Submit variant="commit">{PERSON.save}</Submit>
      </ActionForm>
    </FoldRow>
  )
}

function Vetoes({ slug, page }: Part) {
  const { vetoes } = PERSON
  const refused = useRefusedField('vetos')
  const editingIn = useEditingIn()
  return (
    <Panel id="vetos" title={vetoes.title} aside={countOf(page.vetoes)}>
      <SpotStatus id="vetos" />
      <TopList items={page.vetoes} spot="vetos" empty={vetoes.empty}>
        {page.vetoes.map((v) => (
          <EditableItem
            key={v.factId}
            slug={slug}
            what="veto"
            id={v.factId}
            label={v.text}
            context={[PERSON.plainLabel(v.label), shortDate(v.date)]}
            form={<VetoFields v={v} groups={page.tagGroups} />}
          >
            <span>“{v.text}”</span>
            <Meta parts={[PERSON.plainLabel(v.label), ...dates(v)]} />
          </EditableItem>
        ))}
      </TopList>
      {!editingIn(page.vetoes) && (
        <FoldRow
          id="acrescentar-veto"
          summary={vetoes.add}
          open={refused !== null || undefined}
        >
          <ActionForm
            slug={slug}
            action="vetar"
            label={vetoes.add}
            problem={refused}
          >
            <ActionTextField
              name="texto"
              label={vetoes.text}
              hint={vetoes.textHint}
              placeholder={vetoes.placeholder}
            />
            <TargetField
              name="alvo"
              label={PERSON.target}
              scope="all"
              groups={page.tagGroups}
            />
            {/* Below a rule, apart from the group pills (#273). */}
            <div className="border-t border-rule pt-xl">
              {/* The page's next step holds the velvet (#2731). */}
              <Submit variant="commit">{vetoes.save}</Submit>
            </div>
          </ActionForm>
        </FoldRow>
      )}
    </Panel>
  )
}

/** Where a Declarado or Relato lives: her file, an import or a Feedback. */
function originOf(kind: 'stated' | 'report', s: Statement) {
  if (s.factId.startsWith(kind === 'stated' ? 'declarados:' : 'relatos:'))
    return 'file'
  return s.factId.startsWith('feedback:')
    ? PERSON.fromFeedback
    : PERSON.imported
}

/** What the Declarado is about, in words, its title the link to the film
 * or entity (the id stays behind it): "sobre O Farol de Areia", "ama
 * Lia Couto", "só menciona a tag “chuva”". */
function StatementTarget({ s }: { s: Statement }) {
  if (s.target === null) return null
  const reaction = s.reaction
    ? PERSON.reactions[s.reaction as Reaction]
    : PERSON.about
  // A film stays in the app; an entity leaves for the Wikidata.
  const away = !s.target.startsWith('tt')
  return (
    <span className="text-meta text-ink-2">
      {reaction}{' '}
      <AppLink
        href={PERSON.targetUrl(s.target)}
        {...(away && { target: '_blank', rel: 'noreferrer' })}
        className="text-ink underline decoration-rule underline-offset-3 hover:decoration-ink"
      >
        {PERSON.plainLabel(s.label ?? s.target)}
      </AppLink>
    </span>
  )
}

function Statements({
  slug,
  kind,
  own,
  items,
  source,
}: {
  slug: string
  kind: 'stated' | 'report'
  /** Meu gosto: the lead speaks to her. */
  own: boolean
  items: readonly Statement[]
  /** The source the engine writes when the form gives none; null for no
   * form. */
  source: string | null
}) {
  const { name } = useContext(PostedAt)
  const copy = kind === 'stated' ? PERSON.stated : PERSON.reports
  const id = kind === 'stated' ? 'declarados' : 'relatos'
  const refused = useRefusedField(id)
  const editingIn = useEditingIn()
  return (
    <Panel
      id={id}
      title={copy.title}
      aside={countOf(items)}
      lead={own ? copy.ownLead : copy.lead(name)}
    >
      <SpotStatus id={id} />
      <TopList items={items} spot={id} empty={copy.empty}>
        {items.map((s) => (
          <StatementItem key={s.factId} slug={slug} kind={kind} s={s} />
        ))}
      </TopList>
      {source !== null && !editingIn(items) && (
        <AddStatement
          slug={slug}
          kind={kind}
          source={source}
          refused={refused}
        />
      )}
    </Panel>
  )
}

/** A Declarado or Relato: its text, Força, target and source; "Tirar"
 * when it came by a form, the file's word when it did not. */
function StatementItem({
  slug,
  kind,
  s,
}: {
  slug: string
  kind: 'stated' | 'report'
  s: Statement
}) {
  const origin = originOf(kind, s)
  const body = (
    <>
      <span>{PERSON.statementText(s.text)}</span>
      <span className="flex flex-wrap items-center gap-x-sm gap-y-2xs">
        <span className="inline-flex items-center gap-xs text-meta text-ink-2">
          {/* The dots, and the Força in words for the screen reader only
              (DESIGN.md, #1419). */}
          <StrengthMark strength={s.strength} />
        </span>
        <StatementTarget s={s} />
        <Meta parts={[...dates(s), PERSON.sourceText(s.source)]} />
      </span>
    </>
  )
  if (origin !== 'file')
    return (
      <Item
        actions={
          <span className="flex shrink-0 flex-col items-end gap-2xs text-right">
            <span className="font-display text-label text-ink-2 uppercase">
              {origin}
            </span>
            <span className="text-meta text-ink-2">
              {PERSON.edit.readOnly(origin === PERSON.fromFeedback)}
            </span>
          </span>
        }
      >
        {body}
      </Item>
    )
  return (
    <EditableItem
      slug={slug}
      what={kind}
      id={s.factId}
      label={s.text}
      context={[statementAbout(s), shortDate(s.date)]}
      form={<StatementFields s={s} />}
    >
      {body}
    </EditableItem>
  )
}

/** The form that adds a Declarado or a Relato, folded. */
function AddStatement({
  slug,
  kind,
  source,
  refused,
}: {
  slug: string
  kind: 'stated' | 'report'
  source: string
  refused: FieldProblem | null
}) {
  const copy = kind === 'stated' ? PERSON.stated : PERSON.reports
  const hint = useSourceHint(source)
  return (
    <FoldRow summary={copy.add} open={refused !== null || undefined}>
      <ActionForm
        slug={slug}
        action={kind === 'stated' ? 'declarar' : 'relatar'}
        label={copy.add}
        problem={refused}
      >
        <ActionTextField name="texto" label={PERSON.text} required />
        <TargetField
          name="alvo"
          label={PERSON.statementTarget}
          hint={PERSON.targetHint}
          scope="all"
        />
        <SelectField
          name="reacao"
          label={PERSON.reaction}
          options={REACTION_OPTIONS}
        />
        <ActionTextField name="fonte" label={PERSON.source} hint={hint} />
        <Submit variant="commit">{PERSON.save}</Submit>
      </ActionForm>
    </FoldRow>
  )
}

function Seen({ slug, page }: Part) {
  const { seen } = PERSON
  const refused = useRefusedField('vistos')
  const editingIn = useEditingIn()
  const hint = useSourceHint(seen.source)
  const items = seenOf(page)
  return (
    <Panel id="vistos" title={seen.title} aside={countOf(items)}>
      <SpotStatus id="vistos" />
      <TopList items={items} spot="vistos" empty={seen.empty}>
        {items.map((s) => (
          <EditableItem
            key={s.factId}
            slug={slug}
            what="seen"
            id={s.factId}
            label={s.title}
            context={[s.title, shortDate(s.date)]}
            form={<SeenFields s={s} />}
          >
            <AppLink
              href={PERSON.targetUrl(s.film)}
              className="text-ink underline decoration-rule underline-offset-3 hover:decoration-ink"
            >
              {s.title}
            </AppLink>
            <Meta
              parts={[
                s.rating === null ? null : PERSON.ratingText(s.rating),
                ...dates(s),
                s.rating === null
                  ? PERSON.sourceText(s.source)
                  : PERSON.ratingSource(s.rating, s.source),
              ]}
            />
          </EditableItem>
        ))}
      </TopList>
      {!editingIn(items) && (
        <FoldRow summary={seen.add} open={refused !== null || undefined}>
          <ActionForm
            slug={slug}
            action="visto"
            label={seen.add}
            problem={refused}
          >
            <TargetField name="filme" label={PERSON.film} scope="films" />
            <RatingScale
              name="nota"
              formValue={(n) => `${n}/10`}
              none={PERSON.noRating}
            />
            <ActionTextField name="fonte" label={PERSON.source} hint={hint} />
            <Submit variant="commit">{PERSON.save}</Submit>
          </ActionForm>
        </FoldRow>
      )}
    </Panel>
  )
}

/** Up to this many items of a list show open; the rest fold behind "Ver
 * todos" (#1230, #1364): with each row's Editar and Tirar, hundreds of them
 * ran thousands of pixels. */
const LIST_OPEN = 5

/** A ficha's list, its first five open and the rest folded, the fold open
 * when one of those is being edited or was just saved, or the ficha's form
 * just came back (`spot`). */
function TopList({
  items,
  spot,
  empty,
  children,
}: {
  items: readonly { factId: string }[]
  spot: string
  empty: string
  children: ReactNode[]
}) {
  const editingIn = useEditingIn()
  const { saved } = useContext(Editing)
  const { spot: posted } = useContext(PostedAt)
  if (children.length <= LIST_OPEN)
    return <Items empty={empty}>{children}</Items>
  const rest = items.slice(LIST_OPEN)
  const open =
    editingIn(rest) ||
    rest.some((item) => item.factId === saved) ||
    posted === spot
  return (
    <>
      <Items empty={empty}>{children.slice(0, LIST_OPEN)}</Items>
      <FoldRow summary={PERSON.seeAll(items.length)} open={open || undefined}>
        <Items empty={empty}>{children.slice(LIST_OPEN)}</Items>
      </FoldRow>
    </>
  )
}

/** A step that asks first (#273): the button opens what it does and the
 * confirm, as an import's Tirar. */
function Confirm({
  open,
  warning,
  children,
}: {
  open: string
  warning: string
  children: ReactNode
}) {
  return (
    <details className="group">
      <summary
        className={buttonClass({
          variant: 'secondary',
          className:
            'list-none group-open:border-2 group-open:border-ink group-open:bg-surface-2 [&::-webkit-details-marker]:hidden',
        })}
      >
        {open}
      </summary>
      <div className="mt-sm flex max-w-[360px] flex-col gap-sm rounded-field bg-surface-2 p-lg">
        <p className="text-meta">{warning}</p>
        {children}
      </div>
    </details>
  )
}

/** The Acesso section of a Pessoa's page (#166), for an admin only: give
 * her a Google e-mail and she is a Dono; take it away, after a confirm,
 * and her next request is refused. Not on Meu gosto: her own access never
 * leaves from here. */
function Access({ slug, page }: { slug: string; page: PersonPage }) {
  const { access } = page
  if (!page.viewer.admin || access === undefined) return null
  const copy = PERSON.access
  return (
    <Panel id="acesso" title={copy.title} lead={copy.lead(page.name)}>
      <SpotStatus id="acesso" />
      {page.owner ? (
        <>
          <p>{copy.owner(access.email)}</p>
          <Confirm open={copy.revoke} warning={copy.revokeWarning(page.name)}>
            <ActionForm
              slug={slug}
              action="tirar-acesso"
              label={copy.revoke}
              busy={copy.revoking}
            >
              <Submit>{copy.revokeConfirm(page.name)}</Submit>
            </ActionForm>
          </Confirm>
        </>
      ) : (
        <>
          <p>{copy.none}</p>
          <ActionForm slug={slug} action="dar-acesso" label={copy.grant}>
            <ActionTextField
              type="email"
              name="email"
              label={copy.email}
              defaultValue={access.email ?? undefined}
              required
            />
            <p className="text-meta text-ink-2">{copy.testUsers}</p>
            <Submit>{copy.grant}</Submit>
          </ActionForm>
        </>
      )}
    </Panel>
  )
}

/** "Remover Pessoa" (#273), folded at the bottom of another Pessoa's
 * page: for one made by mistake, the fold says what goes and holds the
 * confirm. A Dono, a Pessoa in a Session or one with an import stays, and
 * the fold says why instead. */
function RemovePerson({ slug, page }: { slug: string; page: PersonPage }) {
  const copy = PERSON.removePerson
  const { spot } = useContext(PostedAt)
  const why = page.owner
    ? copy.owner(page.name)
    : page.sessions.total > 0
      ? copy.sessions(page.name, page.sessions.total)
      : page.imported
        ? copy.imported(page.name)
        : null
  return (
    <FoldRow
      id="remover-pessoa"
      summary={copy.title}
      open={spot === 'remover-pessoa' || undefined}
    >
      <div className="flex flex-col gap-md">
        <SpotStatus id="remover-pessoa" />
        {why === null ? (
          <>
            <p className="text-meta text-ink-2">
              {copy.lead(page.name)} {copy.warning(page.name)}
            </p>
            <ActionForm
              slug={slug}
              action="remover-pessoa"
              label={copy.open(page.name)}
              busy={copy.busy}
            >
              <Submit>{copy.confirm(page.name)}</Submit>
            </ActionForm>
          </>
        ) : (
          <p className="text-meta text-ink-2">{why}</p>
        )}
      </div>
    </FoldRow>
  )
}

// --- editing an item in place (#330) ------------------------------------------

type Editable = 'stated' | 'report' | 'veto' | 'seen'
type Veto = PersonPage['vetoes'][number]
type SeenItem = PersonPage['seen'][number]

const CLOSED = {
  open: null,
  closed: null,
  dirty: false,
  held: 0,
  warned: false,
} as const

type EditState = {
  /** The item open for editing: one at a time. */
  open: string | null
  /** The one just closed, whose "Editar" takes the focus back. */
  closed: string | null
  /** The open form has changes: leaving it would lose them. */
  dirty: boolean
  /** Bumped when leaving was refused for that: the form takes the focus
   * back. */
  held: number
  /** The form says why, until the next change in it. */
  warned: boolean
}

const Editing = createContext<{
  state: EditState
  /** The item an edit just saved (`?item=`). */
  saved?: string
  /** Opens an item; with changes in the open one, holds it instead. */
  open: (id: string) => void
  /** Closes the open item, changes or not (Cancelar, a post that went). */
  close: () => void
  /** Esc: closes the open item unless it has changes. */
  leave: () => void
  touch: () => void
  /** Whether another item may act now: not while the open one has
   * changes, which it says. */
  free: (id: string) => boolean
}>({
  state: CLOSED,
  open: () => {},
  close: () => {},
  leave: () => {},
  touch: () => {},
  free: () => true,
})

function EditingItem({
  initial,
  saved,
  children,
}: {
  initial?: string
  saved?: string
  children: ReactNode
}) {
  const [state, setState] = useState<EditState>({
    ...CLOSED,
    open: initial ?? null,
  })
  const close = () => setState((was) => ({ ...CLOSED, closed: was.open }))
  const hold = (was: EditState) => ({
    ...was,
    held: was.held + 1,
    warned: true,
  })
  const holding = (id: string) =>
    state.open !== null && state.dirty && state.open !== id
  return (
    <Editing.Provider
      value={{
        state,
        saved,
        open: (id) =>
          setState((was) =>
            was.open !== null && was.dirty && was.open !== id
              ? hold(was)
              : { ...CLOSED, open: id, closed: was.open },
          ),
        close,
        leave: () =>
          setState((was) =>
            was.dirty ? hold(was) : { ...CLOSED, closed: was.open },
          ),
        touch: () =>
          setState((was) =>
            was.dirty && !was.warned
              ? was
              : { ...was, dirty: true, warned: false },
          ),
        free: (id) => {
          if (!holding(id)) return true
          setState(hold)
          return false
        },
      }}
    >
      {children}
    </Editing.Provider>
  )
}

/** Whether one of a ficha's items is open for editing: its add form stays
 * out of the way meanwhile, not to read as the same form. */
function useEditingIn() {
  const { open } = useContext(Editing).state
  return (items: readonly { factId: string }[]) =>
    open !== null && items.some((item) => item.factId === open)
}

/** An item's date, and the day of its last edit when it has one. */
const dates = (item: { date: string; edited?: string }) => [
  unbroken(shortDate(item.date)),
  item.edited === undefined
    ? null
    : unbroken(PERSON.edit.on(shortDate(item.edited))),
]

/** A date that does not break across lines: "editado 27 nov 2026" whole. */
const unbroken = (text: string) => text.replaceAll(' ', '\u00a0')

const itemAnchor = (id: string) => `item-${id.replace(':', '-')}`

/** An item of her file: its lines with "Editar" and "Tirar" beside them,
 * or, open, the form that corrects it in its place. Just saved, it says so
 * beside its actions. */
function EditableItem({
  slug,
  what,
  id,
  label,
  context,
  form,
  children,
}: {
  slug: string
  what: Editable
  id: string
  label: string
  /** What the open form keeps of the item's line, under its heading. */
  context: readonly (string | null)[]
  /** The form's fields, filled with what the item says. */
  form: ReactNode
  children: ReactNode
}) {
  const editing = useContext(Editing)
  const [asking, setAsking] = useState(false)
  if (editing.state.open === id)
    return (
      <EditForm slug={slug} what={what} id={id} label={label} context={context}>
        {form}
      </EditForm>
    )
  return (
    <Item
      id={itemAnchor(id)}
      actions={
        <span className="flex shrink-0 flex-wrap items-center gap-xs">
          {editing.saved === id && !asking && (
            <span
              role="status"
              className="inline-flex items-center gap-2xs font-display text-row-title text-ink motion-safe:animate-stick"
            >
              <InlineIcon name="check" className="size-[18px]" />
              {PERSON.edit.saved}
            </span>
          )}
          {!asking && <EditOpen id={id} label={label} />}
          <RemoveForm
            slug={slug}
            what={what}
            id={id}
            label={label}
            onAsking={setAsking}
            mayAsk={() => editing.free(id)}
            quiet
          />
        </span>
      }
    >
      {children}
    </Item>
  )
}

/** The first field a person types in, in the open item. */
const firstField = (item: HTMLElement | null) =>
  // A scale's chosen radio, not its first one ("sem Nota").
  item?.querySelector<HTMLElement>(
    'input:not([type=hidden]):not([type=radio]), input[type=radio]:checked, select, textarea',
  ) ?? null

const LINK = buttonClass({ variant: 'quiet' })

/** "Editar": opens the item's form. Before the JavaScript, a link the
 * server opens it for (`?editar=`). A small text button, as "Tirar"
 * beside it (#1456). */
function EditOpen({ id, label }: { id: string; label: string }) {
  const hydrated = useHydrated()
  const editing = useContext(Editing)
  const button = useRef<HTMLButtonElement>(null)
  const back = editing.state.closed === id && editing.state.open === null
  useEffect(() => {
    if (back) button.current?.focus()
  }, [back])
  if (!hydrated)
    return (
      <AppLink
        href={`?editar=${encodeURIComponent(id)}#${itemAnchor(id)}`}
        aria-label={PERSON.edit.label(label)}
        className={ROW_ACTION}
      >
        {PERSON.edit.open}
      </AppLink>
    )
  return (
    <button
      ref={button}
      type="button"
      aria-label={PERSON.edit.label(label)}
      onClick={() => editing.open(id)}
      className={ROW_ACTION}
    >
      {PERSON.edit.open}
    </button>
  )
}

/** The open item: which one it is, then its form, filled, with "Gravar"
 * and "Cancelar". The first field takes the focus, and takes it back when
 * leaving was held for its changes; Esc leaves a form without them. */
function EditForm({
  slug,
  what,
  id,
  label,
  context,
  children,
}: {
  slug: string
  what: Editable
  id: string
  label: string
  context: readonly (string | null)[]
  children: ReactNode
}) {
  const editing = useContext(Editing)
  const { held, warned } = editing.state
  const item = useRef<HTMLLIElement>(null)
  // Opened (held 0), and each time leaving was held: the first field.
  useEffect(() => {
    if (held >= 0) firstField(item.current)?.focus()
  }, [held])
  return (
    <li
      ref={item}
      id={itemAnchor(id)}
      className="scroll-mt-2xl border-rule py-sm not-first:border-t"
    >
      <ActionForm
        values={{ tipo: what, id: id }}
        slug={slug}
        action="editar"
        label={PERSON.edit.label(label)}
        onDone={editing.close}
        className="flex flex-col gap-xl rounded-field border-2 border-ink p-lg min-[480px]:p-xl"
      >
        <div className="flex flex-col gap-2xs">
          <p className="font-display text-row-title">
            {PERSON.edit.heading(PERSON.edit.kinds[what])}
          </p>
          <Meta parts={context} />
        </div>
        {warned && <Alert>{PERSON.edit.held}</Alert>}

        <div
          className="flex flex-col gap-xl"
          onInput={editing.touch}
          onChange={editing.touch}
          onKeyDown={editKeys(editing.leave)}
        >
          {children}
        </div>
        <EditButtons id={id} close={editing.close} />
      </ActionForm>
    </li>
  )
}

/** Ctrl or ⌘ with Enter saves, from any field; Esc leaves, except in the
 * target search, where it closes the results. */
const editKeys = (leave: () => void) => (event: KeyboardEvent<HTMLElement>) => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault()
    event.currentTarget.closest('form')?.requestSubmit()
    return
  }
  if (event.key !== 'Escape') return
  const field = event.target
  if (field instanceof HTMLInputElement && field.type === 'search') return
  event.preventDefault()
  leave()
}

/** Salvar, and Cancelar: a button once hydrated, a link before. */
function EditButtons({ id, close }: { id: string; close: () => void }) {
  const hydrated = useHydrated()
  return (
    <span className="flex flex-wrap items-center gap-lg">
      <Submit variant="commit">{PERSON.save}</Submit>
      {hydrated ? (
        <button type="button" onClick={close} className={LINK}>
          {PERSON.edit.cancel}
        </button>
      ) : (
        <AppLink href={`?#${itemAnchor(id)}`} className={LINK}>
          {PERSON.edit.cancel}
        </AppLink>
      )}
    </span>
  )
}

/** What a Declarado is about, as its line says it: "ama Sofia Rangel". */
const statementAbout = (s: Statement) =>
  s.target === null
    ? null
    : `${s.reaction ? PERSON.reactions[s.reaction as Reaction] : PERSON.about} ${PERSON.plainLabel(s.label ?? s.target)}`

/** The target the search shows picked: the item's, with its label. */
const targetOf = (id: string | null, label: string | null): Target | null =>
  id === null ? null : { id, label: PERSON.plainLabel(label ?? id) }

/** A Declarado's or a Relato's fields, as the add form has them. */
function StatementFields({ s }: { s: Statement }) {
  return (
    <>
      <ActionTextField
        name="texto"
        label={PERSON.text}
        required
        defaultValue={s.text}
      />
      <TargetField
        name="alvo"
        label={PERSON.statementTarget}
        hint={PERSON.targetHint}
        scope="all"
        initial={targetOf(s.target, s.label)}
      />
      <SelectField
        name="reacao"
        label={PERSON.reaction}
        options={REACTION_OPTIONS}
        defaultValue={s.reaction ?? ''}
      />
      <ActionTextField
        name="fonte"
        label={PERSON.source}
        hint={PERSON.edit.sourceHint}
        defaultValue={s.source}
      />
    </>
  )
}

/** A Veto to an id or to a tag group, which the pills mark. */
const isId = (target: string) => /^(?:tt|Q)\d+$/.test(target)

function VetoFields({
  v,
  groups,
}: {
  v: Veto
  groups: PersonPage['tagGroups']
}) {
  const { vetoes } = PERSON
  return (
    <>
      <ActionTextField
        name="texto"
        label={vetoes.text}
        hint={vetoes.textHint}
        defaultValue={v.text}
      />
      <TargetField
        name="alvo"
        label={PERSON.target}
        scope="all"
        groups={groups}
        initial={isId(v.target) ? targetOf(v.target, v.label) : null}
        initialGroup={isId(v.target) ? '' : v.target}
      />
    </>
  )
}

/** A Já visto's Nota and Fonte; its film stays, said above them. */
function SeenFields({ s }: { s: SeenItem }) {
  return (
    <>
      <p className="flex flex-col gap-2xs">
        <span className="font-display text-field-label">{PERSON.film}</span>
        <span>{s.title}</span>
        <span className="text-meta text-ink-2">{PERSON.edit.filmFixed}</span>
      </p>
      <RatingScale
        name="nota"
        formValue={(n) => `${n}/10`}
        defaultValue={s.rating === null ? null : Math.round(s.rating * 2)}
        none={PERSON.noRating}
      />
      <ActionTextField
        name="fonte"
        label={PERSON.source}
        hint={PERSON.edit.sourceHint}
        defaultValue={s.source}
      />
    </>
  )
}

/** A Pessoa's imports, whether she is the Dono looking at them and, on
 * the app, what the page knows of her Trakt (#269). */
export type PersonImportsView = PersonImports & {
  own: boolean
  traktLink?: Omit<TraktLinkView, 'user'>
  /** Her Listas, on her own page: each one's Letterboxd CSV, on Levar
   * daqui (#1301, #1421). */
  lists?: readonly ExportList[]
}

/** The public username her last Trakt read used, `@nome`, if any. */
const traktUser = (page: PersonImports) =>
  page.imports
    .filter((record) => record.kind === 'trakt-api')
    .map((record) => record.original)
    .findLast((original) => original.startsWith('@')) ?? null

/** What the last action did: the notice and its counts. */
export type ImportDoneView = {
  notice: ImportNotice
  /** Fatos in (or out, for a removal). */
  facts: number
  /** What her Notas list sees (#274): films with a first Nota, seen for
   * the first time, whose Nota changed (the first few by name), that kept
   * theirs, and that came into her watchlist. */
  ratings: number
  seen: number
  changed?: number
  changes?: readonly ChangedRating[]
  repeated?: number
  watchlist?: number
  outside?: number
}

/** A Pessoa's imports (`importsPath`). The page asks where her Notas come
 * from, one row per source, each opening its own steps, one at a time
 * (#1421): the guided Letterboxd flow (#270: the data page, the ZIP once,
 * the profile after), Trakt, and the other sites with any CSV (IMDb,
 * Simkl, Netflix and the TV Time backup, told apart by what the file
 * holds). Once something came in, what came in goes first (#274): the
 * counts in her words, the films that wait for her in the queue, the
 * files, then the sources; right after an import, the sources fold under
 * "Importar mais" (#1421). Levar daqui is linked once, at the foot. A
 * refusal shows under the
 * form that was sent (`refusedIn`), with its field marked. Every form is
 * a plain POST (the upload multipart) that comes back here; with the
 * JavaScript, by `fetch`, without a reload (#240). `page` is `'unknown'`
 * when no Pessoa has the slug, null when the engine cannot run on this
 * server. */
export function PersonImportsScreen({
  slug,
  page,
  done,
  refusal,
  refusedIn,
  opened,
  previewCsv,
  sagas,
}: {
  slug: string
  page: PersonImportsView | 'unknown' | null
  done?: ImportDoneView
  refusal?: ImportRefusal
  refusedIn?: FormName
  /** The source row a card of the Guia de início opens (#1512). */
  opened?: ImportSource
  /** "Outro CSV"'s preview (#645); without it, the page has no mapper. */
  previewCsv?: CsvPreviewer
  sagas?: ReactNode
}) {
  const own = typeof page === 'object' && page?.own === true
  const name = typeof page === 'object' && page !== null ? page.name : slug
  const { feedback, onAnswer } = usePostedFeedback()
  // From the Hoje guide, back to Hoje (#1039).
  const back = useBack({
    href: personPath(slug, own),
    label: COPY.back(name, own),
  })
  return (
    <PostAnswers onAnswer={onAnswer}>
      <Screen
        title={COPY.title(name, own)}
        lead={
          typeof page === 'object' && page !== null
            ? COPY.lead(name, own)
            : undefined
        }
        back={back}
      >
        {page === null || page === 'unknown' ? (
          <Alert>{page === null ? COPY.unavailable : COPY.unknown}</Alert>
        ) : (
          <ImportsPage
            slug={slug}
            page={page}
            done={done}
            refusal={refusal}
            refusedIn={refusedIn}
            opened={opened}
            feedback={feedback}
            previewCsv={previewCsv}
            sagas={sagas}
          />
        )}
      </Screen>
    </PostAnswers>
  )
}

type ImportsPageProps = {
  slug: string
  page: PersonImportsView
  done?: ImportDoneView
  refusal?: ImportRefusal
  refusedIn?: FormName
  opened?: ImportSource
  feedback: Ref<HTMLDivElement>
  previewCsv?: CsvPreviewer
  sagas?: ReactNode
}

/** The page of a Pessoa there is: the head, the feedback of the last post
 * and, once something came in, the results before the forms. */
function ImportsPage({
  slug,
  page,
  done,
  refusal,
  refusedIn,
  opened,
  feedback,
  previewCsv,
  sagas,
}: ImportsPageProps) {
  const inForm = refusal ? refusedForm(refusal, refusedIn) : undefined
  /** The refusal of `form`, when it is the one refused. */
  const refusedOf = (form: FormName) => (inForm === form ? refusal : undefined)
  const sources = (
    <Sources
      slug={slug}
      page={page}
      refusedOf={refusedOf}
      opened={opened}
      feedback={inForm ? feedback : undefined}
      previewCsv={previewCsv}
    />
  )
  return (
    <>
      <PageFeedback
        refusal={inForm ? undefined : refusal}
        done={done}
        feedback={feedback}
        notes={`${personPath(slug, page.own)}#notas`}
      />
      {page.imports.length > 0 && <Results slug={slug} page={page} />}
      {/* Right after an import, the result and its queue are the page;
          the sources wait folded (#1421). */}
      {done ? (
        <FoldRow summary={COPY.sources.more}>{sources}</FoldRow>
      ) : (
        sources
      )}
      {sagas}
      {page.imports.length > 0 && <Files slug={slug} page={page} />}
      <AppLink
        href={exportPath(slug, page.own)}
        className={buttonClass({
          variant: 'secondary',
          className: 'self-start',
        })}
      >
        {COPY.sources.toExport}
        <RowArrow />
      </AppLink>
    </>
  )
}

/** The refusal no form owns and the notice of what the last post did.
 * When the import replaced a Nota, the way to her Notas, to change it
 * back (#274). */
function PageFeedback({
  refusal,
  done,
  feedback,
  notes,
}: {
  refusal?: ImportRefusal
  done?: ImportDoneView
  feedback: Ref<HTMLDivElement>
  notes: string
}) {
  if (!refusal && !done) return null
  return (
    <div ref={feedback}>
      {refusal && <Alert>{COPY.refusals[refusal]}</Alert>}
      {done && (
        <Notice tone="ok">
          {COPY.notices[done.notice](done)}
          {(done.changed ?? 0) > 0 && (
            <>
              {' '}
              <AppLink
                href={notes}
                className="text-ink underline underline-offset-3"
              >
                {COPY.changedLink}
              </AppLink>
            </>
          )}
        </Notice>
      )}
    </div>
  )
}

type Refused = (form: FormName) => ImportRefusal | undefined

/** Which source row a refused form opens. */
type Row = 'letterboxd' | 'trakt' | 'outro'

const SOURCE_OF: Readonly<Record<FormName, Row>> = {
  letterboxd: 'letterboxd',
  perfil: 'letterboxd',
  trakt: 'trakt',
  'trakt-zip': 'trakt',
  outro: 'outro',
  csv: 'outro',
}

/** Which source row a card of the Guia de início opens (#1512), and the
 * site whose "Como baixar" opens in it. */
const ROW_OF: Readonly<Record<ImportSource, { row: Row; service?: string }>> = {
  letterboxd: { row: 'letterboxd' },
  trakt: { row: 'trakt' },
  imdb: { row: 'outro', service: 'IMDb' },
  netflix: { row: 'outro', service: 'Netflix' },
  tvtime: { row: 'outro', service: 'TV Time' },
  simkl: { row: 'outro', service: 'Simkl' },
  csv: { row: 'outro' },
}

type SourcesProps = {
  slug: string
  page: PersonImportsView
  refusedOf: Refused
  opened?: ImportSource
  feedback?: Ref<HTMLDivElement>
  previewCsv?: CsvPreviewer
}

/** "De onde vêm as suas notas?" (#1421): one row per source, each opening
 * its own steps, one at a time; the one whose form came back refused
 * opens. */
function Sources({
  slug,
  page,
  refusedOf,
  opened,
  feedback,
  previewCsv,
}: SourcesProps) {
  const { sources } = COPY
  const refused = (Object.keys(SOURCE_OF) as FormName[]).find(
    (form) => refusedOf(form) !== undefined,
  )
  // A refused form opens its row; else the source a guide card named.
  const asked = opened === undefined ? undefined : ROW_OF[opened]
  const open = refused === undefined ? asked?.row : SOURCE_OF[refused]
  const csvRefused = refusedOf('csv')
  const traktRefused = refusedOf('trakt')
  return (
    <section
      aria-labelledby="de-onde"
      className="flex flex-col gap-xs rounded-card border border-rule bg-surface p-xl"
    >
      <h2 id="de-onde" className="font-display text-title">
        {sources.title(page.name, page.own)}
      </h2>
      <div ref={feedback} className="flex flex-col">
        <FoldRow
          name="fonte"
          summary={sources.letterboxd}
          rule={false}
          open={open === 'letterboxd'}
        >
          <LetterboxdGuide slug={slug} page={page} refusedOf={refusedOf} />
        </FoldRow>
        <FoldRow name="fonte" summary={sources.trakt} open={open === 'trakt'}>
          {/* One Trakt slip (#274): the account or the profile, the ZIP
              folded under them. */}
          <TraktSync
            slug={slug}
            name={page.name}
            own={page.own}
            link={{
              ...(page.traktLink ?? { available: false, connected: false }),
              user: traktUser(page),
            }}
            refusal={traktRefused && COPY.refusals[traktRefused]}
            zip={<TraktZip slug={slug} refused={refusedOf('trakt-zip')} />}
            zipOpen={refusedOf('trakt-zip') !== undefined}
            inFold
          />
        </FoldRow>
        <FoldRow name="fonte" summary={sources.other} open={open === 'outro'}>
          <OtherSites
            slug={slug}
            refused={refusedOf('outro')}
            guide={refused === undefined ? asked?.service : undefined}
          />
          {previewCsv && (
            <CsvMapper
              slug={slug}
              preview={previewCsv}
              refused={csvRefused && COPY.refusals[csvRefused]}
              plain
            />
          )}
        </FoldRow>
      </div>
    </section>
  )
}

const actionOf = (slug: string, form?: FormName) =>
  `/importar/${encodeURIComponent(slug)}/acao${form ? `?de=${form}` : ''}`

/** A form of this page: a POST, multipart when it sends a file, by `fetch`
 * once the JavaScript is in (#240). `form` names it in the action, so a
 * refusal comes back to it. `children` see whether its post is running. */
function ImportForm({
  values,
  slug,
  action,
  form,
  label,
  upload = false,
  children,
}: {
  values?: Record<string, string | undefined>
  slug: string
  action: string
  form?: FormName
  label?: string
  upload?: boolean
  children: (busy: boolean) => ReactNode
}) {
  return (
    <ValidatedForm
      submit={importActionSubmit}
      values={{ ...values, acao: action }}
      action={actionOf(slug, form)}
      upload={upload}
      label={label}
      className="flex flex-col gap-xl"
    >
      {(busy) => <>{children(busy)}</>}
    </ValidatedForm>
  )
}

type PersonImportsPart = { slug: string; page: PersonImports }

/** "Tirar" opens, under the file, what goes with it and the confirm. */
function RemoveImport({
  slug,
  file,
  original,
  gone,
}: {
  slug: string
  file: string
  original: string
  gone: SourceFilms | null
}) {
  const { files } = COPY
  return (
    <details className="group shrink-0">
      <summary
        aria-label={files.removeLabel(original)}
        className={buttonClass({
          variant: 'secondary',
          className:
            'list-none group-open:border-2 group-open:border-ink group-open:bg-surface-2 [&::-webkit-details-marker]:hidden',
        })}
      >
        {files.remove}
      </summary>
      <div className="mt-sm flex max-w-[300px] flex-col gap-sm rounded-field bg-surface-2 p-lg">
        <p className="text-meta">{files.removeWarning(gone)}</p>
        <ImportForm values={{ arquivo: file }} slug={slug} action="remover">
          {(busy) => (
            <>
              <Button
                type="submit"
                variant="secondary"
                disabled={busy}
                className="self-start"
              >
                <BusyLabel
                  busy={busy}
                  label={files.removeConfirm}
                  pending={files.removeBusy}
                />
              </Button>
            </>
          )}
        </ImportForm>
      </div>
    </details>
  )
}

/** The site whose films a kind of import gives, counted in `films`. */
const SITE_OF: Readonly<Record<string, FilmSource>> = {
  trakt: 'trakt',
  'trakt-api': 'trakt',
  imdb: 'imdb',
  simkl: 'simkl',
  tvtime: 'tvtime',
  netflix: 'netflix',
}

/** What removing the import takes from her films (#348): her films of its
 * site, when it is her one file of the site; null when another file may
 * have the same films, or its site is Letterboxd's, which go by the
 * resolution. */
const goneWith = (page: PersonImports, kind: string) => {
  const site = SITE_OF[kind]
  if (site === undefined) return null
  const files = page.imports.filter((record) => SITE_OF[record.kind] === site)
  return files.length === 1 ? page.films[site] : null
}

function Files({ slug, page }: PersonImportsPart) {
  const { files } = COPY
  return (
    <Panel
      id="arquivos"
      title={files.title}
      aside={String(page.imports.length)}
      lead={files.lead}
    >
      <Items empty="">
        {page.imports.map((record) => (
          <Item
            key={record.file}
            actions={
              <RemoveImport
                slug={slug}
                file={record.file}
                original={record.original}
                gone={goneWith(page, record.kind)}
              />
            }
          >
            <span className="font-display text-row-title">
              <Breakable
                text={
                  record.kind === 'letterboxd-rss'
                    ? (rssUser(record.original) ?? record.original)
                    : record.original
                }
              />
            </span>
            <Meta
              parts={[
                files.kind(record.kind, record.original),
                files.on(record.date),
              ]}
            />
          </Item>
        ))}
      </Items>
    </Panel>
  )
}

const total = (counts: Readonly<Record<string, number>>) =>
  Object.values(counts).reduce((a, b) => a + b, 0)

/** The films of her export that wait in the queue, on the card stock,
 * with the way to them: the one next step (#1363). From another Pessoa's
 * page, the queue knows whose (`?de=`) and its back pill comes back here
 * (#274). */
function Waiting({
  report,
  queue,
}: {
  report: PersonImports['letterboxd']
  queue: string
}) {
  const { results } = COPY
  return (
    <div className="flex flex-col gap-md rounded-field bg-surface-2 p-lg text-ink">
      <p className="text-meta">{results.queuedLead}</p>
      <ul className="flex flex-col gap-2xs text-meta">
        {report.queue.map((item) => (
          <li key={item.id}>
            {item.year === null ? item.name : `${item.name} (${item.year})`}
          </li>
        ))}
      </ul>
      <AppLink
        href={queue}
        className={buttonClass({
          variant: 'secondary',
          className: 'self-start border-transparent',
        })}
      >
        {results.toQueue}
        <RowArrow />
      </AppLink>
    </div>
  )
}

/** Whose films the resolution holds: the TV Time backup's go through the
 * same one as Letterboxd's (#300). */
function resolvedFrom(page: PersonImports): Resolved {
  const kinds = new Set(page.imports.map(({ kind }) => kind))
  const letterboxd = kinds.has('letterboxd') || kinds.has('letterboxd-rss')
  // Only another CSV's titles went through it (#645), or only Netflix's
  // (#644).
  if (kinds.has('csv') && !letterboxd && !kinds.has('tvtime')) return 'csv'
  if (kinds.has('netflix') && !letterboxd && !kinds.has('tvtime'))
    return 'netflix'
  if (!kinds.has('tvtime')) return 'letterboxd'
  return kinds.has('letterboxd') || kinds.has('letterboxd-rss')
    ? 'both'
    : 'tvtime'
}

/** Her Letterboxd (and TV Time) films: what came in, what was left out
 * (which, and why) and what waits, in one unit with the way to the queue. */
function LetterboxdResult({
  report,
  from,
  queue,
}: {
  report: PersonImports['letterboxd']
  from: Resolved
  queue: string
}) {
  const { results } = COPY
  const outside = report.discardedItems.map((item) => ({
    key: item.id,
    name: item.name,
    year: item.year,
    reason: item.reason,
  }))
  return (
    <div className="flex flex-col gap-lg">
      <h3 className="font-display text-step-title-small">
        {results.letterboxd(report.films, from)}
      </h3>
      {/* One sentence, only the counts there are: a "0 achados" read
          as nothing found (#1363). */}
      <p className="text-ink">
        {results.summary({
          found: total(report.resolved),
          outside: total(report.discarded),
          queued: report.queued,
        })}
      </p>
      {report.queued > 0 && <Waiting report={report} queue={queue} />}
      <LeftOut films={outside} />
    </div>
  )
}

/** A film an import left out: its name (or the id it named), its year
 * and why. */
type LeftOutView = {
  key: string
  name: string
  year: number | null
  reason: string | null
}

/** "Ver os N deixados de fora", folded, each film with why (#348: every
 * site, not only Letterboxd). Nothing when none was left out. */
function LeftOut({ films }: { films: readonly LeftOutView[] }) {
  if (films.length === 0) return null
  return (
    <FoldRow summary={COPY.results.seeOutside(films.length)}>
      <ul className="flex flex-col gap-2xs text-meta">
        {films.map((film) => (
          <li key={film.key}>
            <span className="font-semibold">
              {film.year === null ? film.name : `${film.name} (${film.year})`}
            </span>
            {film.reason && (
              <span className="text-ink-2"> · {film.reason}</span>
            )}
          </li>
        ))}
      </ul>
    </FoldRow>
  )
}

/** The latest import of a kind, if any. */
const latest = (page: PersonImports, kind: string) =>
  page.imports.findLast((record) => record.kind === kind)

/** A source kept in sync (#274): what it reads, when, and the way to read
 * it now. The Trakt one is read at each new Session; the Letterboxd
 * profile when she asks. */
function SyncStatus({
  who,
  how,
  date,
  children,
}: {
  who: string
  how: string
  date: string
  children?: ReactNode
}) {
  const { sync } = COPY.results
  return (
    <div className="flex flex-wrap items-center justify-between gap-sm">
      <Meta parts={[who, how, sync.last(date)]} />
      {children}
    </div>
  )
}

const SITES = [
  ['trakt', 'Trakt'],
  ['imdb', 'IMDb'],
  ['simkl', 'Simkl'],
  ['tvtime', 'TV Time'],
  ['csv', 'Outro CSV'],
  ['netflix', 'Netflix'],
] as const

/** One line per other site that gave a film or left one out, counted by
 * film as its notice counts them (#274), with the films it left out
 * (#348). */
function resultLines(page: PersonImportsView) {
  return SITES.filter(([site]) => {
    const { rated, seen, watchlist } = page.films[site]
    return rated + seen + watchlist + page.leftOut[site].length > 0
  }).map(([site, name]) => ({
    line: COPY.results.site(name, page.films[site]),
    leftOut: page.leftOut[site].map((film) => ({
      key: `${film.id ?? ''}:${film.name ?? ''}`,
      name: film.name ?? film.id ?? '',
      year: film.year,
      reason: COPY.results.notInCatalog,
    })),
  }))
}

/** Her own Trakt, not connected while the site reads Trakt (#274): the
 * recommended way, said here too once the forms fold away. */
function TraktOff() {
  const { results } = COPY
  return (
    <div className="flex flex-wrap items-center justify-between gap-sm">
      <Meta parts={[results.traktOff]} />
      <AppLink
        href={TRAKT_PATH}
        className={buttonClass({
          variant: 'secondary',
          className: 'self-start',
        })}
      >
        {results.traktConnect}
        <RowArrow />
      </AppLink>
    </div>
  )
}

/** The Letterboxd profile kept in sync: when it was read and "Ler agora",
 * the same verb as Trakt's row (#274). */
function RssSync({
  slug,
  own,
  rss,
}: {
  slug: string
  own: boolean
  rss: NonNullable<ReturnType<typeof latest>>
}) {
  const { sync } = COPY.results
  const user = rssUser(rss.original)
  return (
    <SyncStatus who={user ?? rss.original} how={sync.rss} date={rss.date}>
      {user !== null && (
        <ImportForm
          values={{ usuario: user, consentimento: own ? undefined : 'sim' }}
          slug={slug}
          action="rss"
          form="perfil"
          label={sync.rssLabel(user)}
        >
          {(busy) => (
            <>
              <Submit disabled={busy}>
                <BusyLabel
                  busy={busy}
                  label={sync.now}
                  pending={COPY.rss.busy}
                />
              </Submit>
            </>
          )}
        </ImportForm>
      )}
    </SyncStatus>
  )
}

/** What the imports gave, first on the page once there is any: Letterboxd
 * with its queue, then one line per other site that gave something; the
 * sources kept in sync say when they were read (#274). */
function Results({ slug, page }: { slug: string; page: PersonImportsView }) {
  const { results } = COPY
  const lines = resultLines(page)
  const letterboxd = page.letterboxd.films > 0 || page.letterboxd.queued > 0
  if (!letterboxd && lines.length === 0) return null
  const rss = latest(page, 'letterboxd-rss')
  const traktApi = latest(page, 'trakt-api')
  const traktOff =
    page.own && page.traktLink?.available === true && !page.traktLink.connected
  return (
    <Panel id="resultado" title={results.title}>
      {letterboxd && (
        <LetterboxdResult
          report={page.letterboxd}
          from={resolvedFrom(page)}
          queue={
            page.own
              ? QUEUE_PATH
              : `${QUEUE_PATH}?de=${encodeURIComponent(slug)}`
          }
        />
      )}
      {rss && <RssSync slug={slug} own={page.own} rss={rss} />}
      {lines.length > 0 && (
        <div
          className={`flex flex-col gap-xs ${letterboxd ? 'border-t border-rule pt-lg' : ''}`}
        >
          <p className="text-meta text-ink-2">{results.siteLead}</p>
          <ul className="flex flex-col gap-xs">
            {lines.map(({ line, leftOut }) => (
              <li key={line} className="flex flex-col gap-xs">
                <span className="font-display text-step-title-small">
                  {line}
                </span>
                <LeftOut films={leftOut} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {traktApi && (
        <SyncStatus
          who={traktApi.original}
          how={results.sync.trakt}
          date={traktApi.date}
        >
          {page.traktLink?.available && (
            <TraktReadNow
              slug={slug}
              label={results.sync.now}
              name={results.sync.traktLabel}
            />
          )}
        </SyncStatus>
      )}
      {traktOff && <TraktOff />}
    </Panel>
  )
}

/** A step of the guided flow: its number in a ring, as the home's guide
 * marks a step to do, its title and what it holds. */
function Step({
  n,
  title,
  children,
}: {
  n: number
  title: string
  children: ReactNode
}) {
  return (
    <li className="flex gap-md py-lg first:pt-0 last:pb-0 [&+li]:border-t [&+li]:border-rule">
      <span
        aria-hidden="true"
        className="grid size-7 shrink-0 place-items-center rounded-round border-(length:--border-width-stroke) border-ink font-display text-price-compact text-ink"
      >
        {n}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-sm">
        <h3 className="flex min-h-7 items-center font-display text-step-title-small">
          {title}
        </h3>
        {children}
      </div>
    </li>
  )
}

/** The guided Letterboxd flow (#270): Letterboxd lets no other site into
 * the account, so the page walks her through its data page, takes the ZIP
 * for the whole history, and keeps it current from the public profile.
 * Its upload is the screen's one orange button. */
function LetterboxdGuide({
  slug,
  page,
  refusedOf,
}: {
  slug: string
  page: PersonImportsView
  refusedOf: Refused
}) {
  const { letterboxd: guide } = COPY
  return (
    <Section
      id="letterboxd"
      title={guide.title}
      lead={guide.lead}
      plain
      titleHidden
    >
      <ol className="flex flex-col">
        <Step n={1} title={guide.open.title}>
          <p className="text-evidence text-ink-2">{guide.open.text}</p>
          <AppLink
            href={guide.open.href}
            target="_blank"
            rel="noreferrer"
            className={buttonClass({
              variant: 'secondary',
              className: 'self-start',
            })}
          >
            {guide.open.link}
            <RowArrow />
          </AppLink>
        </Step>
        <Step n={2} title={guide.export.title}>
          <p className="text-evidence text-ink-2">{guide.export.text}</p>
        </Step>
        <Step n={3} title={guide.send.title}>
          <LetterboxdUpload slug={slug} refused={refusedOf('letterboxd')} />
        </Step>
        <Step n={4} title={guide.profile.title}>
          <p className="text-evidence text-ink-2">
            {guide.profile.text(lastProfile(page) !== null)}
          </p>
          <Rss slug={slug} page={page} refused={refusedOf('perfil')} />
        </Step>
      </ol>
    </Section>
  )
}

/** The ZIP of her Letterboxd export. Its button is the guide's one velvet
 * once a ZIP is picked, quiet before (#1282). */
function LetterboxdUpload({
  slug,
  refused,
}: {
  slug: string
  refused?: ImportRefusal
}) {
  const { letterboxd: guide, picker } = COPY
  const [picked, setPicked] = useState(false)
  return (
    <ImportForm
      slug={slug}
      action="arquivo"
      form="letterboxd"
      label={guide.send.title}
      upload
    >
      {(busy) => (
        <>
          <FilePicker
            name="arquivo"
            label={guide.send.file}
            accept=".zip,application/zip"
            extensions={['.zip']}
            wrongType={guide.send.wrongType}
            copy={picker}
            error={refused && COPY.refusals[refused]}
            onPick={(file) => setPicked(file !== null)}
          />
          <Button
            type="submit"
            variant={picked ? 'primary' : 'secondary'}
            className="self-start"
            disabled={busy}
          >
            <BusyLabel
              busy={busy}
              label={guide.send.submit}
              pending={guide.send.busy}
            />
          </Button>
        </>
      )}
    </ImportForm>
  )
}

/** The Trakt ZIP: its steps and its upload, inside the Trakt slip. It
 * posts like the other sites' upload: the server tells Trakt by what the
 * ZIP holds. */
function TraktZip({
  slug,
  refused,
}: {
  slug: string
  refused?: ImportRefusal
}) {
  const { trakt, picker } = COPY
  return (
    <div className="flex flex-col gap-lg">
      <ol className="flex list-decimal flex-col gap-2xs pl-3xl text-evidence">
        {trakt.steps.map((step, index) => (
          <li key={step}>
            {index === 0 ? (
              <AppLink
                href={trakt.href}
                target="_blank"
                rel="noreferrer"
                className="underline underline-offset-3"
              >
                {step}
              </AppLink>
            ) : (
              step
            )}
          </li>
        ))}
      </ol>
      <ImportForm
        slug={slug}
        action="arquivo"
        form="trakt-zip"
        label={trakt.file}
        upload
      >
        {(busy) => (
          <>
            <FilePicker
              name="arquivo"
              label={trakt.file}
              accept=".zip,application/zip"
              extensions={['.zip']}
              wrongType={trakt.wrongType}
              copy={picker}
              error={refused && COPY.refusals[refused]}
            />
            <Submit disabled={busy}>
              <BusyLabel
                busy={busy}
                label={trakt.submit}
                pending={trakt.busy}
              />
            </Submit>
          </>
        )}
      </ImportForm>
    </div>
  )
}

/** The IMDb and Simkl files and the TV Time backup: how to get each one,
 * folded, and one upload; the server tells the site by what the file
 * holds (a Trakt ZIP sent here goes in too). */
function OtherSites({
  slug,
  refused,
  guide,
}: {
  slug: string
  refused?: ImportRefusal
  /** The site whose "Como baixar" opens (#1512). */
  guide?: string
}) {
  const { other, picker } = COPY
  return (
    <Section id="outros" title={other.title} lead={other.lead} plain>
      <ServiceGuides open={guide} />
      <ImportForm
        slug={slug}
        action="arquivo"
        form="outro"
        label={other.title}
        upload
      >
        {(busy) => (
          <>
            <FilePicker
              name="arquivo"
              label={other.file}
              accept=".zip,application/zip,.csv,text/csv,.json,application/json"
              extensions={['.zip', '.csv', '.json']}
              wrongType={other.wrongType}
              copy={picker}
              error={refused && COPY.refusals[refused]}
            />
            <Submit disabled={busy}>
              <BusyLabel
                busy={busy}
                label={other.submit}
                pending={other.busy}
              />
            </Submit>
          </>
        )}
      </ImportForm>
    </Section>
  )
}

/** The latest Letterboxd profile she read, `@nome`, if any. */
const lastProfile = (page: PersonImports) =>
  page.imports
    .filter((record) => record.kind === 'letterboxd-rss')
    .map((record) => rssUser(record.original))
    .findLast((user) => user !== null) ?? null

/** The Letterboxd profile's public diary, the way to keep the ZIP's
 * history current. Once a profile was read, one tap reads it again ("Ler
 * agora", with the yes given then); the field for another one, which
 * asks for the yes again, folds under it. The server reads the user out of
 * a name, an @name or the profile's address. Another Pessoa's diary needs
 * her yes; on the Dono's own page there is nothing to ask. */
function Rss({
  slug,
  page,
  refused,
}: {
  slug: string
  page: PersonImportsView
  refused?: ImportRefusal
}) {
  const { rss } = COPY
  const last = lastProfile(page)
  const consent = !page.own && <Consent name={page.name} />
  const field = (
    <ImportForm slug={slug} action="rss" form="perfil" label={rss.title}>
      {(busy) => (
        <>
          <UserField refused={refused} />
          {consent}
          <Submit disabled={busy}>
            <BusyLabel busy={busy} label={rss.submit} pending={rss.busy} />
          </Submit>
        </>
      )}
    </ImportForm>
  )
  if (last === null) return field
  return (
    <div className="flex flex-col gap-md">
      <ImportForm
        values={{ usuario: last, consentimento: page.own ? undefined : 'sim' }}
        slug={slug}
        action="rss"
        form="perfil"
        label={rss.update(last)}
      >
        {(busy) => (
          <>
            <Submit disabled={busy}>
              <BusyLabel
                busy={busy}
                label={rss.update(last)}
                pending={rss.busy}
              />
            </Submit>
          </>
        )}
      </ImportForm>
      <FoldRow summary={rss.other} open={refused !== undefined}>
        {field}
      </FoldRow>
    </div>
  )
}

/** Another Pessoa's yes to reading her diary. */
function Consent({ name }: { name: string }) {
  return (
    <label className="flex min-h-touch cursor-pointer items-start gap-md rounded-field bg-surface-2 p-lg">
      <input
        type="checkbox"
        name="consentimento"
        value="sim"
        required
        className="mt-0.5 size-5 shrink-0 accent-ink"
      />
      <span>{COPY.rss.consent(name)}</span>
    </label>
  )
}

/** The profile's name, marked with the server's refusal of the last post
 * when it was the profile's. */
function UserField({ refused }: { refused?: ImportRefusal }) {
  const { rss } = COPY
  const id = useId()
  return (
    <div className="flex flex-col gap-xs">
      <FieldLabel label={rss.user} hint={rss.userHint}>
        <input
          type="text"
          name="usuario"
          required
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={refused ? true : undefined}
          aria-describedby={refused ? id : undefined}
          className={FIELD}
        />
      </FieldLabel>
      {refused && (
        <p
          id={id}
          role="alert"
          className="flex items-start gap-2xs text-meta text-ink"
        >
          <Icon name="alert" className="mt-px size-4 shrink-0" />
          {COPY.refusals[refused]}
        </p>
      )}
    </div>
  )
}
