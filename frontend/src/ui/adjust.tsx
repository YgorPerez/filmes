import type { PanelSlider, PopularTag } from '@filmes/engine'
import { createPortal } from 'react-dom'
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  SESSION_PARAMS,
  listFieldsOf,
  listQueryOf,
  triName,
  type ListOptions,
  type ListState,
} from '#/content/list-filter-params'
import { readSessionFilterCount } from '#/content/sessions'
import type { TagAnswer } from '#/platform/catalog-search'
import { PRESENT_CHILD, UNSEEN_SHOWN } from '#/content/session-request'
import { ADJUST } from './adjust.copy'
import { DJ_PANEL } from './dj-panel.copy'
import type { usePanel } from './dj-panel'
import { SliderRow } from './dj-panel-parts'
import { Button } from './ds/button'
import { cx } from './ds/cx'
import { FilterFields } from './ds/filter-fields'
import { FilterGroupSection, type FilterGroup } from './ds/filter-sheet'
import { FILTER_SHEET } from './ds/filter-sheet.copy'
import { fadeOf, useHiddenEdges } from './ds/hidden-edges'
import { activeCount, activeFilters, type FilterState } from './ds/filter-state'
import { Sheet } from './ds/sheet'
import { Skeleton } from './ds/skeleton'
import { useHydrated } from './kit/fetch-form'
import { LIST_FILTERS } from './list-filters.copy'
import { chosenDecades, withDecades, type DecadeBinding } from './decade-choice'
import { labelIn, listGroups } from './list-filter-groups'
import { useCount, useLearned } from './list-filters'
import { listSizeOf, withListSize } from './discovery-steps'
import { durationOf, movedSteps } from './preset-summary'
import { limitsOf } from './request-limits'
import { ADJUST_IDS, choicesOf, JUMPS } from './request-summary'
import { SEED_GRID } from './seed-grid.copy'
import { tagsSummary } from './tag-chips'
import { TagPicker } from './tag-picker'

// "Ajustar" (#1157, map #1151): the one fold of Nova Sessão and Editar o
// pedido. A button, with the count of what is off its default (#1166), opens
// a full-height sheet, like the Galeria's Filtros: the Painel, the list
// filters, "Parecido com" with the Grade de sementes, who made the film
// and the Restrições, in one scroll, with the count of the films the
// filters leave and Pronto at its foot. Everything in it is a field of the
// request's form, under the names it always posted: the sheet is a
// `<dialog>` inside the form, so a closed sheet posts too. Nothing waits
// for Pronto: a tap is the choice, and Pronto only closes. Before the
// JavaScript, the sections are in the page, one after the other.

const FILMS = { one: 'filme', many: 'filmes' }
const SHOWS = { one: 'série', many: 'séries', none: 'Nenhuma série' }

const paramNames = Object.values(SESSION_PARAMS).flatMap((p) => [
  p.include,
  p.exclude,
])

const nameOf = (group: string) =>
  triName(SESSION_PARAMS, group as keyof typeof SESSION_PARAMS)

/** The list filters as the form posts them. */
const Hidden = ({ state }: { state: ListState }) =>
  listFieldsOf(state, SESSION_PARAMS).map(([name, value]) => (
    <input key={`${name}=${value}`} type="hidden" name={name} value={value} />
  ))

/** The count of the filters, as the server answers it. */
const countOn = (kind: 'film' | 'show') => (state: ListState) =>
  readSessionFilterCount({
    data: {
      query: listQueryOf(state, SESSION_PARAMS),
      ...(kind === 'show' && { tipo: 'serie' }),
    },
  })

/** The form's data with `next` in place of the filters it holds, before
 * the hidden fields redraw. */
function formDataWith(form: HTMLFormElement, next: ListState) {
  const data = new FormData(form)
  for (const name of paramNames) data.delete(name)
  for (const [name, value] of listFieldsOf(next, SESSION_PARAMS)) {
    data.append(name, value)
  }
  return data
}

/** Whether an event's field belongs to `form`. */
const fieldOf = (form: HTMLFormElement, target: EventTarget | null) =>
  target instanceof Node &&
  (form.contains(target) ||
    (target instanceof HTMLInputElement && target.form === form))

/** The form around `Ajustar` and its data, read again at each change of
 * one of its fields. It listens on the document, after React's own
 * listener at the root (#1450): on the form, the read re-rendered the
 * Painel's ranges at the browser's microtask checkpoint between the two
 * listeners, which put the old step back in the range before its
 * `onChange` saw the arrow key, so the slider never moved. */
function useFormData() {
  const form = useRef<HTMLFormElement | null>(null)
  const [data, setData] = useState<FormData | null>(null)
  const attach = useCallback((node: HTMLElement | null) => {
    const around = node?.closest('form') ?? null
    form.current = around
    if (around === null) return
    const page = around.ownerDocument
    const read = (event?: Event) => {
      if (event === undefined || fieldOf(around, event.target)) {
        setData(new FormData(around))
      }
    }
    read()
    page.addEventListener('change', read)
    page.addEventListener('input', read)
    return () => {
      page.removeEventListener('change', read)
      page.removeEventListener('input', read)
    }
  }, [])
  return { form, data, setData, attach }
}

/** A section of the sheet: its title, then its fields. The sections are
 * the sheet's one level of structure (#1158): a rule and room between
 * them, an `h3` each under the sheet's `h2`, and what is inside one (a
 * filter group, the Grade de sementes) a step under it. `id` is where
 * the sheet's jump row lands. */
export function AdjustSection({
  id,
  title,
  lead,
  children,
}: {
  id?: string
  title: string
  lead?: string
  children: ReactNode
}) {
  const heading = useId()
  return (
    <section id={id} aria-labelledby={heading} className={ADJUST_SECTION}>
      <div className="flex flex-col gap-xs">
        <h3 id={heading} className={ADJUST_TITLE}>
          {title}
        </h3>
        {lead && <p className="text-meta text-ink-2">{lead}</p>}
      </div>
      {children}
    </section>
  )
}

/** A section's box: apart from the one before by the rule of the list
 * around it, and landing under the jump row. */
const ADJUST_SECTION =
  'flex scroll-mt-16 flex-col gap-xl py-8 first:pt-0 last:pb-0'

const ADJUST_TITLE = 'font-display text-title'

type Jump = (typeof JUMPS)[number]

/** The room between the jump row and the title it lands on. */
const LANDING_GAP = 8

/** Where a jump lands: the section's top just under the jump row, however
 * tall the row is (#1227). Only the sheet's body scrolls: the browser's
 * own jump scrolled the dialog too when a section near the end could not
 * reach the top, and the header and the row went out of sight. */
function jumpTo(row: HTMLElement | null, id: string) {
  const section = document.getElementById(id)
  const body = row?.parentElement
  if (section === null || !row || !body) return
  // A section ruled off the one before lands with its rule under the
  // row's own, one hairline under the jumps (#1451); its padding is the
  // room. The first, with no rule, lands a gap under the row.
  const ruled = getComputedStyle(section).borderTopWidth !== '0px'
  const top =
    section.getBoundingClientRect().top -
    body.getBoundingClientRect().top +
    body.scrollTop -
    row.offsetHeight +
    (ruled ? 1 : -LANDING_GAP)
  body.scrollTo({ top: Math.max(0, top) })
}

/** The section the sheet's scroll is in: the last whose top has passed
 * under the jump row (#1227), kept as the body scrolls. */
function useCurrentJump(key: string, open: boolean) {
  const row = useRef<HTMLElement>(null)
  const [current, setCurrent] = useState<Jump | null>(null)
  useEffect(() => {
    const body = row.current?.parentElement
    if (!open || !body) return
    const jumps = key.split(' ') as Jump[]
    const measure = () => {
      const line =
        (row.current?.getBoundingClientRect().bottom ?? 0) + 2 * LANDING_GAP
      let at = jumps[0] ?? null
      for (const jump of jumps) {
        const top = document.getElementById(ADJUST_IDS[jump])
        if (top && top.getBoundingClientRect().top <= line) at = jump
      }
      // Scrolled to the end, the last section is the one in view.
      const end = body.scrollTop + body.clientHeight >= body.scrollHeight - 1
      if (body.scrollTop > 0 && end) at = jumps.at(-1) ?? at
      setCurrent(at)
    }
    measure()
    body.addEventListener('scroll', measure, { passive: true })
    // The sheet opening gives the body its size: measure again then.
    const resize =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    resize?.observe(body)
    return () => {
      body.removeEventListener('scroll', measure)
      resize?.disconnect()
    }
  }, [key, open])
  useEffect(() => {
    // Sideways only: the row keeps the section in view in sight.
    if (current === null) return
    const here = row.current?.querySelector<HTMLElement>(
      `[data-jump="${current}"]`,
    )
    const strip = here?.parentElement
    if (!here || !strip) return
    const start = here.offsetLeft - strip.offsetLeft
    if (start < strip.scrollLeft) strip.scrollLeft = start
    else if (start + here.offsetWidth > strip.scrollLeft + strip.clientWidth)
      strip.scrollLeft = start + here.offsetWidth - strip.clientWidth
  }, [current])
  return { row, current }
}

/** The jump row, stuck to the top of the sheet's scroll (#1158): the
 * sheet is eight screens tall on a phone, and its last sections are the
 * ones a night asks most (the Restrições). A tap scrolls to the section;
 * nothing is hidden, the scroll is still one. The section in view is
 * marked (#1227). The five fit a phone at 390px, sharing the row (#1424);
 * narrower, the row scrolls sideways to keep it in sight, its hidden
 * ends faded rather than cut. */
function Jumps({
  jumps,
  row,
  current,
}: {
  jumps: readonly Jump[]
} & ReturnType<typeof useCurrentJump>) {
  const { ref: track, edges } = useHiddenEdges<HTMLDivElement>(true)
  return (
    <nav
      ref={row}
      aria-label={ADJUST.jumpsLabel}
      className="sticky -top-4 z-10 -mx-4 -mt-4 mb-xl border-b border-line bg-raised py-2"
    >
      <div
        ref={track}
        style={fadeOf(edges)}
        className="flex overflow-x-auto px-4"
      >
        {jumps.map((jump) => (
          <button
            key={jump}
            type="button"
            data-jump={jump}
            aria-current={jump === current ? 'location' : undefined}
            className={jumpClass(jump === current)}
            onClick={() => jumpTo(row.current, ADJUST_IDS[jump])}
          >
            {ADJUST.jumps[jump]}
          </button>
        ))}
      </div>
    </nav>
  )
}

/** A jump's classes: the current one in the house's one selected look,
 * the velvet's tint and ink, like the tab you are on. */
const jumpClass = (here: boolean) =>
  cx(
    'flex min-h-11 flex-1 shrink-0 cursor-pointer items-center justify-center rounded-sm px-2 font-ui text-control-s whitespace-nowrap transition-colors duration-(--duration-state) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink',
    here
      ? 'bg-brand-tint font-semibold text-brand-ink'
      : 'text-fg-2 hover:text-fg',
  )

/** Pronto, at the sheet's foot: it says how many films the filters leave
 * ("Usar filtros · 9 filmes", #1424), counted live, the skeleton while
 * it counts; with no list filters to count, or on the Painel, whose
 * réguas are no filters (#1451), Pronto. */
function Foot({
  count,
  onClose,
}: {
  count: { n: number | null; noun: Noun; upTo: boolean } | null
  onClose: () => void
}) {
  return (
    <Button size="lg" aria-busy={count?.n === null} onClick={onClose}>
      <span aria-live="polite">
        {count === null ? (
          ADJUST.done
        ) : count.n === null ? (
          <>
            <span className="sr-only">{ADJUST.counting}</span>
            <Skeleton className="inline-block h-4 w-40 bg-on-brand/30 align-middle" />
          </>
        ) : (
          FILTER_SHEET.apply(count.n, count.noun, {
            use: true,
            upTo: count.upTo,
          })
        )}
      </span>
    </Button>
  )
}

type Noun = { one: string; many: string; none?: string }

export type AdjustProps = {
  sliders: readonly PanelSlider[]
  /** The tag picker's popular tags and search (#588). */
  tags: {
    popular: readonly PopularTag[]
    search: (text: string) => Promise<TagAnswer>
  }
  /** The Painel's state (`usePanel`). */
  panel: ReturnType<typeof usePanel>
  /** The list filters' options; none, what the request asked rides along
   * as it was. */
  lists?: ListOptions | null
  /** The list filters the request asks already. */
  initial: ListState
  kind: 'film' | 'show'
  /** How many Candidatos the filters leave; the server's when absent. */
  count?: (state: ListState) => Promise<number | null>
  /** The filters changed: the form's data with them (the night on the
   * bar). */
  onChange?: (data: FormData) => void
  /** "Parecido com": the search, the films taken and the Grade de
   * sementes; none when it lives elsewhere (Pedir filme's last step,
   * #1480). */
  similar?: ReactNode
  /** Where "Com um diretor ou ator?" shows, out of the sheet (Pedir
   * filme's last step, #1480): its state stays the sheet's, so the form
   * posts it once. Null until the place is in the page. */
  peopleIn?: HTMLElement | null
  /** Where the Década's chips show, out of the sheet (Pedir filme's
   * Limites step, #1506): the decades included are the sheet's state, so
   * the form posts them once and the sheet counts them; `render` draws
   * them there. Null until the place is in the page. */
  decadesIn?: {
    box: HTMLElement | null
    render: (binding: DecadeBinding) => ReactNode
  }
  /** The films of the Parecido, by their labels, for the count. */
  similarLabels?: readonly string[]
  /** The Restrições, the Regra and the Série na ordem. */
  constraints: ReactNode
  /** "Já vi?" and "Classificação", the Galeria's block, at the head of
   * the Filtros (#1294). */
  seenAndRating?: ReactNode
  /** Something in the sheet asks to be seen (a refusal about one of its
   * fields, a search the page came back with): it opens. */
  show?: boolean
  /** The form comes filled (Editar o pedido): the button is tinted only
   * when the sheet holds something other than what it came with. */
  fromStart?: boolean
}

/** The line under the genres when one excluded is the genre of a Clima
 * the night asks, on the page or "só" in the filters (#1424). */
function tooFewOf(
  genres: FilterGroup,
  picked: readonly string[],
  state: ListState,
  context: SheetContext,
) {
  // The count the foot says, and only when it is few (#1451): beside
  // "Usar filtros · 10.392 filmes", "poucos filmes" was a contradiction.
  const { left } = context
  if (left === null || left === undefined || left > TOO_FEW) return undefined
  const asked = [
    ...picked,
    ...Object.keys(state.moods ?? {}).filter(
      (mood) => state.moods?.[mood] === 'include',
    ),
  ]
  // Each genre a Clima asked stands on, to the first Clima that asked it.
  const askedBy = new Map<string, string>()
  for (const mood of asked)
    for (const genre of context.moodGenres?.[mood] ?? [])
      if (!askedBy.has(genre)) askedBy.set(genre, mood)
  const genre = Object.entries(state.genres ?? {}).find(
    ([value, on]) => on === 'exclude' && askedBy.has(value),
  )?.[0]
  if (genre === undefined) return undefined
  const label = genres.options.find((o) => o.value === genre)?.label
  return ADJUST.tooFew(
    askedBy.get(genre) ?? '',
    label ?? genre,
    left,
    context.kind === 'show',
  )
}

/** Up to how many films left the warning about a Clima's genre speaks. */
const TOO_FEW = 50

type SheetContext = {
  moodGenres?: ListOptions['moodGenres']
  kind: 'film' | 'show'
  /** What the filters leave, as the foot counts it. */
  left?: number | null
}

/** The groups of the sheet: the Climas said as the Session's (#1040), and
 * the people apart, a section of their own. */
function sheetGroups(
  groups: readonly FilterGroup[],
  picked: readonly string[],
  state: ListState,
  context: SheetContext,
) {
  const named = groups.map((group) =>
    group.id === 'moods'
      ? {
          ...group,
          title: LIST_FILTERS.sessionMoods,
          hint: LIST_FILTERS.sessionMoodsHint(picked),
          stateLabel: LIST_FILTERS.sessionMoodOf,
        }
      : group.id === 'people'
        ? { ...group, title: ADJUST.people }
        : group.id === 'genres'
          ? { ...group, note: tooFewOf(group, picked, state, context) }
          : group,
  )
  return {
    all: named,
    lists: named.filter((group) => group.id !== 'people'),
    people: named.filter((group) => group.id === 'people'),
  }
}

type SheetGroups = ReturnType<typeof sheetGroups>

/** The sheet opens when something in it asks to be seen. */
function useOpen(show: boolean) {
  const [open, setOpen] = useState(show)
  const [seen, setSeen] = useState(show)
  if (seen !== show) {
    setSeen(show)
    if (show) setOpen(true)
  }
  return [open, setOpen] as const
}

/** What is off its default, an item each: the Painel's steps, the tags,
 * the Parecido, each filter and the limits of the form's fields. */
function summaryOf({
  steps,
  tags,
  similarLabels,
  state,
  label,
  data,
  apart = false,
  decadesApart = false,
}: {
  steps: readonly string[]
  tags: readonly string[]
  similarLabels: readonly string[]
  state: ListState
  label: (group: string, value: string) => string
  data: FormData | null
  /** Pedir filme's steps hold the limits and the people (#1480): the
   * sheet counts only its own. */
  apart?: boolean
  /** The decades included are the Limites step's (#1506). */
  decadesApart?: boolean
}): string[] {
  const filters = activeFilters(state)
    .filter((on) => !apart || on.group !== 'people')
    .filter(
      (on) => !decadesApart || on.group !== 'decades' || on.state === 'exclude',
    )
    .map((on) =>
      on.state === 'exclude'
        ? ADJUST.excluded(label(on.group, on.value))
        : label(on.group, on.value),
    )
  const fields = data
    ? [
        apart ? null : durationOf(undefined, Number(data.get('duracao-min'))),
        ...limitsOf(apart ? withoutSteps(data) : data, { withLists: false }),
        ...choicesOf(data),
      ].filter((item): item is string => Boolean(item))
    : []
  return [
    ...steps,
    ...tags,
    ...(similarLabels.length > 0 ? [SEED_GRID.summary(similarLabels)] : []),
    ...filters,
    ...fields,
  ]
}

/** The fields Pedir filme's steps hold (#1480), out of what the sheet
 * counts. */
const STEP_FIELDS = [
  'sem-lento',
  'sem-violencia',
  'sem-tristeza',
  'crianca',
  PRESENT_CHILD,
  'nota-minima',
  'votos-minimos',
  'desde',
  'ate',
  'so-o-que-temos',
  // Moved to their steps (#1505).
  'sem-ja-visto',
  UNSEEN_SHOWN,
  'so-das-listas',
  'duracao-min',
  'gatilhos',
]

function withoutSteps(data: FormData) {
  const left = new FormData()
  for (const [name, value] of data)
    if (!STEP_FIELDS.includes(name)) left.append(name, value)
  return left
}

/** Whether the summary says a change: anything off its default, or,
 * `fromStart` (Editar o pedido), anything other than what the form came
 * with, its first summary read (#1424). Null until the form is read. */
function useChanged(
  summary: readonly string[],
  fromStart: boolean,
  read: boolean,
) {
  const said = summary.join('\n')
  const [start, setStart] = useState<string | null>(null)
  if (fromStart && read && start === null) setStart(said)
  if (!fromStart) return summary.length > 0
  return start !== null && said !== start
}

/** The button, with what in the sheet is off its default (#1166): the
 * one change by name, or the first and how many more (#1353). Changed, it
 * reads as the Filtros button does with filters on: brand-tint, and the
 * count in brand-ink figures (DESIGN.md, Veludo claro; #1238); only then
 * (#1424): Editar o pedido's own "lista de 5" is no change. */
function Line({
  summary,
  changed,
  onOpen,
}: {
  summary: readonly string[]
  changed: boolean
  onOpen: () => void
}) {
  const said = useId()
  const count = summary.length
  return (
    <div className="flex">
      <Button
        variant="secondary"
        icon="filter"
        onClick={onOpen}
        aria-describedby={count > 0 ? said : undefined}
        className={
          changed ? 'border-brand-ink bg-brand-tint text-brand-ink' : undefined
        }
      >
        {ADJUST.title}
        {count > 0 && (
          <span aria-hidden="true" className="max-w-48 truncate tabular-nums">
            {ADJUST.changed(summary)}
          </span>
        )}
      </Button>
      {count > 0 && (
        <span id={said} className="sr-only">
          {ADJUST.offDefault(count)}
        </span>
      )}
    </div>
  )
}

/** Whether a filter the count leaves out is on: the count is "up to". */
const uncountedOn = (groups: readonly FilterGroup[], state: ListState) =>
  groups.some(
    (group) => group.uncounted === true && activeCount(state, group.id) > 0,
  )

/** The sections the jump row names: the filters and the people only
 * with a group of theirs. */
function jumpsOf(
  groups: SheetGroups,
  filters: boolean,
  apart: { similar: boolean; people: boolean },
) {
  const jumps = new Set<(typeof JUMPS)[number]>(['panel', 'constraints'])
  if (!apart.similar) jumps.add('similar')
  if (filters || groups.lists.length > 0) jumps.add('filters')
  if (!apart.people && groups.people.length > 0) jumps.add('people')
  return jumps
}

/** Whether the people's group shows out of the sheet. */
const peopleApart = (props: AdjustProps) => props.peopleIn !== undefined

/** The sheet's state: whether it is open, the list filters with what the
 * searches found, the form's data, the count of what the filters leave
 * and the groups as the sheet names them. */
function useAdjust({
  lists,
  initial,
  kind,
  count,
  onChange,
  show = false,
}: AdjustProps) {
  const [open, setOpen] = useOpen(show)
  const [state, setState] = useState(initial)
  const { learned, learn } = useLearned(state)
  const { form, data, setData, attach } = useFormData()
  const counted = useCallback(
    (now: ListState) => (count ?? countOn(kind))(now),
    [count, kind],
  )
  const left = useCount(state, open && Boolean(lists), counted)
  const groups = sheetGroups(
    lists ? listGroups(lists, state, learned) : [],
    data?.getAll('climas').map(String) ?? [],
    state,
    { moodGenres: lists?.moodGenres, kind, left },
  )
  const apply = (next: FilterState) => {
    setState(next)
    if (form.current === null) return
    const now = formDataWith(form.current, next)
    setData(now)
    onChange?.(now)
  }
  const sheet = { open, setOpen, state, learn, data, left, groups, apply }
  // `attach` is the ref of the box the form is found from.
  return { sheet, attach }
}

type SheetState = ReturnType<typeof useAdjust>['sheet']

/** The Painel's section: its réguas, then the tag picker. */
function PanelSection({
  sliders,
  tags,
  panel,
  live,
}: Pick<AdjustProps, 'sliders' | 'tags' | 'panel'> & { live: boolean }) {
  return (
    <AdjustSection
      id={ADJUST_IDS.panel}
      title={DJ_PANEL.title}
      lead={DJ_PANEL.lead}
    >
      {sliders.map((slider) => (
        <SliderRow
          key={slider.name}
          slider={slider}
          step={panel.steps[slider.name] ?? slider.defaultStep}
          onStep={panel.setStep}
        />
      ))}
      <TagPicker
        popular={tags.popular}
        chips={panel.chips}
        search={tags.search}
        live={live}
      />
    </AdjustSection>
  )
}

/** Filter groups as the sheet's controls: the people a section each, the
 * others a step under the filters' section. */
function GroupSections({
  groups,
  sheet,
}: {
  groups: readonly FilterGroup[]
  sheet: SheetState
}) {
  return groups.map((group) => (
    <FilterGroupSection
      key={group.id}
      group={group}
      filters={sheet.state}
      onChange={sheet.apply}
      onFound={sheet.learn}
      rank={group.id === 'people' ? 'section' : 'sub'}
    />
  ))
}

/** The sheet's sections, in its one scroll: the Painel, the filters,
 * "Parecido com", who made the film and the Restrições. Before the
 * JavaScript, the filters asked are the fields the form posts. */
function Sections({
  adjust,
  sheet,
  live,
}: {
  adjust: AdjustProps
  sheet: SheetState
  live: boolean
}) {
  const { groups, state } = sheet
  return (
    <div className="flex flex-col divide-y divide-line">
      <PanelSection
        sliders={adjust.sliders}
        tags={adjust.tags}
        panel={adjust.panel}
        live={live}
      />
      {(groups.lists.length > 0 || adjust.seenAndRating) && (
        <AdjustSection
          id={ADJUST_IDS.filters}
          title={ADJUST.filters}
          lead={live ? FILTER_SHEET.hint : undefined}
        >
          {adjust.seenAndRating}
          {groups.lists.length === 0 ? null : live ? (
            <div className="flex flex-col">
              <GroupSections groups={groups.lists} sheet={sheet} />
            </div>
          ) : (
            <FilterFields
              groups={groups.lists}
              filters={state}
              nameOf={nameOf}
            />
          )}
        </AdjustSection>
      )}
      {adjust.similar}
      {live
        ? !peopleApart(adjust) && (
            <GroupSections groups={groups.people} sheet={sheet} />
          )
        : activeCount(state, 'people') > 0 && (
            <FilterFields
              groups={groups.people}
              filters={state}
              nameOf={nameOf}
            />
          )}
      {adjust.constraints}
    </div>
  )
}

/** What the button says, and whether it is a change (#1424). */
function useLineOf(props: AdjustProps, sheet: SheetState) {
  const summary = summaryOf({
    steps: movedSteps(props.sliders, props.panel.steps),
    tags: tagsSummary(props.panel.chips.chips),
    similarLabels: props.similarLabels ?? [],
    state: sheet.state,
    label: labelIn(sheet.groups.all),
    data: sheet.data,
    apart: peopleApart(props),
    decadesApart: props.decadesIn !== undefined,
  })
  const changed = useChanged(
    summary,
    props.fromStart === true,
    sheet.data !== null,
  )
  return { summary, changed }
}

export function Adjust(given: AdjustProps) {
  const { lists, onChange } = given
  const live = useHydrated()
  const { sheet, attach } = useAdjust(given)
  const { open, setOpen, state, groups } = sheet
  // The discovery's steps in films of the list asked (#1424).
  const props = {
    ...given,
    sliders: withListSize(given.sliders, listSizeOf(sheet.data)),
  }
  const body = <Sections adjust={props} sheet={sheet} live={live} />
  const line = useLineOf(props, sheet)
  const jumps = JUMPS.filter((jump) =>
    jumpsOf(groups, props.seenAndRating !== undefined, {
      similar: props.similar === undefined,
      people: peopleApart(props),
    }).has(jump),
  )
  const current = useCurrentJump(jumps.join(' '), live && open)
  const portalRef = useCallback(
    (portal: HTMLDivElement | null) => {
      const form = portal?.closest('form')
      if (form) onChange?.(new FormData(form))
    },
    [onChange],
  )
  if (!live)
    return (
      <section
        id="ajustar"
        aria-label={ADJUST.title}
        className="scroll-mt-2xl rounded-card border border-rule bg-surface p-xl"
      >
        {!lists && <Hidden state={state} />}
        <h2 className="mb-xl font-display text-title">{ADJUST.title}</h2>
        {body}
      </section>
    )
  const close = () => setOpen(false)
  const onPanel = current.current === 'panel'
  return (
    <div ref={attach} className="flex flex-col gap-sm">
      <Hidden state={state} />
      <Line
        summary={line.summary}
        changed={line.changed}
        onOpen={() => setOpen(true)}
      />
      <Sheet
        open={open}
        onClose={close}
        title={ADJUST.title}
        size="full"
        footer={
          <Foot
            count={
              lists && !onPanel
                ? {
                    n: sheet.left,
                    noun: props.kind === 'show' ? SHOWS : FILMS,
                    upTo: uncountedOn(groups.all, state),
                  }
                : null
            }
            onClose={close}
          />
        }
      >
        <Jumps jumps={jumps} {...current} />
        {body}
      </Sheet>
      {given.decadesIn?.box &&
        createPortal(
          given.decadesIn.render({
            chosen: chosenDecades(state),
            choose: (decades) => sheet.apply(withDecades(state, decades)),
          }),
          given.decadesIn.box,
        )}
      {given.peopleIn &&
        createPortal(
          <div ref={portalRef} className="contents">
            <GroupSections groups={groups.people} sheet={sheet} />
          </div>,
          given.peopleIn,
        )}
    </div>
  )
}
