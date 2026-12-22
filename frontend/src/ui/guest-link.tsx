import {
  type GuestImportRefusal,
  type JoinRefusal,
  GUEST_JOIN_ACTION,
  type GuestImportNotice,
  type GuestImportForm,
} from '#/content/paths'
import { AppLink, BusyLabel } from './ds/button'
import {
  guestImportSubmit,
  quickReactionImportSubmit,
} from '#/content/operations'
import { guestJoinSubmit } from '#/content/session-link'
import {
  useId,
  useState,
  type ReactNode,
  useContext,
  type MouseEvent,
} from 'react'
import { buttonVariants, controlValues } from './session-actions'
import { FIELD, formButtonClass, PRESSED_PILL } from './ds/button-class'
import { InlineIcon, InlineIcon as Icon } from './ds/icons'
import { FieldLabel } from './ds/chip'
import { ScreenBackLink } from './ds/screen-back-link'
import { PAGE_TITLE } from './ds/page-title'
import { FilePicker } from './ds/file-picker'
import { ValidatedForm, PostAnswers } from './post-form'
import { Alert, Notice, PostFailed } from './ds/notice'
import type { CsvPreviewer } from '#/content/gallery-search'
import { CsvMapper, ServiceGuides } from './imports'
import { PERSON_IMPORTS, GUEST_IMPORT, MORE_REFUSALS } from './import-status'
import { householdListSubmit, linkListSubmit } from '#/content/lists'
import { householdListPath, LINK_LIST_PATH } from '#/content/session-request'
import type { WantedList } from '#/platform/session-link'
import {
  WANTED_COPY,
  CardWanted,
  InReplyForm,
  SheetWanted,
  type ListLink,
} from './household-settings'
import { MarkText } from './ds/option'
import { useMutationSubmit } from './mutation-submit'

// A guest on the Link da Sessão (#399): "Não estou na lista" and her own Letterboxd or Trakt. She may not know the
// app: no jargon.

const who = (owner: string | null) => owner ?? 'quem abriu a Sessão'

const GUEST_JOIN = {
  open: 'Não estou na lista',
  name: 'Seu nome',
  nameHint: 'como o grupo te chama',
  join: 'Entrar na noite',
  joining: 'Entrando…',
  lead: (owner: string | null) =>
    `Você entra na lista desta noite e o Finder começa a guardar o seu gosto. ${capitalized(who(owner))} pode tirar você da lista depois.`,
  refusals: {
    nome: 'Escreva o seu nome.',
    longo: 'Esse nome é comprido demais: use até 40 letras.',
    existe:
      'Esse nome já é de outra pessoa no Finder: acrescente um sobrenome.',
    // Without the name (an old link's `quem`): the line says it plainly.
    presente: 'Esse nome já está na lista: toque no nome acima.',
    limite:
      'A conta de quem te mandou o link já cuida do máximo de Pessoas. Peça pra essa pessoa tirar alguém ou pôr você na lista.',
    falha: 'Não deu para entrar agora. Tente de novo daqui a pouco.',
  } satisfies Record<JoinRefusal, string>,
  /** The name is a Presente's of this Session (#1099). */
  present: (name: string) =>
    `${capitalized(name)} já está na lista: toque no nome acima.`,
} as const

function capitalized(text: string): string {
  return text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1)
}

// A guest on the Link da Sessão (#399): "Não estou na lista" under the
// names, the invite to bring her taste on her film list, and the page that
// brings it, which is also her first step once she joined (#1490). Plain
// forms: they work before the JavaScript, but the mapped CSV and the
// Sagas, which need it.

/** Why the server refused her last name: a Presente's says whose. */
const refusalText = (refusal: JoinRefusal, present?: string) =>
  refusal === 'presente' && present !== undefined
    ? GUEST_JOIN.present(present)
    : GUEST_JOIN.refusals[refusal]

/** Her name, with why the server refused the last one. */
function NameField({
  refusal,
  present,
}: {
  refusal?: JoinRefusal
  present?: string
}) {
  const problem = useId()
  return (
    <FieldLabel
      label={GUEST_JOIN.name}
      hint={GUEST_JOIN.nameHint}
      error={refusal && { id: problem, text: refusalText(refusal, present) }}
    >
      <input
        type="text"
        name="nome"
        required
        maxLength={40}
        autoComplete="given-name"
        aria-invalid={refusal ? true : undefined}
        aria-describedby={refusal ? problem : undefined}
        className={FIELD}
      />
    </FieldLabel>
  )
}

/** The name field empty (spaces only too): the server's own `nome`, said
 * on the page before the post, focused (#1236). */
const emptyName = (form: HTMLFormElement): boolean => {
  const name = form.elements.namedItem('nome')
  if (!(name instanceof HTMLInputElement) || name.value.trim() !== '')
    return false
  name.focus()
  return true
}

type GuestJoinProps = {
  session: string
  token: string
  /** Who opened the Session, by name, when the link knows it. */
  owner: string | null
  refusal?: JoinRefusal
  /** For `presente`: the Presente whose name she typed (#1099). */
  present?: string
}

/** "Não estou na lista", folded under the names: her name, and she joins
 * the night. Open when the server refused the name it got. No browser
 * bubble: an empty name is told in Portuguese under the field. */
export function GuestJoin({
  session,
  token,
  owner,
  refusal,
  present,
}: GuestJoinProps) {
  const [empty, setEmpty] = useState(false)
  const shown = empty ? 'nome' : refusal
  return (
    <details
      open={refusal !== undefined}
      className="group rounded-md border border-line bg-raised p-lg"
    >
      <summary className="flex min-h-touch cursor-pointer list-none items-center justify-between gap-2 text-title-s select-none [&::-webkit-details-marker]:hidden">
        {GUEST_JOIN.open}
        <InlineIcon
          name="chevron"
          className="size-[18px] text-fg-2 transition-[rotate] group-open:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <ValidatedForm
        submit={guestJoinSubmit}
        values={{ sessao: session, chave: token }}
        action={GUEST_JOIN_ACTION}
        label={GUEST_JOIN.open}
        check={(form) => {
          const missing = emptyName(form)
          setEmpty(missing)
          return !missing
        }}
        className="flex flex-col gap-md pt-md"
      >
        {(busy) => (
          <>
            <NameField refusal={shown} present={present} />
            <p className="max-w-[60ch] text-caption text-pretty text-fg-2">
              {GUEST_JOIN.lead(owner)}
            </p>
            <button
              type="submit"
              disabled={busy}
              className={buttonVariants({ className: 'self-start' })}
            >
              <BusyLabel
                busy={busy}
                label={GUEST_JOIN.join}
                pending={GUEST_JOIN.joining}
              />
            </button>
          </>
        )}
      </ValidatedForm>
    </details>
  )
}

/** The way to bring her Letterboxd or Trakt: on a guest's film list, on
 * Como foi and on Meu gosto right after a claim (#1295), each with its
 * own lead. */
export function GuestTasteInvite({
  href,
  lead = GUEST_IMPORT.inviteLead,
}: {
  href: string
  lead?: string
}) {
  return (
    <aside className="flex flex-col gap-xs rounded-md border border-line bg-raised p-lg">
      <h2 className="text-title-s">{GUEST_IMPORT.title}</h2>
      <p className="max-w-[60ch] text-pretty text-fg-2">{lead}</p>
      <AppLink href={href} className={buttonVariants({ variant: 'link' })}>
        {GUEST_IMPORT.invite}
      </AppLink>
    </aside>
  )
}

/** A profile name and its button, as one form. */
function ProfileForm({
  afterNight,
  action,
  kind,
  copy,
  refused,
  recommended = false,
}: {
  action: string
  afterNight: boolean
  kind: 'rss' | 'trakt'
  copy: { title: string; user: string; hint: string; send: string }
  refused?: string
  /** The one path the page leads with: the velvet button (#1295). */
  recommended?: boolean
}) {
  const field = useId()
  const hint = `${field}-dica`
  const problem = `${field}-problema`
  return (
    <ValidatedForm
      submit={afterNight ? quickReactionImportSubmit : guestImportSubmit}
      values={{ acao: kind }}
      action={action}
      label={copy.title}
      fieldMessages
      className="flex flex-col gap-sm"
    >
      {(busy, said) => {
        const error = said('usuario') ?? refused
        return (
          <>
            {/* The heading is the field's label (#2832). */}
            <div className="flex flex-col gap-2xs">
              <h2 className="text-title-s">
                <label htmlFor={field}>{copy.user}</label>
              </h2>
              <p id={hint} className="text-caption text-fg-2">
                {copy.hint}
              </p>
            </div>
            <input
              id={field}
              type="text"
              name="usuario"
              required
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${problem} ${hint}` : hint}
              className={FIELD}
            />
            {error && (
              <p
                id={problem}
                className="flex items-start gap-2xs text-meta text-ink"
              >
                <Icon name="alert" className="mt-px size-4 shrink-0" />
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={busy}
              className={buttonVariants({
                variant: recommended ? 'primary' : 'option',
                className: 'self-start',
              })}
            >
              <BusyLabel
                busy={busy}
                label={copy.send}
                pending={GUEST_IMPORT.sending}
              />
            </button>
          </>
        )
      }}
    </ValidatedForm>
  )
}

/** Either service's exported ZIP. */
function FileForm({
  action,
  refused,
  afterNight,
}: {
  afterNight: boolean
  action: string
  refused?: string
}) {
  const { file } = GUEST_IMPORT
  const heading = useId()
  return (
    <ValidatedForm
      submit={afterNight ? quickReactionImportSubmit : guestImportSubmit}
      values={{ acao: 'arquivo' }}
      action={action}
      label={file.title}
      upload
      fieldMessages
      className="flex flex-col gap-sm"
    >
      {(busy, said) => (
        <>
          <h2 id={heading} className="text-title-s">
            {file.label}
          </h2>

          <FilePicker
            name="arquivo"
            label={{ headingId: heading }}
            accept=".zip,application/zip"
            extensions={['.zip']}
            wrongType={file.wrongType}
            copy={file.copy}
            error={said('arquivo') ?? refused}
          />
          <button
            type="submit"
            disabled={busy}
            className={buttonVariants({
              variant: 'option',
              className: 'self-start',
            })}
          >
            <BusyLabel
              busy={busy}
              label={file.send}
              pending={GUEST_IMPORT.sending}
            />
          </button>
        </>
      )}
    </ValidatedForm>
  )
}

type ImportDoneProps = {
  notice: GuestImportNotice
  ratings: number
  seen: number
}

/** What the last post brought; after the night, no list was redone. */
function ImportDone({
  done,
  afterNight,
}: {
  done: ImportDoneProps
  afterNight: boolean
}) {
  const said = afterNight ? GUEST_IMPORT.afterNight.done : GUEST_IMPORT.done
  return (
    <Notice tone="ok">
      {done.notice === 'repetido'
        ? GUEST_IMPORT.repeated
        : said(done.ratings, done.seen)}
    </Notice>
  )
}

/** Which form a refusal belongs under. */
const PLACE: Record<GuestImportRefusal, 'rss' | 'trakt' | 'file' | 'page'> = {
  arquivo: 'file',
  grande: 'file',
  origem: 'file',
  usuario: 'rss',
  'trakt-usuario': 'trakt',
  'trakt-privado': 'trakt',
  'trakt-off': 'trakt',
  fonte: 'page',
  pedido: 'page',
  falha: 'page',
  indisponivel: 'page',
}

/** Trakt and the ZIP, folded under the Letterboxd profile; open when the
 * refusal belongs to one of them (#1295). */
function OtherWays({
  open,
  summary = GUEST_IMPORT.otherWays,
  children,
}: {
  open: boolean
  summary?: string
  children: ReactNode
}) {
  return (
    <details
      open={open}
      className="group rounded-md border border-line bg-raised p-lg"
    >
      <summary className="flex min-h-touch cursor-pointer list-none items-center justify-between gap-2 text-title-s select-none [&::-webkit-details-marker]:hidden">
        {summary}
        <InlineIcon
          name="chevron"
          className="size-[18px] text-fg-2 transition-[rotate] group-open:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div className="flex flex-col gap-lg pt-md">{children}</div>
    </details>
  )
}

/** The guest's forms, each with the refusal that belongs to it: her
 * Letterboxd profile first, the one recommended path, Trakt and the ZIP
 * folded (#1295), and on the link every other source folded under them
 * (#1490). */
function ImportForms({
  action,
  refusal,
  done,
  afterNight,
  more,
  lead,
}: {
  action: string
  refusal?: GuestImportRefusal
  done?: ImportDoneProps
  afterNight: boolean
  more?: ReactNode
  lead: string
}) {
  const place = refusal && PLACE[refusal]
  const said = refusal && GUEST_IMPORT.refusals[refusal]
  return (
    <>
      <p className="max-w-[60ch] text-pretty text-fg-2">{lead}</p>
      {done && <ImportDone done={done} afterNight={afterNight} />}
      {place === 'page' && <Alert>{said}</Alert>}
      <ProfileForm
        afterNight={afterNight}
        action={action}
        kind="rss"
        copy={GUEST_IMPORT.letterboxd}
        refused={place === 'rss' ? said : undefined}
        recommended
      />
      <OtherWays open={place === 'trakt' || place === 'file'}>
        <ProfileForm
          afterNight={afterNight}
          action={action}
          kind="trakt"
          copy={GUEST_IMPORT.trakt}
          refused={place === 'trakt' ? said : undefined}
        />
        <FileForm
          afterNight={afterNight}
          action={action}
          refused={place === 'file' ? said : undefined}
        />
      </OtherWays>
      {more}
    </>
  )
}

type GuestImportProps = {
  guest: boolean
  /** Where the forms post: the link rides in the address. */
  action: string
  /** Her film list, or her Nota on Como foi. */
  back: string
  refusal?: GuestImportRefusal
  done?: ImportDoneProps
  /** From Como foi: the back link is her Nota, and no list is redone. */
  afterNight?: boolean
  /** On the link (#1490): every other source, folded
   * (`GuestMoreSources`), with the refusal that belongs to it. */
  more?: ReactNode
  /** On the link (#1490): the Sagas picker, under the sources. */
  sagas?: ReactNode
  /** Right after "Não estou na lista" (#1490): where Pular goes, in
   * place of the way back. */
  skip?: string
}

/** `/participar/importar`, and Como foi's after the night (#1356): a
 * guest brings her Letterboxd (profile name) or Trakt (public profile
 * name), or either's exported ZIP. `done` is what the last post brought;
 * `refusal`, why it did not run. Someone who did not join by the link
 * only reads that this is not for her. */
export function GuestImport({
  guest,
  action,
  back,
  refusal,
  done,
  afterNight = false,
  more,
  sagas,
  skip,
}: GuestImportProps) {
  return (
    <section aria-labelledby="trazer-gosto" className="flex flex-col gap-lg">
      <div className="flex flex-col gap-1">
        {!skip && (
          <ScreenBackLink
            back={{
              href: back,
              label: afterNight
                ? GUEST_IMPORT.afterNight.back
                : GUEST_IMPORT.back,
            }}
          />
        )}
        <h1 id="trazer-gosto" className={PAGE_TITLE}>
          {GUEST_IMPORT.title}
        </h1>
      </div>
      {!guest ? (
        <p className="max-w-[60ch] text-pretty text-fg-2">
          {GUEST_IMPORT.notGuest}
        </p>
      ) : (
        <>
          <ImportForms
            action={action}
            refusal={refusal}
            done={done}
            afterNight={afterNight}
            more={more}
            lead={skip ? GUEST_IMPORT.startLead : GUEST_IMPORT.lead}
          />
          {sagas}
        </>
      )}
      {skip && (
        <AppLink
          href={skip}
          className={buttonVariants({
            variant: 'link',
            className: 'self-start',
          })}
        >
          {GUEST_IMPORT.skip}
        </AppLink>
      )}
    </section>
  )
}

// The guest's other sources on "Traga o seu gosto" (#1490): every source of the Importar but Letterboxd and Trakt,
// folded under them. A file of another site (IMDb, Netflix, TV Time, Simkl; the server tells which by what it holds)
// and a CSV of anywhere with its columns, posted as the guest's other forms, signed by the Session's Dono. Apart from
// `guest-link.tsx`, so her film list does not load the CSV mapper.

/** The fold's forms (#1490): where they post, the guest the CSV preview
 * is for, and which of them posted last. */
type MoreSourcesProps = {
  file: string
  csv: string
  person: string
  preview: CsvPreviewer
  from?: GuestImportForm
}

/** A file of another site the Importar reads: the server tells which by
 * what it holds. */
function OtherFileForm({
  action,
  refused,
}: {
  action: string
  refused?: string
}) {
  const { other, picker } = PERSON_IMPORTS
  const copy = GUEST_IMPORT.more.file
  const heading = useId()
  return (
    <ValidatedForm
      submit={guestImportSubmit}
      values={{ acao: 'arquivo' }}
      action={action}
      label={copy.title}
      upload
      fieldMessages
      className="flex flex-col gap-sm"
    >
      {(busy, said) => (
        <>
          <h3 id={heading} className="text-title-s">
            {other.file}
          </h3>

          <FilePicker
            name="arquivo"
            label={{ headingId: heading }}
            accept=".zip,application/zip,.csv,text/csv,.json,application/json"
            extensions={['.zip', '.csv', '.json']}
            wrongType={other.wrongType}
            copy={picker}
            error={said('arquivo') ?? refused}
          />
          <button
            type="submit"
            disabled={busy}
            className={buttonVariants({
              variant: 'option',
              className: 'self-start',
            })}
          >
            <BusyLabel
              busy={busy}
              label={copy.send}
              pending={GUEST_IMPORT.sending}
            />
          </button>
        </>
      )}
    </ValidatedForm>
  )
}

/** Every other source of the Importar, folded under Letterboxd and Trakt
 * (#1490): how to get each site's file, the file, and a CSV of anywhere
 * with its columns. Open when the last post of one came back refused. */
export function GuestMoreSources({
  more,
  refusal,
}: {
  more: MoreSourcesProps
  refusal?: GuestImportRefusal
}) {
  const said = refusal && MORE_REFUSALS[refusal]
  return (
    <OtherWays open={said !== undefined} summary={GUEST_IMPORT.more.title}>
      <ServiceGuides />
      <OtherFileForm
        action={more.file}
        refused={more.from === 'outro' ? said : undefined}
      />
      <CsvMapper
        slug={more.person}
        preview={more.preview}
        action={more.csv}
        refused={more.from === 'csv' ? said : undefined}
        plain
      />
    </OtherWays>
  )
}

// "Queremos ver" (#502): a pill per Casa that puts the film on its Lista da Casa or takes it off, pressed while the
// film is on it. On a Cartaz card for the Dono (the Session's Casa, else each of hers), and on the Link da Sessão's
// film sheet for a Presente of the Session's Casa. A plain POST that comes back to `back` before the JavaScript; with
// it, the page stays where it is and the pill flips once the server took it. A failure goes to the Casa's page, which
// says so.

/** The id of the form a Cartaz card's pill posts by, for `film` and the
 * Casa `household`: inside the Cartaz's reply form, the pill's own form
 * cannot nest (the browser drops it, and the pill would post the reply),
 * so the Cartaz puts it after the reply form (`CardWantedForms`) and the
 * pill's fields name it (`form`). */
const wantedFormId = (household: string, film: string) =>
  `lista-${household}-${film}`

type PillProps = {
  list: WantedList
  film: string
  back: string
  link?: ListLink
  one: boolean
}

type PillState = {
  on: boolean
  busy: boolean
  /** The form the fields post by, when it is not the one around them. */
  form?: string
  onPress?: (event: MouseEvent<HTMLButtonElement>) => void
}

/** The post's fields, hidden: what to do with which film, where to come
 * back, and the link's own when a Presente posts. */
const pillValues = ({ film, back, link }: PillProps, on: boolean) => ({
  acao: on ? 'tirar' : 'por',
  filme: film,
  volta: back,
  ...(link && {
    sessao: link.session,
    chave: link.token,
    presente: link.person,
  }),
})

function PillFields({
  on,
  busy,
  form,
  onPress,
  ...pill
}: PillProps & PillState) {
  return (
    <>
      <button
        ref={
          form
            ? (button) =>
                controlValues(pillValues(pill, on))(button?.form ?? null)
            : undefined
        }
        type="submit"
        form={form}
        disabled={busy}
        aria-pressed={on}
        aria-label={WANTED_COPY.toggleLabel(pill.list.name, on)}
        onClick={onPress}
        className={formButtonClass({
          variant: 'option',
          className: `gap-sm ${PRESSED_PILL}`,
        })}
      >
        {on && <Icon name="check" className="size-4 shrink-0" />}
        <MarkText>{WANTED_COPY.toggle(pill.list.name, pill.one)}</MarkText>
      </button>
    </>
  )
}

/** Whether the answer `to` took: the pill flips; a failure goes to the
 * Casa's page. */
const flipOn = (on: boolean, setOn: (on: boolean) => void) => (to: string) => {
  if (to.includes('lista=falha')) return false
  setOn(!on)
  return true
}

function Pill(props: PillProps) {
  const { list, film, link } = props
  const [on, setOn] = useState(() => list.films.includes(film))
  return (
    <PostAnswers onAnswer={flipOn(on, setOn)}>
      <ValidatedForm
        submit={link ? linkListSubmit : householdListSubmit}
        values={pillValues(props, on)}
        action={link ? LINK_LIST_PATH : householdListPath(list.household)}
        label={WANTED_COPY.toggleLabel(list.name, on)}
      >
        {(busy) => <PillFields {...props} on={on} busy={busy} />}
      </ValidatedForm>
    </PostAnswers>
  )
}

/** A Cartaz card's pill inside the reply form: its fields name the form
 * after it, and with the JavaScript the press posts that form by `fetch`. */
function ReplyPill(props: PillProps) {
  const { list, film } = props
  const [on, setOn] = useState(() => list.films.includes(film))
  const { send, busy, failed } = useMutationSubmit(flipOn(on, setOn))
  return (
    <span className="contents">
      <PostFailed failed={failed} />
      <PillFields
        {...props}
        on={on}
        busy={busy !== null}
        form={wantedFormId(list.household, film)}
        onPress={(event) => {
          const form = event.currentTarget.form
          if (!form) return
          event.preventDefault()
          send(form, event.currentTarget, householdListSubmit)
        }}
      />
    </span>
  )
}

/** The pills of `lists` for `film`; nothing without a list. */
function WantedToggle({
  lists,
  film,
  back,
  link,
  className,
}: {
  lists: readonly WantedList[]
  film: string
  /** The page to come back to before the JavaScript. */
  back: string
  link?: ListLink
  className?: string
}): ReactNode {
  const inReply = useContext(InReplyForm)
  if (lists.length === 0) return null
  return (
    <div className={`flex flex-wrap gap-sm ${className ?? ''}`}>
      {lists.map((list) => {
        const pill = { list, film, back, link, one: lists.length === 1 }
        return inReply ? (
          <ReplyPill key={list.household} {...pill} />
        ) : (
          <Pill key={list.household} {...pill} />
        )
      })}
    </div>
  )
}

/** A Cartaz card's "Queremos ver", when its page gave lists. */
export function CardWantedToggle({
  film,
  className = 'col-span-2 min-[560px]:col-span-1 min-[560px]:col-start-2',
}: {
  film: string
  /** The grid cell; the film sheet's actions give none. */
  className?: string
}): ReactNode {
  const wanted = useContext(CardWanted)
  if (wanted === null) return null
  return (
    <WantedToggle
      lists={wanted.lists}
      film={film}
      back={wanted.back}
      className={className}
    />
  )
}

/** The film sheet's "Queremos ver", when its page gave a list. */
export function SheetWantedToggle({ film }: { film: string }): ReactNode {
  const wanted = useContext(SheetWanted)
  if (wanted === null) return null
  return (
    <WantedToggle
      lists={[wanted.list]}
      film={film}
      back={wanted.back}
      link={wanted.link}
      className="justify-center"
    />
  )
}

/** The forms the pills of a Cartaz in reply post by (`InReplyForm`), one
 * per film and list, after the reply form; empty, the fields are the
 * pills'. */
export function CardWantedForms({
  films,
}: {
  films: readonly string[]
}): ReactNode {
  const wanted = useContext(CardWanted)
  if (wanted === null) return null
  // One hidden box: each empty form, a flex item of the page, added one
  // of its gaps, a blank band under the Cartaz (#1298). The buttons find
  // their form by its id all the same.
  return (
    <div hidden>
      {wanted.lists.flatMap((list) =>
        films.map((film) => (
          <form
            key={wantedFormId(list.household, film)}
            id={wantedFormId(list.household, film)}
            method="post"
            action={householdListPath(list.household)}
          />
        )),
      )}
    </div>
  )
}
