import {
  useCallback,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { flushSync } from 'react-dom'
import type { StaleSession } from '@filmes/engine'
import {
  DEFAULT_SERIES_ORDER_CHOICE,
  isSessionRequestRefusal,
  MIN_RATINGS,
  RULE_CHOICES,
  SERIES_ORDER_CHOICES,
  READ_SENTENCE,
  readSessionContext,
  PRESENT_CHILD_SHOWN,
  type SessionRequestForm,
  type SessionRequestRefusal,
} from '#/content/session-request'
import { similarParam } from '#/content/catalog-search'
import type { SearchAnswer } from '#/platform/catalog-search'
import type { OnlyOursChoice } from '#/platform/only-ours'
import type { PageReading } from '#/platform/reading'
import type {
  NewSessionDraft,
  RequestOptions,
  TodaySession,
  SessionPreset,
} from '#/platform/sessions'
import { searchTagsFor } from '#/content/tag-search'
import { seedLoaders } from '#/content/seed-grid'
import { clockTime } from './dates'
import { usePanel } from './dj-panel'
import { Adjust, AdjustSection } from './adjust'
import { adjustRefused } from './request-limits'
import { knownLabelIn, listGroups } from './list-filter-groups'
import {
  SESSION_PARAMS,
  fieldsOf,
  listStateOf,
} from '#/content/list-filter-params'
import {
  ADJUST_IDS,
  presentOf,
  requestOf,
  type NightExtras,
} from './request-summary'
import { CHOICE_TITLE, RequestChoices } from './request-choices'
import { SeedGrid, useSeedGrid } from './seed-grid'
import { startingTags, tagsSummary } from './tag-chips'
import { HouseholdChips } from './household-chips'
import { SessionFrame } from './session-frame'
import { OnlyOurs } from './only-ours'
import { SaveProgram } from './programs'
import { PROGRAMS } from './programs.copy'
import { useFetchForm, useHydrated } from './kit/fetch-form'
import { refusalOn, useRefusalInPlace } from './kit/refusal-in-place'
import { MarkText, Option, OptionHint } from './kit/option'
import { CHOICE_PILL } from './kit/choice-pill'
import { PresentChild } from './present-child'
import { SessionSeenAndRating } from './session-seen-and-rating'
import { type YoungestChild, youngestPresent } from './youngest-present'
import { KitIcon as Icon } from './kit/icon'
import { buttonVariants } from './session-actions'
import { AttendeeOptions, type PersonAdded } from './session-attendees'
import {
  Alert,
  PostFailed,
  Item,
  SelectField,
  Submit,
  ActionTextField,
} from './person-parts'
import {
  ChosenFilms,
  PickFilm,
  SessionFilmLookup,
  type ChosenFilm,
} from './film-lookup'
import { listSizeOf, withListSize } from './discovery-steps'
import { minutesOf, movedSteps, presetSummary, timeOf } from './preset-summary'
import { presetHolds } from './preset-holds'
import { SESSIONS, spoken } from './sessions.copy'
import { sessionListState } from './session-list-state'
import { StaleSessions } from './stale-sessions'
import { BusyLabel } from './kit/busy-label'

// --- "Em uma frase" ------------------------------------------------------------
//
// The Dono's sentence, kept with the Session, and "Ler" (#199), which
// posts the form with `ler=sim` to come back with it filled from the
// sentence on top of what she had set. Under it, once read, what the
// sentence filled, what it left out and what it could not decide: a title
// of several films lists them, each with "Usar", as the Catálogo search.

/** What the reading of `reading` says, one line each; `pick` is the link
 * that takes a film for "Parecido com". */
const labels = (candidates: readonly { label: string }[]) =>
  candidates.map((candidate) => candidate.label)

type Ambiguity = PageReading['ambiguities'][number]

/** The reading's doubts by how they show: a title of several films lists
 * them, with "Usar"; a title the Catálogo does not have, the search with
 * the words in it; the rest is a line. */
function sortAmbiguities(ambiguities: readonly Ambiguity[]) {
  const films: Ambiguity[] = []
  const missing: Ambiguity[] = []
  const others: Ambiguity[] = []
  for (const a of ambiguities) {
    if (a.field !== 'similar') others.push(a)
    else if (a.candidates.length > 0) films.push(a)
    else missing.push(a)
  }
  return { films, missing, others }
}

/** What the Leitura understood, what it did not, and what it read two
 * ways. */
function readingLines(
  reading: PageReading,
  others: readonly Ambiguity[],
  owner: string | undefined,
) {
  const said = SESSIONS.form.reading
  return [
    reading.understood.length > 0
      ? said.understood(reading.understood.map((label) => spoken(label, owner)))
      : said.nothing,
    reading.notUnderstood.length > 0 &&
      said.notUnderstood(reading.notUnderstood),
    others.length > 0 &&
      said.ambiguous(
        others.map((a) => ({
          words: a.words,
          candidates: labels(a.candidates),
        })),
      ),
  ].filter((line) => line !== false)
}

/** A Parecido the Leitura read as more than one film: one to pick. */
function SimilarChoices({
  ambiguity,
  pick,
  onPick,
}: {
  ambiguity: Ambiguity
  pick: (id: string) => string
  onPick?: (film: ChosenFilm & { label: string }) => void
}) {
  return (
    <div className="flex flex-col gap-xs">
      <p className="text-caption">
        {SESSIONS.form.reading.similarAmbiguous(ambiguity.words)}
      </p>
      <ul className="flex flex-col">
        {ambiguity.candidates.map((film) => (
          <Item
            key={film.id}
            actions={
              <PickFilm
                id={film.id}
                label={film.label}
                pick={pick}
                onPick={onPick}
              />
            }
          >
            <span className="font-semibold">{film.label}</span>
          </Item>
        ))}
      </ul>
    </div>
  )
}

function ReadingSaid({
  reading,
  pick,
  onPick,
  owner,
}: {
  reading: PageReading
  pick: (id: string) => string
  onPick?: (film: ChosenFilm & { label: string }) => void
  /** The logged-in Dono's name: she is "você" in the sentence. */
  owner?: string
}) {
  const said = SESSIONS.form.reading
  const { films, missing, others } = sortAmbiguities(reading.ambiguities)
  const lines = readingLines(reading, others, owner)
  return (
    <>
      {/* A plain line under the field, not a box like it (#1353). */}
      <p role="status" className="-mt-sm text-meta text-fg-2">
        {lines.map((line) => (
          <span key={line} className="block">
            {line}
          </span>
        ))}
      </p>
      {missing.map((a) => (
        <p key={a.words} className="text-caption">
          {said.missing(a.words)}{' '}
          <a
            href={`/sessoes/nova?${new URLSearchParams({ buscar: a.words }).toString()}`}
            className="font-semibold text-fg"
          >
            {said.missingSearch}
          </a>
        </p>
      ))}
      {films.map((a) => (
        <SimilarChoices
          key={a.words}
          ambiguity={a}
          pick={pick}
          onPick={onPick}
        />
      ))}
    </>
  )
}

function Sentence({
  text,
  reading,
  pick,
  onPick,
  busy,
  owner,
}: {
  text?: string
  reading: PageReading | null
  pick: (id: string) => string
  onPick?: (film: ChosenFilm & { label: string }) => void
  busy: string | null
  owner?: string
}) {
  const { form } = SESSIONS
  return (
    <div className="flex flex-col gap-lg">
      <div className="flex flex-col gap-sm sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <ActionTextField
            name="pedido"
            label={form.words}
            hint={form.wordsHint}
            placeholder={form.wordsPlaceholder}
            defaultValue={text}
          />
        </div>
        <Submit
          name="ler"
          value="sim"
          disabled={busy !== null}
          className="self-start sm:self-auto"
        >
          <BusyLabel
            busy={busy === 'ler'}
            label={form.read}
            pending={form.reading.busy}
          />
        </Submit>
      </div>
      {reading && text !== undefined && (
        <input type="hidden" name={READ_SENTENCE} value={text} />
      )}
      {reading && (
        <ReadingSaid
          reading={reading}
          pick={pick}
          onPick={onPick}
          owner={owner}
        />
      )}
    </div>
  )
}

// --- the Nova Sessão form ------------------------------------------------------

const grid = 'grid grid-cols-1 gap-lg sm:grid-cols-2'
const pills = 'flex flex-wrap gap-sm'

/** The form's fields as "Ler" left them; none before a reading. */
type Asked = Partial<SessionRequestForm>

/** The form's value of the Regra asked for. */
const ruleChoice = (rule: Asked['rule']) =>
  (Object.keys(RULE_CHOICES) as (keyof typeof RULE_CHOICES)[]).find(
    (choice) => RULE_CHOICES[choice] === (rule ?? 'default'),
  )

/** The night the form asks for so far: who ("Só você", "Para vocês
 * dois"), then the request. It is the one summary of the request (#1166): the "Ajustar"
 * button only counts. */
function nightOf(
  data: FormData,
  options: RequestOptions,
  extras: NightExtras,
): { who: string | null; request: string[] } {
  const people = presentOf(data)
  const one = options.people.find((p) => p.person === people[0])
  const who =
    people.length === 0
      ? null
      : people.length === 1
        ? one?.owner
          ? SESSIONS.form.alone
          : one
            ? SESSIONS.form.forOne(one.name)
            : null
        : SESSIONS.form.together(people.length)
  // The filters named as the sheet names them (#1239), not "+ 2 filtros".
  const label = options.lists
    ? knownLabelIn(
        listGroups(options.lists, listStateOf(fieldsOf(data), SESSION_PARAMS)),
      )
    : undefined
  return {
    who,
    request: requestOf(data, label ? { ...extras, label } : extras),
  }
}

/** A number field's value as the input holds it. */
const inputValue = (value: number | string | undefined) =>
  value === undefined ? undefined : String(value)

/** Nova Sessão with the search of `query` and the draft of `note`: "Usar"
 * adds a film to the ones "Parecido com" already has (`similar`). */
const similarHref =
  (
    similar: string | undefined,
    query: string | undefined,
    note: string | undefined,
    kind: 'show' | undefined,
  ) =>
  (id: string) => {
    const params = new URLSearchParams({
      parecido: similarParam(`${similar ?? ''},${id}`) ?? id,
    })
    if (query !== undefined) params.set('buscar', query)
    if (note !== undefined) params.set('nota', note)
    if (kind === 'show') params.set('tipo', 'serie')
    return `/sessoes/nova?${params.toString()}`
  }

/** `/sessoes/nova`: the form that opens a Session (`recommendSession`). A
 * plain POST to `/sessoes/nova/enviar`: it works before the JavaScript.
 * `options` is null when the engine cannot run on this server. Above it,
 * folded until it is needed, the Catálogo search (`search`) fills
 * "Parecido com" (`similar`). `draft` is the form "Ler" filled, kept in the
 * note `note`: the form comes back with it. */
const NO_STALE = { sessions: [], today: null }

type NewSessionProps = {
  options: RequestOptions | null
  refusal?: SessionRequestRefusal
  search?: SearchAnswer | null
  similar?: string
  /** The people of "Com" to start with (`?com=`, the name page's "Nova
   * Sessão com", #650): QIDs by comma. */
  withPeople?: string
  /** Séries de TV to start with (`?tipo=serie`, a show page's "Nova
   * Sessão parecida com esta", #930). */
  kind?: 'show'
  draft?: NewSessionDraft | null
  note?: string
  /** The Presentes to start with: "Pedir filme de novo com essa turma"
   * (#272). */
  attendees?: readonly string[]
  /** "Salvar como Programa" went through (#635): `?programa=salvo`. */
  programSaved?: boolean
  /** "Mais alguém?" came back (#971): `?pessoa=`, or `?pessoa-erro=`. */
  added?: PersonAdded
  /** Her open Sessões from before today: asked about first (#546). */
  stale?: { sessions: readonly StaleSession[]; today: string | null }
}

export function NewSession({
  options,
  refusal,
  search = null,
  similar,
  withPeople,
  kind,
  draft = null,
  note,
  attendees,
  programSaved,
  added,
  stale = NO_STALE,
}: NewSessionProps) {
  const { form } = SESSIONS
  // The films of the draft, then the ones "Usar" took since.
  const films = similarParam(
    [...(draft?.fields.similar ?? []), similar ?? ''].join(','),
  )
  const pick = similarHref(films, search?.query, note, kind)
  return (
    <SessionFrame back={SESSIONS.today} backTo="/">
      <h1 className="text-display font-stretch-condensed">{form.title}</h1>
      <StaleSessions
        sessions={stale.sessions}
        today={stale.today}
        back="/sessoes/nova"
      />
      {options === null ? (
        <Alert>{SESSIONS.unavailable}</Alert>
      ) : (
        <NewSessionForm
          key={`${note ?? ''} ${films ?? ''}`}
          options={options}
          similar={films}
          withPeople={withPeople}
          kind={kind}
          draft={draft}
          pick={pick}
          search={search}
          note={note}
          refusal={refusal}
          attendees={attendees}
          programSaved={programSaved}
          added={added}
        />
      )}
    </SessionFrame>
  )
}

/** The form's fields to start with: the draft's, or the Presentes asked
 * for. */
const startingFields = (
  draft: NewSessionDraft | null,
  attendees: readonly string[] | undefined,
  kind: 'show' | undefined,
): Asked =>
  draft?.fields ?? {
    ...(attendees && { attendees: [...attendees] }),
    ...(kind && { kind }),
  }

/** The night the form asks for so far, kept as the Dono changes it: on
 * the bar by Recomendar (#272). */
function useNight(asked: Asked) {
  const [data, setData] = useState<FormData | null>(null)
  const [attendees, setAttendees] = useState<readonly string[]>([])
  const [kind, setKind] = useState<'film' | 'show'>(
    asked.kind === 'show' ? 'show' : 'film',
  )
  // The fields as the form holds them, for the Programa that still holds
  // (#1103); a field refused mid-typing keeps the last ones.
  const [fields, setFields] = useState<Asked>(asked)
  const read = useCallback((data: FormData) => {
    setData(data)
    const now = readSessionContext(data)
    if (now !== null) setFields(now)
    setKind(data.get('tipo') === 'serie' ? 'show' : 'film')
    const people = presentOf(data)
    setAttendees((now) => (now.join() === people.join() ? now : people))
  }, [])
  const listen = (event: FormEvent<HTMLFormElement>) =>
    read(new FormData(event.currentTarget))
  // What the form starts with, once it is in the page.
  const start = useCallback(
    (form: HTMLFormElement | null) => {
      if (form) read(new FormData(form))
    },
    [read],
  )
  return { data, attendees, kind, fields, listen, start, read }
}

type NewSessionFormProps = {
  options: RequestOptions
  similar?: string
  withPeople?: string
  kind?: 'show'
  draft: NewSessionDraft | null
  pick: (id: string) => string
  search: SearchAnswer | null
  note?: string
  refusal?: SessionRequestRefusal
  attendees?: readonly string[]
  /** "Salvar como Programa" went through (#635). */
  programSaved?: boolean
  added?: PersonAdded
}

/** The post in place: a refusal comes back on the form, in an alert. */
function useRequestPost(refusal: SessionRequestRefusal | undefined) {
  const { refused, alert, onAnswer } = useRefusalInPlace(
    refusal,
    refusalOn(isSessionRequestRefusal, '/sessoes/nova'),
  )
  return { refused, alert, ...useFetchForm(onAnswer) }
}

/** Who watches: the Casa, its chips and "Chamar mais alguém", then the
 * child's age when no Programa asks it. */
function Who({
  options,
  asked,
  added,
  busy,
  child,
}: {
  options: RequestOptions
  asked: ReturnType<typeof startingFields>
  added: PersonAdded
  busy: string | null
  child: boolean
}) {
  const households = options.households ?? []
  return (
    <>
      <AttendeeOptions
        people={options.people}
        selected={asked.attendees}
        chips={households.find((h) => h.household === asked.household)?.members}
        household={
          <HouseholdChips
            households={households}
            chosen={asked.household}
            sliders={options.sliders}
            busy={busy !== null}
          />
        }
        add={added}
        busy={busy === 'acrescentar-pessoa'}
      />
      {child && (
        <PresentChild
          people={options.people}
          selected={asked.attendees ?? []}
          off={asked.child === false}
        />
      )}
    </>
  )
}

/** The form's state: the fields it starts with, the post in place, the
 * films of the Parecido, the night as the Dono changes it, the Sessão de
 * hoje it may continue, the Grade de sementes and the Painel. */
function useRequestForm({
  options,
  similar,
  kind: startKind,
  draft,
  refusal,
  attendees,
}: NewSessionFormProps) {
  const asked = startingFields(draft, attendees, startKind)
  const live = useHydrated()
  const { alert, ...post } = useRequestPost(refusal)
  const films = useChosenFilms(similar)
  const { start, ...heard } = useNight(asked)
  const today = overlapping(
    options.today,
    live ? heard.attendees : (asked.attendees ?? []),
  )
  const choice = useTodayChoice(today, post.onSubmit, post.send)
  const grid = useSeedGrid({
    attendees: heard.attendees,
    chosen: films.chosen,
    take: films.take,
    drop: films.drop,
    loaders: seedLoaders,
    kind: heard.kind,
  })
  const panel = usePanel(options.sliders, asked.panel, asked.moods, () =>
    startingTags(asked, options.popularTags),
  )
  const childUp = childAsked(options.presets, asked)
  // The one child control (#1276): the chips while a child Programa
  // holds or the request already says an age (Ler, a Casa); else the
  // "por causa de" box.
  const childChips = childUp !== null || typeof asked.child === 'number'
  const similarLabels = films.chosen.map((film) => film.label ?? film.id)
  const state = { asked, live, post, films, heard, today, choice, grid, panel }
  // The refs apart: the alert's and the form's.
  return {
    state: { ...state, childUp, childChips, similarLabels },
    alert,
    start,
  }
}

type RequestForm = ReturnType<typeof useRequestForm>['state']

/** The request's card (#1157): the Programas, the Climas, the child's age
 * a Programa asks, the time and "Salvar como Programa". */
function Choices({
  options,
  state,
  programSaved,
}: {
  options: RequestOptions
  state: RequestForm
  programSaved: boolean | undefined
}) {
  const { asked, childUp, childChips, post } = state
  const { fields } = state.heard
  return (
    <RequestChoices
      kind={asked.kind === 'show' ? 'show' : 'film'}
      moods={options.moods}
      chosen={asked.moods}
      sliders={options.sliders}
      programs={
        options.presets.length > 0 && (
          <PresetChips
            presets={options.presets}
            fields={fields}
            busy={post.busy}
          />
        )
      }
      time={<Duration maxDuration={asked.maxDuration} />}
      save={
        <SaveProgram
          refusal={post.refused}
          saved={programSaved}
          busy={post.busy !== null}
        />
      }
    >
      {childChips && (
        <ChildAge
          age={typeof fields.child === 'number' ? fields.child : 0}
          youngest={youngestPresent(options.people, asked.attendees ?? [])}
          optional={childUp === null}
        />
      )}
    </RequestChoices>
  )
}

/** "Ajustar" with Nova Sessão's sections: "Parecido com" over the Grade
 * de sementes, and the Restrições with the Regra and the Série na ordem.
 * It comes open with a search or a refusal about one of its fields. */
function RequestAdjust({
  form,
  state,
}: {
  form: NewSessionFormProps
  state: RequestForm
}) {
  const { options, similar, search } = form
  const { asked, live, films, heard } = state
  return (
    <Adjust
      sliders={options.sliders}
      tags={{ popular: options.popularTags, search: searchTagsFor }}
      panel={state.panel}
      lists={options.lists}
      initial={sessionListState({
        ...asked,
        withPeople: peopleOf(asked, form.withPeople),
      })}
      kind={heard.kind}
      onChange={heard.read}
      show={search !== null || adjustRefused(state.post.refused)}
      similarLabels={state.similarLabels}
      seenAndRating={
        // The child's age is the Programa's chips or the "por causa de"
        // box, never a third control here (#1276).
        <SessionSeenAndRating
          asked={asked}
          withChild={
            youngestPresent(
              options.people,
              live ? heard.attendees : (asked.attendees ?? []),
            ) !== null
          }
        />
      }
      similar={
        <Similar
          search={search}
          similar={similar}
          pick={form.pick}
          films={live ? films : null}
          seeds={live && <SeedGrid {...state.grid} chosen={films.chosen} />}
        />
      }
      constraints={
        <>
          <Constraints asked={asked} ours={oursOf(options, asked)} />
          <Rule options={options} asked={asked} />
          <SeriesOrder asked={asked} />
        </>
      }
    />
  )
}

function NewSessionForm(props: NewSessionFormProps) {
  const { options, draft, note } = props
  const { state, alert, start } = useRequestForm(props)
  const { asked, live, post, films, heard, today, choice } = state
  const night =
    heard.data &&
    nightOf(heard.data, options, {
      steps: movedSteps(
        withListSize(options.sliders, listSizeOf(heard.data)),
        state.panel.steps,
      ),
      tags: tagsSummary(state.panel.chips.chips),
      similar: state.similarLabels,
    })
  return (
    <form
      ref={start}
      method="post"
      action="/sessoes/nova/enviar"
      aria-label={SESSIONS.form.label}
      onSubmit={choice.onSubmit}
      onChange={heard.listen}
      className="flex flex-col gap-3xl"
    >
      <EnterSends note={note} />
      {post.refused && (
        <div ref={alert}>
          <Alert>{SESSIONS.refusals[post.refused]}</Alert>
        </div>
      )}
      <PostFailed failed={post.failed} />
      <Who
        options={options}
        asked={asked}
        added={props.added ?? {}}
        busy={post.busy}
        child={!state.childChips}
      />
      {/* The sentence right under who watches (#1460): "Ler" fills the
          chips below it, so they come after it. */}
      <Sentence
        text={asked.request}
        reading={draft?.reading ?? null}
        pick={props.pick}
        onPick={live ? films.take : undefined}
        busy={post.busy}
        owner={options.people.find((p) => p.owner)?.name}
      />
      <Choices
        options={options}
        state={state}
        programSaved={props.programSaved}
      />
      <RequestAdjust form={props} state={state} />
      <RecommendBar
        night={night}
        busy={post.busy}
        today={today}
        choice={live ? choice : null}
      />
    </form>
  )
}

/** Enter in any field sends the form, as before "Ler" came above: the
 * first submit button is the one Enter presses. With a search not run yet
 * in its field, the server searches instead (`searchAsked`). */
function EnterSends({ note }: { note: string | undefined }) {
  return (
    <>
      <button type="submit" name="tecla" value="enter" hidden>
        {SESSIONS.form.submit}
      </button>
      {note && <input type="hidden" name="nota" value={note} />}
    </>
  )
}

/** The maximum's common answers (#1043): a tap fills the minutes, so a
 * phone in one hand never types "120". "Tanto faz" empties the field. */
const DURATION_CHIPS: readonly { minutes: string; label: string }[] = [
  { minutes: '90', label: '1h30' },
  { minutes: '120', label: '2h' },
  { minutes: '150', label: '2h30' },
  { minutes: '', label: SESSIONS.form.durationAny },
]

/** Writes a value into a field as a typing would: the form's `onChange`
 * (the bar by Recomendar) hears it. */
const fill = (input: HTMLInputElement, value: string) => {
  Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value',
  )?.set?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

/** A chip of the duration: pressed, with its ✓. */
function TimeChip({
  pressed,
  onClick,
  children,
}: {
  pressed: boolean
  onClick: () => void
  children: string
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={CHOICE_PILL}
    >
      {pressed && <Icon name="check" className="size-4 shrink-0" />}
      <MarkText>{children}</MarkText>
    </button>
  )
}

/** The duration's chips: the common answers, then "outra". `pressed` is
 * the minutes of the chip pressed; null, "outra" is, and it says its
 * time (`other`, "1h40") once it has one (#1353). */
function TimeChips({
  pressed,
  other,
  onChip,
  onOther,
}: {
  pressed: string | null
  other: string | null
  onChip: (minutes: string) => void
  onOther: () => void
}) {
  return (
    <div className="flex flex-wrap gap-sm">
      {DURATION_CHIPS.map((chip) => (
        <TimeChip
          key={chip.label}
          pressed={pressed === chip.minutes}
          onClick={() => onChip(chip.minutes)}
        >
          {chip.label}
        </TimeChip>
      ))}
      <TimeChip pressed={pressed === null} onClick={onOther}>
        {(pressed === null && other) || SESSIONS.form.durationOtherChip}
      </TimeChip>
    </div>
  )
}

/** "Quanto tempo vocês têm?", the last group of the request's card
 * (#1166): chips for the maximum, and "outra", which opens the minutes
 * field in place (#1157); the field is all there is before the JavaScript,
 * and comes open with a time no chip says. The minimum is in Ajustar. */
/** The minutes of "Quanto tempo vocês têm?": the chip's or the field's.
 * The field says the time as the chips do ("1h40", #1424); a hidden field
 * posts its minutes, and says so to the form's listeners. */
function useMinutes(maxDuration: Parameters<typeof inputValue>[0]) {
  const field = useRef<HTMLInputElement>(null)
  const posted = useRef<HTMLInputElement>(null)
  const [minutes, setMinutes] = useState(() => inputValue(maxDuration) ?? '')
  const typed = () => {
    const text = field.current?.value ?? ''
    const said = minutesOf(text)
    const next = said === null ? text.trim() : String(said)
    setMinutes(next)
    if (posted.current && posted.current.value !== next) {
      fill(posted.current, next)
    }
  }
  return { field, posted, minutes, typed }
}

/** The field of "outra": minutes before the JavaScript, then the time
 * as the chips say it, with the hidden field that posts its minutes. */
function OtherDuration({
  live,
  shown,
  maxDuration,
  minutes,
  fieldRef,
  postedRef,
  onTyped,
}: {
  live: boolean
  shown: boolean
  maxDuration: Parameters<typeof inputValue>[0]
  minutes: string
  fieldRef: RefObject<HTMLInputElement | null>
  postedRef: RefObject<HTMLInputElement | null>
  onTyped: () => void
}) {
  const { form } = SESSIONS
  return (
    <>
      {live && (
        <input
          ref={postedRef}
          type="hidden"
          name="duracao"
          defaultValue={minutes}
        />
      )}
      <div hidden={!shown} className={grid}>
        <ActionTextField
          key={live ? 'time' : 'minutes'}
          name="duracao"
          type={live ? 'text' : 'number'}
          posted={!live}
          min={live ? undefined : 1}
          label={live ? form.durationOther : form.duration}
          hint={live ? form.durationTyped : form.durationHint}
          defaultValue={
            live
              ? (timeOf(Number(minutes)) ?? minutes)
              : inputValue(maxDuration)
          }
          inputRef={fieldRef}
          onInput={live ? onTyped : undefined}
        />
      </div>
    </>
  )
}

export function Duration({
  maxDuration,
}: {
  maxDuration: Parameters<typeof inputValue>[0]
}) {
  const { form } = SESSIONS
  const { field, posted, minutes, typed } = useMinutes(maxDuration)
  const [other, setOther] = useState(
    () => !DURATION_CHIPS.some((chip) => chip.minutes === minutes),
  )
  const live = useHydrated()
  const title = useId()
  return (
    <div
      id="duracao"
      role="group"
      aria-labelledby={title}
      className="flex scroll-mt-2xl flex-col gap-sm"
    >
      <h2 id={title} className={CHOICE_TITLE}>
        {form.time}
      </h2>
      {live && (
        <TimeChips
          pressed={other ? null : minutes}
          other={timeOf(Number(minutes))}
          onChip={(chip) => {
            if (field.current) fill(field.current, timeOf(Number(chip)) ?? '')
            setOther(false)
          }}
          onOther={() => {
            // Shown before the tap ends: the field takes the typing.
            flushSync(() => setOther(true))
            field.current?.focus()
          }}
        />
      )}
      <OtherDuration
        live={live}
        shown={!live || other}
        maxDuration={maxDuration}
        minutes={minutes}
        fieldRef={field}
        postedRef={posted}
        onTyped={typed}
      />
    </div>
  )
}

/** The Duração mínima (#540), among the Restrições of Ajustar (#1158). */
function MinDuration({
  minDuration,
}: {
  minDuration: Parameters<typeof inputValue>[0]
}) {
  const { form } = SESSIONS
  return (
    <div className={grid}>
      <ActionTextField
        name="duracao-min"
        type="number"
        min={1}
        label={form.minDuration}
        hint={form.durationHint}
        defaultValue={inputValue(minDuration)}
      />
    </div>
  )
}

/** What Só o que temos offers (#500): the services of the Casa the form
 * was filled from, when it has some, or the picker. */
const oursOf = (options: RequestOptions, asked: Asked): OnlyOursChoice => {
  const household = options.households?.find(
    (h) => h.household === asked.household && h.services.length > 0,
  )
  return {
    household: household
      ? { name: household.name, services: household.services }
      : null,
    offered: options.services ?? null,
  }
}

/** Whether `submitter` opens a Session: Recomendar, or Enter with no
 * search waiting in its field nor a name in "Mais alguém?" (#971); "Ler",
 * a Programa or "Continuar nela" do not. */
function opens(form: HTMLFormElement, submitter: HTMLElement | null) {
  const name = submitter?.getAttribute('name') ?? ''
  if (name === '') return true
  if (name !== 'tecla') return false
  const data = new FormData(form)
  const typed = (field: string) => {
    const value = data.get(field)
    return typeof value === 'string' && value.trim() !== ''
  }
  return !typed('buscar') && !typed('pessoa-nova')
}

/** Today's open Session (#548), offered only when the Presentes checked
 * share someone besides the Dono looking with it (#1117): another group is
 * another night, and plain Recomendar opens it. */
const overlapping = (
  today: TodaySession | null,
  checked: readonly string[],
): TodaySession | null => {
  const marked = new Set(checked)
  return today?.attendees.some((p) => !p.owner && marked.has(p.person))
    ? today
    : null
}

/** With an open Session of today (#548), the choice between it and
 * another comes when the Dono sends the form (#933), not before: the
 * first Recomendar asks, "Continuar nela" goes to its edit with this form,
 * and "Abrir outra" sends this form as it is. */
function useTodayChoice(
  today: TodaySession | null,
  onSubmit: (event: FormEvent<HTMLFormElement>) => void,
  send: (form: HTMLFormElement, submitter: HTMLElement | null) => void,
) {
  const [asking, setAsking] = useState<HTMLFormElement | null>(null)
  return {
    asking: asking !== null,
    onSubmit: (event: FormEvent<HTMLFormElement>) => {
      const { submitter } = event.nativeEvent as SubmitEvent
      if (today !== null && opens(event.currentTarget, submitter)) {
        event.preventDefault()
        setAsking(event.currentTarget)
        return
      }
      onSubmit(event)
    },
    another: () => {
      if (asking === null) return
      setAsking(null)
      send(asking, null)
    },
    /** Back to the form, asking nothing: a tap on the dimmed room. */
    dismiss: () => setAsking(null),
  }
}

/** A form's bar at the window's foot (`data-action-bar`): Nova Sessão's
 * Recomendar and Editar o pedido's Salvar (#1166). */
export const ACTION_BAR =
  'sticky bottom-0 z-10 -mx-4 flex flex-col gap-2 border-t border-line bg-raised px-4 pt-3 pb-sheet-foot'

/** The bar's line: the room the button leaves, on two lines at most. */
export const ACTION_BAR_LINE =
  'line-clamp-2 min-w-0 flex-1 basis-32 text-caption text-fg-2'

type RecommendBarProps = {
  night: ReturnType<typeof nightOf> | null
  busy: string | null
  today: TodaySession | null
  /** The choice at submit time, once the JavaScript runs. */
  choice: {
    asking: boolean
    another: () => void
    dismiss: () => void
  } | null
}

/** The bar's buttons. The choice exists to bring her back to tonight's
 * Session (#548, #933): while it asks, "Continuar nela" is the one velvet,
 * in the corner, and "Abrir outra" the outline (#1353). Before the
 * JavaScript (`choice` null), Recomendar is the form's velvet and opens
 * one, with "Continuar nela" beside it. `today` is set while it asks. */
function BarButtons({
  today,
  choice,
  busy,
}: Pick<RecommendBarProps, 'today' | 'choice' | 'busy'>) {
  const { form } = SESSIONS
  const disabled = busy !== null
  return (
    <div className="ml-auto flex shrink-0 flex-wrap justify-end gap-sm">
      {today && choice && (
        <button
          type="button"
          onClick={choice.another}
          disabled={disabled}
          className={buttonVariants({ variant: 'option' })}
        >
          {form.another}
        </button>
      )}
      {today && (
        <button
          type="submit"
          name="continuar"
          value={today.id}
          disabled={disabled}
          className={buttonVariants({
            variant: choice ? 'primary' : 'option',
          })}
        >
          {form.continueToday}
        </button>
      )}
      {today && choice ? null : (
        <button
          type="submit"
          disabled={disabled}
          className={buttonVariants({ variant: 'primary' })}
        >
          <BusyLabel
            busy={disabled && busy !== 'ler' && busy !== 'continuar'}
            label={form.submit}
            pending={form.submitting}
          />
        </button>
      )}
    </div>
  )
}

/** Recomendar stays a thumb away, above the tabs, with the night so far
 * (#272). With an open Session of today (`today`, #548), the choice to
 * continue in it ("Continuar nela", to its edit filled with this form) or
 * open another comes once the Dono presses Recomendar (`choice`, #933);
 * before the JavaScript, "Continuar nela" sits beside Recomendar. */
function RecommendBar({ night, busy, today, choice }: RecommendBarProps) {
  const { form } = SESSIONS
  const asking = today !== null && (choice === null || choice.asking)
  return (
    <>
      {/* While Recomendar asks, the room dims behind the bar, as behind a
          sheet: the question is the one thing to answer, and a tap on the
          dimmed page goes back to the form (#1238). */}
      {choice?.asking && (
        <div
          aria-hidden="true"
          onClick={choice.dismiss}
          className="fixed inset-0 z-10 bg-scrim"
        />
      )}
      <div data-action-bar="" className={ACTION_BAR}>
        {asking && (
          <p role={choice ? 'alert' : undefined} className="text-fg">
            {form.today(
              today.attendees.filter((p) => !p.owner).map((p) => p.name),
              clockTime(today.openedAt),
            )}
            {choice && ` ${form.todayAsk}`}
          </p>
        )}
        {/* Recomendar keeps its corner whatever the night says (#1158): the
          line takes the room left, on two lines at most, and only a pair
          of buttons too wide for the phone goes under it, still at the
          end. */}
        <div className="flex flex-wrap items-center gap-md">
          {/* While it asks, the question says who: the line's "Para vocês
            dois" would be a stray caption beside the two buttons (#1353). */}
          <p className={ACTION_BAR_LINE}>
            {night &&
              [
                ...(night.who === null || choice?.asking ? [] : [night.who]),
                ...night.request,
              ].join(' · ')}
          </p>
          <BarButtons
            today={asking ? today : null}
            choice={choice}
            busy={busy}
          />
        </div>
      </div>
    </>
  )
}

/** The films "Parecido com" took, from the ids the page came with. */
export function useChosenFilms(similar: string | undefined) {
  const [chosen, setChosen] = useState<readonly ChosenFilm[]>(() =>
    (similar ?? '')
      .split(',')
      .filter((id) => id !== '')
      .map((id) => ({ id })),
  )
  const take = (film: ChosenFilm) =>
    setChosen((films) =>
      films.some((f) => f.id === film.id) ? films : [...films, film],
    )
  const drop = (id: string) =>
    setChosen((films) => films.filter((f) => f.id !== id))
  const name = useCallback(
    (id: string, label: string) =>
      setChosen((films) => films.map((f) => (f.id === id ? { id, label } : f))),
    [],
  )
  return { chosen, take, drop, name }
}

/** "Parecido com um filme?", a section of "Ajustar" (#1157): the Catálogo
 * search, the films taken, then the Grade de sementes. `films` is null
 * before the JavaScript: a field of ids, and "Usar" a link (`pick`). */
function Similar({
  search,
  similar,
  pick,
  films,
  seeds,
}: {
  search: SearchAnswer | null
  similar?: string
  pick: (id: string) => string
  films: ReturnType<typeof useChosenFilms> | null
  seeds: ReactNode
}) {
  const { form } = SESSIONS
  return (
    <AdjustSection id={ADJUST_IDS.similar} title={form.searchFold}>
      <SessionFilmLookup
        name="buscar"
        label={form.searchLabel}
        answer={search}
        pick={pick}
        onPick={films?.take}
        keep
      />
      {films ? (
        <ChosenFilms
          name="parecido"
          label={form.similar}
          empty={form.similarNone}
          films={films.chosen}
          onRemove={films.drop}
          onLabel={films.name}
        />
      ) : (
        <ActionTextField
          name="parecido"
          label={form.similar}
          hint={form.similarHint}
          defaultValue={similar}
        />
      )}
      {seeds}
    </AdjustSection>
  )
}

/** The people "Com" starts with: the draft's, or the page's `?com=`. */
const peopleOf = (asked: Asked, withPeople: string | undefined) =>
  asked.withPeople ?? withPeople?.split(',') ?? []

function Rule({ options, asked }: { options: RequestOptions; asked: Asked }) {
  const { form } = SESSIONS
  const chosen = ruleChoice(asked.rule)
  return (
    <AdjustSection title={form.rule}>
      <div className="flex flex-col gap-sm" role="radiogroup">
        {Object.keys(RULE_CHOICES).map((value) => (
          <Option
            key={value}
            type="radio"
            shape="row"
            name="regra"
            value={value}
            defaultChecked={value === chosen}
          >
            {form.rules[value as keyof typeof RULE_CHOICES]}
          </Option>
        ))}
      </div>
      <SelectField
        name="de"
        label={form.by}
        hint={form.byHint}
        options={[
          { value: '', label: form.byNone },
          ...options.people.map((p) => ({ value: p.person, label: p.name })),
        ]}
        defaultValue={asked.by ?? ''}
      />
    </AdjustSection>
  )
}

/** The Série na ordem (#165): three modes, the default checked and
 * marked. */
export function SeriesOrder({ asked }: { asked: Asked }) {
  const { form } = SESSIONS
  return (
    <AdjustSection title={form.seriesOrder} lead={form.seriesOrderLead}>
      <div className="flex flex-col gap-sm" role="radiogroup">
        {(
          Object.keys(
            SERIES_ORDER_CHOICES,
          ) as (keyof typeof SERIES_ORDER_CHOICES)[]
        ).map((value) => (
          <Option
            key={value}
            type="radio"
            shape="row"
            name="serie"
            value={value}
            defaultChecked={
              asked.seriesOrder
                ? asked.seriesOrder === SERIES_ORDER_CHOICES[value]
                : value === DEFAULT_SERIES_ORDER_CHOICE
            }
          >
            {form.seriesOrders[value]}
            {value === DEFAULT_SERIES_ORDER_CHOICE && (
              <span className="text-caption">
                <OptionHint>
                  {' · '}
                  {form.seriesOrderDefault}
                </OptionHint>
              </span>
            )}
          </Option>
        ))}
      </div>
    </AdjustSection>
  )
}

/** The Programas (#402), a group of the card before the Climas'
 * (#1157): each posts the form with `programa=`, and it comes back with
 * the Programa's Climas and Restrições marked on top of what the Dono had
 * set; the Dono's own come last (#635). A Programa whose fields the form
 * still asks stays marked (#1103). Under each chip, what it marks, read
 * before the tap, on a phone too (#1166), in one cut line, whole once marked (#1460); the chip is the pill of a Clima
 * or of the time, marked the same way. */
function PresetChips({
  presets,
  fields,
  busy,
}: {
  presets: readonly SessionPreset[]
  fields: Asked
  busy: string | null
}) {
  const id = useId()
  return presets.map((preset, index) => {
    const marked = presetHolds(preset.fields, fields)
    return (
      <div
        key={preset.name}
        className="flex max-w-72 min-w-0 flex-col items-start gap-2xs"
      >
        <button
          type="submit"
          name="programa"
          value={preset.name}
          disabled={busy !== null}
          aria-pressed={marked}
          aria-describedby={`${id}-${index}`}
          className={CHOICE_PILL}
        >
          {marked && <Icon name="check" className="size-4 shrink-0" />}
          <MarkText>{preset.name}</MarkText>
          {preset.own && (
            <span className="text-caption font-normal">{PROGRAMS.own}</span>
          )}
        </button>
        {/* One cut line under the chip (#1460), so the Programas do not
            double the card's height; the whole of it once the chip is
            marked, and always for the screen reader. */}
        <p
          id={`${id}-${index}`}
          className={`w-full px-sm text-caption text-fg-2 ${marked ? '' : 'truncate'}`}
        >
          {presetSummary(preset.fields)}
        </p>
      </div>
    )
  })
}

/** The child Programa the form starts with, its fields as it set them;
 * null with none (#1103). */
const childAsked = (presets: readonly SessionPreset[], asked: Asked) =>
  presets.find(
    (preset) =>
      preset.fields.child !== undefined && presetHolds(preset.fields, asked),
  ) ?? null

/** "Idade da criança mais nova" as chips, under a child Programa (#1103):
 * L, 10 and 12, and the age the form had if it is another, in order. It
 * is the one child control while the Programa is up or the request says
 * an age (#1276): it starts on the youngest child marked, and says so;
 * with no Programa, "sem criança" takes the age off. */
function ChildAge({
  age,
  youngest,
  optional,
}: {
  age: number
  youngest: YoungestChild | null
  /** No Programa holds the age: a chip takes it off. */
  optional: boolean
}) {
  const { form } = SESSIONS
  const ages = form.youngestAges.some((a) => a.value === age)
    ? form.youngestAges
    : [...form.youngestAges, { value: age, label: String(age) }].toSorted(
        (a, b) => a.value - b.value,
      )
  return (
    <fieldset className="flex flex-col gap-sm">
      <legend className="font-display text-control text-ink">
        {form.youngestAge}
      </legend>
      <p className="text-caption text-fg-2">
        {youngest !== null && youngest.age === age
          ? form.youngestAgeOf(youngest.name, age)
          : form.youngestAgeLead}
      </p>
      <div className={pills} role="radiogroup" aria-label={form.youngestAge}>
        {optional && (
          <>
            {/* Unchecked, the age is off tonight, as the box's (#1116). */}
            <input type="hidden" name={PRESENT_CHILD_SHOWN} value="sim" />
            <Option type="radio" name="crianca" value="">
              {form.childNone}
            </Option>
          </>
        )}
        {ages.map(({ value, label }) => (
          <Option
            key={value}
            type="radio"
            name="crianca"
            value={String(value)}
            defaultChecked={value === age}
          >
            {label}
          </Option>
        ))}
      </div>
    </fieldset>
  )
}

/** One shape for the on/off Restrições (#346). */
function OnOff({ asked }: { asked: Asked }) {
  const { form } = SESSIONS
  return (
    <div className={pills}>
      <Option name="sem-lento" defaultChecked={asked.noSlow}>
        {form.noSlow}
      </Option>
      <Option name="sem-violencia" defaultChecked={asked.noViolence}>
        {form.noViolence}
      </Option>
      <Option name="sem-tristeza" defaultChecked={asked.noSad}>
        {form.noSad}
      </Option>
      <Option name="so-das-listas" defaultChecked={asked.watchlistOnly}>
        {form.watchlistOnly}
      </Option>
    </div>
  )
}

/** The years, side by side; the child's rating is the "Já vi?" and
 * "Classificação" block's (#1294). */
function Years({ asked }: { asked: Asked }) {
  const { form } = SESSIONS
  const year = { type: 'number', min: 1870, max: 2100 } as const
  return (
    <div className={grid}>
      <ActionTextField
        name="desde"
        {...year}
        label={form.since}
        hint={form.yearHint}
        defaultValue={inputValue(asked.since)}
      />
      <ActionTextField
        name="ate"
        {...year}
        label={form.until}
        hint={form.yearHint}
        defaultValue={inputValue(asked.until)}
      />
    </div>
  )
}

const MIN_RATING_OPTIONS = [
  { value: '', label: SESSIONS.form.minRatingNone },
  ...MIN_RATINGS.map((rating) => ({
    value: String(rating),
    label: SESSIONS.form.minRatingChoice(rating),
  })),
]

/** The vote counts offered; one asked that is not among them (by the
 * chat) is offered too, so editing keeps it. */
const MIN_VOTES = [10_000, 50_000, 100_000, 500_000]

const minVotesOptions = (asked: number | undefined) => [
  { value: '', label: SESSIONS.form.minVotesNone },
  ...[...new Set([...MIN_VOTES, ...(asked === undefined ? [] : [asked])])]
    .toSorted((a, b) => a - b)
    .map((votes) => ({
      value: String(votes),
      label: SESSIONS.form.minVotesChoice(votes),
    })),
]

/** The Nota mínima and the votes on the IMDb, side by side (#648). */
function Popularity({ asked }: { asked: Asked }) {
  const { form } = SESSIONS
  return (
    <div className={grid}>
      <SelectField
        name="nota-minima"
        label={form.minRating}
        options={MIN_RATING_OPTIONS}
        defaultValue={inputValue(asked.minRating) ?? ''}
      />
      <SelectField
        name="votos-minimos"
        label={form.minVotes}
        options={minVotesOptions(asked.minVotes)}
        defaultValue={inputValue(asked.minVotes) ?? ''}
      />
    </div>
  )
}

type ConstraintsProps = {
  asked: Asked
  /** Só o que temos (#500): the Casa's services, or the picker. */
  ours: OnlyOursChoice
  /** The form posts the Casa's services with the chip (the edit form). */
  sendHousehold?: boolean
}

export function Constraints({ asked, ours, sendHousehold }: ConstraintsProps) {
  const { form } = SESSIONS
  return (
    <AdjustSection
      id={ADJUST_IDS.constraints}
      title={form.constraints}
      lead={form.constraintsLead}
    >
      <OnOff asked={asked} />
      <OnlyOurs
        choice={ours}
        asked={asked.onlyOurs}
        sendHousehold={sendHousehold}
      />
      <Years asked={asked} />
      <MinDuration minDuration={asked.minDuration} />
      <Popularity asked={asked} />
      {asked.language && (
        // The original language is the sheet's now (#989): a language
        // the chat or an old Session asked rides along as it was.
        <input type="hidden" name="idioma" value={asked.language} />
      )}
      <ActionTextField
        name="gatilhos"
        label={form.triggers}
        hint={form.triggersHint}
        defaultValue={asked.triggers?.join(', ')}
      />
      <div className={grid}>
        <ActionTextField
          name="quantos"
          type="number"
          min={1}
          max={50}
          label={form.count}
          hint={form.countHint}
          defaultValue={inputValue(asked.count)}
        />
      </div>
    </AdjustSection>
  )
}
