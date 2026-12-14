import { joinCodeSubmit } from '#/content/link-mutations'
import {
  useEffect,
  useId,
  useState,
  useRef,
  type FormEvent,
  type ReactNode,
  Fragment,
} from 'react'
import { JOIN_CODE_ACTION, type JoinCodeRefusal } from '#/content/join-code'
import { buttonVariants, SESSIONS, TONIGHT } from './session-actions'
import { FIELD } from './ds/field-class'
import { FieldLabel } from './ds/field-label'
import { ValidatedForm, MutationForm } from './post-form'
import { JOIN_CODE, GUEST_IMPORT } from './guest-import-refusals'
import { BusyLabel } from './ds/busy-label'
import { useHydrated } from './mutation-submit'
import { AppLink } from './ds/button'
import { attendeeEditSubmit } from '#/content/session-mutations'
import { RATING_MODE_PATH, ratingModeFor } from '#/content/gallery-search'
import type { PersonCreateRefusal } from '#/content/person-action'
import { sessionPath } from '#/content/session-paths'
import type { SessionItem, SessionPerson } from '#/platform/sessions'
import { AttendeeCombobox, AttendeeSelect } from './attendee-combobox'
import { SessionFrame, SessionDate, Avatars } from './session-frame'
import { Option } from './ds/option'
import { Alert } from './ds/status'
import { PEOPLE } from './people-labels'
import { Section, ActionTextField } from './person-parts'
import type { LinkPerson, SessionLinkView } from '#/platform/session-link'
import { hasVoted } from './link-votes'
import { weekdayDate } from './dates'
import { ChipAgeRating } from './age-rating'
import { Chip } from './ds/chip'
import { Icon as DsIcon } from './ds/icons'
import { GuestTasteInvite } from './guest-link'
import { Avatar } from './ds/avatar'
import { ShelfLabel, FilmCover } from './session-marks'
import { joinDurations } from './billboard-request'
import { NOMINATE } from './seen-check-tiles'
import { PARTICIPATION } from './session-names'
import { SessionAllYes } from './session-all-yes'
import { SessionTonight } from './session-tonight'
import { VOTES } from './vote-sides'
import { personPath } from '#/content/paths'

// "Tenho um código" (#646): on a TV browser or a borrowed phone, the
// Session's six characters from under the Cartaz's QR instead of the long
// link. A plain form: it works before the JavaScript. The field keeps one
// width, empty or with its error under it (#1357).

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

// The Presente's side of the Link da Sessão (#180, #275): the first screen
// anyone outside the house sees. It lives in the same Locadora as the
// Dono's Cartaz: each film on its tape, the night's request on the shelf
// label, each Presente in her colour with her initial. No Evidence, Fato or
// Nota prevista reaches it.

type Film = SessionLinkView['films'][number]

/** "2021 · 1h44 · Drama": the chips of a film's card. */
function FilmFacts({ film }: { film: Film }) {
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
                <span className="text-caption text-fg-2">
                  {` · ${PARTICIPATION.opened}`}
                </span>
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
  film: Film
  first: boolean
  arrived?: boolean
}) {
  return (
    <li className="grid grid-cols-[64px_1fr] items-start gap-md border-b border-line py-md last:border-b-0">
      <div className="relative">
        <FilmCover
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

/** Todos toparam (#647) and Hoje é este on the link: one card when they
 * name the same film (#1036). */
function LinkTonight({ view }: { view: SessionLinkView }) {
  const film = view.films.find((f) => f.id === view.allYes?.[0])
  const tonight = view.tonight
  const allYes = film !== undefined && !tonight?.confirmed
  const same = allYes && tonight?.film === film.id
  return (
    <>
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
const awaitingVote = (films: readonly Pick<Film, 'mine' | 'nomination'>[]) =>
  films.filter((f) => f.mine === null && !f.nomination?.yours).length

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

// Who is in the Session, on a line of its own under the Cartaz's date
// (#1090): every name whole at 390px, wrapping instead of cut, the Dono
// who looks as "Você", and each name a link to her page (Meu gosto for
// the Dono herself). A Presente whose page the Conta cannot open (another
// Conta's Pessoa, #516) is her name alone: a link there would be the 404.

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
      <span className="min-w-0">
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
