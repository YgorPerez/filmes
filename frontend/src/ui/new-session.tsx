import { useCallback, useRef, useState, type FormEvent } from 'react'
import type { StaleSession } from '@filmes/engine'
import {
  DEFAULT_SERIES_ORDER_CHOICE,
  isSessionRequestRefusal,
  MAX_CHILD_AGE,
  PRESENT_CHILD,
  MIN_RATINGS,
  RULE_CHOICES,
  SERIES_ORDER_CHOICES,
  READ_SENTENCE,
  readSessionContext,
  UNSEEN_SHOWN,
  type SessionRequestForm,
  type SessionRequestRefusal,
} from '#/content/session-request'
import { similarParam } from '#/content/catalog-search'
import {
  SESSION_PARAMS,
  fieldsOf,
  listStateOf,
} from '#/content/list-filter-params'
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
import { RequestChoices } from './request-choices'
import { SeedGrid, useSeedGrid } from './seed-grid'
import { startingTags } from './tag-chips'
import { HouseholdChips } from './household-chips'
import { SessionFrame } from './session-frame'
import { OnlyOurs } from './only-ours'
import { SaveProgram } from './programs'
import { PROGRAMS } from './programs.copy'
import { useFetchForm, useHydrated } from './kit/fetch-form'
import { refusalOn, useRefusalInPlace } from './kit/refusal-in-place'
import { MarkText, Option, PRESSED_PILL } from './kit/option'
import { PresentChild } from './present-child'
import { KitIcon as Icon } from './kit/icon'
import { buttonVariants } from './session-actions'
import { AttendeeOptions, type PersonAdded } from './session-attendees'
import {
  Alert,
  PostFailed,
  Disclosure,
  Item,
  Notice,
  Section,
  SelectField,
  Submit,
  TextField,
} from './person-parts'
import {
  ChosenFilms,
  PickFilm,
  SessionFilmLookup,
  type ChosenFilm,
} from './film-lookup'
import { durationOf, presetSummary } from './preset-summary'
import { presetHolds } from './preset-holds'
import { SESSIONS, spoken } from './sessions.copy'
import { KeptFilters, SessionFilters } from './session-filters'
import { sessionListState } from './session-list-state'
import { StaleSessions } from './stale-sessions'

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
      <Notice>
        {lines.map((line) => (
          <span key={line} className="block">
            {line}
          </span>
        ))}
      </Notice>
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
    <div className="flex flex-col gap-lg rounded-md border border-line bg-raised p-xl">
      <div className="flex flex-col gap-sm sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <TextField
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
          {busy === 'ler' ? form.reading.busy : form.read}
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

const CHILD_OPTIONS = [
  { value: '', label: SESSIONS.form.childNone },
  { value: '0', label: SESSIONS.form.childNoAge },
  ...Array.from({ length: MAX_CHILD_AGE }, (_, i) => ({
    value: String(i + 1),
    label: SESSIONS.form.childAge(i + 1),
  })),
]

/** The form's fields as "Ler" left them; none before a reading. */
type Asked = Partial<SessionRequestForm>

/** The form's value of the Regra asked for. */
const ruleChoice = (rule: Asked['rule']) =>
  (Object.keys(RULE_CHOICES) as (keyof typeof RULE_CHOICES)[]).find(
    (choice) => RULE_CHOICES[choice] === (rule ?? 'default'),
  )

/** The refusals about a field under "Mais opções", which opens to show
 * it. */
const DETAILS_REFUSALS: ReadonlySet<SessionRequestRefusal> =
  new Set<SessionRequestRefusal>([
    'duracao-min',
    'de',
    'quantos',
    'anos',
    'crianca',
    'nota',
    'votos',
    'pedido',
    'servicos',
  ])

/** Whether the draft set a field under "Mais opções": then it comes
 * open, so what "Ler" or the Dono filled stays in sight. */
const detailsAsked = (asked: Asked, childUp: boolean) =>
  [
    asked.count,
    asked.minDuration,
    asked.since,
    asked.until,
    childUp ? undefined : asked.child,
    asked.by,
    asked.minRating,
    asked.minVotes,
  ].some((value) => value !== undefined) ||
  Boolean(
    asked.unseen === false ||
    asked.noSlow ||
    asked.noViolence ||
    asked.noSad ||
    asked.watchlistOnly ||
    asked.onlyOurs,
  ) ||
  (asked.triggers?.length ?? 0) > 0 ||
  (asked.rule !== undefined && asked.rule !== 'default') ||
  (asked.seriesOrder !== undefined &&
    asked.seriesOrder !== SERIES_ORDER_CHOICES[DEFAULT_SERIES_ORDER_CHOICE])

/** A text field's value; a file (none here) is no text. */
const fieldText = (data: FormData, name: string): string => {
  const value = data.get(name)
  return typeof value === 'string' ? value : ''
}

/** The words of a list field ("assustador, tenso"). */
const listed = (data: FormData, name: string) =>
  fieldText(data, name)
    .split(',')
    .map((word) => word.trim())
    .filter((word) => word !== '')

/** The Restrições the form asks for so far, as the Cartaz's label says
 * them (#272), each one named (#1103); the filters counted. */
function limitsOf(data: FormData): string[] {
  const { night } = SESSIONS.form
  const filled = (name: string) => fieldText(data, name).trim() !== ''
  const noMoods = data.getAll('sem-climas').map(String)
  const onlyMoods = data.getAll('so-climas').map(String)
  const child = fieldText(data, 'crianca') || fieldText(data, PRESENT_CHILD)
  const rating = fieldText(data, 'nota-minima')
  const lists = listStateOf(fieldsOf(data), SESSION_PARAMS)
  const year = (name: string) =>
    filled(name) ? Number(fieldText(data, name)) : null
  const [since, until] = [year('desde'), year('ate')]
  const triggers = listed(data, 'gatilhos')
  const votes = fieldText(data, 'votos-minimos')
  const filters = Object.entries(lists)
    .filter(([group]) => group !== 'moods')
    .reduce((n, [, values]) => n + Object.keys(values).length, 0)
  return [
    rating === '' ? null : night.minRating(Number(rating)),
    onlyMoods.length > 0 ? night.onlyMoods(onlyMoods) : null,
    noMoods.length > 0 ? night.noMoods(noMoods) : null,
    data.has('sem-lento') ? night.noSlow : null,
    data.has('sem-violencia') ? night.noViolence : null,
    data.has('sem-tristeza') ? night.noSad : null,
    data.has(UNSEEN_SHOWN) && !data.has('sem-ja-visto') ? night.seenToo : null,
    data.has('so-das-listas') ? night.watchlistOnly : null,
    data.has('so-o-que-temos') ? night.onlyOurs : null,
    child === '' ? null : night.child(child),
    since === null && until === null ? null : night.years(since, until),
    filled('idioma') ? night.language(fieldText(data, 'idioma').trim()) : null,
    triggers.length > 0 ? night.triggers(triggers) : null,
    votes === '' ? null : night.minVotes(Number(votes)),
    filters > 0 ? night.filters(filters) : null,
  ].filter((item): item is string => item !== null)
}

/** The night the form asks for so far, as the shelf label would say it:
 * who ("você", "vocês dois"), the Climas (on the page since #933), the
 * duration and the Restrições. */
function nightOf(data: FormData, options: RequestOptions): string[] {
  const people = data.getAll('presentes').map(String)
  const one = options.people.find((p) => p.person === people[0])
  const who =
    people.length === 0
      ? null
      : people.length === 1
        ? one?.owner
          ? SESSIONS.form.alone
          : (one?.name ?? null)
        : SESSIONS.form.together(people.length)
  return [
    who,
    data.get('tipo') === 'serie' ? SESSIONS.form.night.show : null,
    ...data.getAll('climas').map(String),
    durationOf(Number(data.get('duracao')), Number(data.get('duracao-min'))),
    ...limitsOf(data),
  ].filter((item): item is string => item !== null)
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
function useNight(options: RequestOptions, asked: Asked) {
  const [night, setNight] = useState<string[] | null>(null)
  const [attendees, setAttendees] = useState<readonly string[]>([])
  const [kind, setKind] = useState<'film' | 'show'>(
    asked.kind === 'show' ? 'show' : 'film',
  )
  // The fields as the form holds them, for the Programa that still holds
  // (#1103); a field refused mid-typing keeps the last ones.
  const [fields, setFields] = useState<Asked>(asked)
  const read = useCallback(
    (data: FormData) => {
      setNight(nightOf(data, options))
      const now = readSessionContext(data)
      if (now !== null) setFields(now)
      setKind(data.get('tipo') === 'serie' ? 'show' : 'film')
      const people = data.getAll('presentes').map(String)
      setAttendees((now) => (now.join() === people.join() ? now : people))
    },
    [options],
  )
  const listen = (event: FormEvent<HTMLFormElement>) =>
    read(new FormData(event.currentTarget))
  // What the form starts with, once it is in the page.
  const start = useCallback(
    (form: HTMLFormElement | null) => {
      if (form) read(new FormData(form))
    },
    [read],
  )
  return { night, attendees, kind, fields, listen, start, read }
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

function NewSessionForm({
  options,
  similar,
  withPeople,
  kind: startKind,
  draft,
  pick,
  search,
  note,
  refusal,
  attendees,
  programSaved,
  added = {},
}: NewSessionFormProps) {
  const asked = startingFields(draft, attendees, startKind)
  const childUp = childAsked(options.presets, asked)
  const live = useHydrated()
  const { refused, alert, onSubmit, send, busy, failed } =
    useRequestPost(refusal)
  const films = useChosenFilms(similar)
  const {
    night,
    attendees: present,
    kind,
    fields,
    listen,
    start,
    read,
  } = useNight(options, asked)
  const today = overlapping(
    options.today,
    live ? present : (asked.attendees ?? []),
  )
  const choice = useTodayChoice(today, onSubmit, send)
  const grid = useSeedGrid({
    attendees: present,
    chosen: films.chosen,
    take: films.take,
    drop: films.drop,
    loaders: seedLoaders,
    kind,
  })
  const panel = usePanel(options.sliders, asked.panel, asked.moods, () =>
    startingTags(asked, options.popularTags),
  )
  return (
    <form
      ref={start}
      method="post"
      action="/sessoes/nova/enviar"
      aria-label={SESSIONS.form.label}
      onSubmit={choice.onSubmit}
      onChange={listen}
      className="flex flex-col gap-3xl"
    >
      <EnterSends note={note} />
      {refused && (
        <div ref={alert}>
          <Alert>{SESSIONS.refusals[refused]}</Alert>
        </div>
      )}
      <PostFailed failed={failed} />
      <Sentence
        text={asked.request}
        reading={draft?.reading ?? null}
        pick={pick}
        onPick={live ? films.take : undefined}
        busy={busy}
        owner={options.people.find((p) => p.owner)?.name}
      />
      <HouseholdChips
        households={options.households ?? []}
        chosen={asked.household}
        sliders={options.sliders}
        busy={busy !== null}
      />
      <AttendeeOptions
        people={options.people}
        selected={asked.attendees}
        add={added}
        busy={busy === 'acrescentar-pessoa'}
      />
      {childUp === null && (
        <PresentChild
          people={options.people}
          selected={asked.attendees ?? []}
          off={asked.child === false}
        />
      )}
      <Presets
        presets={options.presets}
        fields={fields}
        child={childUp}
        busy={busy}
      />
      <RequestChoices
        kind={asked.kind === 'show' ? 'show' : 'film'}
        moods={options.moods}
        chosen={asked.moods}
        sliders={options.sliders}
        tags={{ popular: options.popularTags, search: searchTagsFor }}
        panel={panel}
        live={live}
        similar={films.chosen.map((film) => film.label ?? film.id)}
        seeds={live && <SeedGrid {...grid} chosen={films.chosen} />}
      />
      {options.lists ? (
        <SessionFilters
          lists={options.lists}
          initial={sessionListState({
            ...asked,
            withPeople: peopleOf(asked, withPeople),
          })}
          kind={kind}
          onChange={read}
        />
      ) : (
        <KeptFilters
          state={sessionListState({
            ...asked,
            withPeople: peopleOf(asked, withPeople),
          })}
        />
      )}
      <Duration maxDuration={asked.maxDuration} />
      <div className="flex flex-col gap-sm">
        <Similar
          open={similarOpen(search, similar, refused, films.chosen)}
          search={search}
          similar={similar}
          pick={pick}
          films={live ? films : null}
        />
        <Details
          options={options}
          asked={asked}
          childUp={childUp !== null}
          refused={refused}
        />
        <SaveProgram
          refusal={refused}
          saved={programSaved}
          busy={busy !== null}
        />
      </div>
      <RecommendBar
        night={night}
        busy={busy}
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

/** "Quanto tempo vocês têm?": chips for the maximum over its minutes
 * field, which stays for any other time and without JavaScript. The
 * minimum is in Mais opções (#1043). */
function Duration({
  maxDuration,
}: {
  maxDuration: Parameters<typeof inputValue>[0]
}) {
  const { form } = SESSIONS
  const field = useRef<HTMLInputElement>(null)
  const [minutes, setMinutes] = useState(() => inputValue(maxDuration) ?? '')
  const live = useHydrated()
  return (
    <Section id="duracao" title={form.time}>
      {live && (
        <div
          role="group"
          aria-label={form.time}
          className="flex flex-wrap gap-sm"
        >
          {DURATION_CHIPS.map((chip) => (
            <button
              key={chip.label}
              type="button"
              aria-pressed={minutes === chip.minutes}
              onClick={() => {
                if (field.current) fill(field.current, chip.minutes)
                setMinutes(chip.minutes)
              }}
              className={buttonVariants({
                variant: 'option',
                className: `gap-sm ${PRESSED_PILL}`,
              })}
            >
              {minutes === chip.minutes && (
                <Icon name="check" className="size-4 shrink-0" />
              )}
              <MarkText>{chip.label}</MarkText>
            </button>
          ))}
        </div>
      )}
      <div className={grid}>
        <TextField
          name="duracao"
          type="number"
          min={1}
          label={live ? form.durationOther : form.duration}
          hint={form.durationHint}
          defaultValue={inputValue(maxDuration)}
          inputRef={field}
          onInput={() => setMinutes(field.current?.value ?? '')}
        />
      </div>
    </Section>
  )
}

/** The Duração mínima (#540), in Mais opções (#1043). */
function MinDuration({
  minDuration,
}: {
  minDuration: Parameters<typeof inputValue>[0]
}) {
  const { form } = SESSIONS
  return (
    <div className={grid}>
      <TextField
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

/** "Mais opções": the Restrições, the Regra and the Série na ordem, open
 * when the draft set one or a refusal is about one. */
function Details({
  options,
  asked,
  childUp,
  refused,
}: {
  options: RequestOptions
  asked: Asked
  /** The child's age is up under the Programa (#1103). */
  childUp: boolean
  refused: SessionRequestRefusal | undefined
}) {
  return (
    <Disclosure
      summary={SESSIONS.form.details}
      open={
        detailsAsked(asked, childUp) ||
        (refused !== undefined && DETAILS_REFUSALS.has(refused))
      }
    >
      <div className="flex flex-col gap-3xl">
        <MinDuration minDuration={asked.minDuration} />
        <Constraints
          asked={asked}
          ours={oursOf(options, asked)}
          child={!childUp}
        />
        <Rule options={options} asked={asked} />
        <SeriesOrder asked={asked} />
      </div>
    </Disclosure>
  )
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
  }
}

type RecommendBarProps = {
  night: readonly string[] | null
  busy: string | null
  today: TodaySession | null
  /** The choice at submit time, once the JavaScript runs. */
  choice: { asking: boolean; another: () => void } | null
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
    <div
      data-action-bar=""
      className="sticky bottom-0 z-10 -mx-4 flex flex-col gap-2 border-t border-line bg-raised px-4 pt-3 pb-sheet-foot"
    >
      {asking && (
        <p role={choice ? 'alert' : undefined} className="text-fg">
          {form.today(
            today.attendees.filter((p) => !p.owner).map((p) => p.name),
            clockTime(today.openedAt),
          )}
          {choice && ` ${form.todayAsk}`}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-md">
        <p className="min-w-0 text-caption text-fg-2">{night?.join(' · ')}</p>
        <div className="flex shrink-0 flex-wrap gap-sm">
          {asking && (
            <button
              type="submit"
              name="continuar"
              value={today.id}
              disabled={busy !== null}
              className={buttonVariants({ variant: 'option' })}
            >
              {form.continueToday}
            </button>
          )}
          {asking && choice ? (
            <button
              type="button"
              onClick={choice.another}
              disabled={busy !== null}
              className={buttonVariants({ variant: 'primary' })}
            >
              {form.another}
            </button>
          ) : (
            <button
              type="submit"
              disabled={busy !== null}
              className={buttonVariants({ variant: 'primary' })}
            >
              {busy !== null && busy !== 'ler' && busy !== 'continuar'
                ? form.submitting
                : form.submit}
            </button>
          )}
        </div>
      </div>
    </div>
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

/** "Parecido com um filme?": the Catálogo search, then the films taken.
 * `films` is null before the JavaScript: a field of ids, and "Usar" a
 * link (`pick`). */
/** The Parecido opens with a search, films chosen or a refusal about
 * it. */
const similarOpen = (
  search: SearchAnswer | null,
  similar: string | undefined,
  refused: SessionRequestRefusal | null | undefined,
  chosen: readonly ChosenFilm[],
) =>
  search !== null ||
  similar !== undefined ||
  refused === 'parecido' ||
  chosen.length > 0

function Similar({
  open,
  search,
  similar,
  pick,
  films,
}: {
  open: boolean
  search: SearchAnswer | null
  similar?: string
  pick: (id: string) => string
  films: ReturnType<typeof useChosenFilms> | null
}) {
  const { form } = SESSIONS
  return (
    <Disclosure summary={form.searchFold} open={open}>
      <div className="flex flex-col gap-xl">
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
          <TextField
            name="parecido"
            label={form.similar}
            hint={form.similarHint}
            defaultValue={similar}
          />
        )}
      </div>
    </Disclosure>
  )
}

/** The people "Com" starts with: the draft's, or the page's `?com=`. */
const peopleOf = (asked: Asked, withPeople: string | undefined) =>
  asked.withPeople ?? withPeople?.split(',') ?? []

function Rule({ options, asked }: { options: RequestOptions; asked: Asked }) {
  const { form } = SESSIONS
  const chosen = ruleChoice(asked.rule)
  return (
    <Section id="regra" title={form.rule} plain>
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
    </Section>
  )
}

/** The Série na ordem (#165): three modes, the default checked and
 * marked. */
export function SeriesOrder({ asked }: { asked: Asked }) {
  const { form } = SESSIONS
  return (
    <Section
      id="serie"
      title={form.seriesOrder}
      lead={form.seriesOrderLead}
      plain
    >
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
              <span className="text-caption font-normal text-fg-2">
                {' · '}
                {form.seriesOrderDefault}
              </span>
            )}
          </Option>
        ))}
      </div>
    </Section>
  )
}

/** The Programas (#402): each chip posts the form with `programa=`, and
 * it comes back with the Programa's Climas and Restrições marked on top
 * of what the Dono had set; the Dono's own come last, tagged (#635). None
 * without a Programa. */
function Presets({
  presets,
  fields,
  child,
  busy,
}: {
  presets: readonly SessionPreset[]
  /** The form's fields as they are: a Programa whose fields they still
   * ask stays marked (#1103). */
  fields: Asked
  /** The child Programa the form came back with: the child's age goes
   * right under it (#1103). */
  child: SessionPreset | null
  busy: string | null
}) {
  const { form } = SESSIONS
  if (presets.length === 0) return null
  return (
    <Section id="programas" title={form.presets} lead={form.presetsLead}>
      <ul className="flex flex-col gap-sm">
        {presets.map((preset) => {
          const marked = presetHolds(preset.fields, fields)
          return (
            <li key={preset.name} className="flex flex-col gap-sm">
              <div className="flex flex-col gap-xs sm:flex-row sm:items-center sm:gap-md">
                <button
                  type="submit"
                  name="programa"
                  value={preset.name}
                  disabled={busy !== null}
                  aria-pressed={marked}
                  className={buttonVariants({
                    variant: 'option',
                    className: `shrink-0 gap-sm self-start sm:self-auto ${PRESSED_PILL}`,
                  })}
                >
                  {marked && <Icon name="check" className="size-4 shrink-0" />}
                  <MarkText>{preset.name}</MarkText>
                </button>
                <span className="text-caption text-fg-2">
                  {preset.own
                    ? `${PROGRAMS.own} · ${presetSummary(preset.fields)}`
                    : presetSummary(preset.fields)}
                </span>
              </div>
              {child?.name === preset.name && (
                <ChildAge
                  age={typeof fields.child === 'number' ? fields.child : 0}
                />
              )}
            </li>
          )
        })}
      </ul>
    </Section>
  )
}

/** The child Programa the form starts with, its fields as it set them;
 * null with none (#1103). */
const childAsked = (presets: readonly SessionPreset[], asked: Asked) =>
  presets.find(
    (preset) =>
      preset.fields.child !== undefined && presetHolds(preset.fields, asked),
  ) ?? null

/** "Idade da criança mais nova" as chips, under a child Programa (#1103):
 * L, 10 and 12, and the age the form had if it is another. */
function ChildAge({ age }: { age: number }) {
  const { form } = SESSIONS
  const ages = form.youngestAges.some((a) => a.value === age)
    ? form.youngestAges
    : [...form.youngestAges, { value: age, label: String(age) }]
  return (
    <fieldset className="flex flex-col gap-sm">
      <legend className="font-display text-control text-ink">
        {form.youngestAge}
      </legend>
      <p className="text-caption text-fg-2">{form.youngestAgeLead}</p>
      <div className={pills} role="radiogroup" aria-label={form.youngestAge}>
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
      <input type="hidden" name={UNSEEN_SHOWN} value="sim" />
      <Option name="sem-ja-visto" defaultChecked={asked.unseen !== false}>
        {form.unseen}
      </Option>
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

/** The child's rating and the years, side by side; the rating only
 * when no child Programa has it up (`child`, #1103). */
function ChildAndYears({ asked, child }: { asked: Asked; child: boolean }) {
  const { form } = SESSIONS
  const year = { type: 'number', min: 1870, max: 2100 } as const
  return (
    <div className={grid}>
      {child && (
        <SelectField
          name="crianca"
          label={form.child}
          options={CHILD_OPTIONS}
          defaultValue={
            inputValue(asked.child === false ? undefined : asked.child) ?? ''
          }
        />
      )}
      <TextField
        name="desde"
        {...year}
        label={form.since}
        hint={form.yearHint}
        defaultValue={inputValue(asked.since)}
      />
      <TextField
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
  /** The child's rating is here; not when a child Programa has it up
   * (#1103). */
  child?: boolean
}

export function Constraints({
  asked,
  ours,
  sendHousehold,
  child = true,
}: ConstraintsProps) {
  const { form } = SESSIONS
  return (
    <Section
      id="restricoes"
      title={form.constraints}
      lead={form.constraintsLead}
      plain
    >
      <OnOff asked={asked} />
      <OnlyOurs
        choice={ours}
        asked={asked.onlyOurs}
        sendHousehold={sendHousehold}
      />
      <ChildAndYears asked={asked} child={child} />
      <Popularity asked={asked} />
      {asked.language && (
        // The original language is the sheet's now (#989): a language
        // the chat or an old Session asked rides along as it was.
        <input type="hidden" name="idioma" value={asked.language} />
      )}
      <TextField
        name="gatilhos"
        label={form.triggers}
        hint={form.triggersHint}
        defaultValue={asked.triggers?.join(', ')}
      />
      <div className={grid}>
        <TextField
          name="quantos"
          type="number"
          min={1}
          max={50}
          label={form.count}
          hint={form.countHint}
          defaultValue={inputValue(asked.count)}
        />
      </div>
    </Section>
  )
}
