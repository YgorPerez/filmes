import {
  useId,
  useState,
  type KeyboardEvent,
  type FormEventHandler,
  type ReactNode,
  useEffect,
  useRef,
  type FormEvent,
  Fragment,
} from 'react'
import { FIELD } from './ds/button-class'
import { FieldLabel } from './ds/chip'
import { InlineIcon as Icon, InlineIcon, Icon as DsIcon } from './ds/icons'
import type { Missing } from './billboard-lines'
import { buttonVariants } from './session-actions'
import { SESSIONS, TONIGHT } from './billboard-lines'
import type { SessionLinkView, LinkPerson } from '#/platform/session-link'
import { RatingScale } from './rating-scale'
import { AppLink, Button } from './ds/button'
import { tonightSubmit } from '#/content/session-mutations'
import { MutationForm, ValidatedForm, useHydrated } from './post-form'
import type { FilmDetails as Details, WatchProviders } from '@filmes/engine'
import { AgeRating, FilmDetails, ChipAgeRating } from './film-details'
import { WatchProvidersBlock } from './explore-tabs'
import { FilmTitle } from './ds/film-cover'
import { joinCodeSubmit } from '#/content/session-link'
import { JOIN_CODE_ACTION, type JoinCodeRefusal } from '#/content/paths'
import { JOIN_CODE, GUEST_IMPORT } from './import-status'
import { GuestTasteInvite } from './guest-link'
import { BusyLabel } from './ds/button'
import { attendeeEditSubmit } from '#/content/session-mutations'
import { RATING_MODE_PATH, ratingModeFor } from '#/content/gallery-search'
import type { PersonCreateRefusal } from '#/content/person-action'
import { sessionPath, personPath } from '#/content/paths'
import type { SessionItem, SessionPerson } from '#/platform/sessions'
import { SessionFrame, SessionDate, Avatars } from './session-frame'
import { Option } from './ds/option'
import { Alert } from './ds/notice'
import { PEOPLE } from './account-labels'
import { Section, ActionTextField } from './person-parts'
import { weekdayDate } from './dates'
import { Chip } from './ds/chip'
import { Avatar } from './ds/avatar'
import { ShelfLabel, SessionCover } from './session-frame'
import { joinDurations, PARTICIPATION } from './billboard-lines'
import { NOMINATE } from './gallery-query'
import { VOTES } from './vote-sides'
import { hasVoted } from './request-summary'

// Whoever is not a chip of "Quem vai assistir?" (#1156): the Pessoas the
// Dono follows and the ones without a Conta she keeps, in a combobox (ARIA
// 1.2, list autocomplete) searched by name, with "Criar pessoa nova" as its
// last option. The arrows walk the list, Enter takes the option walked to
// (the first, with none walked to) and never sends the form around the
// field, Esc closes it. Before the JavaScript, `AttendeeSelect` is the same
// list in a select the form posts as one more Presente.

const copy = SESSIONS.form.others

/** A Pessoa the list offers. */
type AttendeeChoice = { readonly person: string; readonly name: string }

/** `text` as the search compares it: no case, no accents. */
const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()

/** Whether the name has the text wanted, both as `plain` leaves them. */
const named = (name: string, wanted: string) => plain(name).includes(wanted)

/** The options whose name has what was typed, in the list's order. */
const matching = (options: readonly AttendeeChoice[], typed: string) => {
  const wanted = plain(typed)
  return wanted === ''
    ? options
    : options.filter((option) => named(option.name, wanted))
}

/** Where the arrows move `active` among `count` options; -1 is none. */
const step = (active: number, count: number, key: string) =>
  key === 'ArrowDown'
    ? (active + 1) % count
    : active <= 0
      ? count - 1
      : active - 1

const OPTION =
  'flex min-h-touch cursor-pointer items-center border-rule px-lg py-xs not-first:border-t hover:bg-surface-2 aria-selected:bg-surface-2'

type ComboboxProps = {
  options: readonly AttendeeChoice[]
  onPick: (person: string) => void
  /** "Criar pessoa nova", with the name typed so far. Absent, the list
   * has no such option (Editar o pedido). */
  onCreate?: (typed: string) => void
}

/** The combobox's state: what was typed, the options it finds, the one
 * the arrows walked to and what the keys do. */
function useAttendeeList({ options, onPick, onCreate }: ComboboxProps) {
  const [typed, setTyped] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const found = matching(options, typed)
  const count = found.length + (onCreate ? 1 : 0)

  const close = () => {
    setOpen(false)
    setActive(-1)
  }
  const type = (text: string) => {
    setTyped(text)
    setOpen(true)
    setActive(-1)
  }
  const take = (index: number) => {
    const option = found[index]
    if (option) onPick(option.person)
    else if (onCreate && index === found.length) onCreate(typed.trim())
    else return
    setTyped('')
    close()
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') return close()
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setOpen(true)
      if (count > 0) setActive((now) => step(now, count, event.key))
      return
    }
    if (event.key !== 'Enter') return
    // Enter is the list's, never the form's.
    event.preventDefault()
    if (open) take(active === -1 ? 0 : active)
    else setOpen(true)
  }
  const show = () => setOpen(true)
  return { typed, open, active, found, close, type, take, onKeyDown, show }
}

type AttendeeList = ReturnType<typeof useAttendeeList>

const optionId = (id: string, index: number) => `${id}-option-${index}`

/** An option of the list: a tap, or Enter on it, takes it. */
function ListOption({
  id,
  selected,
  onTake,
  className = OPTION,
  children,
}: {
  id: string
  selected: boolean
  onTake: () => void
  className?: string
  children: string
}) {
  return (
    <li
      id={id}
      role="option"
      tabIndex={-1}
      aria-selected={selected}
      onClick={onTake}
      onKeyDown={(event) => {
        if (event.key === 'Enter') onTake()
      }}
      className={className}
    >
      {children}
    </li>
  )
}

/** The list under the field: the Pessoas found, then "Criar pessoa nova". */
function Options({
  id,
  list,
  create,
}: {
  id: string
  list: AttendeeList
  create: boolean
}) {
  const { typed, open, active, found, take } = list
  return (
    <ul
      id={`${id}-list`}
      role="listbox"
      aria-label={copy.list}
      hidden={!open}
      // The mouse down keeps the focus in the field, so the tap lands
      // before the list closes.
      onMouseDown={(event) => event.preventDefault()}
      className="absolute inset-x-0 top-[calc(100%+6px)] z-20 max-h-[min(50vh,320px)] overflow-y-auto rounded-card border border-rule bg-surface text-ink"
    >
      {found.length === 0 && (
        <li role="presentation" className="px-lg py-sm text-meta text-ink-2">
          {copy.none}
        </li>
      )}
      {found.map((option, index) => (
        <ListOption
          key={option.person}
          id={optionId(id, index)}
          selected={index === active}
          onTake={() => take(index)}
        >
          {option.name}
        </ListOption>
      ))}
      {create && (
        <ListOption
          id={optionId(id, found.length)}
          selected={active === found.length}
          onTake={() => take(found.length)}
          className={`${OPTION} font-display font-bold`}
        >
          {typed.trim() === '' ? copy.create : copy.createNamed(typed.trim())}
        </ListOption>
      )}
    </ul>
  )
}

function AttendeeCombobox(props: ComboboxProps) {
  const id = useId()
  const list = useAttendeeList(props)
  const { open, active } = list
  return (
    <div className="relative">
      <FieldLabel label={copy.label} hint={copy.hint}>
        {/* The search mark says the field looks people up (#1166). */}
        <span className="relative flex">
          <Icon
            name="search"
            className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-fg-2"
          />
          <input
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-controls={`${id}-list`}
            aria-autocomplete="list"
            aria-activedescendant={
              open && active !== -1 ? optionId(id, active) : undefined
            }
            autoComplete="off"
            placeholder={copy.placeholder}
            value={list.typed}
            onChange={(event) => list.type(event.target.value)}
            onFocus={list.show}
            onClick={list.show}
            onBlur={list.close}
            onKeyDown={list.onKeyDown}
            className={`${FIELD} w-full pl-10`}
          />
        </span>
      </FieldLabel>
      <Options id={id} list={list} create={Boolean(props.onCreate)} />
    </div>
  )
}

/** The same list before the JavaScript: a select the form posts as one
 * more of `presentes`; "Escolha" posts nobody. */
function AttendeeSelect({ options }: { options: readonly AttendeeChoice[] }) {
  if (options.length === 0) return null
  return (
    <FieldLabel label={copy.label} hint={copy.hint}>
      <select name="presentes" defaultValue="" className={FIELD}>
        <option value="">{copy.choose}</option>
        {options.map((option) => (
          <option key={option.person} value={option.person}>
            {option.name}
          </option>
        ))}
      </select>
    </FieldLabel>
  )
}

/** Tonight's film as the Cartaz's model has it (`BillboardTonight`),
 * without who is still voting. */
type TonightFilm = {
  film: string
  title: string
  /** Its Motivo; null with none. */
  reason: string | null
  confirmed: boolean
  /** The Votos' match confirmed it (#1511): "Deu match". */
  match?: true
  /** Where to watch it in Brazil (#482); absent when TMDB did not answer
   * or does not know the film. */
  watchProviders?: WatchProviders
}

type Ask = string | (() => void)

const NOBODY: Missing = { you: false, others: [] }

/** Where Confirmar posts tonight's film (`filme`), and how in the app. */
export type Confirm = {
  action: string
  post?: { onSubmit: FormEventHandler<HTMLFormElement>; busy: string | null }
}

type SessionTonightProps = {
  tonight: TonightFilm
  /** Who has not voted yet: the Dono who looks, and the others by name;
   * nobody by default. */
  waiting?: Missing
  /** The suggestion shows: everyone voted, or the Dono asked. */
  shown: boolean
  /** Where Confirmar posts; null for whoever cannot confirm. */
  confirm?: Confirm | null
  /** "Sugerir com os Votos de agora": its address, or what it does where
   * there is none (MCP Apps); null for whoever cannot ask. */
  ask?: Ask | null
  /** "Contar como foi"; null where there is none. */
  feedback?: string | null
  /** The film's Ficha técnica, as its card on the Cartaz has it (#572);
   * null where there is none (the Link da Sessão). */
  details?: Details | null
  /** Every Presente said yes to this very film (#647): the card says so,
   * and Todos toparam has no card of its own (#1036). */
  allYes?: boolean
  /** The film is the first of the list: the card says "O que teve mais
   * sins" (the Ordem is gone, #1529, #1530). A film nobody voted on may
   * sit above it (#1075). */
  first?: boolean
  /** What whoever cannot confirm reads in Confirmar's place; "Quem abriu
   * a Sessão confirma." by default. */
  instead?: ReactNode
  /** Someone sent her Votos: "Sugerir" waits for the first, with nothing
   * to suggest from before it (#1359). */
  voted?: boolean
}

/** Hoje é este (#398), on the Session's page and on the Link da Sessão:
 * tonight's film, the first of the group order, with its Motivo and,
 * where the Cartaz has them, its ClassInd and compact Ficha técnica
 * (#572). Once
 * everyone voted (or the Dono asked: `shown`), the suggestion, with
 * Confirmar for a Dono among the Presentes (`confirm`, posted with
 * `filme`); before, who is still voting and, for the Dono, the way to ask
 * (`ask`). Confirmed, the film, that the Votos closed and "conte como
 * foi" (`feedback`). Both say where to watch it (#482). */
export function SessionTonight({
  tonight,
  waiting = NOBODY,
  shown,
  confirm = null,
  ask = null,
  feedback = null,
  details = null,
  allYes = false,
  first = true,
  instead = null,
  voted = true,
}: SessionTonightProps) {
  if (!tonight.confirmed && !shown)
    return <Waiting waiting={waiting} ask={voted ? ask : null} />
  const heading = headingOf(tonight, allYes)
  // Todos toparam is the title, the reason and Confirmar: the Ficha is
  // on the film's card, below (#1359).
  const ficha = allYes && !tonight.confirmed ? null : details
  return (
    <section
      aria-labelledby="hoje-e-este"
      className="flex flex-col gap-sm rounded-md border border-line bg-raised p-xl"
    >
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <h2 id="hoje-e-este" className="text-caption text-fg-2">
          {heading}
        </h2>
        {tonight.confirmed && <ConfirmedMark />}
      </div>
      <TonightTitle
        tonight={tonight}
        ageRating={ficha?.ageRating}
        first={first}
      />
      <WatchProvidersBlock providers={tonight.watchProviders} />
      {ficha && <FilmDetails details={ficha} density="compact" />}
      {tonight.confirmed ? (
        <Closed feedback={feedback} />
      ) : (
        <Suggestion
          film={tonight.film}
          waiting={waiting}
          confirm={confirm}
          label={heading}
          instead={instead}
        />
      )}
    </section>
  )
}

/** Confirmed: more than the suggestion without its "?" (#1359), a ✓ and
 * the word as plain text, never framed like a button (#1649). */
function ConfirmedMark() {
  return (
    <span className="inline-flex items-center gap-2xs text-caption font-semibold text-fg">
      <InlineIcon name="check" className="size-[14px] text-ok" />
      {TONIGHT.confirmedMark}
    </span>
  )
}

/** Confirmed, suggested, or the one everyone said yes to. */
function headingOf(tonight: TonightFilm, allYes: boolean) {
  if (tonight.match) return TONIGHT.match
  if (tonight.confirmed) return TONIGHT.confirmed
  return allYes ? TONIGHT.allYesTonight : TONIGHT.suggested
}

/** The film's title with its ClassInd seal, and why it comes first. */
function TonightTitle({
  tonight,
  ageRating,
  first,
}: {
  tonight: TonightFilm
  ageRating: Details['ageRating'] | undefined
  first: boolean
}) {
  const why = [
    first ? TONIGHT.first : null,
    tonight.reason ? TONIGHT.reason(tonight.reason) : null,
  ].filter((part) => part !== null)
  return (
    <>
      <div className="flex items-center gap-sm">
        <FilmTitle
          as="p"
          title={tonight.title}
          titleClassName="text-title-m text-balance"
        />
        {ageRating && <AgeRating rating={ageRating} />}
      </div>
      {why.length > 0 && <p className="text-fg-2">{TONIGHT.why(why)}</p>}
    </>
  )
}

/** Still to confirm: who is missing, and Confirmar for a Dono. */
function Suggestion({
  film,
  waiting,
  confirm,
  label,
  instead,
}: {
  film: string
  waiting: Missing
  confirm: Confirm | null
  label: string
  instead: ReactNode
}) {
  return (
    <>
      {(waiting.you || waiting.others.length > 0) && (
        <p className="text-fg-2">{TONIGHT.sofar(waiting)}</p>
      )}
      {confirm ? (
        <ConfirmForm confirm={confirm} film={film} label={label} />
      ) : (
        (instead ?? <p className="text-fg-2">{TONIGHT.ownerConfirms()}</p>)
      )}
    </>
  )
}

/** Before everyone voted: who is missing, and the Dono's ask. */
function Waiting({ waiting, ask }: { waiting: Missing; ask: Ask | null }) {
  return (
    <section
      aria-label={TONIGHT.suggested}
      className="flex flex-wrap items-center gap-sm text-fg-2"
    >
      <p>{TONIGHT.waiting(waiting)}</p>
      {typeof ask === 'string' && (
        <AppLink href={ask} className={buttonVariants({ variant: 'option' })}>
          {TONIGHT.ask}
        </AppLink>
      )}
      {typeof ask === 'function' && (
        <button
          type="button"
          onClick={ask}
          className={buttonVariants({ variant: 'option' })}
        >
          {TONIGHT.ask}
        </button>
      )}
    </section>
  )
}

/** Confirmed: the Votos closed, and "Contar como foi" as a button: the
 * next step, not a link in a sentence (#1036). */
function Closed({ feedback }: { feedback: string | null }) {
  return (
    <div className="flex flex-col items-start gap-sm">
      <p>
        {TONIGHT.closed}
        {feedback && ` ${TONIGHT.after}`}
      </p>
      {feedback && (
        <AppLink
          href={feedback}
          className={buttonVariants({ variant: 'option' })}
        >
          {TONIGHT.tell}
        </AppLink>
      )}
    </div>
  )
}

/** Confirmar: posts `film` as tonight's film, under `label`. */
export function ConfirmForm({
  confirm,
  film,
  label,
  button = TONIGHT.confirm,
  beside = null,
}: {
  confirm: Confirm
  film: string
  label: string
  /** The button's words: "Confirmar", or Surpreenda-me's "Hoje é este"
   * (#935). */
  button?: string
  /** On the button's row, after it: Surpreenda-me's "Outro" (#1457). */
  beside?: ReactNode
}) {
  return (
    <MutationForm
      submit={tonightSubmit}
      values={{ filme: film }}

      action={confirm.action}
      onSubmit={confirm.post?.onSubmit}
      aria-label={label}
      className="flex flex-wrap items-center gap-sm"
    >
      <button
        type="submit"
        name="hoje"
        value="sim"
        disabled={confirm.post != null && confirm.post.busy !== null}
        className={buttonVariants()}
      >
        {button}
      </button>
      {beside}
      {confirm.post?.busy === 'hoje' && (
        <p role="status">{TONIGHT.confirming}</p>
      )}
    </MutationForm>
  )
}

/** Todos toparam (#647), on the Cartaz and on the Link da Sessão: the
 * first film, in the group order, every Presente sent a yes to, as soon as
 * she did. A Dono among the Presentes confirms it as Hoje é este right
 * there (`confirm`); whoever else looks reads who confirms. */
export function SessionAllYes({
  film,
  title,
  confirm = null,
  instead = null,
}: {
  film: string
  title: string
  /** Where Confirmar posts; null for whoever cannot confirm. */
  confirm?: Confirm | null
  /** What whoever cannot confirm reads instead; "Quem abriu a Sessão
   * confirma." by default. */
  instead?: ReactNode
}) {
  const label = TONIGHT.allYes(title)
  return (
    <section
      aria-label={label}
      className="flex flex-wrap items-center gap-sm rounded-md border border-line bg-raised p-lg"
    >
      <p className="text-title-m text-balance">{label}</p>
      {confirm ? (
        <ConfirmForm confirm={confirm} film={film} label={label} />
      ) : (
        (instead ?? <p className="text-fg-2">{TONIGHT.ownerConfirms()}</p>)
      )}
    </section>
  )
}

// "Tenho um código" (#646): on a TV browser or a borrowed phone, the Session's six characters from under the Cartaz's
// QR instead of the long link. A plain form: it works before the JavaScript. The field keeps one width, empty or with
// its error under it (#1357).

type JoinCodeFormProps = {
  refusal?: JoinCodeRefusal
  /** With `espera`, the seconds the field stays off (#1425). */
  wait?: number
  page?: boolean
}

/** A minute, when the address does not say the wait. */
const MINUTE_S = 60

/** Whether the wait of `espera` still runs: on from the page's first
 * paint after the JavaScript, off when its seconds are up. Before the
 * JavaScript, never: a field left off would stay off, and the server
 * says the wait again anyway. */
function useWaiting(refusal: JoinCodeRefusal | undefined, wait?: number) {
  const hydrated = useHydrated()
  const [over, setOver] = useState(false)
  const seconds = refusal === 'espera' ? (wait ?? MINUTE_S) : 0
  useEffect(() => {
    if (seconds === 0) return
    const timer = window.setTimeout(() => setOver(true), seconds * 1000)
    return () => window.clearTimeout(timer)
  }, [seconds])
  return { waiting: hydrated && seconds > 0 && !over, over }
}

/** The field, with why the server sent the last code back. `page`: it is
 * the whole page (no link at all), so its title is the page's. */
export function JoinCodeForm({
  refusal,
  wait,
  page = false,
}: JoinCodeFormProps) {
  const heading = useId()
  // Too many wrong codes (#1425): the field and Entrar stay off for the
  // rest of the minute, and the words go once it is up.
  const { waiting, over } = useWaiting(refusal, wait)
  const said = refusal === 'espera' && over ? undefined : refusal
  const problem = useId()
  const Title = page ? 'h1' : 'h2'
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-sm">
      <Title
        id={heading}
        className={`${page ? 'text-display font-stretch-condensed' : 'text-title-s'}`}
      >
        {JOIN_CODE.title}
      </Title>
      <p className="max-w-[60ch] text-pretty text-fg-2">{JOIN_CODE.lead}</p>
      <ValidatedForm
        submit={joinCodeSubmit}
        action={JOIN_CODE_ACTION}
        label={JOIN_CODE.title}
        className="flex flex-col gap-md"
      >
        {(busy) => (
          <>
            <FieldLabel
              label={JOIN_CODE.label}
              hint={JOIN_CODE.hint}
              error={said && { id: problem, text: JOIN_CODE.refusals[said] }}
            >
              <input
                type="text"
                name="codigo"
                required
                maxLength={9}
                autoComplete="off"
                autoCapitalize="characters"
                inputMode="text"
                enterKeyHint="go"
                autoCorrect="off"
                spellCheck={false}
                disabled={waiting}
                aria-invalid={said ? true : undefined}
                aria-describedby={said ? problem : undefined}
                className={`${FIELD} w-[280px] max-w-full text-display font-stretch-condensed tracking-widest uppercase`}
              />
            </FieldLabel>
            <button
              type="submit"
              disabled={busy || waiting}
              className={buttonVariants({ className: 'self-start' })}
            >
              <BusyLabel
                busy={busy}
                label={JOIN_CODE.enter}
                pending={JOIN_CODE.entering}
              />
            </button>
          </>
        )}
      </ValidatedForm>
    </section>
  )
}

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

// The Presente's side of the Link da Sessão (#180, #275): the first screen anyone outside the house sees. It lives in
// the same Locadora as the Dono's Cartaz: each film on its tape, the night's request on the shelf label, each
// Presente in her colour with her initial. No Evidence, Fato or Nota prevista reaches it.

type SessionLinkFilm = SessionLinkView['films'][number]

/** "2021 · 1h44 · Drama": the chips of a film's card. */
function FilmFacts({ film }: { film: SessionLinkFilm }) {
  const { card } = film
  if (!card) return null
  const chips = [
    ...(card.year ? [String(card.year)] : []),
    ...(card.duration ? [card.duration] : []),
    ...card.genres.slice(0, 2),
  ]
  return (
    <p className="flex flex-wrap items-center gap-xs">
      {chips.map((chip) => (
        <Chip key={chip}>{chip}</Chip>
      ))}
      {card.imdbRating && (
        <Chip>{PARTICIPATION.imdb(card.imdbRating, card.votesText)}</Chip>
      )}
      {/* The ClassInd badge, else another country's converted in words
          (#1222, #1369), both of the chips' size (#1413): a parent on
          the link sees the age without opening the film. */}
      <ChipAgeRating details={card.details} />
    </p>
  )
}

/** The link that leads nowhere: a broken or foreign link, or a Session
 * that already closed (with the film the night ended with), each with
 * what to do next. */
export function LinkUnavailable({
  closed,
}: {
  /** Null for a broken link; for a closed Session, the chosen film's
   * title, or null when the Feedback named none. */
  closed: { chosen: string | null } | 'deleted' | null
}) {
  const { unavailable } = PARTICIPATION
  return (
    <div className="flex flex-col gap-sm">
      <h1 className="text-display font-stretch-condensed text-balance">
        {closed === 'deleted'
          ? unavailable.deleted
          : closed
            ? unavailable.closed
            : unavailable.broken}
      </h1>
      <p className="max-w-[60ch] text-pretty text-fg-2">
        {closed === 'deleted'
          ? unavailable.deletedLead
          : closed
            ? unavailable.closedLead(closed.chosen)
            : unavailable.brokenLead}
      </p>
    </div>
  )
}

/** The link's first screen: who sent it and for when, the Presentes in
 * their colours, and "Quem é você?" with each guest's name. The Dono who
 * opened the Session votes on her own Cartaz, so her name is left out
 * (a guest could take it by mistake, with no login); only a Session with
 * no one else lists her, marked. */
export function LinkPicker({
  view,
  hrefFor,
  unknown = false,
}: {
  view: SessionLinkView
  /** Where a name leads: the page the link asked for, as that Presente. */
  hrefFor: (person: string) => string
  /** The link named a Presente who is not in the Session. */
  unknown?: boolean
}) {
  const guests = view.attendees.filter((person) => !person.owner)
  const names = guests.length > 0 ? guests : view.attendees
  return (
    <div className="flex flex-col gap-xl">
      <p className="text-fg-2">
        {PARTICIPATION.invited(view.owner)}
        <SessionDate date={view.date} />
      </p>
      <h1 className="text-display font-stretch-condensed text-balance">
        {PARTICIPATION.pick}
      </h1>
      {unknown && (
        <p className="text-fg" role="status">
          {PARTICIPATION.unknownPerson}
        </p>
      )}
      <ul className="flex flex-col gap-sm">
        {names.map((person) => (
          <li key={person.person}>
            <AppLink
              href={hrefFor(person.person)}
              data-route
              className={buttonVariants({
                variant: 'option',
                className: 'min-h-[56px] w-full justify-start gap-md',
              })}
            >
              <span aria-hidden="true">
                <Avatar person={person} named />
              </span>
              {person.name}
              {person.owner && (
                <span className="text-caption text-fg-2">{` · ${PARTICIPATION.opened}`}</span>
              )}
            </AppLink>
          </li>
        ))}
      </ul>
      <p className="max-w-[60ch] text-caption text-fg-2">
        {PARTICIPATION.noLogin}
      </p>
    </div>
  )
}

/** Above every page once a Presente is chosen: her colour and name, at
 * body weight so the page's title leads, and the way back to the names;
 * for the opener, who came by her login and is no name there, the way
 * back to her Cartaz (#376). */
export function LinkHeader({
  person,
  notYou,
  cartaz,
}: {
  person: LinkPerson
  notYou: string
  cartaz: string
}) {
  return (
    <header className="flex flex-wrap items-center gap-sm border-b border-line pb-md">
      <span aria-hidden="true">
        <Avatar person={person} named />
      </span>
      <p>
        {`${PARTICIPATION.as} `}
        <strong className="">{person.name}</strong>
      </p>
      <AppLink
        href={person.owner ? cartaz : notYou}
        className={buttonVariants({
          variant: 'link',
          className: 'ml-auto min-h-touch',
        })}
      >
        {person.owner ? PARTICIPATION.toCartaz : PARTICIPATION.notYou}
      </AppLink>
    </header>
  )
}

/** The Sessão's films, one row each, and the Presentes who left (`left`).
 * `arrived`: some film already has her vote, so a film without one came
 * in after her Votos: each such row a "novo" in `fg-2` (#1413); the "Se
 * quiser" row to vote on them says how many, so no line above the list
 * repeats it (#1457). */
export function LinkFilmList({
  films,
  left,
  arrived,
  labelledBy,
}: Pick<SessionLinkView, 'films' | 'left'> & {
  arrived: boolean
  labelledBy?: string
}) {
  return (
    <>
      <ol
        aria-labelledby={labelledBy}
        className="rounded-md border border-line bg-raised px-md"
      >
        {films.map((film, i) => (
          <LinkFilmRow
            key={film.id}
            film={film}
            first={i === 0}
            arrived={arrived}
          />
        ))}
      </ol>
      {left.no.length > 0 && (
        <p className="text-caption text-fg-2">
          {PARTICIPATION.leftNo(left.no)}
        </p>
      )}
      {left.seen.length > 0 && (
        <p className="text-caption text-fg-2">
          {PARTICIPATION.leftSeen(left.seen)}
        </p>
      )}
    </>
  )
}

function LinkFilmRow({
  film,
  first,
  arrived = false,
}: {
  film: SessionLinkFilm
  first: boolean
  arrived?: boolean
}) {
  return (
    <li className="grid grid-cols-[64px_1fr] items-start gap-md border-b border-line py-md last:border-b-0">
      <div className="relative">
        <SessionCover
          poster={film.card?.poster ?? null}
          title={film.title}
          sizes="64px"
          load={first ? 'priority' : 'lazy'}
          className="w-full"
        />
      </div>
      <div className="flex min-w-0 flex-col gap-xs">
        <p className="text-title-s text-balance">
          <span className="text-fg-2 tabular-nums">{`${film.position}. `}</span>
          {film.title}
        </p>
        <FilmFacts film={film} />
        {film.nomination && (
          <p className="text-caption text-fg">
            {NOMINATE.by(film.nomination.by, film.nomination.notMoods)}
          </p>
        )}
        {film.mine ? (
          <p className="text-caption text-fg-2">
            {PARTICIPATION.mine(film.mine)}
          </p>
        ) : (
          // Her own Indicação came in after her Votos too, but she knows
          // it (#935).
          arrived &&
          !film.nomination?.yours && (
            <p className="text-caption text-fg-2">{PARTICIPATION.arrived}</p>
          )
        )}
      </div>
    </li>
  )
}

/** Confirmar on the link: for the Dono who opened the Session, logged
 * in. */
const linkConfirm = (view: SessionLinkView) =>
  view.selected?.owner ? { action: `${sessionPath(view.session)}/hoje` } : null

/** What the link says in Confirmar's place: a Dona who did not open the
 * Session confirms on the Cartaz; anyone else reads the opener's name
 * (#1238). */
function Instead({ view }: { view: SessionLinkView }) {
  if (view.selected?.dono)
    return (
      <AppLink
        href={sessionPath(view.session)}
        className={buttonVariants({ variant: 'option' })}
      >
        {TONIGHT.confirmOnCartaz}
      </AppLink>
    )
  return <p className="text-fg-2">{TONIGHT.ownerConfirms(view.owner)}</p>
}

function GuestFeedback({ film, name }: { film: string; name: string }) {
  const [step, show] = useState<
    'closed' | 'ready' | 'saving' | 'saved' | 'failed'
  >('closed')
  async function submit(rating: number) {
    show('saving')
    try {
      const response = await fetch('/api/tv/convite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: window.location.pathname + window.location.search,
          action: 'tell',
          film,
          rating,
        }),
      })
      if (!response.ok) return show('failed')
      const result = (await response.json()) as { view?: { saved?: boolean } }
      show(result.view?.saved ? 'saved' : 'failed')
    } catch {
      show('failed')
    }
  }
  if (step === 'closed')
    return (
      <Button variant="secondary" onClick={() => show('ready')}>
        Contar como foi
      </Button>
    )
  if (step === 'saved' || step === 'saving')
    return (
      <p role="status">
        {step === 'saved' ? 'Resposta gravada.' : 'Gravando…'}
      </p>
    )
  return (
    <section className="grid gap-sm">
      <p>{name}, qual é a sua nota?</p>
      {step === 'failed' && (
        <p role="alert">
          Não deu para gravar. Confira o convite e tente de novo.
        </p>
      )}
      <RatingScale
        label={'Nota de ' + name}
        onRate={(rating) => void submit(rating)}
      />
      <Button variant="quiet" onClick={() => show('closed')}>
        Agora não
      </Button>
    </section>
  )
}

/** Todos toparam and Hoje é este share a card when they name the same film. */
function LinkTonight({ view }: { view: SessionLinkView }) {
  const film = view.films.find((f) => f.id === view.allYes?.[0])
  const tonight = view.tonight
  const allYes = film !== undefined && !tonight?.confirmed
  const same = allYes && tonight?.film === film.id
  return (
    <>
      {tonight?.confirmed && view.selected && !view.selected.owner && (
        <GuestFeedback film={tonight.film} name={view.selected.name} />
      )}
      {allYes && !same && (
        <SessionAllYes
          film={film.id}
          title={film.title}
          confirm={linkConfirm(view)}
          instead={<Instead view={view} />}
        />
      )}
      {tonight && (
        <SessionTonight
          tonight={tonight}
          shown
          allYes={same}
          first={view.films[0]?.id === tonight.film}
          confirm={same ? linkConfirm(view) : null}
          instead={<Instead view={view} />}
        />
      )}
    </>
  )
}

/** What the link adds once her Votos are in, beside the films' own
 * steps: an Indicação until Hoje é este (#506) and, for a guest, her own
 * Letterboxd or Trakt (#399). */
export type LinkInvites = {
  nominate: { href: string; yours?: string } | null
  taste: string | null
}

type LinkFilmsProps = {
  view: SessionLinkView
  /** The deck's address; `revote` is the deck over every film. */
  vote: { deck: string; revote: string }
  /** The Perguntas par a par's address. */
  questions: string
  /** Quem já viu?, folded above the films (#543, #967): what she marks
   * there leaves the list before she votes. */
  seenCheck?: ReactNode
  /** Once she voted, Quem já viu? as a row of "Se quiser" (#1413); null
   * when she has nothing to mark. */
  seenRow?: ReactNode
  /** Shown in the "Se quiser" rows once she voted. */
  invites?: LinkInvites
}

/** The chosen Presente's home on the link: the night's shelf label, the
 * films in order with their tapes, Votar as the one orange button; once
 * she voted, one status at the top and what she may still do, rows of one
 * weight (#1355). */
export function LinkFilms({
  view,
  vote,
  questions,
  seenCheck,
  seenRow = null,
  invites = { nominate: null, taste: null },
}: LinkFilmsProps) {
  const { films } = view
  const done = hasVoted(films)
  const open = !view.tonight?.confirmed
  // Tonight's film leads once there is one (#1587): the list no longer
  // "may change", and nothing on it is "novo".
  const night = view.tonight !== undefined
  return (
    <section
      aria-labelledby="filmes-da-sessao"
      className="group/link flex flex-col gap-lg"
    >
      {night && <LinkTonight view={view} />}
      <LinkFilmsHead view={view} done={done} night={night} />
      {!night && <LinkTonight view={view} />}
      {seenCheck}
      <LinkLineup
        view={view}
        done={done}
        open={open}
        night={night}
        vote={vote}
        questions={questions}
        seenRow={seenRow}
        invites={invites}
      />
      {/* Her taste before the questions (#1490): a guest who skipped the
       * step finds it first. */}
      {!done && invites.taste && <GuestTasteInvite href={invites.taste} />}
      {!done && view.questions > 0 && (
        <QuestionsInvite
          owner={view.owner}
          dona={view.selected?.dono === true}
          href={questions}
        />
      )}
    </section>
  )
}

function LinkLineup({
  view,
  done,
  open,
  vote,
  questions,
  seenRow,
  invites,
  night,
}: Required<
  Pick<LinkFilmsProps, 'view' | 'vote' | 'questions' | 'seenRow' | 'invites'>
> & {
  done: boolean
  open: boolean
  /** Tonight's film is set: no film on the list is "novo" (#1587). */
  night: boolean
}) {
  const { films } = view
  if (films.length === 0) return <p>{PARTICIPATION.empty}</p>
  return (
    <>
      {done && (
        <h2 id="lista-da-noite" className="text-title-m">
          {VOTES.lineup}
        </h2>
      )}
      <LinkFilmList
        films={films}
        left={view.left}
        arrived={done && !night}
        labelledBy={done ? 'lista-da-noite' : 'filmes-da-sessao'}
      />
      {/* Hoje é este closed the Votos (#398). */}
      {open && !done && <VoteInvite deck={vote.deck} />}
      {done && (
        <VotedOptions
          owner={view.owner}
          dona={view.selected?.dono === true}
          unvoted={open ? awaitingVote(films) : 0}
          seen={seenRow}
          links={{
            deck: vote.deck,
            revote: open ? vote.revote : null,
            questions: view.questions > 0 ? questions : null,
            nominate: open ? invites.nominate : null,
            taste: invites.taste,
          }}
        />
      )}
    </>
  )
}

/** The link's date and shelf over its title, and the lead once it has
 * films. Once she voted, the title is her status, the same as the deck's
 * page after sending (#1355). With tonight's film set (`night`), the film
 * leads above it and no "ainda pode mudar" follows (#1587). */
function LinkFilmsHead({
  view,
  done,
  night,
}: {
  view: SessionLinkView
  done: boolean
  night: boolean
}) {
  if (done && night) return <SentHeading />
  const lead = done
    ? VOTES.after
    : view.selected?.child
      ? PARTICIPATION.childLead(view.films.length)
      : PARTICIPATION.lead(view.films.length, view.nominated)
  return (
    <>
      {/* The Cartaz's words for the request (#939). */}
      <ShelfLabel
        items={[weekdayDate(view.date), ...joinDurations(view.shelf)]}
      />
      <div className="flex flex-col gap-xs">
        <h1
          id="filmes-da-sessao"
          className="text-display font-stretch-condensed text-balance"
        >
          {done ? VOTES.sent : PARTICIPATION.films}
        </h1>
        {view.films.length > 0 && (
          <p className="max-w-[60ch] text-pretty text-fg-2">{lead}</p>
        )}
      </div>
    </>
  )
}

/** Her status once tonight's film leads the page (#1587): a screen
 * reader still hears it, the card above already says what matters. */
function SentHeading() {
  return (
    <h1 id="filmes-da-sessao" className="sr-only">
      {VOTES.sent}
    </h1>
  )
}

/** How many films still wait for her Voto: her own Indicação does not,
 * it counts as her sim (#967). */
const awaitingVote = (
  films: readonly Pick<SessionLinkFilm, 'mine' | 'nomination'>[],
) => films.filter((f) => f.mine === null && !f.nomination?.yours).length

/** The call to vote before her first Votos. */
function VoteInvite({ deck }: { deck: string }) {
  // The button sticks to the screen's foot while the list scrolls by: on
  // a phone, five films push it out of sight (round 3 of #420). It is the
  // section's own child, so it sticks over the whole list. While her Quem
  // já viu? is open, its own "Pronto" bar holds the foot (#1226).
  return (
    <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center gap-md bg-canvas px-4 pt-sm pb-tab-safe group-has-[details[open]_[data-seen-bar]]/link:static">
      <AppLink href={deck} className={buttonVariants()}>
        {PARTICIPATION.vote}
      </AppLink>
    </div>
  )
}

type VotedOptionsProps = {
  owner: string | null
  /** She is a Dona: she decides herself whether her answers become taste. */
  dona?: boolean
  /** Films that came in after her Votos, still without one. */
  unvoted: number
  /** Her Quem já viu? as a row that opens in place (#1413). */
  seen?: ReactNode
  links: {
    /** The deck over the films she has not voted on. */
    deck: string
    /** The deck over every film; null once the Votos closed. */
    revote: string | null
    /** The Perguntas par a par, when some are left for her. */
    questions: string | null
  } & Partial<LinkInvites>
}

/** With her Votos in, on the film list and on the deck's page alike: "Se
 * quiser", what she may still do as rows of one weight (the films that
 * came in later, the Perguntas par a par, an Indicação, her own taste),
 * then Mudar votos as a quiet link. She is done, so nothing is a button
 * (The One Velvet Rule, #1214, #1355). */
export function VotedOptions({
  owner,
  dona = false,
  unvoted,
  seen = null,
  links,
}: VotedOptionsProps) {
  const items: OptionItem[] = [
    ...(unvoted > 0
      ? [{ href: links.deck, label: PARTICIPATION.voteNew(unvoted) }]
      : []),
    // Her taste before the questions (#1490).
    ...(links.taste
      ? [
          {
            href: links.taste,
            label: GUEST_IMPORT.invite,
            hint: GUEST_IMPORT.inviteLead,
          },
        ]
      : []),
    ...(links.questions
      ? [
          {
            href: links.questions,
            label: VOTES.questions,
            hint: PARTICIPATION.questionsLead(owner, dona),
          },
        ]
      : []),
    ...(links.nominate ? [nominateRow(links.nominate)] : []),
  ]
  return (
    <div className="flex flex-col gap-sm">
      {(items.length > 0 || seen) && (
        <OptionRows items={items} seen={seen} after={unvoted > 0 ? 1 : 0} />
      )}
      {links.revote && (
        <AppLink
          href={links.revote}
          className={buttonVariants({
            variant: 'link',
            className: 'min-h-touch self-start',
          })}
        >
          {VOTES.revote}
        </AppLink>
      )}
    </div>
  )
}

type OptionItem = { href: string; label: string; hint?: string }

/** The "Se quiser" rows, drawn as the lists of places (`ds/link-list`):
 * one whole-width link each, of one weight, the hint under the label. The
 * link is named by its label and described by its hint, so "Responder
 * perguntas" stays its name. */
function OptionRows({
  items,
  seen,
  after,
}: {
  items: readonly OptionItem[]
  /** Quem já viu?'s row, after the first `after` items. */
  seen: ReactNode
  after: number
}) {
  const rows = items.map((item) => (
    <li key={item.href} className="not-first:border-t not-first:border-line">
      <OptionRow item={item} />
    </li>
  ))
  return (
    <section className="flex flex-col gap-xs">
      <h2 className="px-1 text-overline text-fg-2 uppercase">
        {PARTICIPATION.optional}
      </h2>
      <ul className="overflow-hidden rounded-md border border-line bg-raised">
        {rows.slice(0, after)}
        {seen && (
          <li className="not-first:border-t not-first:border-line">{seen}</li>
        )}
        {rows.slice(after)}
      </ul>
    </section>
  )
}

function OptionRow({ item }: { item: OptionItem }) {
  const hint = useId()
  return (
    <AppLink
      href={item.href}
      aria-label={item.label}
      aria-describedby={item.hint ? hint : undefined}
      className="flex min-h-14 items-center gap-3 px-4 py-2.5 text-fg no-underline transition-[background-color] duration-(--duration-state) hover:bg-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-title-s">{item.label}</span>
        {item.hint && (
          <span
            id={hint}
            className="mt-0.5 block text-caption text-pretty text-fg-2"
          >
            {item.hint}
          </span>
        )}
      </span>
      <DsIcon name="chevronRight" size={20} className="shrink-0 text-fg-2" />
    </AppLink>
  )
}

/** Indicar, or Trocar a indicação once hers is in (#1298). */
const nominateRow = ({
  href,
  yours,
}: {
  href: string
  yours?: string | undefined
}): OptionItem =>
  yours === undefined
    ? { href, label: NOMINATE.invite, hint: NOMINATE.inviteLead }
    : {
        href,
        label: NOMINATE.inviteAgain,
        hint: NOMINATE.invitedLead(yours),
      }

/** The quiet way to the Perguntas par a par, after the films. */
function QuestionsInvite({
  owner,
  dona,
  href,
}: {
  owner: string | null
  dona: boolean
  href: string
}) {
  return (
    <aside className="flex flex-col gap-xs rounded-md border border-line bg-raised p-lg">
      <h2 className="text-title-s">{PARTICIPATION.questionsTitle}</h2>
      <p className="max-w-[60ch] text-pretty text-fg-2">
        {PARTICIPATION.questionsLead(owner, dona)}
      </p>
      <AppLink href={href} className={buttonVariants({ variant: 'link' })}>
        {VOTES.questions}
      </AppLink>
    </aside>
  )
}

// Who is in the Session, on a line of its own under the Cartaz's date (#1090): every name whole at 390px, wrapping
// instead of cut, the Dono who looks as "Você", and each name a link to her page (Meu gosto for the Dono herself). A
// Presente whose page the Conta cannot open (another Conta's Pessoa, #516) is her name alone: a link there would be
// the 404.

/** One Presente: her slug and name, her label on the Cartaz ("Você" for
 * the Dono who looks) and whether she is that Dono. */
export type HeadPerson = {
  readonly slug: string
  readonly name: string
  readonly label: string
  readonly self: boolean
}

const LINK =
  'font-semibold text-fg underline decoration-line underline-offset-2 hover:decoration-fg'

export function SessionPeople({
  people,
  pages,
}: {
  people: readonly HeadPerson[]
  /** The slugs whose page the Conta opens; absent, every one. */
  pages?: readonly string[]
}) {
  const opens = (person: HeadPerson) =>
    person.self || pages === undefined || pages.includes(person.slug)
  return (
    <p className="flex items-start gap-sm text-caption text-fg-2">
      <Avatars people={people} />
      <span className="min-w-0 wrap-anywhere">
        <span className="sr-only">{SESSIONS.session.attendeesLabel} </span>
        {people.map((person, index) => (
          <Fragment key={person.slug}>
            {separator(index, people.length)}
            {opens(person) ? (
              <AppLink
                href={personPath(person.slug, person.self)}
                className={LINK}
              >
                {spokenLabel(person, index)}
              </AppLink>
            ) : (
              <span className="text-fg">{spokenLabel(person, index)}</span>
            )}
          </Fragment>
        ))}
      </span>
    </p>
  )
}

/** "Você, Iara e Teo": a comma between, "e" before the last. */
const separator = (index: number, count: number) =>
  index === 0 ? '' : index === count - 1 ? ' e ' : ', '

/** "Iara e você", as the Cartaz says it (#277). */
const spokenLabel = (person: HeadPerson, index: number) =>
  person.self && index > 0 ? person.label.toLowerCase() : person.label
