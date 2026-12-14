import {
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactNode,
} from 'react'
import type { StaleSession } from '@filmes/engine'
import {
  DEFAULT_SERIES_ORDER_CHOICE,
  isSessionRequestRefusal,
  RULE_CHOICES,
  SERIES_ORDER_CHOICES,
  READ_SENTENCE,
  draftOf,
  readSessionContext,
  PRESENT_CHILD_SHOWN,
  UNSEEN_SHOWN,
  type SessionRequestForm,
  type SessionRequestRefusal,
} from '#/content/session-request'
import { similarParam } from '#/content/catalog-search'
import { fillFromHousehold } from '#/content/household-fill'
import type { SearchAnswer } from '#/platform/catalog-search'
import type { OnlyOursChoice } from '#/platform/only-ours'
import type { FormFilled } from '#/platform/notes'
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
import {
  AdjustSection,
  FilterGroups,
  useRequestFilters,
  type RequestFilters,
} from './adjust'
import { type Learned, knownLabelIn, listGroups } from './list-filter-groups'
import { useLearned } from './list-filters'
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
import { MoodStep } from './mood-step'
import { CHOICE_TITLE, Kind } from './request-choices'
import { chipMoods } from './dj-panel-moods'
import { REQUEST_STEPS } from './request-steps.copy'
import {
  ExactYears,
  Duration,
  ListCount,
  ListsOnly,
  MinDuration,
  OfferTypes,
  OriginExtras,
  PanelSliders,
  Popularity,
  Triggers,
} from './request-fields'
export {
  Duration,
  ListCount,
  ListsOnly,
  MinDuration,
  OfferTypes,
  OriginExtras,
  PanelSliders,
  Popularity,
  Triggers,
} from './request-fields'
import {
  ORIGIN_GROUPS,
  STEPS,
  refusalStep,
  stepLines,
  isStepScreen,
  type StepScreenId,
} from './request-step-lines'
import {
  StepBack,
  StepNav,
  StepScreen,
  StepSummary,
  usePrepareOnSummary,
  useStepFlow,
  type StepFlow,
} from './request-steps'
import { stepEnter } from './request-step-events'
import { SeedGrid, useSeedGrid } from './seed-grid'
import { startingTags, tagsSummary } from './tag-chips'
import { TagPicker } from './tag-picker'
import { TAG_PICKER } from './tag-picker.copy'
import { HouseholdChips } from './household-chips'
import { SessionFrame } from './session-frame'
import { OnlyOurs } from './only-ours'
import { oursOpen } from './only-ours-open'
import { SaveProgram } from './programs'
import { PROGRAMS } from './programs.copy'
import { useFetchForm, useHydrated } from './kit/fetch-form'
import { askPhoneSwipe } from './phone-ask'
import { refusalOn, useRefusalInPlace } from './kit/refusal-in-place'
import { MarkText, Option, OptionHint } from './kit/option'
import { CHOICE_PILL } from './kit/choice-pill'
import { PresentChild } from './present-child'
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
import { StepCount } from './live-count'
import { movedSteps, presetSummary } from './preset-summary'
import { presetHolds } from './preset-holds'
import { SESSIONS, spoken } from './sessions.copy'
import { sessionListState } from './session-list-state'
import { StaleLine } from './stale-line'
import { BusyLabel } from './kit/busy-label'
import {
  clearRequestDraft,
  controlsOf,
  mergeRequestDraft,
  parseRequestDraft,
  restoreControls,
  requestDraftClears,
  requestDraftRevision,
  saveRequestDraft,
  storedRequestDraft,
  subscribeRequestDraft,
} from './request-draft'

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

const pills = 'flex flex-wrap gap-sm'

/** The form's fields as "Ler" left them; none before a reading. */
type Asked = Partial<SessionRequestForm>

/** The form's value of the Regra asked for. */
const ruleChoice = (rule: Asked['rule']) =>
  (Object.keys(RULE_CHOICES) as (keyof typeof RULE_CHOICES)[]).find(
    (choice) => RULE_CHOICES[choice] === (rule ?? 'default'),
  )

/** The night the form asks for so far: who ("Só você", "Para vocês
 * dois"), then the request. It is the one summary of the request (#1166). */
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
  /** The screen of the step flow the address names (`?passo=`, #1480). */
  step?: StepScreenId
  /** Clear the saved Pedir filme draft (`?limpar=sim`). */
  clearDraft?: boolean
  /** Whether a Casa or Repetir shortcut replaces the saved draft. */
  replaceDraft?: boolean
}

/** The screen the page opens on with no `?passo=` (#1480): a Pessoa just
 * made is on Quem, a search on Parecido, a refusal on its step, and a
 * form filled ("Refazer com", a Casa's page, a film or a name to start
 * from) on the summary; else the first step. A sentence read, a Programa
 * and a Casa's chip come back with the step they were tapped on (#1504). */
function startOf(props: NewSessionProps): StepScreenId {
  if (props.added?.person || props.added?.refusal) return 'quem'
  if (props.search) return 'parecido'
  if (props.refusal) return refusalStep(props.refusal)
  const filled =
    props.draft || props.similar || props.withPeople || props.programSaved
  return filled ? 'resumo' : 'quem'
}

export function NewSession(props: NewSessionProps) {
  const {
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
    clearDraft = false,
    replaceDraft = false,
  } = props
  const { form } = SESSIONS
  const casa = useHouseholdTap(options, draft, `${note ?? ''} ${similar ?? ''}`)
  const owner = options?.people.find((person) => person.owner)?.person
  const hydrated = useHydrated()
  const revision = useSyncExternalStore(
    subscribeRequestDraft,
    requestDraftRevision,
    () => 0,
  )
  const storedSnapshot = useMemo(
    () =>
      JSON.stringify([
        hydrated ? 'client' : 'server',
        revision,
        owner ? storedRequestDraft(owner) : null,
      ]),
    [hydrated, owner, revision],
  )
  const storedText = (
    JSON.parse(storedSnapshot) as [string, number, string | null]
  )[2]
  const stored = useMemo(() => parseRequestDraft(storedText), [storedText])
  const saved = useMemo(
    () => (!clearDraft && !replaceDraft && draft === null ? stored : null),
    [clearDraft, draft, replaceDraft, stored],
  )
  const merged = useMemo(
    () =>
      saved ? mergeRequestDraft(saved, { similar, people: withPeople }) : null,
    [saved, similar, withPeople],
  )
  const restoredDraft = useMemo(() => {
    if (!merged) return null
    const data = new FormData()
    for (const control of merged.controls)
      if (control.checked !== false) data.append(control.name, control.value)
    return { fields: draftOf(data), reading: null }
  }, [merged])
  const shown = restoredDraft ?? casa.draft
  // The films of the draft, then the ones "Usar" took since.
  const films = similarParam(
    [...(shown?.fields.similar ?? []), similar ?? ''].join(','),
  )
  const pick = similarHref(films, search?.query, note, kind)
  const start =
    !props.step && saved && isStepScreen(saved.step)
      ? saved.step
      : startOf(props)
  const flow = useStepFlow(props.step ?? null, start)
  const restoring = useRef(false)
  const initialized = useRef(false)
  const didRestore = useRef(false)
  const didApplyStoredControls = useRef(false)
  const screen = flow.screen
  const go = flow.go
  useEffect(() => {
    if (didRestore.current || !hydrated || !owner || options === null) return
    didRestore.current = true
    const form = document.querySelector<HTMLFormElement>(
      'form[action="/sessoes/nova/enviar"]',
    )
    if (!form) return
    if (clearDraft) {
      clearRequestDraft(owner)
      window.history.replaceState(null, '', '/sessoes/nova')
      initialized.current = true
      return
    }
    if (replaceDraft) {
      clearRequestDraft(owner)
      saveRequestDraft(owner, { controls: controlsOf(form), step: screen })
      initialized.current = true
      return
    }
    // A note (`?nota=`) is the form she just posted, shown as it came
    // back; the saved draft changes only when she edits it (#1690), so an
    // old note in the history does not wipe a newer one.
    if (draft !== null && draft !== undefined) {
      initialized.current = true
      return
    }
    if (!saved) {
      if (similar || withPeople) {
        saveRequestDraft(owner, {
          controls: controlsOf(form),
          step: screen,
        })
      }
      initialized.current = true
      return
    }
    if (!props.step && isStepScreen(saved.step)) go(saved.step)
  }, [
    clearDraft,
    draft,
    go,
    hydrated,
    options,
    owner,
    props.step,
    replaceDraft,
    saved,
    screen,
    similar,
    withPeople,
  ])
  useEffect(() => {
    if (!merged || !owner || didApplyStoredControls.current) return
    const form = document.querySelector<HTMLFormElement>(
      'form[action="/sessoes/nova/enviar"]',
    )
    if (!form) return
    didApplyStoredControls.current = true
    restoring.current = true
    restoreControls(form, merged.controls)
    restoring.current = false
    saveRequestDraft(owner, {
      ...merged,
      step: props.step ?? merged.step,
    })
    initialized.current = true
  }, [merged, owner, props.step])
  const first = flow.screen === STEPS[0]
  return (
    <SessionFrame
      back={SESSIONS.today}
      backTo="/"
      backAction={
        options !== null && !first ? <StepBack flow={flow} /> : undefined
      }
    >
      {options === null && (
        <h1 className="text-display font-stretch-condensed">{form.title}</h1>
      )}
      {first && <StaleLine sessions={stale.sessions} today={stale.today} />}
      {options === null ? (
        <Alert>{SESSIONS.unavailable}</Alert>
      ) : (
        <NewSessionForm
          key={`${note ?? ''} ${films ?? ''} ${casa.taps} ${saved ? 'restored' : 'fresh'}`}
          options={options}
          similar={films}
          withPeople={withPeople}
          kind={kind}
          draft={shown}
          onHousehold={casa.tap}
          pick={pick}
          search={search}
          note={note}
          refusal={refusal}
          attendees={attendees}
          programSaved={programSaved}
          added={added}
          flow={flow}
          owner={owner}
          restoring={restoring}
          initialized={initialized}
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
  /** The step flow (#1480): the screen shown and the way between. */
  flow: StepFlow
  /** A Casa's chip tapped (#1578): the form filled in the browser. */
  onHousehold?: (form: HTMLFormElement, slug: string) => void
  owner?: string
  restoring: { current: boolean }
  initialized: { current: boolean }
}

/** A Casa's chip, tapped with the script (#1578): the form is filled at
 * once from the Casa the page already has (its members and Padrões, by
 * the server's rule), with no post, no redirect and no page read again;
 * the form remounts on the new draft, and what follows the Presentes (the
 * Grade de sementes) loads behind it. Without the script the chip still
 * posts `usar-casa`. The draft filled holds until the page comes with
 * another (`base`: a post's note, a film taken). */
function useHouseholdTap(
  options: RequestOptions | null,
  draft: NewSessionDraft | null,
  base: string,
) {
  const [filled, setFilled] = useState<{
    base: string
    draft: NewSessionDraft
    slug: string
    taps: number
  } | null>(null)
  const current = filled?.base === base ? filled : null
  const shown = current?.draft ?? draft
  // The pill tapped keeps the focus across the remount, or the first
  // pill after "Sem Casa", which goes away.
  useEffect(() => {
    if (current === null) return
    const pills = [
      ...document.querySelectorAll<HTMLButtonElement>(
        'button[name="usar-casa"]',
      ),
    ]
    ;(pills.find((pill) => pill.value === current.slug) ?? pills[0])?.focus()
  }, [current])
  const tap = (form: HTMLFormElement, slug: string) => {
    const now = draftOf(new FormData(form))
    const household = options?.households?.find((h) => h.household === slug)
    const fields =
      slug === ''
        ? { ...now, household: undefined }
        : household
          ? fillFromHousehold(now, household)
          : now
    setFilled({
      base,
      slug,
      taps: (current?.taps ?? 0) + 1,
      draft: {
        fields,
        reading: shown?.reading ?? null,
        ...(household && {
          filled: { by: 'household' as const, name: household.name },
        }),
      },
    })
  }
  return { draft: shown, tap, taps: current?.taps ?? 0 }
}

/** The post in place: a refusal comes back on the form, in an alert. */
function useRequestPost(
  refusal: SessionRequestRefusal | undefined,
  opened?: (to: string) => void,
) {
  const { refused, alert, onAnswer } = useRefusalInPlace(
    refusal,
    refusalOn(isSessionRequestRefusal, '/sessoes/nova'),
  )
  // A Session opened: its Cartaz opens with the same-phone swipe (#1482).
  const onOpened = (to: string) => {
    const refused = onAnswer(to)
    if (!refused) {
      askPhoneSwipe(to)
      const url = new URL(to, window.location.origin)
      if (
        /^\/sessoes\/[^/]+$/u.test(url.pathname) &&
        url.searchParams.get('feito') === 'aberta'
      )
        opened?.(to)
    }
    return refused
  }
  return { refused, alert, ...useFetchForm(onOpened) }
}

/** Who watches: the Casa, its chips and "Chamar mais alguém". The
 * child's age is the Limites step's (#1480). */
function Who({
  options,
  asked,
  added,
  busy,
  filled,
}: {
  options: RequestOptions
  asked: ReturnType<typeof startingFields>
  added: PersonAdded
  busy: string | null
  /** What filled the steps: a Casa's says so under the Casas (#1556). */
  filled?: FormFilled
}) {
  const households = options.households ?? []
  return (
    <AttendeeOptions
      people={options.people}
      selected={asked.attendees}
      chips={households.find((h) => h.household === asked.household)?.members}
      household={
        <>
          <HouseholdChips
            households={households}
            chosen={asked.household}
            sliders={options.sliders}
            busy={busy !== null}
          />
          {filled?.by === 'household' && <FilledBy filled={filled} />}
        </>
      }
      add={added}
      busy={busy === 'acrescentar-pessoa'}
      bare
    />
  )
}

/** The Grade de sementes opens on Já vi: films anyone in Quem has seen
 * (#1582). */
const SEED_START = { seen: 'seen' } as const

/** The form's state: the fields it starts with, the post in place, the
 * films of the Parecido, the night as the Dono changes it, the Sessão de
 * hoje it may continue, the Grade de sementes and the Painel. */
function useRequestForm(props: NewSessionFormProps) {
  const { options, similar, kind: startKind, draft, refusal, attendees } = props
  const asked = startingFields(draft, attendees, startKind)
  const live = useHydrated()
  const { alert, ...post } = useRequestPost(refusal, () => {
    if (props.owner) clearRequestDraft(props.owner)
  })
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
    // Pedir filme opens on the films the group has seen (#1582).
    startFilters: SEED_START,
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
  const filters = useRequestFilters({
    lists: options.lists,
    initial: sessionListState({
      ...asked,
      withPeople: peopleOf(asked, props.withPeople),
    }),
    moods: heard.data?.getAll('climas').map(String) ?? asked.moods ?? [],
    onChange: heard.read,
  })
  const state = {
    asked,
    live,
    post,
    films,
    heard,
    today,
    choice,
    grid,
    panel,
    filters,
  }
  // The refs apart: the alert's and the form's.
  return {
    state: { ...state, childUp, childChips, similarLabels },
    alert,
    start,
  }
}

type RequestForm = ReturnType<typeof useRequestForm>['state']

/** The words of each step for the summary, as the form holds it now. */
function linesOf(
  data: FormData | null,
  options: RequestOptions,
  state: RequestForm,
  learned: Learned,
) {
  const { asked } = state
  const household = options.households?.find(
    (h) => h.household === asked.household && h.services.length > 0,
  )
  return data
    ? stepLines(data, {
        people: options.people,
        services: (options.services ?? []).map((s) => ({
          id: s.id,
          name: s.name ?? null,
        })),
        householdServices: household?.services.map(
          (s) => s.name ?? String(s.id),
        ),
        similar: state.similarLabels,
        panel: movedSteps(
          withListSize(options.sliders, listSizeOf(data)),
          state.panel.steps,
        ),
        tags: tagsSummary(state.panel.chips.chips),
        label: options.lists
          ? knownLabelIn(
              listGroups(
                options.lists,
                listStateOf(fieldsOf(data), SESSION_PARAMS),
                learned,
              ),
            )
          : undefined,
      })
    : null
}

/** Keeps the Pedir filme draft (#1690). Reading the whole form is the slow
 * part, so it is not read on every keystroke: an edit marks the draft, read
 * when the step changes, the form goes away (the page left in the app) or
 * the page is hidden or left in the browser. A step change with no edit
 * only moves the step of the saved draft. */
function useDraftSaver(props: NewSessionFormProps) {
  const { owner, initialized, restoring, flow } = props
  const form = useRef<HTMLFormElement | null>(null)
  // The clears count when she last edited, or null with no edit to save.
  const pending = useRef<number | null>(null)
  const save = useEffectEvent((step?: StepScreenId) => {
    const edited = pending.current
    pending.current = null
    if (!owner) return
    const at = step ?? flow.screen
    if (edited === null) {
      const stored = parseRequestDraft(storedRequestDraft(owner))
      if (stored) {
        if (stored.step !== at) saveRequestDraft(owner, { ...stored, step: at })
        return
      }
    } else if (edited !== requestDraftClears()) return
    if (form.current)
      saveRequestDraft(owner, { controls: controlsOf(form.current), step: at })
  })
  const flush = useEffectEvent(() => {
    if (pending.current !== null) save()
  })
  const step = flow.screen
  useEffect(() => {
    if (!owner || !initialized.current || restoring.current) return
    if (!form.current)
      form.current = document.querySelector<HTMLFormElement>(
        'form[action="/sessoes/nova/enviar"]',
      )
    save(step)
  }, [step, initialized, owner, restoring])
  useEffect(() => {
    const onLeave = () => flush()
    const onHidden = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    window.addEventListener('pagehide', onLeave)
    document.addEventListener('visibilitychange', onHidden)
    return () => {
      window.removeEventListener('pagehide', onLeave)
      document.removeEventListener('visibilitychange', onHidden)
      flush()
    }
  }, [])
  return {
    edited: (event: FormEvent<HTMLFormElement>) => {
      if (!owner || !initialized.current || restoring.current) return
      form.current = event.currentTarget
      pending.current = requestDraftClears()
    },
  }
}

function NewSessionForm(props: NewSessionFormProps) {
  const { options, note, flow } = props
  const { state, alert, start } = useRequestForm(props)
  const { post, heard, today, choice, live } = state
  const saver = useDraftSaver(props)
  useRefusedStep(post.refused, flow)
  usePrepareOnSummary(flow.screen)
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
      onSubmit={(event) => {
        const { submitter } = event.nativeEvent as SubmitEvent
        if (
          props.onHousehold &&
          submitter instanceof HTMLButtonElement &&
          submitter.name === 'usar-casa'
        ) {
          event.preventDefault()
          props.onHousehold(event.currentTarget, submitter.value)
          return
        }
        choice.onSubmit(event)
      }}
      onChange={heard.listen}
      onInput={saver.edited}
      onKeyDown={stepEnter(flow)}
      className={STEP_FORM}
    >
      <EnterSends note={note} />
      {/* The step she posts from, to come back to (#1504). */}
      <input type="hidden" name="passo" value={flow.screen} />
      {post.refused && (
        <div ref={alert}>
          <Alert>{SESSIONS.refusals[post.refused]}</Alert>
        </div>
      )}
      <PostFailed failed={post.failed} />
      {state.filters.fields}
      <FirstSteps form={props} state={state} />
      <MiddleSteps form={props} state={state} />
      <ListSteps form={props} state={state} />
      <LastSteps form={props} state={state} />
      <StepScreen
        id="resumo"
        flow={flow}
        title={REQUEST_STEPS.summary.title}
        lead={REQUEST_STEPS.summary.lead}
      >
        <SummaryBody form={props} state={state} />
      </StepScreen>
      <StepCount screen={flow.screen} data={heard.data} />
      <RecommendBar
        night={night}
        busy={post.busy}
        today={today}
        choice={live ? choice : null}
        nav={
          flow.screen === 'resumo' ? undefined : (
            <StepNav flow={flow} now={<RecommendNow busy={post.busy} />} />
          )
        }
      />
    </form>
  )
}

/** A refusal the post came back with in place takes her to the step of
 * its field, where the alert is above it (#1480). */
function useRefusedStep(
  refused: SessionRequestRefusal | undefined,
  flow: StepFlow,
) {
  const go = useEffectEvent((to: StepScreenId) => flow.go(to))
  useEffect(() => {
    if (refused) go(refusalStep(refused))
  }, [refused])
}

/** Recomendar já (#1480): the form's submit on a step, as the summary's
 * Recomendar; the steps left keep their defaults. */
function RecommendNow({ busy }: { busy: string | null }) {
  const disabled = busy !== null
  return (
    <button
      type="submit"
      disabled={disabled}
      className={buttonVariants({ variant: 'option' })}
    >
      <BusyLabel
        busy={disabled && busy !== 'ler' && busy !== 'continuar'}
        label={REQUEST_STEPS.now}
        pending={SESSIONS.form.submitting}
      />
    </button>
  )
}

type StepsProps = { form: NewSessionFormProps; state: RequestForm }

/** Quem, with the ways to fill the rest at once (the sentence, the
 * Programas; the Casas are at the top of Quem), and Filme ou série. */
function RequestShortcuts({
  form,
  state,
  ownerName,
}: StepsProps & { ownerName: string | undefined }) {
  const { options } = form
  const { asked, post, live, films } = state
  const { shortcuts } = REQUEST_STEPS
  return (
    <section
      aria-labelledby="atalhos"
      className="flex flex-col gap-lg border-t border-line pt-xl"
    >
      <div className="flex flex-col gap-2xs">
        <h2 id="atalhos" className={CHOICE_TITLE}>
          {shortcuts.title}
        </h2>
        <p className="text-meta text-fg-2">{shortcuts.lead}</p>
      </div>
      <Sentence
        text={asked.request}
        reading={form.draft?.reading ?? null}
        pick={form.pick}
        onPick={live ? films.take : undefined}
        busy={post.busy}
        owner={ownerName}
      />
      {options.presets.length > 0 && (
        <div className="flex flex-col gap-sm">
          <div className="flex flex-wrap gap-x-sm gap-y-md">
            <PresetChips
              presets={options.presets}
              fields={state.heard.fields}
              busy={post.busy}
            />
          </div>
          {form.draft?.filled?.by === 'preset' && (
            <FilledBy filled={form.draft.filled} />
          )}
        </div>
      )}
    </section>
  )
}

function FirstSteps({ form, state }: StepsProps) {
  const { options, flow } = form
  const { asked, post } = state
  const owner = options.people.find((p) => p.owner)
  const { steps } = REQUEST_STEPS
  return (
    <>
      <StepScreen
        id="quem"
        flow={flow}
        title={steps.quem.title}
        lead={steps.quem.lead}
      >
        <Who
          options={options}
          asked={asked}
          added={form.added ?? {}}
          busy={post.busy}
          filled={form.draft?.filled}
        />
        <RequestShortcuts form={form} state={state} ownerName={owner?.name} />
      </StepScreen>
      <StepScreen
        id="tipo"
        flow={flow}
        title={steps.tipo.title}
        lead={steps.tipo.lead}
      >
        <Kind kind={asked.kind === 'show' ? 'show' : 'film'} fixed={false} />
      </StepScreen>
    </>
  )
}

/** What filled the steps, on the step she stays on (#1504): a Casa's
 * chip or a Programa's, under the chip she tapped (#1556). */
function FilledBy({ filled }: { filled: FormFilled }) {
  return (
    <p role="status" className="text-body-m text-pretty text-fg-2">
      {REQUEST_STEPS.filled[filled.by](filled.name)}
    </p>
  )
}

/** Clima, Parecido, Quanto tempo, Onde assistir and the Limites. */
function MiddleSteps({ form, state }: StepsProps) {
  const { options, flow } = form
  const { asked, filters } = state
  const { steps } = REQUEST_STEPS
  return (
    <>
      <StepScreen
        id="clima"
        flow={flow}
        title={steps.clima.title}
        lead={REQUEST_STEPS.clima.lead(filters.state.moods)}
      >
        <MoodStep
          moods={chipMoods(options.sliders, options.moods)}
          chosen={asked.moods}
          filters={filters.state}
          onFilters={filters.apply}
        />
      </StepScreen>
      <SimilarStep form={form} state={state} />
      <StepScreen
        id="tempo"
        flow={flow}
        title={steps.tempo.title}
        lead={steps.tempo.lead}
      >
        <Duration
          maxDuration={asked.maxDuration}
          labelledBy="passo-tempo-titulo"
        />
        <MinDuration minDuration={asked.minDuration} />
      </StepScreen>
      <StepScreen id="onde" flow={flow} title={steps.onde.title}>
        <OnlyOurs
          choice={oursOf(options, asked)}
          asked={asked.onlyOurs}
          open={oursOpen(filters, asked)}
          listed={filters.services}
          onAny={() => filters.clear(['services'])}
        >
          <FilterGroups filters={filters} ids={['services']} />
          <OfferTypes asked={asked} />
        </OnlyOurs>
      </StepScreen>
      <StepScreen
        id="limites"
        flow={flow}
        title={steps.limites.title}
        lead={steps.limites.lead}
      >
        <Limits options={options} state={state} />
      </StepScreen>
    </>
  )
}

/** Gênero e época, Origem e prêmios and Tags: the Galeria's filters
 * (#1531), with its pieces. */
function ListSteps({ form, state }: StepsProps) {
  const { options, flow } = form
  const { asked, filters, panel, live } = state
  const { steps } = REQUEST_STEPS
  return (
    <>
      <StepScreen
        id="genero"
        flow={flow}
        title={steps.genero.title}
        lead={steps.genero.lead}
      >
        <GenreAndEra asked={asked} filters={filters} />
      </StepScreen>
      <StepScreen
        id="origem"
        flow={flow}
        title={steps.origem.title}
        lead={steps.origem.lead}
      >
        <FilterGroups filters={filters} ids={ORIGIN_GROUPS} />
        <OriginExtras asked={asked} />
      </StepScreen>
      <StepScreen
        id="tags"
        flow={flow}
        title={steps.tags.title}
        lead={steps.tags.lead}
      >
        <TagPicker
          popular={options.popularTags}
          chips={panel.chips}
          search={searchTagsFor}
          live={live}
          hint={TAG_PICKER.stepHint}
        />
        <FilterGroups filters={filters} ids={['tags']} />
      </StepScreen>
    </>
  )
}

/** Gênero e época: the genres and the Década, the Galeria's three-state
 * chips (#1556: a decade in or out, as in Explorar's Mais filtros), then
 * "Ano exato". */
export function GenreAndEra({
  asked,
  filters,
}: {
  asked: Asked
  filters: RequestFilters
}) {
  return (
    <>
      <FilterGroups filters={filters} ids={['genres', 'decades']} />
      <ExactYears asked={asked} filters={filters} />
    </>
  )
}

/** The Painel without Novo ↔ Clássico, and the Grupo: how many films, the
 * Regra and the Série na ordem (#1531). */
function LastSteps({ form, state }: StepsProps) {
  const { options, flow } = form
  const { asked, panel, heard } = state
  const { steps } = REQUEST_STEPS
  return (
    <>
      <StepScreen
        id="painel"
        flow={flow}
        title={steps.painel.title}
        lead={steps.painel.lead}
      >
        <PanelSliders
          sliders={withListSize(
            options.sliders,
            listSizeOf(heard.data ?? null),
          )}
          steps={panel.steps}
          onStep={panel.setStep}
        />
      </StepScreen>
      <StepScreen
        id="grupo"
        flow={flow}
        title={steps.grupo.title}
        lead={steps.grupo.lead}
      >
        <ListCount asked={asked} />
        <Rule options={options} asked={asked} />
        <SeriesOrder asked={asked} />
      </StepScreen>
    </>
  )
}

/** The Limites step's first row: "Só filmes que ninguém viu" (on by
 * default; unchecked, the request carries `unseen: false`, #996, #1505), then nada triste, lento
 * or violento; Editar o pedido's too (#1481). */
export function NightNo({ asked }: { asked: Asked }) {
  return (
    <div className={pills}>
      <input type="hidden" name={UNSEEN_SHOWN} value="sim" />
      <Option name="sem-ja-visto" defaultChecked={asked.unseen !== false}>
        {SESSIONS.form.unseen}
      </Option>
      <Option name="sem-tristeza" defaultChecked={asked.noSad}>
        {SESSIONS.form.noSad}
      </Option>
      <Option name="sem-lento" defaultChecked={asked.noSlow}>
        {SESSIONS.form.noSlow}
      </Option>
      <Option name="sem-violencia" defaultChecked={asked.noViolence}>
        {SESSIONS.form.noViolence}
      </Option>
    </div>
  )
}

/** The Limites step: what takes films out for the night's reasons (#1531):
 * só não vistos, nada triste, lento or violento, the child's age, the Nota
 * mínima and the votes, the triggers and Só das nossas listas. */
function Limits({
  options,
  state,
}: {
  options: RequestOptions
  state: RequestForm
}) {
  const { asked, childUp, childChips } = state
  const { fields } = state.heard
  return (
    <>
      <NightNo asked={asked} />
      {childChips ? (
        <ChildAge
          age={typeof fields.child === 'number' ? fields.child : 0}
          youngest={youngestPresent(options.people, asked.attendees ?? [])}
          optional={childUp === null}
        />
      ) : (
        <PresentChild
          people={options.people}
          selected={asked.attendees ?? []}
          off={asked.child === false}
        />
      )}
      <Popularity asked={asked} />
      <Triggers asked={asked} />
      <ListsOnly asked={asked} />
    </>
  )
}

/** The Parecido step: "Parecido com um filme?" with the Grade de
 * sementes, and "Com um diretor ou ator?", a list filters' group. */
function SimilarStep({ form, state }: StepsProps) {
  const { flow } = form
  const { live, films } = state
  const { steps } = REQUEST_STEPS
  return (
    <StepScreen
      id="parecido"
      flow={flow}
      title={steps.parecido.title}
      lead={steps.parecido.lead}
    >
      <Similar
        search={form.search}
        similar={form.similar}
        pick={form.pick}
        films={live ? films : null}
        seeds={
          live && (
            <SeedGrid
              {...state.grid}
              chosen={films.chosen}
              lists={form.options.lists ?? null}
            />
          )
        }
      />
      <FilterGroups filters={state.filters} ids={['people']} />
    </StepScreen>
  )
}

/** The summary's body: a line per step and "Salvar como Programa". */
function SummaryBody({ form, state }: StepsProps) {
  const { options, flow } = form
  const { post } = state
  // A person the link brought (`?com=`) is named as the sheet names her,
  // once her name comes back from the search.
  const { learned } = useLearned(
    state.heard.data
      ? listStateOf(fieldsOf(state.heard.data), SESSION_PARAMS)
      : {},
  )
  const lines = linesOf(state.heard.data, options, state, learned)
  // Above the pinned bar, after the steps she set (#1593).
  const save = (
    <SaveProgram
      refusal={post.refused}
      saved={form.programSaved}
      busy={post.busy !== null}
    />
  )
  return (
    <>
      {lines ? (
        <StepSummary lines={lines} onGo={flow.go}>
          {save}
          <a
            href="/sessoes/nova?limpar=sim"
            className="self-start text-link underline"
          >
            Limpar
          </a>
        </StepSummary>
      ) : (
        save
      )}
    </>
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

/** The form of Pedir filme and Editar o pedido: it fills `SessionFrame`'s
 * column, so its bar's `mt-auto` reaches the window's foot (#1532). */
export const STEP_FORM = 'flex flex-1 flex-col gap-3xl'

/** A form's bar at the window's foot (`data-action-bar`): Nova Sessão's
 * Recomendar and Editar o pedido's Salvar (#1166). `sticky` pins it on a
 * long step; `mt-auto`, in a `STEP_FORM`, on a short one (#1532). */
export const ACTION_BAR =
  'sticky bottom-0 z-10 mt-auto -mx-4 flex flex-col gap-2 border-t border-line bg-raised px-4 pt-3 pb-sheet-foot'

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
  /** On a step of Pedir filme (#1480): Recomendar já and Continuar, in
   * place of the night and Recomendar, unless today's Session asks. */
  nav?: ReactNode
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
function RecommendBar({ night, busy, today, choice, nav }: RecommendBarProps) {
  const { form } = SESSIONS
  const asking = today !== null && (choice === null || choice.asking)
  if (nav && !asking)
    return (
      <div data-action-bar="" className={ACTION_BAR}>
        {nav}
      </div>
    )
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

/** "Parecido com um filme?", the Parecido step's (#1157, #1480): the Catálogo
 * search, then the Grade de sementes, which shows the films taken
 * (#1646). `films` is null before the JavaScript: a field of ids, and "Usar" a link (`pick`). */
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
          // The grid's "Sua escolha" shows the picks, the search's too:
          // a pick shows once (#1646).
          shown={false}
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

type PresetChipsProps = {
  presets: readonly SessionPreset[]
  fields: Asked
  busy: string | null
}

/** The Programas (#402), a group of the card before the Climas'
 * (#1157): each posts the form with `programa=`, and it comes back with
 * the Programa's Climas and Restrições marked on top of what the Dono had
 * set; the Dono's own come last (#635). A Programa whose fields the form
 * still asks stays marked (#1103). Under each chip, what it marks, read
 * before the tap, on a phone too (#1166), whole (#1556: the one cut line of
 * #1460 said "c…" on a phone); on a phone each Programa is a row. The chip
 * is the pill of a Clima or of the time, marked the same way. */
function PresetChips({ presets, fields, busy }: PresetChipsProps) {
  const id = useId()
  return presets.map((preset, index) => {
    const marked = presetHolds(preset.fields, fields)
    return (
      <div
        key={preset.name}
        className="flex w-full min-w-0 flex-col items-start gap-2xs min-[560px]:w-auto min-[560px]:max-w-72"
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
        <p
          id={`${id}-${index}`}
          className="w-full px-sm text-caption text-pretty text-fg-2"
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

type ChildAgeProps = {
  age: number
  youngest: YoungestChild | null
  /** No Programa holds the age: a chip takes it off. */
  optional: boolean
}

/** "Idade da criança mais nova" as chips, under a child Programa (#1103):
 * L, 10 and 12, and the age the form had if it is another, in order. It
 * is the one child control while the Programa is up or the request says
 * an age (#1276): it starts on the youngest child marked, and says so;
 * with no Programa, "sem criança" takes the age off. */
function ChildAge({ age, youngest, optional }: ChildAgeProps) {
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
