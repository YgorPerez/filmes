import {
  controlValues,
  SESSIONS,
  buttonVariants,
  SESSION_EDIT,
} from './session-actions'
import { useState, useCallback, type FormEvent, type ReactNode } from 'react'
import {
  MAX_CHILD_AGE,
  UNSEEN_SHOWN,
  type SessionRequestForm,
  sessionEditBack,
  sessionEditPath,
  type SessionEditRefusal,
} from '#/content/session-request'
import {
  type ChildPerson,
  youngestPresent,
  sessionListState,
  withListsOf,
} from './session-list-state'
import {
  ChildSelect,
  ACTION_BAR,
  STEP_FORM,
  ACTION_BAR_LINE,
  TimeAndServices,
  GenreAndEra,
  NightNo,
  SeriesOrder,
  useChosenFilms,
  PresentChild,
} from './new-session'
import { RatingElsewhere, SeenAndRating, useLearned } from './list-filters'
import { knownLabelIn, listGroups } from './list-filter-groups'
import {
  ListCount,
  ListsOnly,
  OriginExtras,
  PanelSliders,
  Popularity,
  Triggers,
  MoodStep,
  Kind,
  StepBack,
  StepNav,
  StepScreen,
  StepSummary,
  useStepFlow,
  type StepFlow,
} from './request-fields'
import { sessionEditSubmit } from '#/content/session-mutations'
import { MutationForm, useHydrated } from './post-form'
import type { SessionEditPage } from '#/platform/session-edit'
import { searchTagsFor } from '#/content/gallery'
import { usePanel } from './dj-panel'
import { chipMoods } from './dj-panel-moods'
import { SessionFrame } from './session-frame'
import {
  AdjustSection,
  FilterGroups,
  useRequestFilters,
  type RequestFilters,
} from './adjust'
import { TagPicker } from './tag-picker'
import { TAG_PICKER, startingTags, tagsSummary } from './tag-chips'
import { listSizeOf, withListSize } from './discovery-steps'
import { StepCount } from './live-count'
import {
  ADJUST_IDS,
  presentOf,
  requestOf,
  ORIGIN_GROUPS,
  refusalStep,
  STEPS,
  stepLines,
  type StepScreenId,
  REQUEST_STEPS,
  stepEnter,
} from './request-summary'
import { ChosenFilms, SessionFilmLookup } from './film-lookup'
import { movedSteps } from './preset-summary'
import { SaveProgram } from './programs'
import { AttendeeOptions, useRedoing } from './session-link'
import { Alert, ActionTextField } from './person-parts'
import {
  SESSION_PARAMS,
  fieldsOf,
  listStateOf,
} from '#/content/list-filter-params'

// The Sessão's "Já vi?" and "Classificação" (#1294), the Galeria's block
// in Ajustar's Filtros: "Só filmes que ninguém viu" as a choice of two
// (`sem-ja-visto`, with the field that says the form showed it, #996),
// and the child's rating, or, in Nova Sessão, where the Programa's chips
// and the "por causa de" box hold the age (#1276), the line that says so,
// only with a child marked (#1424).

const CHILD_OPTIONS = [
  { value: '', label: SESSIONS.form.childNone },
  { value: '0', label: SESSIONS.form.childNoAge },
  ...Array.from({ length: MAX_CHILD_AGE }, (_, i) => ({
    value: String(i + 1),
    label: SESSIONS.form.childAge(i + 1),
  })),
]

const UNSEEN_OPTIONS = [
  { value: 'sim', label: SESSIONS.form.unseenOnly },
  { value: '', label: SESSIONS.form.unseenToo },
] as const

type SessionSeenAndRatingProps = {
  asked: Partial<SessionRequestForm>
  /** The child's rating is here (Editar o pedido), with the Pessoas the
   * form offers and the Presentes it starts with, for the "por causa de"
   * box (#1212); none, it is Nova Sessão's other controls'. */
  child?: {
    readonly people: readonly ChildPerson[]
    readonly attendees: readonly string[]
  }
  /** Nova Sessão: whether a child is among the Presentes marked; with
   * none, its line about the child's rating is left out (#1424). */
  withChild?: boolean
  /** Whether "Já viram?" is here: Editar o pedido asks it in the Limites
   * step (#1505), and keeps only the child's rating in Ajustar. */
  seen?: boolean
}

function SessionSeenAndRating({
  asked,
  child,
  withChild = true,
  seen = true,
}: SessionSeenAndRatingProps) {
  const [unseen, setUnseen] = useState<'' | 'sim'>(
    asked.unseen === false ? '' : 'sim',
  )
  const { form } = SESSIONS
  return (
    <div
      className="contents"
      ref={seen ? controlValues({ [UNSEEN_SHOWN]: 'sim' }) : undefined}
    >
      <SeenAndRating
        seen={
          seen
            ? {
                label: form.seenLabel,
                name: 'sem-ja-visto',
                options: UNSEEN_OPTIONS,
                value: unseen,
                onChange: setUnseen,
              }
            : undefined
        }
        rating={
          child ? (
            <ChildSelect
              people={child.people}
              selected={child.attendees}
              options={CHILD_OPTIONS}
              defaultValue={
                asked.child === undefined || asked.child === false
                  ? ''
                  : String(asked.child)
              }
            />
          ) : withChild ? (
            <RatingElsewhere>{form.ratingByChild}</RatingElsewhere>
          ) : null
        }
      />
    </div>
  )
}

/** `/sessoes/<id>/pedido`: the Presentes, the request and Restrições of
 * an open Session, filled with its current version (#372), or with a new
 * Session's choices that "Continuar nela" brought (#548). It opens on
 * Pedir filme's first step (#1504), its twelve steps filled (#1531), then
 * the summary, a line per step, each back to its step's screen. Saving is a plain POST to
 * `/sessoes/<id>/pedido/enviar`, which redoes the Session with the films
 * that still pass, or comes back here with the refusal in `?erro=`, on
 * the step of its field. `page` is null when the engine cannot run here. */
export function SessionEditScreen({
  id,
  page,
  refusal,
  note,
  programSaved = false,
  step,
}: {
  id: string
  page: SessionEditPage | null
  refusal?: SessionEditRefusal
  /** The note the form came back with from "Salvar como Programa" (#635):
   * a new one fills the form again. */
  note?: string
  programSaved?: boolean
  /** The screen the address names (`?passo=`). */
  step?: StepScreenId
}) {
  const flow = useStepFlow(
    step ?? null,
    refusal ? refusalStep(refusal) : STEPS[0],
  )
  const form = typeof page === 'object' && page !== null ? page : null
  return (
    <SessionFrame
      back={SESSION_EDIT.back}
      backTo={sessionEditBack(id)}
      backAction={
        form && flow.screen !== 'resumo' ? (
          <StepBack flow={{ back: () => flow.go('resumo') }} />
        ) : undefined
      }
    >
      {form === null && (
        <h1 className="text-display font-stretch-condensed">
          {SESSION_EDIT.title}
        </h1>
      )}
      {form === null ? (
        <Alert>{editProblem(page)}</Alert>
      ) : (
        <SessionEditForm
          key={note}
          page={form}
          refusal={refusal}
          programSaved={programSaved}
          flow={flow}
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

type Page = Exclude<SessionEditPage, string>

/** The page with the child's age out of the Restrições of "Ajustar" when it is the one
 * "por causa de" says (#1116): the box holds it, checked. */
const childShown = (page: Page): Page =>
  page.fields.child !== undefined &&
  page.fields.child === youngestPresent(page.people, page.attendees)?.age
    ? { ...page, fields: { ...page.fields, child: undefined } }
    : page

/** The form's data, read when it comes into the page and at each change
 * of a field: what the summary and the save bar read (#1166). */
function useFormData() {
  const [data, setData] = useState<FormData | null>(null)
  const start = useCallback((form: HTMLFormElement | null) => {
    if (form) setData(new FormData(form))
  }, [])
  const listen = (event: FormEvent<HTMLFormElement>) =>
    setData(new FormData(event.currentTarget))
  return { data, start, listen, read: setData }
}

function SessionEditForm({
  page,
  refusal,
  programSaved,
  flow,
}: {
  page: Page
  refusal?: SessionEditRefusal
  programSaved: boolean
  flow: StepFlow
}) {
  const path = sessionEditPath(page.id)
  const { redoing, onSubmit } = useRedoing()
  const { data, start, listen, read } = useFormData()
  return (
    <MutationForm
      submit={sessionEditSubmit}
      values={{ passo: flow.screen, 'presentes-campo': 'sim' }}
      ref={start}

      action={`${path}/enviar`}
      aria-label={SESSION_EDIT.label}
      className={STEP_FORM}
      onSubmit={onSubmit}
      onChange={listen}
      onKeyDown={stepEnter(flow)}
    >
      {/* Enter in a field of the summary saves the edit: the first submit
          button is the one Enter presses; on a step it goes on. */}
      <button type="submit" hidden>
        {SESSION_EDIT.submit}
      </button>
      {refusal && <Alert>{SESSION_EDIT.refusals[refusal]}</Alert>}
      {/* The step she posts from: "Salvar como Programa" comes back to it
          (#1504). */}

      {/* The Presentes too (#548): a field with nobody checked is refused. */}

      <EditFields
        page={childShown(page)}
        refusal={refusal}
        programSaved={programSaved}
        data={data}
        onData={read}
        redoing={redoing}
        flow={flow}
      />
    </MutationForm>
  )
}

/** What the form asks now, an item each: who is coming, by name, then the
 * request as the night line says it. */
const askedOf = (
  data: FormData,
  people: Page['people'],
  extras: Parameters<typeof requestOf>[1],
) => [
  ...presentOf(data).map(
    (slug) => people.find((p) => p.person === slug)?.name ?? slug,
  ),
  ...requestOf(data, extras),
]

/** What the edit adds to and takes from the request as it came. */
function changedLine(asked: readonly string[], base: readonly string[]) {
  const before = new Set(base)
  const now = new Set(asked)
  return SESSION_EDIT.changed(
    asked.filter((item) => !before.has(item)),
    base.filter((item) => !now.has(item)),
  )
}

/** The save button: the bar's velvet on the summary, the outline beside
 * Continuar on a step (Pedir filme's Recomendar já, #1481). */
function Save({ redoing, step }: { redoing: boolean; step: boolean }) {
  return (
    <button
      type="submit"
      disabled={redoing}
      className={buttonVariants({
        variant: step ? 'option' : 'primary',
        className: step ? undefined : 'ml-auto shrink-0',
      })}
    >
      {SESSION_EDIT.submit}
    </button>
  )
}

/** The save bar, pinned to the window's foot as Nova Sessão's Recomendar
 * (#1166): on the summary, a line of what this edit changes so far,
 * against the form as it came (`asked` now, `base` then; both null before
 * the JavaScript), and Salvar; on a step, Salvar beside Continuar. While
 * it posts, the line says the list is being redone (#1084). */
function SaveBar({
  asked,
  base,
  redoing,
  flow,
}: {
  asked: readonly string[] | null
  base: readonly string[] | null
  redoing: boolean
  flow: StepFlow
}) {
  if (flow.screen !== 'resumo')
    return (
      <div data-action-bar="" className={ACTION_BAR}>
        <StepNav flow={flow} now={<Save redoing={redoing} step />} />
      </div>
    )
  const line = redoing
    ? SESSIONS.editAttendees.redoing
    : asked && base
      ? changedLine(asked, base)
      : ''
  return (
    <div data-action-bar="" className={ACTION_BAR}>
      <div className="flex flex-wrap items-center gap-md">
        <p role="status" className={ACTION_BAR_LINE}>
          {line}
        </p>
        <Save redoing={redoing} step={false} />
      </div>
    </div>
  )
}

/** "Parecido com um filme?", the Parecido step's: with the JavaScript, the
 * Catálogo search and the films taken; before it, the field of ids (the
 * search would post the edit). */
function EditSimilar({
  similar,
  films,
}: {
  similar: readonly string[] | undefined
  /** Null before the JavaScript. */
  films: ReturnType<typeof useChosenFilms> | null
}) {
  const { form } = SESSION_EDIT
  return (
    <AdjustSection id={ADJUST_IDS.similar} title={form.searchFold}>
      {films ? (
        <>
          <SessionFilmLookup
            name="buscar"
            label={form.searchLabel}
            answer={null}
            pick={() => '#'}
            onPick={films.take}
            keep
          />
          <ChosenFilms
            name="parecido"
            label={form.similar}
            empty={form.similarNone}
            films={films.chosen}
            onRemove={films.drop}
            onLabel={films.name}
          />
        </>
      ) : (
        <ActionTextField
          name="parecido"
          label={form.similar}
          hint={form.similarHint}
          defaultValue={similar?.join(', ')}
        />
      )}
    </AdjustSection>
  )
}

type EditFieldsProps = {
  page: Page
  refusal: SessionEditRefusal | undefined
  programSaved: boolean
  /** The form's data, as it stands; null before the JavaScript. */
  data: FormData | null
  /** The list filters changed: the form's data with them. */
  onData: (data: FormData) => void
  redoing: boolean
  flow: StepFlow
}

/** The request's state: the Painel, the films of the Parecido, what the
 * form asks now and what it asked as it came, for the save bar. */
function useAsked(page: Page, data: FormData | null) {
  const asked = page.fields
  const panel = usePanel(page.sliders, asked.panel, asked.moods, () =>
    startingTags(asked, page.popularTags),
  )
  const films = useChosenFilms(asked.similar?.join(','))
  const similarLabels = films.chosen.map((film) => film.label ?? film.id)
  const extras = {
    steps: movedSteps(page.sliders, panel.steps),
    tags: tagsSummary(panel.chips.chips),
    similar: similarLabels,
  }
  const now = data && askedOf(data, page.people, extras)
  // The form as it came: the first reading of it, before the list
  // filters the Cartaz filled in, which this edit puts in (#1221).
  const [base, setBase] = useState<readonly string[] | null>(null)
  if (base === null && data !== null && now !== null)
    setBase(
      page.filled
        ? askedOf(
            withListsOf(data, {
              ...asked,
              // Each one, also when it was none (the wire drops an
              // undefined field).
              filters: page.filled.before.filters,
              onlyTags: page.filled.before.onlyTags,
            }),
            page.people,
            extras,
          )
        : now,
    )
  return { panel, films, similarLabels, now, base }
}

type Asked = ReturnType<typeof useAsked>

/** The summary's lines, as the form holds it now: Pedir filme's, with the
 * kind the Session keeps (it is shown, not posted). */
function useLines(
  page: Page,
  data: FormData | null,
  similar: string[],
  extras: { panel: readonly string[]; tags: readonly string[] },
) {
  const { learned } = useLearned(
    data ? listStateOf(fieldsOf(data), SESSION_PARAMS) : {},
  )
  if (data === null) return null
  const { household, offered } = page.ours
  const lines = stepLines(data, {
    people: page.people,
    services: (offered ?? []).map((s) => ({ id: s.id, name: s.name ?? null })),
    householdServices: household?.services.map((s) => s.name ?? String(s.id)),
    similar,
    ...extras,
    label: page.lists
      ? knownLabelIn(
          listGroups(
            page.lists,
            listStateOf(fieldsOf(data), SESSION_PARAMS),
            learned,
          ),
        )
      : undefined,
  })
  return {
    ...lines,
    tipo: SESSIONS.form.kinds[page.kind === 'show' ? 'serie' : 'filme'],
  }
}

type StepsProps = {
  page: Page
  flow: StepFlow
  filters: RequestFilters
}

/** Quem, Filme ou série (the Session's, read only), Clima, Parecido,
 * Quanto tempo and Onde assistir: Pedir filme's first steps (#1480,
 * #1531), filled. */
function FirstSteps({
  page,
  flow,
  filters,
  films,
}: StepsProps & { films: Asked['films'] }) {
  const asked = page.fields
  const live = useHydrated()
  const { steps } = REQUEST_STEPS
  return (
    <>
      <StepScreen id="quem" flow={flow} title={steps.quem.title}>
        <AttendeeOptions people={page.people} selected={page.attendees} bare />
      </StepScreen>
      <StepScreen id="tipo" flow={flow} title={steps.tipo.title}>
        <Kind kind={page.kind} fixed />
      </StepScreen>
      <StepScreen
        id="clima"
        flow={flow}
        title={steps.clima.title}
        lead={REQUEST_STEPS.clima.lead(filters.state.moods)}
      >
        <MoodStep
          moods={chipMoods(page.sliders, page.moods)}
          chosen={asked.moods}
          filters={filters.state}
          onFilters={filters.apply}
        />
      </StepScreen>
      <StepScreen
        id="parecido"
        flow={flow}
        title={steps.parecido.title}
        lead={steps.parecido.lead}
      >
        <EditSimilar similar={asked.similar} films={live ? films : null} />
        <FilterGroups filters={filters} ids={['people']} />
      </StepScreen>
      <TimeAndServices
        flow={flow}
        asked={asked}
        filters={filters}
        choice={page.ours}
        sendHousehold
      />
    </>
  )
}

/** The Limites, and the Galeria's filters: Gênero e época, Origem e
 * prêmios and Tags (#1531). */
function MiddleSteps({
  page,
  flow,
  filters,
  panel,
}: StepsProps & { panel: Asked['panel'] }) {
  const asked = page.fields
  const live = useHydrated()
  const { steps } = REQUEST_STEPS
  return (
    <>
      <StepScreen
        id="limites"
        flow={flow}
        title={steps.limites.title}
        lead={steps.limites.lead}
      >
        <NightNo asked={asked} />
        <PresentChild
          people={page.people}
          selected={page.attendees}
          off={asked.child === false}
        />
        <SessionSeenAndRating
          asked={asked}
          seen={false}
          child={{ people: page.people, attendees: page.attendees }}
        />
        <Popularity asked={asked} />
        <Triggers asked={asked} />
        <ListsOnly asked={asked} />
      </StepScreen>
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
          popular={page.popularTags}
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

/** The Painel without Novo ↔ Clássico, and the Grupo: how many films and
 * the Série na ordem (#1531). */
function LastSteps({
  page,
  flow,
  panel,
  data,
}: Omit<StepsProps, 'filters'> & {
  panel: Asked['panel']
  data: FormData | null
}) {
  const asked = page.fields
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
          sliders={withListSize(page.sliders, listSizeOf(data))}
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
        <SeriesOrder asked={asked} />
      </StepScreen>
    </>
  )
}

/** The summary: the line the Cartaz's words filled, the steps she set,
 * the words and "Salvar como Programa", then the steps left folded. */
function Summary({
  page,
  flow,
  lines,
  save,
}: {
  page: Page
  flow: StepFlow
  lines: ReturnType<typeof useLines>
  save: ReactNode
}) {
  // The words and "Salvar como Programa" after the steps she set, above
  // the pinned bar (#1593).
  const words = (
    <ActionTextField
      name="pedido"
      label={SESSION_EDIT.words}
      hint={SESSION_EDIT.wordsHint}
      defaultValue={page.fields.request}
    />
  )
  return (
    <StepScreen
      id="resumo"
      flow={flow}
      title={SESSION_EDIT.title}
      lead={SESSION_EDIT.lead}
    >
      {page.filled && (
        <p className="text-pretty text-fg">
          {SESSION_EDIT.filled(page.filled.words)}
        </p>
      )}
      {lines ? (
        <StepSummary lines={lines} onGo={flow.go}>
          {words}
          {save}
        </StepSummary>
      ) : (
        <>
          {words}
          {save}
        </>
      )}
    </StepScreen>
  )
}

/** The request as Pedir filme's twelve steps (#1480, #1531), each filled,
 * then the summary; and the save bar. */
function EditFields({
  page,
  refusal,
  programSaved,
  data,
  onData,
  redoing,
  flow,
}: EditFieldsProps) {
  const asked = page.fields
  const { panel, films, similarLabels, now, base } = useAsked(page, data)
  const lines = useLines(page, data, similarLabels, {
    panel: movedSteps(
      withListSize(page.sliders, listSizeOf(data)),
      panel.steps,
    ),
    tags: tagsSummary(panel.chips.chips),
  })
  const filters = useRequestFilters({
    lists: page.lists,
    initial: sessionListState(asked),
    moods: data?.getAll('climas').map(String) ?? asked.moods ?? [],
    onChange: onData,
  })
  return (
    <>
      {filters.fields}
      <FirstSteps page={page} flow={flow} filters={filters} films={films} />
      <MiddleSteps page={page} flow={flow} filters={filters} panel={panel} />
      <LastSteps page={page} flow={flow} panel={panel} data={data} />
      <Summary
        page={page}
        flow={flow}
        lines={lines}
        save={<SaveProgram refusal={refusal} saved={programSaved} />}
      />
      <StepCount
        screen={flow.screen}
        data={data}
        path={`${sessionEditPath(page.id)}/contar`}
        show={page.kind === 'show'}
      />
      <SaveBar asked={now} base={base} redoing={redoing} flow={flow} />
    </>
  )
}
