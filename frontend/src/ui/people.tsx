import { reportFailure, TOLD } from '@filmes/finder/failure-report'
import { MAL_EXPORT, SERVICES_WORDS } from '@filmes/finder/service-connections'
import { Input } from './shadcn/input'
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
import { type ShowDone } from '#/content/person-action'
import { CHOICE_PATH, choicePathOf } from '#/content/choice-form'
import { FAVORITES_MAX, type TypedPerson } from '#/content/person-form'
import {
  isPersonCreateRefusal,
  type PersonCreateRefusal,
} from '#/content/new-person-search'
import {
  type FieldProblem,
  type PersonNotice,
  type PersonRefusal,
} from '#/content/person-search'
import { audioProfilePathOf, myProfilePathOf } from '@filmes/finder/settings'
import type { PersonEntry, PersonPage } from '#/platform/people'
import {
  type PeopleRefusal,
  rateFromHref,
  ratingModeFor,
  refusedForm,
  type ChangedRating,
  type ImportForm as FormName,
  type ImportNotice,
  type ImportRefusal,
  type OpenedSource,
} from '#/content/gallery-search'
import { SERVICES_QUERY_KEY, servicePath } from '#/content/connected-services'
import { scoreScales } from '@filmes/finder/transfer'
import {
  animeNumbers,
  isGzip,
  unpackAnimeXml,
  MAX_UPLOAD_BYTES,
  type CsvPreviewer,
} from '#/content/import-form'
import {
  personPath,
  myTastePath,
  type MyTastePart,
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
import { buttonClass } from './ds/button-class'
import {
  PEOPLE,
  PERSON,
  PERSON_NAME,
  MY_START,
  PERSON_CHILD_AGE,
  CHOICE,
} from './account-labels'
import {
  Alert,
  Disclosure,
  PlainNotice,
  PostFailed,
  Submit,
  ActionTextField,
  ActionForm,
  ActionForms,
  RemoveForm,
  SelectField,
  useRefusedInPlace,
} from './person-parts'
import { Item, Items, Section } from './section-parts'
import { Meta } from './meta-line'
import { OwnerTag } from './owner-tag'
import { FavoritesEditor } from './favorites-editor'
import { siteFavorites } from './favorites-source'
import { PROFILE_WORDS } from '@filmes/finder/profile-words'
import { Breakable } from './ds/breakable'
import { RowArrow } from './ds/row-arrow'
import { cx } from './ds/cx'
import { Halves } from './ds/halves'
import { Screen } from './ds/page-head'
import { BESIDE } from './ds/page-title'
import { Panel } from './ds/panel'
import { VirtualGrid } from './ds/virtual-grid'
import { useSearchCovers } from './search-covers'
import { ScreenBackLink } from './ds/screen-back-link'
import type { SetupView } from '#/platform/sessions'
import { ConnectorBody, CopyAddress, StepList } from './home-guide'
import { guideSteps, isSkipped } from './home-setup'
import type {
  Keeper,
  FilmSource,
  PersonImports,
  SourceFilms,
} from '@filmes/engine'
import { FoldRow } from './ds/fold-row'
import { SERVICE_NAMES, type ServiceId } from '@filmes/engine/service-ids'
import { ServiceEntry } from './service-page'
import { LinkList, LinkRow } from './ds/link-list'
import {
  Rated,
  CompatibilityPart,
  TasteGroups,
  TastePart,
} from './taste-sections'
import { TASTE_WORDS } from '@filmes/finder/taste-words'
import { FavoritePosters } from './favorite-posters'
import { seenText } from '@filmes/finder/seen-words'
import { TargetField, type Target } from './film-lookup'
import { useHydrated, useRouter } from '@tanstack/react-router'
import type { PushSettingsView } from '#/platform/push'
import type { ShowsView } from '#/platform/film-page'
import { ShowProgress } from './stale-sessions'
import { InlineIcon, InlineIcon as Icon } from './ds/icons'
import { Notice } from './ds/notice'
import { SETTINGS_BACK, YOU_BACK, shortDate, weekdayDate } from './dates'
import { TAB_LANDINGS } from './tab-landings'
import { DERIVED_RATING } from '@filmes/finder/show-parts'
import { StarScale } from './ds/star-scale'
import { ClaimLinkRow } from './login'
import { MyDataDownload, DeleteAccountLink, PushSettings } from './my-data'
import { FilmCover, FilmTitle } from './ds/film-cover'
import { importActionSubmit, animeListMutation } from '#/content/import-actions'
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
import { Checkbox } from './shadcn/checkbox'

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
  const aliases = aliasesOf(entry.aliases, mine)
  const hint = [
    mine ? PEOPLE.myTaste : null,
    aliases.length > 0 ? PEOPLE.aliases(aliases) : null,
    entry.childAge === undefined ? null : PEOPLE.child(entry.childAge),
    ...knownOf(entry),
  ].filter((part) => part !== null)
  return (
    <li className="not-first:border-t not-first:border-line">
      <LinkRow
        item={{
          href: personPath(entry.person, mine),
          label: entry.name,
          hint: hint.join(' · '),
          aside: entry.owner && <OwnerTag />,
        }}
      />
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
    <Screen
      beside
      title={PEOPLE.title}
      lead={PEOPLE.lead}
      back={{ href: '/amigos', label: TAB_LANDINGS.friends.title }}
    >
      {gone && <Alert>{PEOPLE.gone[gone]}</Alert>}
      {removed && <PlainNotice>{PEOPLE.removed}</PlainNotice>}
      {!people ? (
        <Alert>{PEOPLE.unavailable}</Alert>
      ) : people.length === 0 ? (
        <p className="text-fg-2">{PEOPLE.empty}</p>
      ) : (
        <ul
          className="overflow-hidden rounded-md border border-line bg-raised"
          aria-label={PEOPLE.title}
        >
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
      {/* The Casas are groups of Pessoas (#487): a row after them, not the
          page's first action (#2834). */}
      <LinkList items={[{ href: HOUSEHOLDS_PATH, label: 'Casas' }]} />
    </Screen>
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

/** "É Dono", in shadcn's Checkbox (#273, #2747). */
function OwnerBox({ checked }: { checked: boolean | undefined }) {
  return (
    <label className="flex min-h-control cursor-pointer items-center gap-2.5">
      <Checkbox name="dono" value="sim" defaultChecked={checked} />
      <span className="font-semibold">{PEOPLE.create.owner}</span>
    </label>
  )
}

/** "Acrescentar Pessoa": it posts by `fetch` (#235). A refusal shows in
 * place, over what was typed, and the new Pessoa's page opens without
 * reloading. */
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
        className="group/new flex flex-col gap-3.5"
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
        {/* A Dono's e-mail, only once "É Dono" is marked: CSS
            alone (#273). */}
        <div className="hidden flex-col gap-3.5 group-has-checked/new:flex">
          <ActionTextField
            name="email"
            type="email"
            label={create.email}
            hint={create.emailHint}
            defaultValue={typed.email}
            {...fieldProps('email')}
          />
          {admin && (
            <p className="text-caption text-fg-2">{create.testUsers}</p>
          )}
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
  /** The field the server refused. */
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
      className="flex flex-col gap-2.5"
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
    <div className="flex flex-col gap-2 border-b border-line pb-3">
      <h3 className="text-title-s">{PERSON_NAME.guide}</h3>
      <p className="text-body-m text-fg-2">{PERSON_NAME.guideLead}</p>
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
      {done && <p className="text-body-m">{connector.done}</p>}
      <div className="flex flex-wrap items-center gap-1.5">
        <CopyAddress url={url} label={MY_START.copyAddress} />
      </div>
    </Panel>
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
        className="flex flex-col gap-2.5"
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

const FAVORITES = {
  lead: 'Até 4 filmes, séries ou animes, na ordem escolhida. Não mexem na Recomendação.',
  empty: 'Nenhum Favorito ainda.',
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

// Favoritos on the Pessoa page (#660): up to 4 titles she picked, in her order, as posters (#2834). "Editar Favoritos" folds the
// editor (`favorites-editor.tsx`), the one her Perfil opens in a sheet (#2984). Meu gosto has none (#2985); a Pessoa
// someone keeps has no Perfil, so her page keeps it.

function FavoritesSlip({
  slug,
  favorites,
}: {
  slug: string
  favorites: PersonPage['favorites']
}) {
  const router = useRouter()
  /** Its titles are read only once she opens it. */
  const [editing, setEditing] = useState(false)
  return (
    <Panel
      id="favoritos"
      title={PROFILE_WORDS.favorites.title}
      aside={`${favorites.length}/${FAVORITES_MAX}`}
      lead={FAVORITES.lead}
    >
      {favorites.length === 0 ? (
        <p className="text-fg-2">{FAVORITES.empty}</p>
      ) : (
        <FavoritePosters favorites={favorites} />
      )}
      <FoldRow
        summary={PROFILE_WORDS.favorites.editLabel}
        onOpen={() => setEditing(true)}
      >
        {editing && (
          <FavoritesEditor
            slug={slug}
            favorites={favorites}
            source={siteFavorites(slug, () => void router.invalidate())}
          />
        )}
      </FoldRow>
    </Panel>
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
      <div className="flex flex-col gap-2.5">
        {status}
        <p className="text-body-m text-fg-2">{KEEPERS.lead}</p>
        <ul className="flex flex-col gap-2">
          {keepers.map((keeper) => (
            <li
              key={keeper.person}
              className="flex flex-wrap items-start justify-between gap-2"
            >
              <span className="min-h-control content-center">
                {keeper.name}
              </span>
              <details className="group">
                <summary
                  className={buttonClass({
                    variant: 'secondary',
                    className:
                      'list-none group-open:border-2 group-open:border-fg [&::-webkit-details-marker]:hidden',
                  })}
                >
                  {KEEPERS.remove}
                </summary>
                <div className="mt-2 flex max-w-[360px] flex-col gap-2 rounded-md bg-sunken p-3">
                  <p className="text-caption">{KEEPERS.warning(keeper.name)}</p>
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
  const { name, spot, problem, own } = useContext(PostedAt)
  return {
    notice: (notice: PersonNotice) =>
      // Her own page lists no Já visto: what left is a Nota (#2985).
      (own && spot === 'vistos' && notice === 'removido'
        ? PERSON.notes.removed
        : undefined) ??
      noticeIn(spot, notice) ??
      PERSON.notices(name)[notice],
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

const MY_TASTE_BACK = { href: myTastePath('gosto'), label: PERSON.myTaste }

type PersonScreenProps = {
  slug: string
  page: PersonPage | 'unknown' | null
  notice?: PersonNotice
  refusal?: PersonRefusal
  spot?: string
  problem?: FieldProblem
  /** Meu gosto's part of the setup guide; only on her own page. */
  start?: MyStart
  /** On Meu gosto, the films of her imports that wait in the queue. */
  pending?: number
  /** On Meu gosto, the switch of her Perfil (#594); none without a Conta. */
  profile?: ReactNode
  /** Meu gosto's "Seus dados" with what the page adds (#642). */
  myData?: ReactNode
  /** On Meu gosto, "Avisos neste aparelho" (#582): her browsers, null
   * when the engine could not read them. */
  push?: PushSettingsView | null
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
 * glance and the setup guide's leftovers (`start`). Every form
 * posts by `fetch` and reloads the page in place (`ActionForm`); the ficha
 * that posted it (`spot`, `#<spot>`) says what happened (`notice`,
 * `refusal`, the refused field in `problem`). `page` is null when the engine cannot run
 * on this server. */
export function PersonScreen({
  slug,
  page,
  notice,
  refusal,
  spot,
  problem,
  start,
  pending = 0,
  profile,
  myData,
  push,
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
    <main className="mx-auto flex max-w-page flex-col gap-section bg-canvas px-gutter pt-2 font-ui text-fg min-[900px]:max-w-wide min-[900px]:pt-6">
      {banner}
      {shown === null ? (
        <>
          <ScreenBackLink back={backOf(own, tab)} />
          <Alert>{PERSON.unavailable}</Alert>
        </>
      ) : (
        <PostedAt.Provider
          value={{ spot, notice, refusal, problem, name: shown.name, own }}
        >
          <ActionForms name={shown.name}>
            <EditingItem saved={saved}>
              <div
                className={
                  own && BESIDE_PARTS.has(tab) ? BESIDE_TITLE : 'contents'
                }
              >
                <PersonHeader slug={slug} page={shown} own={own} part={tab} />
                <PersonColumns
                  slug={slug}
                  page={shown}
                  own={own}
                  tab={tab}
                  start={start}
                  pending={pending}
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
              </div>
            </EditingItem>
          </ActionForms>
        </PostedAt.Provider>
      )}
      {!own && children}
    </main>
  )
}

/** Her parts that are one narrow list or a few forms: from 900px they stand
 * beside their title (#2962). */
const BESIDE_PARTS: ReadonlySet<MyTastePart> = new Set<MyTastePart>([
  'programas',
  'dados',
])
/** `BESIDE`, with the part level with the title, under the way back. */
const BESIDE_TITLE = `${BESIDE} min-[900px]:*:last:pt-12`

/** Each part of her own page: its title, and the way back: Ajustes from her
 * Dados and her Conta (#2972), Você from Meu gosto, and Meu gosto from the
 * lists it leads to. */
const OWN_PARTS: Readonly<
  Record<MyTastePart, { title: string; back: { href: string; label: string } }>
> = {
  gosto: { title: PERSON.myTaste, back: YOU_BACK },
  notas: { title: TASTE_WORDS.ratings, back: MY_TASTE_BACK },
  programas: { title: TASTE_WORDS.programs, back: MY_TASTE_BACK },
  dados: { title: PERSON.myDataPage, back: SETTINGS_BACK },
  conta: { title: PERSON.accountPage, back: SETTINGS_BACK },
}

const backOf = (own: boolean, part: MyTastePart) =>
  own ? OWN_PARTS[part].back : { href: '/pessoas', label: PERSON.back }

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
  pending: number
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
  pending,
  shows,
  programs,
  profile,
  myData,
  push,
  tab,
  children,
}: PersonColumnsProps) {
  const { spot: posted } = useContext(PostedAt)
  if (own)
    return (
      <OwnPart
        tab={tab}
        slug={slug}
        page={page}
        start={start}
        pending={pending}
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
      </OwnPart>
    )
  return (
    <>
      <div className="grid gap-section min-[900px]:grid-cols-2 min-[900px]:items-start min-[900px]:gap-x-6">
        <div className={column}>
          <FavoritesSlip slug={slug} favorites={page.favorites} />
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
          <Notes slug={slug} page={page} />
          {page.tasteAnalysis && (
            <TastePart
              own={false}
              id="analise-do-gosto"
              title={PERSON.likesTitle(page.name)}
            >
              <TasteGroups analysis={page.tasteAnalysis} />
            </TastePart>
          )}
          <Compatible page={page} />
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

const column = 'flex min-w-0 flex-col gap-section'

type OwnPartProps = {
  tab: MyTastePart
  slug: string
  page: PersonPage
  start?: MyStart
  pending: number
  programs?: ReactNode
  profile?: ReactNode
  /** Meu gosto's "Seus dados" with what the page adds (#642). */
  myData?: ReactNode
  push?: PushSettingsView | null
  keepers: ReactNode
  children?: ReactNode
}

/** A part of her own page, one column. Gosto is Meu gosto (`OwnTaste`), with her Notas and her Programas as lists of
 * their own (#2985). Dados e apps: the connector and the steps she skipped and her package. Conta: her name, her
 * Perfil, her browsers' Avisos (#1364), who keeps her, whom she blocks, and last, apart, Excluir minha conta. */
function OwnPart(props: OwnPartProps) {
  const { tab, slug, page, start, myData, pending, programs } = props
  switch (tab) {
    case 'gosto':
      return <OwnTaste slug={slug} page={page} pending={pending} />
    case 'notas':
      return <OwnRatings slug={slug} page={page} />
    case 'programas':
      return programs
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

/** Meu gosto (#2985, map #2937 D33): what she likes, with the way to give more Notas and to bring them in; the open
 * questions; her Vetos; what she said and what was told of her; whom she agrees with; then what it leads to. Her
 * Favoritos are on her Perfil and what she saw in her Diário. */
function OwnTaste({ slug, page, pending }: Part & { pending: number }) {
  return (
    <Halves
      left={
        <>
          {pending > 0 && <Pending pending={pending} />}
          <Likes slug={slug} page={page} />
          <Questions slug={slug} page={page} />
          <Vetoes slug={slug} page={page} />
        </>
      }
      right={
        <>
          <Said slug={slug} page={page} />
          <Compatible page={page} />
          <LinkList
            items={[
              {
                href: myTastePath('notas'),
                label: TASTE_WORDS.ratings,
                aside: notesCount(page),
              },
              { href: CHOICE_PATH, label: CHOICE.title },
              { href: myTastePath('programas'), label: TASTE_WORDS.programs },
            ]}
          />
        </>
      }
    />
  )
}

/** How many Notas she gave, and how many are missing for the filmes to know her. */
function goalOf({ progress, ratings }: PersonPage) {
  const rated = progress?.rated ?? ratings?.length ?? 0
  return { rated, missing: (progress?.needed ?? 0) - rated }
}

/** Why her Notas do not say what she likes yet; null once they are enough. */
function lackingNotes(page: PersonPage) {
  const { rated, missing } = goalOf(page)
  const { notes } = PERSON
  if (page.ratings === null) return notes.noDatabase
  if (page.ratings.length === 0) return notes.empty(true, page.name)
  return missing > 0 ? notes.toGoal(rated, missing) : null
}

/** What her Notas say she likes, or how many are missing for it. */
function Likes({ slug, page }: Part) {
  const { notes } = PERSON
  const { rated, missing } = goalOf(page)
  const lacking = lackingNotes(page)
  return (
    <TastePart own id="gosta" title={TASTE_WORDS.likes.title}>
      {lacking && <p className="text-fg-2">{lacking}</p>}
      {rated > 0 && page.tasteAnalysis && (
        <TasteGroups analysis={page.tasteAnalysis} />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <AppLink
          href={rateFromHref()}
          className={buttonClass({
            variant: missing > 0 ? 'primary' : 'secondary',
          })}
        >
          {notes.rate}
        </AppLink>
        <AppLink
          href={importsPath(slug, true)}
          className={buttonClass({ variant: 'secondary' })}
        >
          {notes.import}
        </AppLink>
      </div>
    </TastePart>
  )
}

/** Her Notas, one by one, each changed or taken out here, and how far the prediction misses. */
function OwnRatings({ slug, page }: Part) {
  const apart = notesApart(page, true)
  const { ratings } = page
  return (
    <section
      aria-label={TASTE_WORDS.ratings}
      className="flex flex-col gap-group"
    >
      <SpotStatus id="vistos" />
      {apart && <p className="text-body-m text-fg-2">{apart}</p>}
      <NotesStatus page={page} own />
      {ratings !== null && ratings.length > 0 && (
        <NotesList slug={slug} own page={page} ratings={ratings} />
      )}
    </section>
  )
}

/** Whom she agrees with, when the engine could say. */
const Compatible = ({ page }: { page: PersonPage }) =>
  page.compatibility && (
    <CompatibilityPart
      name={page.name}
      viewer={page.viewer.person}
      compatibility={page.compatibility}
    />
  )

/** Meu gosto's Conta (#926), with her Avisos (#1364): Excluir minha conta
 * closes it, apart. */
function AccountTab({
  slug,
  name,
  profile,
  push,
  keepers,
  children,
}: OwnPartProps & { name: string }) {
  const problem = useRefusedField('nome')
  return (
    <Halves
      left={
        <>
          <NameSlip
            slug={slug}
            name={name}
            status={<SpotStatus id="nome" />}
            problem={problem}
          />
          {profile}
        </>
      }
      right={
        <>
          {push !== undefined && <PushSettings initial={push} />}
          {keepers}
          {children}
          <DeleteAccountLink href={ACCOUNT_DELETION_PAGE} />
        </>
      }
    />
  )
}

/** No Pessoa has the address's slug (#273): the route's 404. */
export function UnknownPerson() {
  const { unknown } = PERSON
  return (
    <Screen title={unknown.title} lead={unknown.lead}>
      <AppLink
        href="/pessoas"
        className={buttonClass({
          variant: 'secondary',
          className: 'self-start',
        })}
      >
        {unknown.back}
      </AppLink>
    </Screen>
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
      <div className="flex flex-col gap-1">
        <ScreenBackLink back={backOf(own, part)} />
        {/* The word beside the h1, not in it: the heading is her name
            alone (#273). */}
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-display text-balance font-stretch-condensed min-[900px]:text-display-wide">
            {own ? OWN_PARTS[part].title : page.name}
          </h1>
          {!own && page.owner && <OwnerTag />}
        </div>
        {own ? (
          part === 'gosto' && (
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

/** After a CSV that did not come, the two downloads again, inside the
 * alert that says so (#276). */
function DownloadAgain({ slug }: { slug: string }) {
  const { notes } = PERSON
  const link = 'text-fg underline underline-offset-3'
  return (
    <span className="mt-1.5 block">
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
 * next step, the page's velvet button: when she has no Nota, rating what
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
    <div className="mt-2 flex flex-col items-start gap-1.5">
      <span className="text-overline text-fg-2 uppercase">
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
          <li key={s.id} className="border-line not-first:border-t">
            <AppLink
              href={sessionPath(s.id)}
              className="flex min-h-control flex-col justify-center gap-0.5 py-2 text-fg no-underline hover:underline"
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

/** Another Pessoa's Notas and where they come and go: the rating mode for a Pessoa she
 * keeps below the ruler's minimum (#571), her import and her Estatísticas. The list itself opens on demand: it can be
 * long. */
function Notes({ slug, page }: Part) {
  const { notes } = PERSON
  const { ratings } = page
  return (
    <Panel
      id="notas"
      title={notes.title}
      aside={notesCount(page)}
      lead={notesApart(page, false)}
    >
      <NotesStatus page={page} own={false} />
      <NotesLinks slug={slug} page={page} />
      {ratings !== null && ratings.length > 0 && (
        <FoldRow summary={notes.list}>
          <NotesList slug={slug} own={false} page={page} ratings={ratings} />
        </FoldRow>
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
      {ratings === null && <p className="text-fg-2">{notes.noDatabase}</p>}
      {ratings?.length === 0 && (
        <p className="text-fg-2">{notes.empty(own, page.name)}</p>
      )}
      {predictionError && (
        <p className="text-caption text-fg-2">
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

/** Where her Notas come from and go: the rating mode, the import and her
 * Estatísticas. */
function NotesLinks({ slug, page }: Part) {
  const { notes } = PERSON
  const option = buttonClass({ variant: 'secondary' })
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {page.ratingMode && (
        <AppLink
          href={ratingModeFor(slug, page.childAge ?? undefined)}
          className={option}
        >
          {notes.ratingMode(page.name)}
        </AppLink>
      )}
      <AppLink href={importsPath(slug, false)} className={option}>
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
    // A plain notice, not a pill (#1299).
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

/** Her Notas, one by one. On Meu gosto each one can be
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
  const [shown, setShown] = useState(NOTES_STEP)
  const rows = ratings.slice(0, shown)
  // A page of posters at a time: hers may be hundreds of films.
  const covers = useSearchCovers(rows.map((r) => r.filmId))
  const items = new Map(page.items?.map((item) => [item.target, item]))
  const inFile = new Set(page.seen.map((s) => s.factId))
  return (
    <VirtualGrid
      items={rows}
      keyOf={(r) => r.factId}
      renderItem={(r) => (
        <NoteRow
          slug={slug}
          rating={r}
          item={items.get(r.filmId)}
          poster={covers[r.filmId]}
          name={page.name}
          own={own}
          removable={inFile.has(r.factId)}
        />
      )}
      columns={own ? NOTES_COLUMNS : ONE_COLUMN}
      estimateRow={88}
      onEnd={
        shown < ratings.length
          ? () => setShown((count) => count + NOTES_STEP)
          : undefined
      }
      label={TASTE_WORDS.ratings}
      className={own ? NOTES_GRID : 'flex flex-col'}
      itemClassName={cx(
        'flex items-center gap-3 border-line py-2 not-first:border-t',
        own && 'min-[900px]:border-t',
      )}
    />
  )
}

/** How many Notas the list draws, and asks posters for, at a time. */
const NOTES_STEP = 60
const ONE_COLUMN = [{ from: 0, count: 1 }]
/** Her own list, across the desktop (#2962): what changes a Nota stays by
 * its title. The classes and the virtual rows say the same columns. */
const NOTES_COLUMNS = [
  { from: 0, count: 1 },
  { from: 900, count: 2 },
  { from: 1360, count: 3 },
]
const NOTES_GRID =
  'grid gap-x-8 min-[900px]:grid-cols-2 min-[1360px]:grid-cols-3'

type RatingLine = NonNullable<PersonPage['ratings']>[number]

function NoteRow({
  slug,
  rating: r,
  item,
  poster,
  name,
  own,
  removable,
}: {
  slug: string
  rating: RatingLine
  item: NonNullable<PersonPage['items']>[number] | undefined
  poster: string | null | undefined
  name: string
  own: boolean
  removable: boolean
}) {
  const title = item?.title ?? r.title ?? r.filmId
  return (
    <>
      <FilmCover
        small
        poster={poster ?? null}
        title={title}
        sizes="48px"
        className="w-12 shrink-0"
      />
      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-2">
        {/* Both actions together go under the words on a phone. */}
        <div className="flex min-w-0 flex-1 basis-[150px] flex-col gap-0.5">
          <FilmTitle title={title} />
          <Meta
            parts={[
              <Rated key="nota" rating={r.rating} />,
              shortDate(r.date),
              (item?.derived ?? r.factId.startsWith('notas_de_episodios:'))
                ? DERIVED_RATING
                : PERSON.ratingSource(r.source, name),
            ]}
          />
        </div>
        <NoteActions
          slug={slug}
          rating={r}
          title={title}
          own={own}
          removable={removable}
        />
      </div>
    </>
  )
}

/** What she may do with a Nota: change hers, or take out one the site keeps.
 * The words, not their 44px, stand on the margin. */
function NoteActions({
  slug,
  rating,
  title,
  own,
  removable,
}: {
  slug: string
  rating: RatingLine
  title: string
  own: boolean
  removable: boolean
}) {
  const { notes } = PERSON
  return (
    <span className="-mx-2 flex shrink-0 items-center gap-1.5">
      {own && (
        <AppLink
          href={`${RATINGS_PATH}?filme=${encodeURIComponent(rating.filmId)}`}
          aria-label={notes.changeLabel(title)}
          className={buttonClass({ variant: 'quiet' })}
        >
          {notes.change}
        </AppLink>
      )}
      {removable && (
        <RemoveForm
          slug={slug}
          what="seen"
          id={rating.factId}
          label={notes.removeWhat(title)}
          quiet
        />
      )}
    </span>
  )
}

/** A Nota of the rating screen is a Já visto too; the Notas list shows it,
 * so Já vistos leaves it out. The engine's `RATING_SCREEN_SOURCE`. A "Vi,
 * sem nota" of the Galeria's rating mode (#569) has no Nota: it stays. */
const SITE_RATINGS = 'notas no site'

/** The Já vistos her page lists: what she said she saw, not her Notas. */
const seenOf = (page: PersonPage) =>
  page.seen.filter((s) => s.source !== SITE_RATINGS || s.rating === null)

/** The fichas the Afinar fold holds. */
const REFINE = new Set(['declarados', 'relatos', 'acesso'])

/** The open questions, only with one, or right after the last one left: it says so there. */
function Questions({ slug, page }: Part) {
  const { spot } = useContext(PostedAt)
  if (page.openQuestions.length === 0 && spot !== 'perguntas') return null
  return <OpenQuestions slug={slug} page={page} />
}

/** What the Dono acts on, on another Pessoa's page, in that order (#273): the open questions, the Vetos (always: the
 * strongest thing she can say), the Já vistos without a Nota, a plain slip even while empty, like the Vetos: its add
 * fold is the one step to a Já visto. */
function Taste({ slug, page }: Part) {
  return (
    <>
      <Questions slug={slug} page={page} />
      <Vetoes slug={slug} page={page} />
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
  const access = page.viewer.admin && page.access !== undefined
  const refine: readonly (readonly [string, number])[] = [
    [PERSON.stated.title, page.stated.length],
    [PERSON.reports.title, page.reports.length],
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
      <div className="grid gap-4 min-[900px]:grid-cols-2 min-[900px]:items-start">
        <RefineParts slug={slug} page={page} />
      </div>
    </FoldRow>
  )
}

/** The Declarados, and the Relatos where a form can add one or one was told: not on the Dono's own page until another
 * Dono tells something. */
function Said({ slug, page }: Part) {
  const own = page.person === page.viewer.person
  return (
    <>
      <Statements
        slug={slug}
        kind="stated"
        own={own}
        items={page.stated}
        source={PERSON.stated.source}
      />
      {(!own || page.reports.length > 0) && (
        <Statements
          slug={slug}
          kind="report"
          own={own}
          items={page.reports}
          source={own ? null : PERSON.reports.source(page.viewer.name)}
        />
      )}
    </>
  )
}

/** Inside Afinar's fold: the way to her Como o app escolhe, the Declarados, the Relatos and, for an admin, the
 * Acesso. */
function RefineParts({ slug, page }: Part) {
  const access = page.viewer.admin && page.access !== undefined
  return (
    <>
      <ChoiceSettingsRow page={page} />
      <div className="flex min-w-0 flex-col gap-4">
        <Said slug={slug} page={page} />
        {access && <Access slug={slug} page={page} />}
      </div>
    </>
  )
}

type Part = { slug: string; page: PersonPage }

/** The way to Como o app escolhe, where the elo weights took the place of
 * the Ajustes (#1300), on another Pessoa's page.
 * The link is its own line after the text, which an inline 44px link
 * broke around (#1456). */
function ChoiceSettingsRow({ page }: { page: PersonPage }) {
  const { choice } = PERSON
  return (
    <div className="flex flex-col items-start">
      <p className="text-caption text-pretty text-fg-2">
        {choice.text(page.name)}
      </p>
      <AppLink
        href={choicePathOf(page.person)}
        className="inline-flex min-h-control items-center text-caption text-fg underline underline-offset-3"
      >
        {choice.link}
      </AppLink>
      <AppLink
        href={audioProfilePathOf(page.person)}
        className="inline-flex min-h-control items-center text-caption text-fg underline underline-offset-3"
      >
        Ajustar reprodução
      </AppLink>
      <AppLink
        href={myProfilePathOf(page.person)}
        className="inline-flex min-h-control items-center text-caption text-fg underline underline-offset-3"
      >
        Avatar e PIN
      </AppLink>
    </div>
  )
}

/** How many a ficha holds, on its stub. */
const countOf = (items: readonly unknown[]) =>
  items.length === 0 ? undefined : String(items.length)

/** Each open question: one tap says whether she likes what it asks about
 * ("Curte", "Não curte"), which becomes a Declarado; "Pular" leaves it for
 * later; a longer answer opens in words. */
function OpenQuestions({ slug, page }: Part) {
  const { questions } = PERSON
  return (
    <TastePart
      own={page.person === page.viewer.person}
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
    </TastePart>
  )
}

type OpenQuestion = PersonPage['openQuestions'][number]

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** Whether a question is about an entity, and not a tag group. */
const isEntity = (subject?: string | null) => /^(Q|tmdb-)/.test(subject ?? '')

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
        reacao: isEntity(q.subject) ? reaction : undefined,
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
      <div className="mt-2 flex flex-col gap-2">
        <div className="flex flex-wrap gap-1.5">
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
        {isEntity(q.subject) && (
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
  const editingIn = useEditingIn()
  return (
    <TastePart
      own={page.person === page.viewer.person}
      id="vetos"
      title={vetoes.title}
      aside={countOf(page.vetoes)}
    >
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
      {!editingIn(page.vetoes) && <AddVeto slug={slug} page={page} />}
    </TastePart>
  )
}

/** The form that adds a Veto, folded. */
function AddVeto({ slug, page }: Part) {
  const { vetoes } = PERSON
  const refused = useRefusedField('vetos')
  return (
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
        <div className="border-t border-line pt-3.5">
          {/* The page's next step holds the velvet (#2731). */}
          <Submit variant="commit">{vetoes.save}</Submit>
        </div>
      </ActionForm>
    </FoldRow>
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
    <span className="text-caption text-fg-2">
      {reaction}{' '}
      <AppLink
        href={PERSON.targetUrl(s.target)}
        {...(away && { target: '_blank', rel: 'noreferrer' })}
        className="text-fg underline decoration-line underline-offset-3 hover:decoration-fg"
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
    <TastePart
      own={own}
      id={id}
      title={own ? copy.ownTitle : copy.title}
      aside={countOf(items)}
      lead={copy.lead(name)}
    >
      <SpotStatus id={id} />
      <TopList items={items} spot={id} empty={own ? copy.ownEmpty : copy.empty}>
        {items.map((s) => (
          <StatementItem key={s.factId} slug={slug} kind={kind} s={s} />
        ))}
      </TopList>
      {source !== null && !editingIn(items) && (
        <AddStatement
          slug={slug}
          kind={kind}
          own={own}
          source={source}
          refused={refused}
        />
      )}
    </TastePart>
  )
}

/** A Declarado or Relato: its text, target and source; "Tirar"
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
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <StatementTarget s={s} />
        <Meta parts={[...dates(s), PERSON.sourceText(s.source)]} />
      </span>
    </>
  )
  if (origin !== 'file')
    return (
      <Item>
        {body}
        <Meta
          parts={[origin, PERSON.edit.readOnly(origin === PERSON.fromFeedback)]}
        />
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
  own,
  source,
  refused,
}: {
  slug: string
  kind: 'stated' | 'report'
  own: boolean
  source: string
  refused: FieldProblem | null
}) {
  const copy = kind === 'stated' ? PERSON.stated : PERSON.reports
  const add = own ? PERSON.stated.ownAdd : copy.add
  const hint = useSourceHint(source)
  return (
    <FoldRow summary={add} open={refused !== null || undefined}>
      <ActionForm
        slug={slug}
        action={kind === 'stated' ? 'declarar' : 'relatar'}
        label={add}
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

const seenSource = (s: ReturnType<typeof seenOf>[number]) =>
  s.rating === null
    ? PERSON.sourceText(s.source)
    : PERSON.ratingSource(s.source)

function AddSeen({ slug }: { slug: string }) {
  const { seen } = PERSON
  const refused = useRefusedField('vistos')
  const hint = useSourceHint(seen.source)
  return (
    <FoldRow summary={seen.add} open={refused !== null || undefined}>
      <ActionForm slug={slug} action="visto" label={seen.add} problem={refused}>
        <TargetField name="filme" label={PERSON.film} scope="titles" />
        <StarScale
          name="nota"
          formValue={(n) => `${n}/10`}
          none={PERSON.noRating}
        />
        <ActionTextField name="fonte" label={PERSON.source} hint={hint} />
        <Submit variant="commit">{PERSON.save}</Submit>
      </ActionForm>
    </FoldRow>
  )
}

function Seen({ slug, page }: Part) {
  const { seen } = PERSON
  const editingIn = useEditingIn()
  const items = seenOf(page)
  return (
    <Panel
      id="vistos"
      title={seen.title}
      aside={page.watched ? seenText(page.watched) : countOf(items)}
      lead={seen.lead(page.name)}
    >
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
              className="text-fg underline decoration-line underline-offset-3 hover:decoration-fg"
            >
              {s.title}
            </AppLink>
            <Meta
              parts={[
                s.rating !== null && <Rated key="nota" rating={s.rating} />,
                ...dates(s),
                seenSource(s),
              ]}
            />
          </EditableItem>
        ))}
      </TopList>
      {!editingIn(items) && <AddSeen slug={slug} />}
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
            'list-none group-open:border-2 group-open:border-fg group-open:bg-sunken [&::-webkit-details-marker]:hidden',
        })}
      >
        {open}
      </summary>
      <div className="mt-2 flex max-w-[360px] flex-col gap-2 rounded-md bg-sunken p-3">
        <p className="text-caption">{warning}</p>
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
            <p className="text-caption text-fg-2">{copy.testUsers}</p>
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
      <div className="flex flex-col gap-2.5">
        <SpotStatus id="remover-pessoa" />
        {why === null ? (
          <>
            <p className="text-body-m text-fg-2">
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
          <p className="text-caption text-fg-2">{why}</p>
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
  saved,
  children,
}: {
  saved?: string
  children: ReactNode
}) {
  const [state, setState] = useState<EditState>(CLOSED)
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

/** An item of her file: its lines with "Editar" beside them, or, open, the
 * form that corrects it in its place, with "Tirar" under it (#2985). Just saved, it says so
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
        <span className="-mr-2 flex shrink-0 flex-wrap items-center gap-1.5">
          {editing.saved === id && (
            <span
              role="status"
              className="inline-flex items-center gap-1 text-title-s text-fg"
            >
              <InlineIcon name="check" className="size-[18px]" />
              {PERSON.edit.saved}
            </span>
          )}
          <EditOpen id={id} label={label} />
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

/** "Editar": opens the item's form. A small text button (#1456). It is in no form, which would hold an early tap: it
 * waits disabled until the page hydrates (#984). */
function EditOpen({ id, label }: { id: string; label: string }) {
  const hydrated = useHydrated()
  const editing = useContext(Editing)
  const button = useRef<HTMLButtonElement>(null)
  const back = editing.state.closed === id && editing.state.open === null
  useEffect(() => {
    if (back) button.current?.focus()
  }, [back])
  return (
    <Button
      ref={button}
      type="button"
      disabled={!hydrated}
      aria-label={PERSON.edit.label(label)}
      onClick={() => editing.open(id)}
      variant="quiet"
    >
      {PERSON.edit.open}
    </Button>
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
      className="scroll-mt-4 border-line py-2 not-first:border-t"
    >
      <ActionForm
        values={{ tipo: what, id: id }}
        slug={slug}
        action="editar"
        label={PERSON.edit.label(label)}
        onDone={editing.close}
        className="flex flex-col gap-3.5 rounded-md border-2 border-fg p-3 min-[480px]:p-3.5"
      >
        <div className="flex flex-col gap-1">
          <p className="text-title-s">
            {PERSON.edit.heading(PERSON.edit.kinds[what])}
          </p>
          <Meta parts={context} />
        </div>
        {warned && <Alert>{PERSON.edit.held}</Alert>}

        <div
          className="flex flex-col gap-3.5"
          onInput={editing.touch}
          onChange={editing.touch}
          onKeyDown={editKeys(editing.leave)}
        >
          {children}
        </div>
        <EditButtons close={editing.close} />
      </ActionForm>
      <div className="mt-2">
        <RemoveForm slug={slug} what={what} id={id} label={label} quiet />
      </div>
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

/** Salvar, and Cancelar. */
function EditButtons({ close }: { close: () => void }) {
  return (
    <span className="flex flex-wrap items-center gap-3">
      <Submit variant="commit">{PERSON.save}</Submit>
      <Button type="button" onClick={close} variant="quiet">
        {PERSON.edit.cancel}
      </Button>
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
      <p className="flex flex-col gap-1">
        <span className="text-control-s">{PERSON.film}</span>
        <span>{s.title}</span>
        <span className="text-caption text-fg-2">{PERSON.edit.filmFixed}</span>
      </p>
      <StarScale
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
  /** Her Simkl (#4197), when she may connect it. */
  services?: readonly {
    service: ServiceId
    connected: boolean
    endsAt?: number | null
  }[]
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
  adult?: number
  unresolvedShows?: number
  unresolvedEpisodes?: number
  shows?: number
  episodes?: number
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
 * form that was sent (`refusedIn`), with its field marked. Every form
 * posts by `fetch` (the upload multipart), without a reload (#240). `page` is `'unknown'`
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
  opened?: OpenedSource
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
  if (opened === 'myanimelist' && own) return <MyAnimeListStep slug={slug} />
  return (
    <PostAnswers onAnswer={onAnswer}>
      <Screen
        beside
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
  opened?: OpenedSource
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
                className="text-fg underline underline-offset-3"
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
const ROW_OF: Readonly<Record<OpenedSource, { row: Row; service?: string }>> = {
  letterboxd: { row: 'letterboxd' },
  trakt: { row: 'trakt' },
  imdb: { row: 'outro', service: 'IMDb' },
  netflix: { row: 'outro', service: 'Netflix' },
  tvtime: { row: 'outro', service: 'TV Time' },
  simkl: { row: 'outro', service: 'Simkl' },
  csv: { row: 'outro' },
  anime: { row: 'outro' },
  myanimelist: { row: 'outro' },
}

type SourcesProps = {
  slug: string
  page: PersonImportsView
  refusedOf: Refused
  opened?: OpenedSource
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
      className="flex flex-col gap-1.5 rounded-md border border-line bg-raised p-4"
    >
      <h2 id="de-onde" className="text-title-m">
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
        {page.services?.map(({ service, connected, endsAt }) => (
          <FoldRow key={service} name="fonte" summary={SERVICE_NAMES[service]}>
            <ServiceEntry
              service={service}
              connected={connected}
              endsAt={endsAt}
            />
          </FoldRow>
        ))}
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
 * (#240). `form` names it in the action, so a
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
      className="flex flex-col gap-3.5"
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
            'list-none group-open:border-2 group-open:border-fg group-open:bg-sunken [&::-webkit-details-marker]:hidden',
        })}
      >
        {files.remove}
      </summary>
      <div className="mt-2 flex max-w-[300px] flex-col gap-2 rounded-md bg-sunken p-3">
        <p className="text-caption">{files.removeWarning(gone)}</p>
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
            <span className="text-title-s">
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
    <div className="flex flex-col gap-2.5 rounded-md bg-sunken p-3 text-fg">
      <p className="text-caption">{results.queuedLead}</p>
      <ul className="flex flex-col gap-1 text-caption">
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
    <div className="flex flex-col gap-3">
      <h3 className="text-title-s">{results.letterboxd(report.films, from)}</h3>
      {/* One sentence, only the counts there are: a "0 achados" read
          as nothing found (#1363). */}
      <p className="text-fg">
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
      <ul className="flex flex-col gap-1 text-caption">
        {films.map((film) => (
          <li key={film.key}>
            <span className="font-semibold">
              {film.year === null ? film.name : `${film.name} (${film.year})`}
            </span>
            {film.reason && <span className="text-fg-2"> · {film.reason}</span>}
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
    <div className="flex flex-wrap items-center justify-between gap-2">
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
    <div className="flex flex-wrap items-center justify-between gap-2">
      <Meta parts={[results.traktOff]} />
      <AppLink
        href={servicePath('trakt')}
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

/** One line per site that gave something, after Letterboxd's own. */
function SiteResults({
  lines,
  after,
}: {
  lines: ReturnType<typeof resultLines>
  after: boolean
}) {
  const { results } = COPY
  return (
    <div
      className={`flex flex-col gap-1.5 ${after ? 'border-t border-line pt-3' : ''}`}
    >
      <p className="text-body-m text-fg-2">{results.siteLead}</p>
      <ul className="flex flex-col gap-1.5">
        {lines.map(({ line, leftOut }) => (
          <li key={line} className="flex flex-col gap-1.5">
            <span className="text-title-s">{line}</span>
            <LeftOut films={leftOut} />
          </li>
        ))}
      </ul>
    </div>
  )
}

/** When Trakt was last read, and the way to read it now. */
function TraktRead({
  slug,
  link,
  read,
}: {
  slug: string
  link: PersonImportsView['traktLink']
  read: NonNullable<ReturnType<typeof latest>>
}) {
  const { results } = COPY
  return (
    <SyncStatus
      who={read.original}
      how={link?.connected ? results.sync.traktAccount : results.sync.trakt}
      date={read.date}
    >
      {link?.available && (
        <TraktReadNow
          slug={slug}
          label={results.sync.now}
          name={results.sync.traktLabel}
        />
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
      {lines.length > 0 && <SiteResults lines={lines} after={letterboxd} />}
      {traktApi && !page.traktLink?.off && (
        <TraktRead slug={slug} link={page.traktLink} read={traktApi} />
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
    <li className="flex gap-2.5 py-3 first:pt-0 last:pb-0 [&+li]:border-t [&+li]:border-line">
      <span
        aria-hidden="true"
        className="grid size-7 shrink-0 place-items-center rounded-full border-(length:--border-width-stroke) border-fg text-control-s text-fg"
      >
        {n}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <h3 className="flex min-h-7 items-center text-title-s">{title}</h3>
        {children}
      </div>
    </li>
  )
}

/** The guided Letterboxd flow (#270): Letterboxd lets no other site into
 * the account, so the page walks her through its data page, takes the ZIP
 * for the whole history, and keeps it current from the public profile.
 * Its upload is the screen's one velvet button. */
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
          <p className="text-body-m text-fg-2">{guide.open.text}</p>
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
          <p className="text-body-m text-fg-2">{guide.export.text}</p>
        </Step>
        <Step n={3} title={guide.send.title}>
          <LetterboxdUpload slug={slug} refused={refusedOf('letterboxd')} />
        </Step>
        <Step n={4} title={guide.profile.title}>
          <p className="text-body-m text-fg-2">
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
    <div className="flex flex-col gap-3">
      <ol className="flex list-decimal flex-col gap-1 pl-5.5 text-body-m">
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
      <AnimeList key={slug} slug={slug} />
    </Section>
  )
}

/** Send only a known action code. A rejection can include private file data. */
function animeRequestFailure(error: unknown) {
  const name =
    error instanceof Error || error instanceof DOMException ? error.name : ''
  if (name === 'TimeoutError') return 'timeout_error'
  if (name === 'AbortError') return 'operation_error'
  if (
    name === 'NetworkError' ||
    (error instanceof TypeError && TOLD.test(error.message))
  )
    return 'network_error'
  return 'unknown_error'
}

async function submitAnimeList(data: FormData, file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const text = isGzip(bytes) ? '' : new TextDecoder().decode(bytes)
  if (
    text.trimStart().startsWith('{') ||
    (!isGzip(bytes) &&
      !text.trimStart().startsWith('<') &&
      file.name.toLowerCase().endsWith('.json'))
  ) {
    const clean = animeNumbers(text)
    if (clean === null)
      reportFailure({ operation: 'action', code: 'anime_json' })
    if (typeof clean !== 'string')
      return {
        error: 'anime_json',
        message: 'O JSON não é uma lista válida do AniList.',
      } as const
    data.set(
      'arquivo',
      new Blob([clean], { type: 'application/json' }),
      'lista.json',
    )
  } else {
    const xml = await unpackAnimeXml(bytes)
    if (typeof xml !== 'string') {
      reportFailure({ operation: 'action', code: xml.reason })
      return {
        error: xml.reason,
        message:
          xml.reason === 'anime_manga'
            ? 'Este arquivo é a lista de mangás. Exporte a lista de anime e envie esse arquivo.'
            : 'Escolha o XML ou XML.gz do MyAnimeList ou do Kitsu.',
      } as const
    }
    data.set(
      'arquivo',
      new Blob([xml], { type: 'application/xml' }),
      'lista.xml',
    )
  }
  return animeListMutation({ data })
}

type AnimeAnswer = Awaited<ReturnType<typeof animeListMutation>>
type AnimeSource = Exclude<AnimeAnswer, { error: unknown }>['source']
/** What follows a list of `source` once it is in. */
type AnimeAfter = (source: AnimeSource) => ReactNode

/** What the file has, before she confirms and after. */
function AnimePreview({
  preview,
  done,
  after,
}: {
  preview: Exclude<AnimeAnswer, { error: unknown }>
  done: boolean
  after: AnimeAfter | undefined
}) {
  return (
    <>
      <div role="status">
        <p className="text-title-s">
          {done ? 'Lista importada' : 'Prévia · Nada foi salvo'}
        </p>
        <p>
          Títulos identificados: {preview.matched} · Novos episódios:{' '}
          {preview.episodes} · Reprises: {preview.rewatches} · Revendo:{' '}
          {preview.rewatching}
        </p>
        <p>
          Sem correspondência total ou parcial: {preview.outside} · Mangás
          ignorados: {preview.manga} · Títulos adultos ignorados:{' '}
          {preview.adult}
        </p>
      </div>
      {done && after?.(preview.source)}
    </>
  )
}

/** The question of a list that does not say how far its Notas go. */
function ScoreScales({
  busy,
  onChoose,
}: {
  busy: boolean
  onChoose: (scale: string) => void
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {scoreScales.map((value) => (
        <Button
          key={value}
          variant="secondary"
          disabled={busy}
          onClick={() => onChoose(value)}
        >
          {value} pontos
        </Button>
      ))}
    </div>
  )
}

/** The endings, and the types Android gives such a file: its picker goes by
 * the type alone, and greys out a `.gz` saved under another one (#5146). */
const ANIME_FILES = [
  '.xml',
  '.gz',
  '.json',
  'application/xml',
  'text/xml',
  'application/gzip',
  'application/x-gzip',
  'application/octet-stream',
].join()

/** The preview of the file, then the yes to it. */
function AnimeSend({
  lead,
  ready,
  busy,
  seen,
  send,
}: {
  lead: boolean
  ready: boolean
  busy: boolean
  /** She saw the preview. */
  seen: boolean
  send: () => void
}) {
  const label = seen ? 'Confirmar importação' : 'Ver prévia da lista'
  return (
    <Button
      variant={lead ? 'primary' : 'secondary'}
      disabled={!ready || busy}
      onClick={send}
    >
      {busy ? 'Aguarde…' : label}
    </Button>
  )
}

/** An anime list, from the file to what came of it. */
function AnimeFile({
  slug,
  label,
  lead = false,
  after,
}: {
  slug: string
  label: string
  /** The page is for this alone: until she picks the file, that is the only
   * button. */
  lead?: boolean
  /** Where she goes once it is in. */
  after?: AnimeAfter
}) {
  const router = useRouter()
  const [file, pick] = useState<File | null>(null)
  const [result, show] = useState<AnimeAnswer>()
  const [busy, wait] = useState(false)
  const [done, finish] = useState(false)
  const [failed, fail] = useState(false)
  const preview = result && !('error' in result) ? result : null
  const [scale, choose] = useState<string>()
  const asking = result && 'error' in result && result.error === 'anime_scale'
  function completeImport(source: AnimeSource) {
    // Returning to Serviços can reuse the state from before the file.
    if (source === 'myanimelist')
      void router.options.context.queryClient.invalidateQueries({
        queryKey: SERVICES_QUERY_KEY,
        refetchType: 'none',
      })
    finish(true)
    void router.invalidate()
  }
  async function send(choice = scale) {
    if (!file || busy) return
    if (file.size > MAX_UPLOAD_BYTES) {
      show({
        error: 'invalid_file',
        message: 'Escolha um arquivo de até 20 MB.',
      })
      return
    }
    const data = new FormData()
    data.set('_person', slug)
    data.set('_search', '')
    if (choice) data.set('escala', choice)
    if (preview) data.set('confirmar', 'sim')
    wait(true)
    fail(false)
    let answer
    try {
      answer = await submitAnimeList(data, file)
    } catch (error) {
      reportFailure({ operation: 'action', code: animeRequestFailure(error) })
      fail(true)
      wait(false)
      return
    }
    wait(false)
    show(answer)
    if (preview && !('error' in answer)) completeImport(answer.source)
  }
  return (
    <>
      <fieldset className="min-w-0" disabled={busy}>
        <FilePicker
          name="anime"
          label={label}
          pickedLabel="Lista selecionada"
          accept={ANIME_FILES}
          extensions={['.xml', '.gz', '.json']}
          wrongType="Escolha o JSON, XML ou XML.gz da lista."
          copy={COPY.picker}
          onPick={(next) => {
            pick(next)
            choose(undefined)
            show(undefined)
            finish(false)
            fail(false)
          }}
        />
      </fieldset>
      {failed ? (
        <Alert>
          O servidor não respondeu. Confira seu histórico antes de tentar de
          novo.
        </Alert>
      ) : result && 'error' in result ? (
        <Alert>{result.message}</Alert>
      ) : null}
      {preview && <AnimePreview preview={preview} done={done} after={after} />}
      {asking && (
        <ScoreScales
          busy={busy}
          onChoose={(value) => {
            choose(value)
            void send(value)
          }}
        />
      )}
      {!done && !asking && (file || !lead) && (
        <AnimeSend
          lead={lead}
          ready={file !== null}
          busy={busy}
          seen={preview !== null}
          send={() => void send()}
        />
      )}
    </>
  )
}

function AnimeList({ slug }: { slug: string }) {
  return (
    <div id="anime" className="flex scroll-mt-4 flex-col gap-3.5">
      <h3 className="text-title-s">MyAnimeList, Kitsu e AniList</h3>
      <p>
        Escolha o JSON do AniList ou o XML ou XML.gz do MyAnimeList ou do Kitsu.
        O Kitsu só exporta títulos com código do MyAnimeList. Suas Notas do
        Finder ficam como estão. Um episódio já visto no Finder continua visto,
        mesmo que o arquivo novo tenha menos; se você conectou o MyAnimeList, o
        próximo envio sobe o progresso de lá de novo e manda de novo a nota que
        você deu aqui.
      </p>
      <AnimeFile slug={slug} label="Lista de anime" />
    </div>
  )
}

/** The page that waits for MyAnimeList's file while she gets it there, in
 * another tab (#5146): only what she needs as she comes back. */
function MyAnimeListStep({ slug }: { slug: string }) {
  const { step } = SERVICES_WORDS.file
  const name = SERVICE_NAMES.myanimelist
  const services = `${servicePath('myanimelist')}#myanimelist`
  return (
    <Screen
      title={step.title(name)}
      back={{ href: services, label: SERVICES_WORDS.title }}
    >
      <ol className="flex list-decimal flex-col gap-1 pl-5.5 text-body-m">
        {step.steps(name).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ol>
      <a
        href={MAL_EXPORT}
        target="_blank"
        rel="noopener noreferrer"
        className={buttonClass({
          variant: 'quiet',
          className: 'self-start px-0',
        })}
      >
        {step.open(name)}
      </a>
      <AnimeFile
        slug={slug}
        label={`Arquivo do ${name}`}
        lead
        after={(source) => (
          <>
            <p>
              {source === 'myanimelist'
                ? step.done(name)
                : step.other(name, SERVICE_NAMES[source])}
            </p>
            <AppLink
              href={services}
              className={buttonClass({ className: 'self-start' })}
            >
              {step.back}
            </AppLink>
          </>
        )}
      />
    </Screen>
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
    <div className="flex flex-col gap-2.5">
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
    <label className="flex min-h-control cursor-pointer items-start gap-2.5 rounded-md bg-sunken p-3">
      <Checkbox name="consentimento" value="sim" required />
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
    <div className="flex flex-col gap-1.5">
      <FieldLabel label={rss.user} hint={rss.userHint}>
        <Input
          type="text"
          name="usuario"
          required
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={refused ? true : undefined}
          aria-describedby={refused ? id : undefined}
        />
      </FieldLabel>
      {refused && (
        <p
          id={id}
          role="alert"
          className="flex items-start gap-1 text-caption text-fg"
        >
          <Icon name="alert" className="mt-px size-4 shrink-0" />
          {COPY.refusals[refused]}
        </p>
      )}
    </div>
  )
}
