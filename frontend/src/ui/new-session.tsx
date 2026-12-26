import { EXPLORE_WORDS } from '@filmes/finder/explore-words'
import { sessionListState } from '#/content/request-fields'
import { Checkbox } from './shadcn/checkbox'
import { SessionButton } from './session-button'
import { SESSION_PARAMS, fieldsOf, listStateOf } from '#/content/gallery-search'
import {
  isSessionRequestRefusal,
  type SessionRequestRefusal,
  sessionEditBack,
  sessionEditPath,
  type SessionEditRefusal,
  isSessionEditRefusal,
} from '#/content/session-request'
import {
  type SessionRequestForm,
  draftOf,
  PRESENT_CHILD_SHOWN,
  DEFAULT_SERIES_ORDER_CHOICE,
  RULE_CHOICES,
  SERIES_ORDER_CHOICES,
  READ_SENTENCE,
  readSessionContext,
  fillFromHousehold,
  MIN_RATINGS,
  SESSION_AGE_RATINGS,
  SESSION_OFFERS,
  panelDefaultField,
  panelField,
  type SessionOffer,
} from '#/content/request-form'
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type RefObject,
  useState,
  useCallback,
  useEffectEvent,
  useId,
  type FormEvent,
  type MouseEvent,
  type ComponentProps,
  type ReactNode,
} from 'react'
import { useHydrated, MutationForm, ValidatedForm } from './post-form'
import {
  useMutationSubmit,
  refusalOn,
  useRefusalInPlace,
  useMarkedAtHydration,
} from './mutation-submit'
import {
  ONLY_OURS,
  presentOf,
  requestOf,
  REQUEST_WORDS,
  askEnter,
  askRowLines,
  clearRequestDraft,
  controlsOf,
  mergeRequestDraft,
  parseRequestDraft,
  requestDraftAt,
  requestDraftRevision,
  restoreControls,
  saveRequestDraft,
  subscribeRequestDraft,
  requestDraftClears,
  startingTags,
  tagsSummary,
  kindIn,
  listSizeOf,
  presetSummary,
  presetHolds,
  type ChildPerson,
  type YoungestChild,
  youngestPresent,
  GROUP_PICK,
  withListsOf,
} from './request-summary'
import { controlValues } from './session-actions'
import { PROGRAMS, SESSIONS, spoken, SESSION_EDIT } from './billboard-lines'
import { Option, MarkText, OptionHint } from './ds/option'
import {
  SelectField,
  Alert,
  PostFailed,
  Submit,
  ActionTextField,
} from './person-parts'
import { Item } from './section-parts'
import { AppLink, Button, BusyLabel, FormButton } from './ds/button'
import {
  sessionRequestSubmit,
  sessionPrepareSubmit,
  sessionEditSubmit,
} from '#/content/session-mutations'
import type { StaleSession, PanelSlider } from '@filmes/engine'
import { similarParam } from '#/content/catalog-search'
import type { SearchAnswer, OnlyOursChoice } from '#/platform/people'
import type { FormFilled } from '#/platform/operations'
import type {
  PageReading,
  NewSessionDraft,
  RequestOptions,
  TodaySession,
  SessionPreset,
} from '#/platform/sessions'
import { searchTagsFor } from '#/content/gallery'
import { seedLoaders } from '#/content/people'
import { clockTime } from './dates'
import {
  usePanel,
  AdjustSection,
  FilterGroups,
  useRequestFilters,
  type RequestFilters,
  SeedGrid,
  SeedLine,
  useSeedGrid,
  TagPicker,
  SliderRow,
} from './adjust'
import { type Learned, knownLabelIn, listGroups } from './gallery-query'
import { useLearned } from './list-filters'
import {
  chipMoods,
  forWhom,
  movedSteps,
  withListSize,
  type NightExtras,
} from '@filmes/finder/ask-lines'
import { pickNames } from '@filmes/finder/seed-tiles'
import {
  ADJUST,
  MIN_VOTES,
  ONLY_OURS_FIELD,
  TAG_PICKER,
  PRESENT_CHILD,
  UNSEEN_SHOWN,
  MAX_CHILD_AGE,
} from '@filmes/finder/ask-fields'
import { ORIGIN_GROUPS } from '@filmes/finder/filter-fields'
import {
  HouseholdChips,
  HouseholdLine,
  OnlyOurs,
  useOnlyOurs,
} from './film-list'
import { SessionFrame, SessionCover } from './session-frame'
import { SaveProgram } from './household'
import { askPhoneSwipe } from './vote-sides'
import { InlineIcon } from './ds/icons'
import { AttendeeLine, type PersonAdded } from './session-link'
import {
  ChosenFilms,
  PickFilm,
  SessionFilmLookup,
  type ChosenFilm,
} from './film-lookup'
import { PassingCount, StaleLine } from './preset-fields-form'
import {
  cycle,
  nextTriState,
  stateOf,
  tapValue,
  type FilterState,
  type TriState,
} from './ds/filter-state'
import { FilterLine, LineHead, PageRow } from './ds/filter-line'
import type { FacetValue } from '@filmes/finder/filter-facets'
import { AskPage, useAskPages, type AskPages } from './ask-page'
import { useTapsLearned } from './taps-learned'
import { COLUMNS, PAGE_TITLE } from './ds/page-title'
import { ScreenBackLink } from './ds/screen-back-link'
import { TriChip } from './ds/chip'
import {
  ANIME_KINDS,
  ASK_FILM,
  ASK_KINDS,
  ASK_ROWS,
  askRefusal,
  kindFields,
  kindLine,
  minutesOf,
  TIME_CHIPS,
  timeOf,
  type AskPlace,
  type AskRow,
  type AskedKind,
} from '@filmes/finder/ask-words'
import { CHIP_LINE, buttonClass } from './ds/button-class'
import { flushSync } from 'react-dom'
import { Select } from './ds/field'
import { groupPickSubmit } from '#/content/session-link'
import type { PairwisePage, PickGroup } from '#/platform/session-votes'
import { Alert as GroupPickAlert } from './ds/notice'
import type { PairwiseLink } from './nominate'
import type { SessionEditPage } from '#/platform/households'
import { Switch } from './shadcn/switch'

// The Clima of O que assistir? and Editar o pedido (#1580, map #1503): one line of Clima chips with three states, a
// tap puxa (`climas`, the order), a second is nada de (`noMoods`), a third back to normal; and, on its page, once a
// Clima puxa, the switch "Só esses climas", which makes the Climas that puxam `onlyMoods` too. The puxa posts as the checkboxes
// `climas` always did; nada de and só go in the list filters' Clima group (`sem-climas`, `so-climas`), so the form
// sends the fields it sent with the two lists.

const GROUP = 'moods'

/** The Climas' states as the request starts them: puxa for the asked
 * ones and for a Só de one (an `onlyMoods` Clima not in `moods` comes in
 * puxando), nada de for a Nada de one. */
function requestFieldsStartOf(
  moods: readonly string[],
  chosen: readonly string[] | undefined,
  filters: FilterState,
): Record<string, TriState> {
  const asked = new Set(chosen)
  const sides = filters[GROUP] ?? {}
  return Object.fromEntries(
    moods.map((mood) => [
      mood,
      sides[mood] === 'exclude'
        ? 'exclude'
        : asked.has(mood) || sides[mood] === 'include'
          ? 'include'
          : 'none',
    ]),
  )
}

/** The list filters with the Clima group the chips and the switch say:
 * the Climas off the chips (a slider's) stay as they were. */
function filtersWith(
  filters: FilterState,
  moods: readonly string[],
  states: Readonly<Record<string, TriState>>,
  only: boolean,
): FilterState {
  const { [GROUP]: before = {}, ...others } = filters
  const chipped = new Set(moods)
  const kept = Object.fromEntries(
    Object.entries(before).filter(([mood]) => !chipped.has(mood)),
  )
  const sides: Record<string, 'include' | 'exclude'> = { ...kept }
  for (const mood of moods) {
    const state = states[mood]
    if (state === 'exclude') sides[mood] = 'exclude'
    else if (state === 'include' && only) sides[mood] = 'include'
  }
  return Object.keys(sides).length === 0
    ? others
    : { ...others, [GROUP]: sides }
}

/** The Climas as the line and its page both show them. */
function useMoods({
  moods,
  chosen,
  filters,
}: {
  /** The Climas with a chip (`chipMoods`). */
  moods: readonly string[]
  /** The Climas the request asks (`moods`). */
  chosen: readonly string[] | undefined
  /** The list filters, where Só de and Nada de a Clima live. */
  filters: Pick<RequestFilters, 'state' | 'apply'>
}) {
  const [states, setStates] = useState(() =>
    requestFieldsStartOf(moods, chosen, filters.state),
  )
  const [only, setOnly] = useState(() =>
    Object.values(filters.state[GROUP] ?? {}).includes('include'),
  )
  const boxes = useRef<Record<string, HTMLInputElement | null>>({})
  const pull = (next: Record<string, TriState>, nextOnly: boolean) => {
    // The puxa's box, as a tap on it: the form hears the change.
    for (const mood of moods) {
      const box = boxes.current[mood]
      if (box && box.checked !== (next[mood] === 'include')) box.click()
    }
    // With no Clima puxando, the switch hides, and goes off.
    const on = nextOnly && moods.some((mood) => next[mood] === 'include')
    setStates(next)
    setOnly(on)
    filters.apply(filtersWith(filters.state, moods, next, on))
  }
  return {
    values: moods.map((mood) => ({
      value: mood,
      label: mood,
      state: states[mood] ?? 'none',
    })),
    only,
    cycle: (mood: string) =>
      pull({ ...states, [mood]: nextTriState(states[mood] ?? 'none') }, only),
    setOnly: (next: boolean) => pull(states, next),
    boxes: moods.map((mood) => (
      <input
        key={mood}
        ref={(box) => {
          boxes.current[mood] = box
        }}
        type="checkbox"
        name="climas"
        value={mood}
        hidden
        tabIndex={-1}
        defaultChecked={states[mood] === 'include'}
      />
    )),
  }
}

/** The Clima's page: every one, and "Só esses climas" once one puxa. */
function MoodPage({ moods }: { moods: ReturnType<typeof useMoods> }) {
  const { clima } = REQUEST_WORDS
  const pulled = moods.values.filter(({ state }) => state === 'include')
  return (
    <>
      <div
        role="group"
        aria-label={clima.chips}
        className="flex flex-col gap-2"
      >
        <p className="text-caption text-fg-2">{clima.hint}</p>
        <div className="flex flex-wrap gap-2">
          {moods.values.map(({ value, label, state }) => (
            <TriChip
              key={value}
              label={label}
              state={state}
              onCycle={() => moods.cycle(value)}
            />
          ))}
        </div>
      </div>
      {pulled.length > 0 && (
        <div className="flex items-center gap-2 self-start">
          <Switch
            aria-labelledby="climas-so"
            aria-describedby="climas-so-dica"
            checked={moods.only}
            onCheckedChange={moods.setOnly}
          />
          <span className="flex flex-col">
            <span id="climas-so" className="text-control-m text-fg">
              {clima.only}
            </span>
            <span id="climas-so-dica" className="text-caption text-fg-2">
              {clima.onlyHint(pulled.map(({ label }) => label))}
            </span>
          </span>
        </div>
      )}
    </>
  )
}

/** Films, Séries de TV (#512) or the Anime of one of them (#3190): the
 * whole list is one kind. Anime asks once more, Série or Filme. */
function Kind({ asked }: { asked: AskedKind }) {
  const start = kindFields(asked)
  const [chosen, choose] = useState(start.tipo)
  return (
    <div className="flex flex-col gap-2.5">
      <KindOptions
        name="tipo"
        label={ASK_FILM.lines.tipo}
        kinds={ASK_KINDS}
        chosen={start.tipo}
        choose={choose}
      />
      {chosen === 'anime' && (
        <KindOptions
          name="anime"
          label={ASK_FILM.animeKind}
          kinds={ANIME_KINDS}
          chosen={start.anime ?? 'serie'}
        />
      )}
    </div>
  )
}

function KindOptions({
  name,
  label,
  kinds,
  chosen,
  choose,
}: {
  name: string
  label: string
  kinds: readonly (typeof ASK_KINDS)[number][]
  chosen: string
  choose?: (kind: string) => void
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={CHIP_LINE}
      onChange={(event) => choose?.((event.target as HTMLInputElement).value)}
    >
      {kinds.map((kind) => (
        <Option
          key={kind.value}
          type="radio"
          name={name}
          value={kind.value}
          defaultChecked={kind.value === chosen}
          shape="seat"
        >
          {kind.label}
        </Option>
      ))}
    </div>
  )
}

/** The Session's kind, in words: a redo cannot change it. */
function FixedKind({ asked }: { asked: AskedKind }) {
  return (
    <p>
      <span className="font-semibold">{kindLine(asked)}</span>
      <span className="text-caption text-fg-2">
        {' · '}
        {SESSION_EDIT.kindFixed}
      </span>
    </p>
  )
}

/** A group's title inside the card: a step under a section's. */
const CHOICE_TITLE = 'text-control-s'

/** Where O que assistir? posts its form ahead of Recomendar (#1583). */
const PREPARE_PATH = '/sessoes/nova/preparar'

/** How long a request rests before it is prepared, and how many requests
 * one page prepares: each is a whole Recomendação on the server. */
const PREPARE_DELAY = 2500
const PREPARED_MAX = 3

/** A request she set and left alone goes to the server, which computes the
 * Recomendação its Recomendar would open and writes nothing (#1583):
 * Recomendar then takes that list instead of waiting for one. The form as
 * it opened is not prepared (#2956). Nothing waits on the answer, and a
 * failure only leaves Recomendar to compute, as before. */
function usePrepare(data: FormData | null) {
  const first = useRef<FormData | null>(null)
  const prepared = useRef(0)
  useEffect(() => {
    if (data === null) return
    if (first.current === null) first.current = data
    if (first.current === data || prepared.current >= PREPARED_MAX) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      prepared.current += 1
      sessionPrepareSubmit(PREPARE_PATH, data, {
        signal: controller.signal,
      }).catch(() => undefined)
    }, PREPARE_DELAY)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [data])
}

type Asked = Partial<SessionRequestForm>
const grid = 'grid grid-cols-1 gap-3 sm:grid-cols-2'
const requestFieldsPills = 'flex flex-wrap gap-2'
const inputValue = (value: number | string | undefined) =>
  value === undefined ? undefined : String(value)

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
    <Button
      size="seat"
      selected={pressed}
      aria-pressed={pressed}
      onClick={onClick}
    >
      {pressed && <InlineIcon name="check" className="size-4 shrink-0" />}
      {children}
    </Button>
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
    <div className={CHIP_LINE}>
      {TIME_CHIPS.map((chip) => (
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

/** The minutes of "Quanto tempo vocês têm?": the chip's or the field's.
 * The field says the time as the chips do ("1h40", #1424); a hidden field
 * posts its minutes, and says so to the form's listeners. */
function useMinutes(maxDuration: Parameters<typeof inputValue>[0]) {
  const field = useRef<HTMLInputElement>(null)

  const [minutes, setMinutes] = useState(() => inputValue(maxDuration) ?? '')
  const typed = () => {
    const text = field.current?.value ?? ''
    const said = minutesOf(text)
    const next = said === null ? text.trim() : String(said)
    setMinutes(next)
  }
  return { field, minutes, typed }
}

/** The field of "outra": the time as the chips say it; the form posts
 * its minutes. */
function OtherDuration({
  shown,
  minutes,
  fieldRef,
  onTyped,
}: {
  shown: boolean
  minutes: string
  fieldRef: RefObject<HTMLInputElement | null>
  onTyped: () => void
}) {
  const { form } = SESSIONS
  return (
    <div
      ref={(node) =>
        controlValues(() => {
          const text = node?.querySelector('input')?.value ?? ''
          return { duracao: minutesOf(text) ?? text.trim() }
        })(node)
      }
      hidden={!shown}
      className={grid}
    >
      <ActionTextField
        name="duracao"
        posted={false}
        label={form.durationOther}
        hint={form.durationTyped}
        defaultValue={timeOf(Number(minutes)) ?? minutes}
        inputRef={fieldRef}
        onInput={onTyped}
      />
    </div>
  )
}

/** "Quanto tempo vocês têm?" (#1166): chips for the maximum, and "outra",
 * which opens the minutes field in place (#1157) and comes open with a time
 * no chip says. The minimum is among the Limites. */
function Duration({
  maxDuration,
}: {
  maxDuration: Parameters<typeof inputValue>[0]
}) {
  const { field, minutes, typed } = useMinutes(maxDuration)
  const [other, setOther] = useState(
    () =>
      minutes !== '' && !TIME_CHIPS.some((chip) => chip.minutes === minutes),
  )
  return (
    <div
      id="duracao"
      role="group"
      aria-label={ASK_FILM.lines.tempo}
      className="flex scroll-mt-4 flex-col gap-2"
    >
      <TimeChips
        pressed={other ? null : minutes}
        other={timeOf(Number(minutes))}
        onChip={(chip) => {
          // A second tap on the chip pressed takes the time out (#1579).
          const again = !other && minutes === chip
          if (field.current)
            fill(field.current, again ? '' : (timeOf(Number(chip)) ?? ''))
          setOther(false)
        }}
        onOther={() => {
          if (other) {
            if (field.current) fill(field.current, '')
            setOther(false)
            return
          }
          // Shown before the tap ends: the field takes the typing.
          flushSync(() => setOther(true))
          field.current?.focus()
        }}
      />
      <OtherDuration
        shown={other}
        minutes={minutes}
        fieldRef={field}
        onTyped={typed}
      />
    </div>
  )
}

/** The Duração mínima (#540), a limit. */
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

const withAsked = (offered: readonly number[], asked: number | undefined) =>
  [...new Set([...offered, ...(asked === undefined ? [] : [asked])])].toSorted(
    (a, b) => a - b,
  )

/** The ratings offered; one asked that is not among them (by the chat) is
 * offered too, as with the votes. */
const minRatingOptions = (asked: number | undefined) => [
  { value: '', label: SESSIONS.form.minRatingNone },
  ...withAsked(MIN_RATINGS, asked).map((rating) => ({
    value: String(rating),
    label: SESSIONS.form.minRatingChoice(rating),
  })),
]

/** The vote counts offered; one asked that is not among them (by the
 * chat) is offered too, so editing keeps it. */
const minVotesOptions = (asked: number | undefined) => [
  { value: '', label: SESSIONS.form.minVotesNone },
  ...withAsked(MIN_VOTES, asked).map((votes) => ({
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
        options={minRatingOptions(asked.minRating)}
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

/** How many films, the Grupo's first (#1531), with the language an
 * old request rode along with. */
function ListCount({ asked }: { asked: Asked }) {
  const { form } = SESSIONS
  return (
    <div ref={controlValues({ idioma: asked.language })} className={grid}>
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
  )
}

/** "Só das nossas listas" (#504), among the Limites (#1531): the films
 * come from the Presentes' lists, wherever they stream. */
function ListsOnly({ asked }: { asked: Asked }) {
  return (
    <div className={requestFieldsPills}>
      <Option
        shape="seat"
        name="so-das-listas"
        defaultChecked={asked.watchlistOnly}
      >
        {SESSIONS.form.watchlistOnly}
      </Option>
    </div>
  )
}

/** The triggers (#1505), among the Limites. */
function Triggers({ asked }: { asked: Asked }) {
  const { form } = SESSIONS
  return (
    <ActionTextField
      name="gatilhos"
      label={form.triggers}
      hint={form.triggersHint}
      defaultValue={asked.triggers?.join(', ')}
    />
  )
}

/** The years of "Ano exato" (#1506): any range the chips do not say. */
function YearFields({
  asked,
  since,
  until,
  onInput,
}: {
  asked: Asked
  since?: RefObject<HTMLInputElement | null>
  until?: RefObject<HTMLInputElement | null>
  onInput?: () => void
}) {
  const year = { type: 'number', min: 1870, max: 2100 } as const
  return (
    <div className={grid}>
      <ActionTextField
        name="desde"
        {...year}
        label={SESSIONS.form.since}
        hint={SESSIONS.form.yearHint}
        defaultValue={inputValue(asked.since)}
        inputRef={since}
        onInput={onInput}
      />
      <ActionTextField
        name="ate"
        {...year}
        label={SESSIONS.form.until}
        hint={SESSIONS.form.yearHint}
        defaultValue={inputValue(asked.until)}
        inputRef={until}
        onInput={onInput}
      />
    </div>
  )
}

/** The list filters "Ano exato" works beside: their state, and the way
 * to take a group out (`useRequestFilters`). */
type DecadeFilters = {
  state: FilterState
  clear: (groups: readonly string[]) => void
}

/** "Ano exato" of Época, origem e prêmios (#1506, #1531, #3191): any range
 * the Década's chips do not say, under them. The Década itself is the list
 * filters' group, the Galeria's three-state chips (#1556): a decade in
 * or out. A year typed takes the decades out; a decade chosen clears the
 * years. */
function ExactYears({
  asked,
  filters,
}: {
  asked: Asked
  filters: DecadeFilters
}) {
  const since = useRef<HTMLInputElement>(null)
  const until = useRef<HTMLInputElement>(null)
  const decades = JSON.stringify(filters.state.decades ?? {})
  const before = useRef(decades)
  useEffect(() => {
    if (before.current === decades) return
    before.current = decades
    if (decades === '{}') return
    for (const field of [since.current, until.current])
      if (field && field.value !== '') fill(field, '')
  }, [decades])
  const read = () => {
    const typed = Boolean(since.current?.value || until.current?.value)
    if (typed) filters.clear(['decades'])
  }
  return (
    <AdjustSection title={SESSIONS.form.exactYear}>
      <YearFields asked={asked} since={since} until={until} onInput={read} />
    </AdjustSection>
  )
}

/** The Painel's réguas (#1531): every one but Novo ↔ Clássico, which the
 * Década of Época, origem e prêmios says now. A
 * request that has it off its default (Editar o pedido, a Casa's Padrões)
 * keeps it, as it came. */
const PANEL_LEFT_OUT = 'era'

function PanelSliders({
  sliders,
  steps,
  onStep,
}: {
  sliders: readonly PanelSlider[]
  steps: Readonly<Record<string, number>>
  onStep: (slider: string, step: number) => void
}) {
  const era = sliders.find((slider) => slider.name === PANEL_LEFT_OUT)
  const kept = era ? steps[era.name] : undefined
  return (
    <div
      className="contents"
      ref={
        era && kept !== undefined && kept !== era.defaultStep
          ? controlValues({
              [panelField(era.name)]: kept,
              [panelDefaultField(era.name)]: era.defaultStep,
            })
          : undefined
      }
    >
      {sliders
        .filter((slider) => slider.name !== PANEL_LEFT_OUT)
        .map((slider) => (
          <SliderRow
            key={slider.name}
            slider={slider}
            step={steps[slider.name] ?? slider.defaultStep}
            onStep={onStep}
          />
        ))}
    </div>
  )
}

/** "O que conta no serviço", the Galeria's offer types (#1177), in Onde
 * assistir under the services (#1531): assinatura and grátis count when
 * none is chosen. */
function OfferTypes({ asked }: { asked: Asked }) {
  const { gallery } = REQUEST_WORDS
  const chosen = new Set(
    (asked.filters?.offerTypes ?? []).map(
      (type) =>
        (Object.keys(SESSION_OFFERS) as SessionOffer[]).find(
          (offer) => SESSION_OFFERS[offer] === type,
        ) ?? '',
    ),
  )
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className={`mb-2 ${CHOICE_TITLE}`}>{gallery.offers}</legend>
      <p className="text-caption text-fg-2">{gallery.offersHint}</p>
      <div className={requestFieldsPills}>
        {(Object.keys(SESSION_OFFERS) as SessionOffer[]).map((offer) => (
          <Option
            shape="seat"
            key={offer}
            name="oferta"
            value={offer}
            defaultChecked={chosen.has(offer)}
          >
            {gallery.offerNames[offer]}
          </Option>
        ))}
      </div>
    </fieldset>
  )
}

/** "Os 250 de maior nota", the Galeria's filter (#658), in Origem e
 * prêmios (#1531): a chip of the house, a box under it. */
function TopRated({ on }: { on: boolean }) {
  return (
    <div className={requestFieldsPills}>
      <Option shape="seat" name="maior-nota" defaultChecked={on}>
        {REQUEST_WORDS.gallery.topRated}
      </Option>
    </div>
  )
}

const AGE_RATING_OPTIONS = [
  { value: '', label: REQUEST_WORDS.gallery.ageRatingAny },
  ...SESSION_AGE_RATINGS.map((badge) => ({
    value: badge,
    label: REQUEST_WORDS.gallery.ageRatingOf(badge),
  })),
]

/** The top 250 and the "Classificação indicativa", the Galeria's
 * "Classificação até" (#1102), in Origem e prêmios (#1531). */
function OriginExtras({ asked }: { asked: Asked }) {
  const { gallery } = REQUEST_WORDS
  return (
    <div className="flex flex-col gap-3">
      <TopRated on={asked.filters?.topRated === true} />
      <Select
        name="classificacao"
        label={gallery.ageRating}
        hint={gallery.ageRatingHint}
        options={AGE_RATING_OPTIONS}
        defaultValue={asked.filters?.maxAgeRating ?? ''}
      />
    </div>
  )
}

const FORM = 'form[action="/sessoes/nova/enviar"]'

const formInPage = () => document.querySelector<HTMLFormElement>(FORM)

/** What the page opened with, that decides what the saved draft does. */
type Opened = {
  owner: string | undefined
  /** Clear the saved draft (`?limpar=sim`). */
  clearDraft: boolean
  /** A Casa or Repetir shortcut replaces the saved draft. */
  replaceDraft: boolean
  /** The form the page came filled with (a note, a shortcut). */
  filled: boolean
  similar?: string
  withPeople?: string
}

/** The O que assistir? draft saved in this browser (#1690): the one the page
 * restores, with the films and people a shortcut added. A draft that does
 * not parse is no draft. */
function useSavedRequestDraft(opened: Opened) {
  const { owner, clearDraft, replaceDraft, filled, similar, withPeople } =
    opened
  const revision = useSyncExternalStore(
    subscribeRequestDraft,
    requestDraftRevision,
    () => -1,
  )
  const text = useMemo(() => requestDraftAt(owner, revision), [owner, revision])
  const saved = useMemo(
    () =>
      clearDraft || replaceDraft || filled ? null : parseRequestDraft(text),
    [clearDraft, filled, replaceDraft, text],
  )
  const merged = useMemo(
    () =>
      saved ? mergeRequestDraft(saved, { similar, people: withPeople }) : null,
    [saved, similar, withPeople],
  )
  const restored = useMemo(() => {
    if (!merged) return null
    const data = new FormData()
    for (const control of merged.controls)
      if (control.checked !== false) data.append(control.name, control.value)
    return { fields: draftOf(data), reading: null }
  }, [merged])
  return { saved, merged, restored }
}

/** Puts the saved draft into the form once it is in the page, or clears,
 * replaces or starts it as the page opened; `restoring` is up while the
 * fields are set back, and `initialized` once the form may save. */
function useRequestDraftRestore(
  opened: Opened & {
    ready: boolean
    saved: ReturnType<typeof useSavedRequestDraft>['saved']
    merged: ReturnType<typeof useSavedRequestDraft>['merged']
  },
) {
  const {
    owner,
    clearDraft,
    replaceDraft,
    filled,
    similar,
    withPeople,
    ready,
    saved,
    merged,
  } = opened
  const hydrated = useHydrated()
  const restoring = useRef(false)
  const initialized = useRef(false)
  const started = useRef(false)
  const applied = useRef(false)
  useEffect(() => {
    if (started.current || !hydrated || !owner || !ready) return
    started.current = true
    const form = formInPage()
    if (!form) return
    if (clearDraft) {
      clearRequestDraft(owner)
      window.history.replaceState(null, '', '/sessoes/nova')
    } else if (replaceDraft) {
      clearRequestDraft(owner)
      saveRequestDraft(owner, { controls: controlsOf(form) })
    } else if (filled) {
      // A note (`?nota=`) is the form she just posted, shown as it came
      // back; the saved draft changes only when she edits it (#1690), so
      // an old note in the history does not wipe a newer one.
    } else if (saved) {
      return
    } else if (similar || withPeople) {
      saveRequestDraft(owner, { controls: controlsOf(form) })
    }
    initialized.current = true
  }, [
    clearDraft,
    filled,
    hydrated,
    owner,
    ready,
    replaceDraft,
    saved,
    similar,
    withPeople,
  ])
  useEffect(() => {
    if (!merged || !owner || applied.current) return
    const form = formInPage()
    if (!form) return
    applied.current = true
    restoring.current = true
    restoreControls(form, merged.controls)
    restoring.current = false
    saveRequestDraft(owner, merged)
    initialized.current = true
  }, [merged, owner])
  return { restoring, initialized }
}

// "Por causa de" (#1116): the child Restrição a child among the Presentes turns on, which the Dono may turn off for
// the night.

const PRESENT_CHILD_COPY = {
  /** The box: "Criança de 9 anos", or with a baby, only free films. */
  label: (age: number) =>
    age === 0 ? 'Com criança: só títulos livres' : `Criança de ${age} anos`,
  because: (name: string) =>
    `por causa de ${name}. Desmarque para hoje não ter limite de idade.`,
  /** Why the age is one less than this year's birthday gives (#1212). */
  born: (year: number, age: number) =>
    `Nasceu em ${year}: conta ${age} anos até o fim do ano.`,
  /** The Restrições' select while the box shows (#1212). */
  select: {
    label: 'Criança',
    other: 'Outra idade',
    otherHint: (name: string) => `no lugar da de ${name}`,
    boxAge: 'a da caixa de cima',
  },
} as const

// "Por causa de" (#1116): when a Presente marked on the form is a child (her age is on her Pessoa), the child
// Restrição comes checked for the youngest one, with her name; unchecked, the night has no age limit (`child:
// false`). It follows the form's `presentes` boxes as the Dono marks them.

/** The Presentes the form around `anchor` has marked, as the Dono marks
 * them, from the ones `selected`. */
function useMarkedPresentes(
  anchor: RefObject<HTMLElement | null>,
  selected: readonly string[],
) {
  const [present, setPresent] = useState(selected)
  useEffect(() => {
    const form = anchor.current?.closest('form')
    if (!form) return
    const read = () => {
      const now = new FormData(form).getAll('presentes').map(String)
      setPresent((before) => (before.join() === now.join() ? before : now))
    }
    read()
    form.addEventListener('change', read)
    return () => form.removeEventListener('change', read)
  }, [anchor])
  return present
}

function PresentChild({
  people,
  selected,
  off = false,
}: {
  people: readonly ChildPerson[]
  /** The Presentes the form starts with. */
  selected: readonly string[]
  /** The night had it off (`child: false`): the box starts unchecked. */
  off?: boolean
}) {
  const anchor = useRef<HTMLDivElement>(null)
  const present = useMarkedPresentes(anchor, selected)
  const youngest = youngestPresent(people, present)
  return (
    <div ref={anchor} className="flex flex-col gap-1.5 empty:hidden">
      {youngest && (
        <>
          <div ref={controlValues({ [PRESENT_CHILD_SHOWN]: 'sim' })}>
            <Option
              shape="seat"
              key={youngest.age}
              name={PRESENT_CHILD}
              value={String(youngest.age)}
              defaultChecked={!off}
            >
              {PRESENT_CHILD_COPY.label(youngest.age)}
            </Option>
          </div>
          <p className="text-caption text-fg-2">
            {PRESENT_CHILD_COPY.because(youngest.name)}
          </p>
          {youngest.birthYear !== undefined && youngest.age !== 0 && (
            <p className="text-caption text-fg-2">
              {PRESENT_CHILD_COPY.born(youngest.birthYear, youngest.age)}
            </p>
          )}
        </>
      )}
    </div>
  )
}

/** The Restrições' "Criança" (#1212): with the "por causa de" box on the
 * form it is not a second child control but another age in place of the
 * box's, which still wins over it (#1116), and its empty choice is the
 * box's. */
function ChildSelect({
  people,
  selected,
  options,
  defaultValue,
}: {
  people: readonly ChildPerson[]
  selected: readonly string[]
  options: readonly { value: string; label: string }[]
  defaultValue: string
}) {
  const anchor = useRef<HTMLDivElement>(null)
  const youngest = youngestPresent(people, useMarkedPresentes(anchor, selected))
  const copy = PRESENT_CHILD_COPY.select
  return (
    <div ref={anchor} className="contents">
      <SelectField
        name="crianca"
        label={youngest === null ? copy.label : copy.other}
        {...(youngest !== null && { hint: copy.otherHint(youngest.name) })}
        options={
          youngest === null
            ? options
            : options.map((o) =>
                o.value === '' ? { value: '', label: copy.boxAge } : o,
              )
        }
        defaultValue={defaultValue}
      />
    </div>
  )
}

// --- "Em uma frase" ------------------------------------------------------------
//
// The Dono's sentence, kept with the Session, and "Ler" (#199), which posts the form with `ler=sim` to come back with
// it filled from the sentence on top of what she had set. Under it, once read, what the sentence filled, what it left
// out and what it could not decide: a title of several films lists them, each with "Usar", as the Catálogo search.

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
  onPick,
}: {
  ambiguity: Ambiguity
  onPick: (film: ChosenFilm & { label: string }) => void
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-caption">
        {SESSIONS.form.reading.similarAmbiguous(ambiguity.words)}
      </p>
      <ul className="flex flex-col">
        {ambiguity.candidates.map((film) => (
          <Item
            key={film.id}
            actions={
              <PickFilm label={film.label} onPick={() => onPick(film)} />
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
  onPick,
  owner,
}: {
  reading: PageReading
  onPick: (film: ChosenFilm & { label: string }) => void
  /** The logged-in Dono's name: she is "você" in the sentence. */
  owner?: string
}) {
  const said = SESSIONS.form.reading
  const { films, missing, others } = sortAmbiguities(reading.ambiguities)
  const lines = readingLines(reading, others, owner)
  return (
    <>
      {/* A plain line under the field, not a box like it (#1353). */}
      <p role="status" className="-mt-2 text-caption text-fg-2">
        {lines.map((line) => (
          <span key={line} className="block">
            {line}
          </span>
        ))}
      </p>
      {missing.map((a) => (
        <p key={a.words} className="text-caption">
          {said.missing(a.words)}{' '}
          <AppLink
            href={`/sessoes/nova?${new URLSearchParams({ buscar: a.words }).toString()}`}
            className="font-semibold text-fg"
          >
            {said.missingSearch}
          </AppLink>
        </p>
      ))}
      {films.map((a) => (
        <SimilarChoices key={a.words} ambiguity={a} onPick={onPick} />
      ))}
    </>
  )
}

function Sentence({
  text,
  reading,
  onPick,
  busy,
  owner,
}: {
  text?: string
  reading: PageReading | null
  onPick: (film: ChosenFilm & { label: string }) => void
  busy: string | null
  owner?: string
}) {
  const { form } = SESSIONS
  return (
    <div
      ref={controlValues({ [READ_SENTENCE]: reading ? text : undefined })}
      className="flex flex-col gap-3"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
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
      {reading && (
        <ReadingSaid reading={reading} onPick={onPick} owner={owner} />
      )}
    </div>
  )
}

// --- the Nova Sessão form ------------------------------------------------------

const pills = 'flex flex-wrap gap-2'

/** The form's fields as "Ler" left them; none before a reading. */
type NewSessionAsked = Partial<SessionRequestForm>

/** The form's value of the Regra asked for. */
const ruleChoice = (rule: NewSessionAsked['rule']) =>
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
  const who = forWhom(people.length, one?.owner || one?.name)
  // The filters named as the sheet names them (#1239), not "+ 2 filtros".
  const label = labelIn(options.lists, data)
  return {
    who,
    request: requestOf(data, label ? { ...extras, label } : extras),
  }
}

/** `/sessoes/nova`: the form that opens a Session (`recommendSession`),
 * posted to `/sessoes/nova/enviar`. `options` is null when the engine
 * cannot run on this server. The Catálogo search (`search`) fills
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
  /** The kind to start with (`?tipo=serie`, a show page's "Nova Sessão
   * parecida com esta", #930; `?tipo=anime`, an anime's, #3190). */
  kind?: NightKind
  draft?: NewSessionDraft | null
  note?: string
  /** The Presentes to start with: "O que assistir com essa turma?"
   * (#272). */
  attendees?: readonly string[]
  /** "Salvar como Programa" went through (#635): `?programa=salvo`. */
  programSaved?: boolean
  /** "Mais alguém?" came back (#971): `?pessoa=`, or `?pessoa-erro=`. */
  added?: PersonAdded
  /** Her open Sessões from before today: asked about first (#546). */
  stale?: { sessions: readonly StaleSession[]; today: string | null }
  /** Clear the saved O que assistir? draft (`?limpar=sim`). */
  clearDraft?: boolean
  /** Whether a Casa or Repetir shortcut replaces the saved draft. */
  replaceDraft?: boolean
}

/** The page it opens on: the search's, or the one that filled the form,
 * with what it understood. A refusal opens its own (`RefusedPlace`). */
const startPageOf = ({
  search,
  draft,
  programSaved,
}: Pick<
  NewSessionFormProps,
  'search' | 'draft' | 'programSaved'
>): AskPageKey | null => {
  if (search) return 'parecido'
  const filled = draft?.reading || draft?.filled?.by === 'preset'
  return filled || programSaved ? 'frase' : null
}

/** The page's draft: the Casa tapped, the one saved in this browser
 * (#1690) or the one the page came with. */
function useNewSessionPage(props: NewSessionProps) {
  const { options, similar, withPeople, note } = props
  const draft = props.draft ?? null
  const casa = useHouseholdTap(options, draft, `${note ?? ''} ${similar ?? ''}`)
  const owner = options?.people.find((person) => person.owner)?.person
  const opened = {
    owner,
    clearDraft: props.clearDraft === true,
    replaceDraft: props.replaceDraft === true,
    filled: draft !== null,
    similar,
    withPeople,
  }
  const { saved, merged, restored } = useSavedRequestDraft(opened)
  const shown = restored ?? casa.draft
  // The films of the draft, then the ones "Usar" took since.
  const films = similarParam(
    [...(shown?.fields.similar ?? []), similar ?? ''].join(','),
  )
  const { restoring, initialized } = useRequestDraftRestore({
    ...opened,
    ready: options !== null,
    saved,
    merged,
  })
  return {
    casa,
    owner,
    shown,
    films,
    restoring,
    initialized,
    formKey: `${note ?? ''} ${films ?? ''} ${casa.taps} ${saved ? 'restored' : 'fresh'}`,
  }
}

export function NewSession(props: NewSessionProps) {
  const {
    options,
    refusal,
    search = null,
    withPeople,
    kind,
    note,
    attendees,
    programSaved,
    added,
    stale = NO_STALE,
  } = props
  const { casa, owner, shown, films, restoring, initialized, formKey } =
    useNewSessionPage(props)
  return (
    <SessionFrame wide back={SESSIONS.today} backTo="/">
      <div className="flex flex-col gap-group">
        <div className="flex items-center justify-between gap-2.5">
          <h1 className={PAGE_TITLE}>{SESSIONS.form.title}</h1>
          {options !== null && (
            <AppLink
              href="/sessoes/nova?limpar=sim"
              className={buttonClass({ variant: 'quiet', className: '-mr-2' })}
            >
              {REQUEST_WORDS.clear}
            </AppLink>
          )}
        </div>
        <StaleLine sessions={stale.sessions} today={stale.today} />
      </div>
      {options === null ? (
        <Alert>{SESSIONS.unavailable}</Alert>
      ) : (
        <NewSessionForm
          key={formKey}
          options={options}
          similar={films}
          withPeople={withPeople}
          kind={kind}
          draft={shown}
          onHousehold={casa.tap}
          search={search}
          note={note}
          refusal={refusal}
          attendees={attendees}
          programSaved={programSaved}
          added={added}
          owner={owner}
          restoring={restoring}
          initialized={initialized}
        />
      )}
    </SessionFrame>
  )
}

/** What the night is of, as the form holds it. */
type NightKind = Pick<NewSessionAsked, 'kind' | 'anime'>

/** The form's fields to start with: the draft's, or the Presentes asked
 * for. */
const startingFields = (
  draft: NewSessionDraft | null,
  attendees: readonly string[] | undefined,
  kind: NightKind | undefined,
): NewSessionAsked =>
  draft?.fields ?? {
    ...(attendees && { attendees: [...attendees] }),
    ...kind,
  }

/** The night the form asks for so far, kept as the Dono changes it: on
 * the bar by Recomendar (#272). */
function useNight(asked: NewSessionAsked, people: RequestOptions['people']) {
  const [data, setData] = useState<FormData | null>(null)
  const [attendees, setAttendees] = useState<readonly string[]>(
    // Nobody asked for: the Dono, as her chip starts.
    () => asked.attendees ?? people.filter((p) => p.owner).map((p) => p.person),
  )
  const [kind, setKind] = useState<NightKind>(asked)
  // The fields as the form holds them, for the Programa that still holds
  // (#1103); a field refused mid-typing keeps the last ones.
  const [fields, setFields] = useState<NewSessionAsked>(asked)
  const read = useCallback((data: FormData) => {
    setData(data)
    const now = readSessionContext(data)
    if (now !== null) setFields(now)
    setKind(kindIn(data))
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
  kind?: NightKind
  draft: NewSessionDraft | null
  search: SearchAnswer | null
  note?: string
  refusal?: SessionRequestRefusal
  attendees?: readonly string[]
  /** "Salvar como Programa" went through (#635). */
  programSaved?: boolean
  added?: PersonAdded
  /** A Casa's chip tapped (#1578): the form filled in the browser. */
  onHousehold?: (form: HTMLFormElement, slug: string) => void
  owner?: string
  restoring: { current: boolean }
  initialized: { current: boolean }
}

/** A Casa's chip, tapped (#1578): the form is filled at
 * once from the Casa the page already has (its members and Padrões, by
 * the server's rule), with no post, no redirect and no page read again;
 * the form remounts on the new draft, and what follows the Presentes (the
 * Grade de sementes) loads behind it. The draft filled holds until the page comes with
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
  const { refused, refusals, alert, onAnswer } = useRefusalInPlace(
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
  return {
    refused,
    refusals,
    alert,
    said: refused ? { code: refused, text: SESSIONS.refusals[refused] } : null,
    ...useMutationSubmit(onOpened),
  }
}

/** Who watches: the Casas, the people and "+ Alguém", on one line. The
 * child's age is among the Limites (#1480). */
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
  /** What filled the request: a Casa's says so under the Casas (#1556). */
  filled?: FormFilled
}) {
  const households = options.households ?? []
  return (
    <AttendeeLine
      people={options.people}
      selected={asked.attendees}
      chips={households.find((h) => h.household === asked.household)?.members}
      household={
        <HouseholdChips
          households={households}
          chosen={asked.household}
          busy={busy !== null}
        />
      }
      note={
        <>
          <HouseholdLine
            households={households}
            chosen={asked.household}
            sliders={options.sliders}
          />
          {filled?.by === 'household' && <FilledBy filled={filled} />}
        </>
      }
      add={added}
      busy={busy === 'acrescentar-pessoa'}
    />
  )
}

/** The Grade de sementes opens on Já vi: what anyone in Quem has seen
 * (#1582), their highest Notas first. */
const SEED_START = { seen: 'seen' } as const

/** The form's state: the fields it starts with, the post in place, the
 * films of the Parecido, the night as the Dono changes it, the Sessão de
 * hoje it may continue, the Grade de sementes and the Painel. */
function useRequestForm(props: NewSessionFormProps) {
  const { options, similar, kind: startKind, draft, refusal, attendees } = props
  const asked = startingFields(draft, attendees, startKind)
  const { alert, ...post } = useRequestPost(refusal, () => {
    if (props.owner) clearRequestDraft(props.owner)
  })
  const films = useChosenFilms(similar)
  const { start, ...heard } = useNight(asked, options.people)
  const today = overlapping(options.today, heard.attendees)
  const choice = useTodayChoice(today, post.send)
  const grid = useSeedGrid({
    attendees: heard.attendees,
    chosen: films.chosen,
    take: films.take,
    drop: films.drop,
    loaders: seedLoaders,
    kind: { kind: heard.kind.kind ?? 'film', anime: heard.kind.anime },
    startFilters: SEED_START,
  })
  const pages = useAskPages<AskPageKey>(startPageOf(props))
  const panel = usePanel(options.sliders, asked.panel, asked.moods, () =>
    startingTags(asked, options.popularTags),
  )
  const childUp = childAsked(options.presets, asked)
  // The one child control (#1276): the chips while a child Programa
  // holds or the request already says an age (Ler, a Casa); else the
  // "por causa de" box.
  const childChips = childUp !== null || typeof asked.child === 'number'
  const similarLabels = pickNames(films.chosen)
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
    post,
    films,
    heard,
    choice,
    grid,
    panel,
    filters,
    pages,
  }
  // The refs apart: the alert's and the form's.
  return {
    state: { ...state, childUp, childChips, similarLabels },
    alert,
    start,
  }
}

type RequestForm = ReturnType<typeof useRequestForm>['state']

/** The pages of the screen: the lines with more to choose, and the rows. */
type AskPageKey = 'clima' | 'parecido' | 'genero' | 'onde' | AskRow

/** What the screen needs of O que assistir?'s form and of Editar o
 * pedido's: the fields each starts with, its state, and what each asks its
 * own way. */
type AskForm = {
  options: Pick<RequestOptions, 'sliders' | 'popularTags' | 'lists'> & {
    readonly moods: readonly string[]
  }
  asked: NewSessionAsked
  data: FormData | null
  filters: RequestFilters
  panel: ReturnType<typeof usePanel>
  /** The films of Parecido com, the tiles that suggest them and the search
   * the page came with. */
  films: ReturnType<typeof useChosenFilms>
  grid: ReturnType<typeof useSeedGrid>
  search: SearchAnswer | null
  ours: OnlyOursChoice
  /** Só o que temos posts the Casa's services. */
  sendHousehold?: boolean
  pages: AskPages<AskPageKey>
  refused: Refused
  /** Who, and Filme, Série or Anime. */
  who: ReactNode
  kind: ReactNode
  /** The child's age, among the Limites. */
  child: ReactNode
  /** The Regra; Editar o pedido keeps the Session's. */
  rule?: ReactNode
  /** Her words, and the Programas. */
  phrase: ReactNode
  /** The Programa that filled the request, while it still holds. */
  preset?: string
  /** What sends the form, at the foot of a page. */
  foot: ReactNode
  /** How many titles pass. */
  count: ReactNode
}

/** The names of the list filters `data` holds, as the sheet has them. */
const labelIn = (
  lists: RequestOptions['lists'],
  data: FormData,
  learned?: Learned,
) =>
  lists
    ? knownLabelIn(
        listGroups(lists, listStateOf(fieldsOf(data), SESSION_PARAMS), learned),
      )
    : undefined

/** What each row holds, as the form has it now. */
function rowLinesOf(form: AskForm, learned: Learned) {
  const { data, options, panel, preset } = form
  if (data === null) return null
  return askRowLines(data, {
    panel: movedSteps(
      withListSize(options.sliders, listSizeOf(data)),
      panel.steps,
    ),
    tags: tagsSummary(panel.chips.chips),
    label: labelIn(options.lists, data, learned),
    preset,
  })
}

/** Runs `leave` as the page is hidden or left, and as the component goes. */
function useOnLeave(leave: () => void) {
  const run = useEffectEvent(leave)
  // A layout effect: as the form goes away, its cleanup runs while the
  // controls still give their values to the form's data.
  useLayoutEffect(() => {
    const onLeave = () => run()
    const onHidden = () => {
      if (document.visibilityState === 'hidden') run()
    }
    window.addEventListener('pagehide', onLeave)
    document.addEventListener('visibilitychange', onHidden)
    return () => {
      window.removeEventListener('pagehide', onLeave)
      document.removeEventListener('visibilitychange', onHidden)
      run()
    }
  }, [])
}

const formText = (form: HTMLFormElement) => JSON.stringify(controlsOf(form))

/** Keeps the O que assistir? draft (#1690). Reading the whole form is the slow
 * part, so it is not read on every keystroke: an edit marks the draft, read
 * when the form goes away (the page left in the app) or the page is hidden
 * or left in the browser. A tap may be an edit too (a
 * list filter, a film, a tag are buttons, with no `input` to hear): the form
 * as it was before the first one says whether it changed (#2870). */
function useDraftSaver(props: NewSessionFormProps) {
  const { owner, initialized, restoring } = props
  const form = useRef<HTMLFormElement | null>(null)
  // The clears count when she last edited, or null with no edit to save.
  const pending = useRef<number | null>(null)
  const tap = useRef<{ clears: number; before: string } | null>(null)
  const takeEdit = () => {
    const { current } = tap
    const edited =
      pending.current ??
      (current && form.current && formText(form.current) !== current.before
        ? current.clears
        : null)
    pending.current = null
    tap.current = null
    return edited
  }
  useOnLeave(() => {
    const edited = takeEdit()
    if (!owner || !form.current || edited !== requestDraftClears()) return
    saveRequestDraft(owner, { controls: controlsOf(form.current) })
  })
  return {
    edited: (event: FormEvent<HTMLFormElement>) => {
      if (!owner || !initialized.current || restoring.current) return
      form.current = event.currentTarget
      pending.current = requestDraftClears()
    },
    tapped: (event: MouseEvent<HTMLFormElement>) => {
      if (!owner || !initialized.current || restoring.current) return
      if (pending.current !== null || tap.current !== null) return
      form.current = event.currentTarget
      tap.current = {
        clears: requestDraftClears(),
        before: formText(event.currentTarget),
      }
    },
  }
}

/** Why the form did not go, as it says it. */
type Refused = { code: string; text: string } | null

/** The places of the screen with no page of their own. */
const ON_SCREEN: ReadonlySet<AskPlace> = new Set<AskPlace>([
  'quem',
  'tipo',
  'tempo',
])

const hasPage = (place: AskPlace): place is AskPageKey => !ON_SCREEN.has(place)

/** A refusal takes her to its field (#2956, #3191): its page opens on it,
 * or its line comes into view, the alert beside it. */
function RefusedPlace({
  refused,
  show,
}: {
  refused: string | undefined
  show: AskPages<AskPageKey>['show']
}) {
  const open = useEffectEvent(show)
  useEffect(() => {
    const at = refused && askRefusal(refused)
    if (!at) return
    if (hasPage(at.place)) return open(at.place, at.field)
    const place = document.getElementById(placeId(at.place))
    const field =
      place?.querySelector<HTMLElement>(`[name="${at.field}"]`) ??
      place?.querySelector<HTMLElement>('input:not([type=hidden])')
    place?.scrollIntoView({ block: 'center' })
    field?.focus({ preventScroll: true })
  }, [refused])
  return null
}

/** Who and what the form asks as it stands, once it was read. */
const nightAsked = (
  { options }: NewSessionFormProps,
  { heard, panel, similarLabels }: RequestForm,
) =>
  heard.data &&
  nightOf(heard.data, options, {
    steps: movedSteps(
      withListSize(options.sliders, listSizeOf(heard.data)),
      panel.steps,
    ),
    tags: tagsSummary(panel.chips.chips),
    similar: similarLabels,
  })

function NewSessionForm(props: NewSessionFormProps) {
  const { note } = props
  const { state, alert, start } = useRequestForm(props)
  const { post, heard, choice, pages } = state
  const saver = useDraftSaver(props)
  usePrepare(heard.data)
  const bar = {
    night: nightAsked(props, state),
    busy: post.busy,
    choice,
  }
  return (
    <MutationForm
      submit={sessionRequestSubmit}
      values={{ nota: note }}
      ref={start}
      action="/sessoes/nova/enviar"
      aria-label={SESSIONS.form.label}
      onSubmit={(event) => {
        event.preventDefault()
        const form = event.currentTarget
        const { submitter } = event.nativeEvent as SubmitEvent
        if (
          props.onHousehold &&
          submitter instanceof HTMLButtonElement &&
          submitter.name === 'usar-casa'
        )
          return props.onHousehold(form, submitter.value)
        pages.leave(() => {
          // What opens a Session is said on the screen; the rest comes back
          // to the page it was sent from.
          if (opens(form, submitter)) pages.close()
          choice.submit(form, submitter)
        })
      }}
      onChange={heard.listen}
      onInput={saver.edited}
      onClickCapture={saver.tapped}
      onKeyDown={askEnter}
      className={ASK_FORM}
    >
      <EnterSends />
      <RefusedForm alert={alert} refused={post.said} />
      <PostFailed failed={post.failed} />
      {state.filters.fields}
      <AskScreen
        form={askFormOf(props, state, <RecommendFoot {...bar} today={null} />)}
      />
      <RecommendBar {...bar} />
      {/* A new one for each refusal: the same one twice moves her twice. */}
      <RefusedPlace
        key={post.refusals}
        refused={post.refused}
        show={pages.show}
      />
    </MutationForm>
  )
}

type AskProps = { form: NewSessionFormProps; state: RequestForm }

const placeId = (place: AskPlace) => `pedir-${place}`

/** The refusal about `place`, over its fields. */
function RefusedHere({
  place,
  refused,
}: {
  place: AskPlace
  refused: Refused
}) {
  if (!refused || askRefusal(refused.code)?.place !== place) return null
  return <Alert>{refused.text}</Alert>
}

/** A refusal about no field of the form, over it. */
function RefusedForm({
  alert,
  refused,
}: {
  alert: RefObject<HTMLDivElement | null>
  refused: Refused
}) {
  if (!refused || askRefusal(refused.code)) return null
  return (
    <div ref={alert}>
      <Alert>{refused.text}</Alert>
    </div>
  )
}

/** One line of the screen: its title, then its answers. */
function AskLine({
  place,
  refused,
  children,
}: {
  place: AskPlace
  refused?: Refused
  children: ReactNode
}) {
  return (
    <section
      id={placeId(place)}
      aria-label={askTitle(place)}
      className="flex min-w-0 scroll-mt-4 flex-col gap-2"
    >
      {refused && <RefusedHere place={place} refused={refused} />}
      {children}
    </section>
  )
}

const askTitle = (place: AskPlace) =>
  ({ ...ASK_FILM.lines, ...ASK_FILM.rows })[place]

/** The title of a line that has it all, or that `page` says more of. */
function AskHead({
  place,
  ...head
}: { place: AskPlace } & Omit<ComponentProps<typeof LineHead>, 'title'>) {
  return <LineHead level={2} title={askTitle(place)} {...head} />
}

/** What is on in `values` and out of the line's sight. */
const outOfSight =
  (values: readonly FacetValue[]) => (inView: (value: string) => boolean) =>
    values
      .filter(({ value, state }) => state !== 'none' && !inView(value))
      .map(({ label, state }) =>
        state === 'exclude' ? ADJUST.excluded(label) : label,
      )
      .join(', ') || undefined

/** A line of chips over a filter, whose page has them all. */
function AskChips({
  place,
  values,
  pages,
  more = false,
  onTap,
}: {
  place: AskPageKey
  values: readonly FacetValue[]
  pages: AskForm['pages']
  /** The page has more than the values. */
  more?: boolean
  onTap: (value: string) => void
}) {
  // What the screen opened with: a tap moves no chip.
  const [opened] = useState(
    () => new Set(values.flatMap((v) => (v.state === 'none' ? [] : [v.value]))),
  )
  return (
    <FilterLine
      level={2}
      title={askTitle(place)}
      values={values}
      opened={opened}
      note={outOfSight(values)}
      onTap={onTap}
      onAll={{ open: () => pages.show(place), always: more }}
    />
  )
}

/** The values of a list filter, as chips take them. */
const valuesOf = (filters: RequestFilters, id: string): readonly FacetValue[] =>
  filters.all
    .find((group) => group.id === id)
    ?.options.map(({ value, label }) => ({
      value,
      label,
      state: stateOf(filters.state, id, value),
    })) ?? []

/** Só o que temos, then the services of the list filters. With no Casa's
 * services to go by, it opens the page to mark them. */
function WhereLine({ form, ours }: Omit<AskView, 'moods'>) {
  const { filters, pages } = form
  const values: readonly FacetValue[] = [
    {
      value: ONLY_OURS_FIELD,
      label: ONLY_OURS.chip,
      state: ours.on ? 'include' : 'none',
    },
    ...valuesOf(filters, 'services'),
  ]
  return (
    <AskChips
      place="onde"
      values={values}
      pages={pages}
      more
      onTap={(value) => {
        if (value !== ONLY_OURS_FIELD)
          return filters.apply(
            tapValue(
              { id: 'services', includeOnly: true },
              filters.state,
              value,
            ),
          )
        ours.toggle()
        if (!ours.on && !form.ours.household) pages.show('onde')
      }}
    />
  )
}

/** The form, with the state its lines and their pages share. */
type AskView = {
  form: AskForm
  moods: ReturnType<typeof useMoods>
  ours: ReturnType<typeof useOnlyOurs>
}

/** O que assistir? and Editar o pedido (#2956, #3191, D28 of spec #3166):
 * seven lines, a question each, then the rows that say what they hold and
 * open their own page. The order and the names are `ASK_LINES` and
 * `ASK_ROWS`, the app's too. */
function AskScreen({ form }: { form: AskForm }) {
  const { options, asked, filters } = form
  const moods = useMoods({
    moods: chipMoods(options.sliders, options.moods),
    chosen: asked.moods,
    filters,
  })
  const ours = useOnlyOurs(asked.onlyOurs)
  const view = { form, moods, ours }
  return (
    <>
      <div className={COLUMNS}>
        <div className={ASK_COLUMN}>
          <TonightLines {...view} />
        </div>
        <div className={ASK_COLUMN}>
          <TasteLines {...view} />
          <AskRows form={form} />
          {form.count}
        </div>
      </div>
      <AskPagesOf {...view} />
    </>
  )
}

const ASK_COLUMN = 'flex min-w-0 flex-col gap-5'

/** Who, the kind, the Clima and the time. */
function TonightLines({ form, moods }: AskView) {
  const { asked, refused, pages } = form
  const learned = useTapsLearned(
    Object.values(form.filters.state)
      .flatMap((sides) => Object.values(sides))
      .includes('exclude'),
  )
  return (
    <>
      <AskLine place="quem" refused={refused}>
        <AskHead place="quem" />
        {form.who}
      </AskLine>
      <AskLine place="tipo">
        <AskHead place="tipo" />
        {form.kind}
      </AskLine>
      <AskLine place="clima">
        <AskChips
          place="clima"
          values={moods.values}
          pages={pages}
          more={moods.values.some(({ state }) => state === 'include')}
          onTap={moods.cycle}
        />
        {moods.boxes}
        {!learned && (
          <p className="text-caption text-fg-2">{REQUEST_WORDS.clima.hint}</p>
        )}
      </AskLine>
      <AskLine place="tempo" refused={refused}>
        <AskHead place="tempo" />
        <Duration maxDuration={asked.maxDuration} />
      </AskLine>
    </>
  )
}

/** Parecido com, Gênero and Onde assistir. */
function TasteLines({ form, ours }: AskView) {
  const { filters, films, grid, pages } = form
  const genres = valuesOf(filters, 'genres')
  return (
    <>
      <AskLine place="parecido">
        <AskHead
          place="parecido"
          all={ASK_FILM.search}
          onAll={() => pages.show('parecido')}
          note={peopleNote(filters)}
        />
        <SeedLine grid={grid} chosen={films.chosen} />
      </AskLine>
      {genres.length > 0 && (
        <AskLine place="genero">
          <AskChips
            place="genero"
            values={genres}
            pages={pages}
            onTap={(value) =>
              filters.apply(cycle(filters.state, 'genres', value))
            }
          />
        </AskLine>
      )}
      <AskLine place="onde">
        <WhereLine form={form} ours={ours} />
      </AskLine>
    </>
  )
}

/** The people of "Com um diretor ou ator?", which only the page shows. */
const peopleNote = (filters: RequestFilters) => {
  const on = outOfSight(valuesOf(filters, 'people'))(() => false)
  return on && `com ${on}`
}

/** The rows: what each holds, and the way to its page. */
function AskRows({ form }: { form: AskForm }) {
  // A person the link brought (`?com=`) is named as the filter names her,
  // once her name comes back from the search.
  const { learned } = useLearned(
    form.data ? listStateOf(fieldsOf(form.data), SESSION_PARAMS) : {},
  )
  const lines = rowLinesOf(form, learned)
  return (
    <section aria-labelledby="mais-ajustes" className="pt-3">
      <h2 id="mais-ajustes" className="text-control-s text-fg-2">
        {ASK_FILM.more}
      </h2>
      <ul className="flex flex-col divide-y divide-line">
        {ASK_ROWS.map((row) => (
          <li key={row}>
            <PageRow
              title={ASK_FILM.rows[row]}
              onOpen={() => form.pages.show(row)}
            >
              {lines?.[row] && (
                <span className="min-w-0 truncate text-body-m text-brand-ink">
                  {lines[row]}
                </span>
              )}
            </PageRow>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The pages, each in the form also while it is closed: its fields post
 * from there. What posts nothing is drawn only on the page open. */
function AskPagesOf(view: AskView) {
  const { pages, refused, foot, filters } = view.form
  return [...LINE_PAGES, ...ASK_ROWS].map((page) => {
    const open = pages.at?.page === page
    return (
      <AskPage
        key={page}
        id={`pagina-${page}`}
        page={page}
        title={askTitle(page)}
        pages={pages}
        foot={open && foot}
      >
        <RefusedHere place={page} refused={refused} />
        {PAGE_FIELDS[page]({
          ...view,
          open,
          groups: (ids, as) =>
            open && <FilterGroups filters={filters} ids={ids} as={as} />,
        })}
      </AskPage>
    )
  })
}

const LINE_PAGES = ['clima', 'parecido', 'genero', 'onde'] as const

/** The groups of a page's list, which post from the screen: drawn only on
 * the page open. */
type PageGroups = (
  ids: readonly string[],
  as?: ComponentProps<typeof FilterGroups>['as'],
) => ReactNode

type PageProps = AskView & { open: boolean; groups: PageGroups }

/** The fields of each page. */
const PAGE_FIELDS: Record<AskPageKey, (props: PageProps) => ReactNode> = {
  clima: ({ open, moods }) => open && <MoodPage moods={moods} />,
  parecido: ({ form, open, groups }) => (
    <>
      <Similar form={form} open={open} />
      {groups(['people'])}
    </>
  ),
  genero: ({ groups }) => groups(['genres'], 'bare'),
  onde: ({ form, ours, groups }) => (
    <>
      <OnlyOurs
        ours={ours}
        chip={
          <TriChip
            label={ONLY_OURS.chip}
            state={ours.on ? 'include' : 'none'}
            onCycle={ours.toggle}
          />
        }
        choice={form.ours}
        sendHousehold={form.sendHousehold}
        asked={form.asked.onlyOurs}
        listed={valuesOf(form.filters, 'services').length > 0}
      />
      {groups(['services'])}
      <OfferTypes asked={form.asked} />
    </>
  ),
  limites: ({ form }) => <Limits asked={form.asked}>{form.child}</Limits>,
  origem: ({ form, groups }) => (
    <>
      {groups(['decades'])}
      <ExactYears asked={form.asked} filters={form.filters} />
      {groups(ORIGIN_GROUPS, 'more')}
      <OriginExtras asked={form.asked} />
    </>
  ),
  tags: ({ form, groups }) => (
    <>
      <TagPicker
        popular={form.options.popularTags}
        chips={form.panel.chips}
        search={searchTagsFor}
        hint={TAG_PICKER.stepHint}
      />
      {form.asked.filters?.allTags && (
        <Option shape="seat" name="todas-tags" defaultChecked>
          {EXPLORE_WORDS.allTagsChip}
        </Option>
      )}
      {groups(['tags'])}
    </>
  ),
  ajuste: ({ form }) => <Tuning form={form} />,
  frase: ({ form }) => form.phrase,
}

/** Ajuste fino da lista: the Painel, and how the group chooses. */
function Tuning({ form }: { form: AskForm }) {
  const { options, asked, panel } = form
  return (
    <>
      <AdjustSection title={ASK_FILM.tuning.panel}>
        <PanelSliders
          sliders={withListSize(options.sliders, listSizeOf(form.data))}
          steps={panel.steps}
          onStep={panel.setStep}
        />
      </AdjustSection>
      <AdjustSection title={ASK_FILM.tuning.group}>
        <ListCount asked={asked} />
        {form.rule}
        <SeriesOrder asked={asked} />
      </AdjustSection>
    </>
  )
}

/** The Programa that filled the form, while the form still asks it. */
const heldPreset = (
  { options, draft }: NewSessionFormProps,
  now: NewSessionAsked,
) => {
  const name = draft?.filled?.by === 'preset' ? draft.filled.name : null
  const preset = options.presets.find((p) => p.name === name)
  return preset && presetHolds(preset.fields, now) ? preset.name : undefined
}

/** Her words and the Programas, which fill the rest, and the way to keep
 * this request as a Programa. */
function RequestShortcuts({ form, state }: AskProps) {
  const { options, draft } = form
  const { asked, post, films } = state
  const owner = options.people.find((p) => p.owner)
  const preset = draft?.filled?.by === 'preset' ? draft.filled : null
  return (
    <>
      <Sentence
        text={asked.request}
        reading={draft?.reading ?? null}
        onPick={films.take}
        busy={post.busy}
        owner={owner?.name}
      />
      {options.presets.length > 0 && (
        <div className="flex flex-wrap gap-x-2 gap-y-2.5">
          <PresetChips
            presets={options.presets}
            fields={state.heard.fields}
            busy={post.busy}
          />
        </div>
      )}
      {preset && <FilledBy filled={preset} />}
      <SaveProgram
        refusal={post.refused}
        saved={form.programSaved}
        busy={post.busy !== null}
      />
    </>
  )
}

/** O que assistir?'s part of the screen. */
const askFormOf = (
  form: NewSessionFormProps,
  state: RequestForm,
  foot: ReactNode,
): AskForm => ({
  options: form.options,
  asked: state.asked,
  data: state.heard.data,
  filters: state.filters,
  panel: state.panel,
  films: state.films,
  grid: state.grid,
  search: form.search,
  ours: oursOf(form.options, state.asked),
  pages: state.pages,
  refused: state.post.said,
  who: (
    <Who
      options={form.options}
      asked={state.asked}
      added={form.added ?? {}}
      busy={state.post.busy}
      filled={form.draft?.filled}
    />
  ),
  kind: <Kind asked={state.asked} />,
  child: <AskChild options={form.options} state={state} />,
  rule: <Rule options={form.options} asked={state.asked} />,
  phrase: <RequestShortcuts form={form} state={state} />,
  preset: heldPreset(form, state.heard.fields),
  foot,
  count: <PassingCount data={state.heard.data} />,
})

/** What filled the request (#1504): a Casa's chip or a Programa's, under
 * the chip she tapped (#1556). */
function FilledBy({ filled }: { filled: FormFilled }) {
  return (
    <p role="status" className="text-body-m text-pretty text-fg-2">
      {REQUEST_WORDS.filled[filled.by](filled.name)}
    </p>
  )
}

/** The Limites' first row: "Só o que ninguém viu" (on by
 * default; unchecked, the request carries `unseen: false`, #996, #1505), then nada triste, lento
 * or violento. */
function NightNo({ asked }: { asked: NewSessionAsked }) {
  return (
    <div className={pills} ref={controlValues({ [UNSEEN_SHOWN]: 'sim' })}>
      <Option
        shape="seat"
        name="sem-ja-visto"
        defaultChecked={asked.unseen !== false}
      >
        {SESSIONS.form.unseen}
      </Option>
      <Option shape="seat" name="sem-tristeza" defaultChecked={asked.noSad}>
        {SESSIONS.form.noSad}
      </Option>
      <Option shape="seat" name="sem-lento" defaultChecked={asked.noSlow}>
        {SESSIONS.form.noSlow}
      </Option>
      <Option
        shape="seat"
        name="sem-violencia"
        defaultChecked={asked.noViolence}
      >
        {SESSIONS.form.noViolence}
      </Option>
    </div>
  )
}

/** The Limites: what takes films out for the night's reasons (#1531):
 * só não vistos, nada triste, lento or violento, the child's age, the Nota
 * mínima and the votes, the shortest time, the triggers and Só das nossas
 * listas. */
function Limits({
  asked,
  children,
}: {
  asked: NewSessionAsked
  /** The child's age. */
  children: ReactNode
}) {
  return (
    <>
      <NightNo asked={asked} />
      {children}
      <Popularity asked={asked} />
      <MinDuration minDuration={asked.minDuration} />
      <Triggers asked={asked} />
      <ListsOnly asked={asked} />
    </>
  )
}

/** O que assistir?'s child control (#1276): the chips while a child Programa
 * holds or the request says an age, else the "por causa de" box. */
function AskChild({
  options,
  state,
}: {
  options: RequestOptions
  state: RequestForm
}) {
  const { asked, childUp, childChips } = state
  const { fields } = state.heard
  return childChips ? (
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
  )
}

/** The first submit button is the one Enter presses where a field keeps
 * its own Enter (`askEnter`): the server reads what it was in. */
function EnterSends() {
  return (
    <button type="submit" name="tecla" value="enter" hidden>
      {SESSIONS.form.submit}
    </button>
  )
}

/** What Só o que temos offers (#500): the services of the Casa the form
 * was filled from, when it has some, or the picker. */
const oursOf = (
  options: RequestOptions,
  asked: NewSessionAsked,
): OnlyOursChoice => {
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
 * and "Abrir outra" sends this form as it is. The question keeps the
 * Session it asked about: the page may read `today` again under it, and
 * another opened meanwhile would take the buttons away (#3381). */
function useTodayChoice(
  today: TodaySession | null,
  send: (form: HTMLFormElement, submitter: HTMLElement | null) => void,
) {
  const [asking, setAsking] = useState<{
    form: HTMLFormElement
    today: TodaySession
  } | null>(null)
  return {
    asking: asking?.today ?? null,
    submit: (form: HTMLFormElement, submitter: HTMLElement | null) => {
      if (today !== null && opens(form, submitter)) setAsking({ form, today })
      else send(form, submitter)
    },
    another: () => {
      if (asking === null) return
      setAsking(null)
      send(asking.form, null)
    },
    /** Back to the form, asking nothing: a tap on the dimmed room. */
    dismiss: () => setAsking(null),
  }
}

/** The form of O que assistir? and Editar o pedido, on the page's one gap: it
 * fills `SessionFrame`'s column, so its bar's `mt-auto` reaches the
 * window's foot (#1532). */
const ASK_FORM = 'flex flex-1 flex-col gap-section'

/** A form's bar at the window's foot (`data-action-bar`): Nova Sessão's
 * Recomendar and Editar o pedido's Salvar (#1166). `sticky` pins it on a
 * long form; `mt-auto`, in an `ASK_FORM`, on a short one (#1532). Its
 * ground (`before:`) runs across the window, cut by `SessionFrame`, and
 * its content stays in the column (#2832). */
const ACTION_BAR =
  "sticky bottom-0 z-10 mt-auto flex flex-col gap-2 pt-3 pb-sheet-foot before:absolute before:inset-y-0 before:-inset-x-[100vw] before:-z-10 before:border-t before:border-line before:bg-raised before:content-['']"

/** The bar's line: the room the button leaves, on two lines at most. */
const ACTION_BAR_LINE =
  'line-clamp-2 min-w-0 flex-1 basis-32 text-caption text-fg-2'

type RecommendBarProps = {
  night: ReturnType<typeof nightOf> | null
  busy: string | null
  /** The choice at submit time, with the Session it asks about. */
  choice: {
    asking: TodaySession | null
    another: () => void
    dismiss: () => void
  }
}

type RecommendFootProps = RecommendBarProps & {
  /** The Session its buttons ask about; null, plain Recomendar. */
  today: TodaySession | null
}

/** The bar's buttons. The choice exists to bring her back to tonight's
 * Session (#548, #933): while it asks, "Continuar nela" is the one velvet,
 * in the corner, and "Abrir outra" the outline (#1353). `today` is set while it asks. */
function BarButtons({
  today,
  choice,
  busy,
}: Pick<RecommendFootProps, 'today' | 'choice' | 'busy'>) {
  const { form } = SESSIONS
  const disabled = busy !== null
  return (
    <div className="ml-auto flex shrink-0 flex-wrap justify-end gap-2">
      {today && (
        <SessionButton
          type="button"
          onClick={choice.another}
          disabled={disabled}
          variant="option"
        >
          {form.another}
        </SessionButton>
      )}
      {today && (
        <SessionButton
          type="submit"
          name="continuar"
          value={today.id}
          disabled={disabled}
          variant="primary"
        >
          {form.continueToday}
        </SessionButton>
      )}
      {today ? null : (
        <SessionButton type="submit" disabled={disabled} variant="primary">
          <BusyLabel
            busy={disabled && busy !== 'ler' && busy !== 'continuar'}
            label={form.submit}
            pending={form.submitting}
          />
        </SessionButton>
      )}
    </div>
  )
}

/** The night so far and the button beside it: the bar's, and a page's
 * foot's. */
function RecommendFoot({ night, busy, today, choice }: RecommendFootProps) {
  return (
    // Recomendar keeps its corner whatever the night says (#1158): the
    // line takes the room left, on two lines at most, and only a pair of
    // buttons too wide for the phone goes under it, still at the end.
    <div className="flex flex-wrap items-center gap-2.5">
      {/* While it asks, the question says who: the line's "Para vocês dois"
        would be a stray caption beside the two buttons (#1353). */}
      <p className={ACTION_BAR_LINE}>
        {night &&
          [
            ...(night.who === null || choice.asking ? [] : [night.who]),
            ...night.request,
          ].join(' · ')}
      </p>
      <BarButtons today={today} choice={choice} busy={busy} />
    </div>
  )
}

/** Recomendar stays a thumb away, above the tabs, with the night so far
 * (#272). With an open Session of today (#548), the choice to
 * continue in it ("Continuar nela", to its edit filled with this form) or
 * open another comes once the Dono presses Recomendar (`choice`, #933). */
function RecommendBar({ night, busy, choice }: RecommendBarProps) {
  const { form } = SESSIONS
  const { asking } = choice
  return (
    <>
      {/* While Recomendar asks, the room dims behind the bar, as behind a
          sheet: the question is the one thing to answer, and a tap on the
          dimmed page goes back to the form (#1238). */}
      {asking && (
        <div
          aria-hidden="true"
          onClick={choice.dismiss}
          className="fixed inset-0 z-10 bg-scrim"
        />
      )}
      <div data-action-bar="" className={ACTION_BAR}>
        {asking && (
          <p role="alert" className="text-fg">
            {form.today(
              asking.attendees.filter((p) => !p.owner).map((p) => p.name),
              clockTime(asking.openedAt),
            )}
            {` ${form.todayAsk}`}
          </p>
        )}
        <RecommendFoot
          night={night}
          busy={busy}
          today={asking}
          choice={choice}
        />
      </div>
    </>
  )
}

/** The films "Parecido com" took, from the ids the page came with. */
function useChosenFilms(similar: string | undefined) {
  const [chosen, setChosen] = useState<readonly ChosenFilm[]>(() =>
    (similar ?? '')
      .split(',')
      .filter((id) => id !== '')
      .map((id) => ({ id })),
  )
  // Every name seen, the films taken off too: the save bar says them.
  const [names, setNames] = useState<Readonly<Record<string, string>>>({})
  const learn = useCallback(
    (id: string, label: string) =>
      setNames((now) => (now[id] === label ? now : { ...now, [id]: label })),
    [],
  )
  const take = (film: ChosenFilm) => {
    if (film.label) learn(film.id, film.label)
    setChosen((films) =>
      films.some((f) => f.id === film.id) ? films : [...films, film],
    )
  }
  const drop = (id: string) =>
    setChosen((films) => films.filter((f) => f.id !== id))
  const name = useCallback(
    (id: string, label: string) => {
      learn(id, label)
      setChosen((films) => films.map((f) => (f.id === id ? { id, label } : f)))
    },
    [learn],
  )
  return { chosen, names, take, drop, name }
}

/** Parecido com's page (#1157, #1480): the Catálogo search, then, while it
 * is open, the Grade de sementes, which shows the films taken (#1646). */
function Similar({ form, open }: { form: AskForm; open: boolean }) {
  const { films } = form
  const words = SESSIONS.form
  return (
    <>
      <SessionFilmLookup
        name="buscar"
        label={words.searchLabel}
        answer={form.search}
        onPick={films.take}
        keep
      />
      <ChosenFilms
        name="parecido"
        label={words.similar}
        empty={words.similarNone}
        films={films.chosen}
        onRemove={films.drop}
        onLabel={films.name}
        shown={false}
      />
      {open && (
        <SeedGrid
          {...form.grid}
          chosen={films.chosen}
          lists={form.options.lists ?? null}
        />
      )}
    </>
  )
}

/** The people "Com" starts with: the draft's, or the page's `?com=`. */
const peopleOf = (asked: NewSessionAsked, withPeople: string | undefined) =>
  asked.withPeople ?? withPeople?.split(',') ?? []

function Rule({
  options,
  asked,
}: {
  options: RequestOptions
  asked: NewSessionAsked
}) {
  const { form } = SESSIONS
  const chosen = ruleChoice(asked.rule)
  return (
    <AdjustSection title={form.rule}>
      <div className="flex flex-col gap-2" role="radiogroup">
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
function SeriesOrder({ asked }: { asked: NewSessionAsked }) {
  const { form } = SESSIONS
  return (
    <AdjustSection title={form.seriesOrder} lead={form.seriesOrderLead}>
      <div className="flex flex-col gap-2" role="radiogroup">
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
  fields: NewSessionAsked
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
        className="flex w-full min-w-0 flex-col items-start gap-1 min-[560px]:w-auto min-[560px]:max-w-72"
      >
        <FormButton
          type="submit"
          name="programa"
          value={preset.name}
          disabled={busy !== null}
          aria-pressed={marked}
          aria-describedby={`${id}-${index}`}
          variant="pill"
        >
          {marked && <InlineIcon name="check" className="size-4 shrink-0" />}
          <MarkText>{preset.name}</MarkText>
          {preset.own && (
            <span className="text-caption font-normal">{PROGRAMS.own}</span>
          )}
        </FormButton>
        <p
          id={`${id}-${index}`}
          className="w-full px-2 text-caption text-pretty text-fg-2"
        >
          {presetSummary(preset.fields)}
        </p>
      </div>
    )
  })
}

/** The child Programa the form starts with, its fields as it set them;
 * null with none (#1103). */
const childAsked = (
  presets: readonly SessionPreset[],
  asked: NewSessionAsked,
) =>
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
    <fieldset className="flex flex-col gap-2">
      <legend className="text-control-s text-fg">{form.youngestAge}</legend>
      <p className="text-body-m text-fg-2">
        {youngest !== null && youngest.age === age
          ? form.youngestAgeOf(youngest.name, age)
          : form.youngestAgeLead}
      </p>
      <div
        ref={
          optional ? controlValues({ [PRESENT_CHILD_SHOWN]: 'sim' }) : undefined
        }
        className={pills}
        role="radiogroup"
        aria-label={form.youngestAge}
      >
        {optional && (
          <>
            {/* Unchecked, the age is off tonight, as the box's (#1116). */}

            <Option shape="seat" type="radio" name="crianca" value="">
              {form.childNone}
            </Option>
          </>
        )}
        {ages.map(({ value, label }) => (
          <Option
            shape="seat"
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

/** One group, as a compact row (#1099): a checkbox with the group's name,
 * its labels and its three tapes side by side; the titles are for the
 * screen reader, which hears the tapes as the group. The whole card is the
 * checkbox's label, so a tap anywhere on it marks the group; marked, it
 * takes the one chosen look (`ds/chosen.ts`): the velvet outline, 2px, on
 * the light velvet (#1423). Its weight stays, so the card never reflows. */
function GroupCard({
  group,
  checked,
  full,
  onToggle,
}: {
  group: PickGroup
  checked: boolean
  /** The most groups are marked: the others wait. */
  full: boolean
  onToggle: (checked: boolean) => void
}) {
  return (
    <label className="flex min-w-0 cursor-pointer flex-col gap-1.5 rounded-md border border-line bg-raised p-2 has-checked:border-2 has-checked:border-brand has-checked:bg-brand-tint has-disabled:cursor-default has-disabled:opacity-60">
      <span className="flex items-start gap-1.5">
        <Checkbox
          name="grupo"
          value={String(group.id)}
          checked={checked}
          disabled={full && !checked}
          onCheckedChange={onToggle}
        />
        <span className="text-control-s font-bold text-balance text-fg">
          {group.name}
        </span>
      </span>
      <span className="line-clamp-2 text-caption text-fg-2">
        {group.labels.join(' · ')}
      </span>
      <span className="grid grid-cols-3 gap-1" aria-hidden="true">
        {group.films.map((film) => (
          <SessionCover
            key={film.id}
            poster={film.poster}
            title={film.title}
            sizes="(min-width: 560px) 80px, 15vw"
            className="w-full"
          />
        ))}
      </span>
      <span className="sr-only">
        {group.films.map((film) => film.title).join(', ')}
      </span>
    </label>
  )
}

/** The bar held at the foot of the screen (#1099): how many are marked,
 * "Pronto" with them and "Nenhum", so she never scrolls to the end of the
 * groups to send. Pronto waits for a group: at "0 de 3" the one thing to
 * do is Nenhum (#1357). */
function GroupPickBar({
  busy,
  picked,
  max,
  waits,
}: {
  busy: boolean
  picked: number
  max: number
  /** Nothing marked yet: Pronto is off. */
  waits: boolean
}) {
  return (
    <div className="sticky bottom-0 z-10 -mx-4 flex items-center gap-2 border-t border-line bg-raised px-4 pt-2 pb-sheet-foot">
      <p
        aria-live="polite"
        className="me-auto text-caption font-bold text-fg tabular-nums"
      >
        {GROUP_PICK.picked(picked, max)}
        <span className="sr-only">{GROUP_PICK.pickedSr}</span>
      </p>
      <SessionButton
        type="submit"
        name="acao"
        value="nenhum"
        disabled={busy}
        variant="option"
      >
        {GROUP_PICK.none}
      </SessionButton>
      <SessionButton
        type="submit"
        name="acao"
        value="escolher"
        disabled={busy || waits}
      >
        {GROUP_PICK.send}
      </SessionButton>
    </div>
  )
}

/** The groups as cards to mark, the ids in `picked`; `full` once `max`
 * are marked. */
function GroupCards({
  choices,
  boxes,
  picked,
  full,
  onToggle,
}: {
  choices: NonNullable<PairwisePage['groups']>['choices']
  boxes: RefObject<HTMLFieldSetElement | null>
  picked: ReadonlySet<string>
  full: boolean
  onToggle: (id: string, on: boolean) => void
}) {
  return (
    <fieldset ref={boxes} className="flex flex-col gap-2.5">
      <legend className="sr-only">{GROUP_PICK.legend}</legend>
      <div className="grid max-w-[880px] grid-cols-2 gap-2 min-[560px]:gap-2.5">
        {choices.map((group) => (
          <GroupCard
            key={group.id}
            group={group}
            checked={picked.has(group.id)}
            full={full}
            onToggle={(on) => onToggle(group.id, on)}
          />
        ))}
      </div>
    </fieldset>
  )
}

type GroupPickQuestionProps = {
  groups: NonNullable<PairwisePage['groups']>
  link: PairwiseLink
  failed?: boolean
  back: string
  owner?: string | null
  /** She is a Dona: no one else decides on her answer (#1214). */
  dona?: boolean
}

/** `/participar/perguntas` before the pairs (#415): "Qual destes grupos tem
 * mais a sua cara?", the groups as cards to mark, 1 to `max` of them, as a
 * form to `/participar/perguntas/grupos` (by `fetch`, and once `max` are
 * marked the others wait). The bar at the
 * foot of the screen sends: "Pronto" the marked groups, "Nenhum" none.
 * Then the pairs, which say the groups were kept. */
export function GroupPickQuestion({
  groups,
  link,
  failed = false,
  back,
  owner = null,
  dona = false,
}: GroupPickQuestionProps) {
  // A group marked before the page hydrates counts too (#984).
  const boxes = useRef<HTMLFieldSetElement>(null)
  const { marked: picked, mark } = useMarkedAtHydration(boxes, () => [])
  const { max, choices } = groups
  return (
    <section aria-labelledby="pergunta" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <ScreenBackLink back={{ href: back, label: GROUP_PICK.back }} />
        <h1 id="pergunta" className={PAGE_TITLE}>
          {GROUP_PICK.title}
        </h1>
      </div>
      <p className="max-w-[60ch] text-pretty text-fg-2">
        {GROUP_PICK.lead(owner, max, dona)}
      </p>
      {failed && <GroupPickAlert>{GROUP_PICK.failed(max)}</GroupPickAlert>}
      <ValidatedForm
        submit={groupPickSubmit}
        values={{
          sessao: link.session,
          chave: link.token,
          presente: link.person,
        }}
        action="/participar/perguntas/grupos"
        label={GROUP_PICK.title}
        className="flex flex-col gap-2.5"
      >
        {(busy) => (
          <>
            <GroupCards
              choices={choices}
              boxes={boxes}
              picked={picked}
              full={picked.size >= max}
              onToggle={mark}
            />
            <GroupPickBar
              busy={busy}
              picked={picked.size}
              max={max}
              waits={picked.size === 0}
            />
          </>
        )}
      </ValidatedForm>
    </section>
  )
}

// Editar o pedido (#372, #2980): O que assistir?'s screen, filled with the current request of an open Session.

const CHILD_OPTIONS = [
  { value: '', label: SESSIONS.form.childNone },
  { value: '0', label: SESSIONS.form.childNoAge },
  ...Array.from({ length: MAX_CHILD_AGE }, (_, i) => ({
    value: String(i + 1),
    label: SESSIONS.form.childAge(i + 1),
  })),
]

type Page = Exclude<SessionEditPage, string>

/** `/sessoes/<id>/pedido`: the Presentes and the request of an open
 * Session on O que assistir?'s screen (#2980), filled with its current
 * version (#372), or with a new Session's choices that "Continuar nela"
 * brought (#548). Filme ou série stays the Session's. Saving posts to
 * `/sessoes/<id>/pedido/enviar`, which redoes the Session with the films
 * that still pass, or says the refusal on its field. `page` is null when
 * the engine cannot run here. */
export function SessionEditScreen({
  id,
  page,
  refusal,
  note,
  programSaved = false,
}: {
  id: string
  page: SessionEditPage | null
  refusal?: SessionEditRefusal
  /** The note the form came back with from "Salvar como Programa" (#635):
   * a new one fills the form again. */
  note?: string
  programSaved?: boolean
}) {
  const form = typeof page === 'object' && page !== null ? page : null
  return (
    <SessionFrame wide back={SESSION_EDIT.back} backTo={sessionEditBack(id)}>
      <div className="flex flex-col gap-group">
        <h1 className={PAGE_TITLE}>{SESSION_EDIT.title}</h1>
        {form && (
          <p className="text-body-m text-pretty text-fg-2">
            {SESSION_EDIT.lead}
          </p>
        )}
        {form?.filled && (
          <p className="text-pretty text-fg">
            {SESSION_EDIT.filled(form.filled.words)}
          </p>
        )}
      </div>
      {form === null ? (
        <Alert>{editProblem(page)}</Alert>
      ) : (
        <SessionEditForm
          key={note}
          page={form}
          refusal={refusal}
          programSaved={programSaved}
        />
      )}
    </SessionFrame>
  )
}

function editProblem(page: SessionEditPage | null) {
  switch (page) {
    case 'unknown':
      return SESSION_EDIT.unknown
    case 'closed':
      return SESSION_EDIT.closed
    case 'absent':
      return SESSION_EDIT.absent
    default:
      return SESSION_EDIT.unavailable
  }
}

/** The form's data, read when it comes into the page and at each change
 * of a field (#1166), and the first reading of it: the request as it
 * came. */
function useFormData() {
  const [data, setData] = useState<FormData | null>(null)
  const [first, setFirst] = useState<FormData | null>(null)
  const start = useCallback((form: HTMLFormElement | null) => {
    if (!form) return
    const opened = new FormData(form)
    setData(opened)
    setFirst((now) => now ?? opened)
  }, [])
  const listen = (event: FormEvent<HTMLFormElement>) =>
    setData(new FormData(event.currentTarget))
  return { data, first, start, listen, read: setData }
}

/** The post in place: a refusal comes back on its field, over the form as
 * she left it. */
function useEditPost(id: string, refusal: SessionEditRefusal | undefined) {
  const { refused, onAnswer, ...rest } = useRefusalInPlace(
    refusal,
    refusalOn(isSessionEditRefusal, sessionEditPath(id)),
  )
  return {
    refused,
    ...rest,
    said: refused
      ? { code: refused, text: SESSION_EDIT.refusals[refused] }
      : null,
    ...useMutationSubmit(onAnswer),
  }
}

/** What the form asks, an item each: who is coming, by name, then the
 * request as the night line says it. */
const askedOf = (
  data: FormData,
  people: Page['people'],
  extras: NightExtras,
) => [
  ...presentOf(data).map(
    (slug) => people.find((p) => p.person === slug)?.name ?? slug,
  ),
  ...requestOf(data, extras),
]

/** The save bar's line: `data` against `first`, the form as it came, both
 * said with the names the page has now, so a name that arrives late is no
 * change. The list filters the Cartaz filled in are one (#1221). */
function useChanged(
  page: Page,
  { data, first }: Pick<ReturnType<typeof useFormData>, 'data' | 'first'>,
  panel: ReturnType<typeof usePanel>,
  films: ReturnType<typeof useChosenFilms>,
) {
  const { fields: asked, filled } = page
  const [opened] = useState(() => ({
    steps: movedSteps(page.sliders, panel.steps),
    tags: tagsSummary(panel.chips.chips),
  }))
  if (data === null || first === null) return ''
  const named = (ids: readonly string[]) =>
    pickNames(ids.map((id) => ({ id, label: films.names[id] })))
  const said = (form: FormData, extras: NightExtras) =>
    askedOf(form, page.people, {
      ...extras,
      label: labelIn(page.lists, form),
    })
  return SESSION_EDIT.changed(
    said(data, {
      steps: movedSteps(page.sliders, panel.steps),
      tags: tagsSummary(panel.chips.chips),
      similar: named(films.chosen.map((film) => film.id)),
    }),
    said(
      filled
        ? withListsOf(first, {
            ...asked,
            // Each one, also when it was none (the wire drops an
            // undefined field).
            filters: filled.before.filters,
            onlyTags: filled.before.onlyTags,
          })
        : first,
      { ...opened, similar: named(asked.similar ?? []) },
    ),
  )
}

/** Só o que temos of an open Session: its Casa's services, or, asked with
 * others, the picker with those, so a save keeps them. */
function editOurs({ ours, fields }: Page): OnlyOursChoice {
  if (!ours.household || !fields.onlyOurs) return ours
  const asked = new Set(fields.onlyOurs.services)
  const theirs = ours.household.services
  const same =
    asked.size === theirs.length && theirs.every((s) => asked.has(s.id))
  return same ? ours : { ...ours, household: null }
}

/** The child's age: the box "por causa de" (#1116), and another age beside
 * it; the age that box says is not said twice. */
function EditChild({ page }: { page: Page }) {
  const { people, attendees } = page
  const { child } = page.fields
  const boxed = child === youngestPresent(people, attendees)?.age
  return (
    <>
      <PresentChild
        people={people}
        selected={attendees}
        off={child === false}
      />
      <ChildSelect
        people={people}
        selected={attendees}
        options={CHILD_OPTIONS}
        defaultValue={typeof child === 'number' && !boxed ? String(child) : ''}
      />
    </>
  )
}

/** The form's state: what it holds, the Painel, the films of Parecido com,
 * the list filters and the pages. */
function useEditForm(page: Page, saved: boolean) {
  const asked = page.fields
  const form = useFormData()
  const panel = usePanel(page.sliders, asked.panel, asked.moods, () =>
    startingTags(asked, page.popularTags),
  )
  const films = useChosenFilms(asked.similar?.join(','))
  const filters = useRequestFilters({
    lists: page.lists,
    initial: sessionListState(asked),
    moods: form.data?.getAll('climas').map(String) ?? asked.moods,
    onChange: form.read,
  })
  const grid = useSeedGrid({
    attendees: form.data ? presentOf(form.data) : page.attendees,
    chosen: films.chosen,
    take: films.take,
    drop: films.drop,
    loaders: seedLoaders,
    kind: { kind: page.kind, anime: page.anime },
    startFilters: SEED_START,
  })
  const pages = useAskPages<AskPageKey>(saved ? 'frase' : null)
  return { ...form, panel, films, filters, grid, pages }
}

type EditState = Omit<ReturnType<typeof useEditForm>, 'start'>

/** Editar o pedido's part of the screen. */
const editAskOf = (
  page: Page,
  state: EditState,
  post: { refused?: SessionEditRefusal; said: Refused; busy: string | null },
  programSaved: boolean,
): Omit<AskForm, 'foot' | 'count'> => ({
  options: page,
  asked: page.fields,
  data: state.data,
  filters: state.filters,
  panel: state.panel,
  films: state.films,
  grid: state.grid,
  search: null,
  ours: editOurs(page),
  sendHousehold: true,
  pages: state.pages,
  refused: post.said,
  who: <AttendeeLine people={page.people} selected={page.attendees} />,
  kind: <FixedKind asked={page} />,
  child: <EditChild page={page} />,
  phrase: (
    <>
      <ActionTextField
        name="pedido"
        label={SESSION_EDIT.words}
        hint={SESSION_EDIT.wordsHint}
        defaultValue={page.fields.request}
      />
      <SaveProgram
        refusal={post.refused}
        saved={programSaved}
        busy={post.busy !== null}
      />
    </>
  ),
})

function SessionEditForm({
  page,
  refusal,
  programSaved,
}: {
  page: Page
  refusal?: SessionEditRefusal
  programSaved: boolean
}) {
  const path = sessionEditPath(page.id)
  const { alert, ...post } = useEditPost(page.id, refusal)
  const { start, ...state } = useEditForm(page, programSaved)
  const line = useChanged(page, state, state.panel, state.films)
  const { pages } = state
  const foot = <SaveFoot line={line} busy={post.busy} />
  return (
    <MutationForm
      submit={sessionEditSubmit}
      // The Presentes too (#548): a field with nobody checked is refused.
      values={EDIT_VALUES}
      ref={start}
      action={`${path}/enviar`}
      aria-label={SESSION_EDIT.label}
      className={ASK_FORM}
      onSubmit={(event) => {
        event.preventDefault()
        const form = event.currentTarget
        const { submitter } = event.nativeEvent as SubmitEvent
        const name = submitter?.getAttribute('name')
        // Enter where a field keeps its own: it never saves (#2956).
        if (name === 'tecla') return
        pages.leave(() => {
          if (!name) pages.close()
          post.send(form, submitter)
        })
      }}
      onChange={state.listen}
      onKeyDown={askEnter}
    >
      <EnterSends />
      <RefusedForm alert={alert} refused={post.said} />
      <PostFailed failed={post.failed} />
      {state.filters.fields}
      <AskScreen
        form={{
          ...editAskOf(page, state, post, programSaved),
          foot,
          count: (
            <PassingCount
              data={state.data}
              path={`${path}/contar`}
              kind={page}
            />
          ),
        }}
      />
      <div data-action-bar="" className={ACTION_BAR}>
        {foot}
      </div>
      <RefusedPlace
        key={post.refusals}
        refused={post.refused}
        show={pages.show}
      />
    </MutationForm>
  )
}

const EDIT_VALUES = { 'presentes-campo': 'sim' }

/** The save bar's line and Salvar, at the window's foot as O que assistir?'s
 * Recomendar (#1166): what this edit changes so far, or, while it saves,
 * that the list is being redone (#1084). */
function SaveFoot({ line, busy }: { line: string; busy: string | null }) {
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <p role="status" className={ACTION_BAR_LINE}>
        {busy === '' ? SESSIONS.editAttendees.redoing : line}
      </p>
      <SessionButton
        type="submit"
        disabled={busy !== null}
        variant="primary"
        className="ml-auto shrink-0"
      >
        {SESSION_EDIT.submit}
      </SessionButton>
    </div>
  )
}
