import type { PanelSlider, PopularTag } from '@filmes/engine'
import { useCallback, useId, useRef, useState, type ReactNode } from 'react'
import {
  SESSION_PARAMS,
  listFieldsOf,
  listQueryOf,
  type ListOptions,
  type ListState,
} from '#/content/list-filter-params'
import { readSessionFilterCount } from '#/content/sessions'
import type { TagAnswer } from '#/platform/catalog-search'
import { ADJUST } from './adjust.copy'
import { DJ_PANEL } from './dj-panel.copy'
import type { usePanel } from './dj-panel'
import { SliderRow } from './dj-panel-parts'
import { Button } from './ds/button'
import { FilterFields } from './ds/filter-fields'
import { FilterGroupSection, type FilterGroup } from './ds/filter-sheet'
import { FILTER_SHEET } from './ds/filter-sheet.copy'
import { activeCount, activeFilters, type FilterState } from './ds/filter-state'
import { Sheet } from './ds/sheet'
import { Skeleton } from './ds/skeleton'
import { Chip } from './kit/chip'
import { useHydrated } from './kit/fetch-form'
import { LIST_FILTERS } from './list-filters.copy'
import { labelIn, listGroups } from './list-filter-groups'
import { useCount, useLearned } from './list-filters'
import { durationOf, movedSteps } from './preset-summary'
import { limitsOf } from './request-limits'
import { SEED_GRID } from './seed-grid.copy'
import { tagsSummary } from './tag-chips'
import { TagPicker } from './tag-picker'

// "Ajustar" (#1157, map #1151): the one fold of Nova Sessão and Editar o
// pedido. A button, with what is off its default as chips beside it, opens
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

const nameOf = (group: string, side: 'include' | 'exclude') =>
  SESSION_PARAMS[group as keyof typeof SESSION_PARAMS][side]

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

/** The form around `Ajustar` and its data, read again at each change of
 * one of its fields. */
function useFormData() {
  const form = useRef<HTMLFormElement | null>(null)
  const [data, setData] = useState<FormData | null>(null)
  const attach = useCallback((node: HTMLElement | null) => {
    const around = node?.closest('form') ?? null
    form.current = around
    if (around === null) return
    const read = () => setData(new FormData(around))
    read()
    around.addEventListener('change', read)
    around.addEventListener('input', read)
    return () => {
      around.removeEventListener('change', read)
      around.removeEventListener('input', read)
    }
  }, [])
  return { form, data, setData, attach }
}

/** The count, the Regra and the Série na ordem off their defaults, which
 * the night on the bar does not say. */
function choicesOf(data: FormData): string[] {
  const text = (name: string) => {
    const value = data.get(name)
    return typeof value === 'string' ? value.trim() : ''
  }
  const count = Number(text('quantos'))
  const rule = text('regra') as keyof typeof ADJUST.rules
  const series = text('serie') as keyof typeof ADJUST.seriesOrders
  return [
    count > 0 ? ADJUST.listOf(count) : null,
    ADJUST.rules[rule] ?? null,
    ADJUST.seriesOrders[series] ?? null,
  ].filter((item): item is string => item !== null)
}

/** A section of the sheet: its title, then its fields. */
export function AdjustSection({
  title,
  lead,
  children,
}: {
  title: string
  lead?: string
  children: ReactNode
}) {
  const heading = useId()
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-xl">
      <div className="flex flex-col gap-xs">
        <h3 id={heading} className="font-display text-title">
          {title}
        </h3>
        {lead && <p className="text-meta text-ink-2">{lead}</p>}
      </div>
      {children}
    </section>
  )
}

/** The count over Pronto, at the sheet's foot. */
function Foot({
  count,
  noun,
  upTo,
  onClose,
}: {
  /** Undefined with no filters to count; null while it is counted. */
  count: number | null | undefined
  noun: { one: string; many: string; none?: string }
  upTo: boolean
  onClose: () => void
}) {
  return (
    <div className="flex flex-col gap-2">
      {count !== undefined && (
        <p aria-live="polite" className="text-center text-caption text-fg-2">
          {count === null ? (
            <>
              <span className="sr-only">{ADJUST.counting}</span>
              <Skeleton className="inline-block h-3 w-40 align-middle" />
            </>
          ) : (
            ADJUST.count(count, noun, upTo)
          )}
        </p>
      )}
      <Button size="lg" onClick={onClose}>
        {ADJUST.done}
      </Button>
    </div>
  )
}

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
   * sementes. */
  similar: ReactNode
  /** The films of the Parecido, by their labels, for the chips. */
  similarLabels?: readonly string[]
  /** The Restrições, the Regra and the Série na ordem. */
  constraints: ReactNode
  /** Something in the sheet asks to be seen (a refusal about one of its
   * fields, a search the page came back with): it opens. */
  show?: boolean
}

/** The groups of the sheet: the Climas said as the Session's (#1040), and
 * the people apart, a section of their own. */
function sheetGroups(
  groups: readonly FilterGroup[],
  picked: readonly string[],
) {
  const named = groups.map((group) =>
    group.id === 'moods'
      ? {
          ...group,
          title: LIST_FILTERS.sessionMoods,
          hint: LIST_FILTERS.sessionMoodsHint(picked),
        }
      : group.id === 'people'
        ? { ...group, title: ADJUST.people }
        : group,
  )
  return {
    all: named,
    lists: named.filter((group) => group.id !== 'people'),
    people: named.filter((group) => group.id === 'people'),
  }
}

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

/** What is off its default, a chip each: the Painel's steps, the tags,
 * the Parecido, each filter and the limits of the form's fields. */
function summaryOf({
  steps,
  tags,
  similarLabels,
  state,
  label,
  data,
}: {
  steps: readonly string[]
  tags: readonly string[]
  similarLabels: readonly string[]
  state: ListState
  label: (group: string, value: string) => string
  data: FormData | null
}): string[] {
  const filters = activeFilters(state).map((on) =>
    on.state === 'exclude'
      ? ADJUST.excluded(label(on.group, on.value))
      : label(on.group, on.value),
  )
  const fields = data
    ? [
        durationOf(undefined, Number(data.get('duracao-min'))),
        ...limitsOf(data, { withLists: false }),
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

/** The button and, beside it, what is off its default. */
function Line({
  summary,
  onOpen,
}: {
  summary: readonly string[]
  onOpen: () => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-sm">
      <Button variant="secondary" icon="filter" onClick={onOpen}>
        {ADJUST.title}
      </Button>
      {summary.length === 0 ? (
        <span className="text-meta text-ink-2">{ADJUST.allDefault}</span>
      ) : (
        summary.map((item) => <Chip key={item}>{item}</Chip>)
      )}
    </div>
  )
}

/** Whether a filter the count leaves out is on: the count is "up to". */
const uncountedOn = (groups: readonly FilterGroup[], state: ListState) =>
  groups.some(
    (group) => group.uncounted === true && activeCount(state, group.id) > 0,
  )

export function Adjust({
  sliders,
  tags,
  panel,
  lists,
  initial,
  kind,
  count,
  onChange,
  similar,
  similarLabels = [],
  constraints,
  show = false,
}: AdjustProps) {
  const live = useHydrated()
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
  )
  const apply = (next: FilterState) => {
    setState(next)
    if (form.current === null) return
    const now = formDataWith(form.current, next)
    setData(now)
    onChange?.(now)
  }
  const summary = summaryOf({
    steps: movedSteps(sliders, panel.steps),
    tags: tagsSummary(panel.chips.chips),
    similarLabels,
    state,
    label: labelIn(groups.all),
    data,
  })
  const section = (group: FilterGroup) => (
    <FilterGroupSection
      key={group.id}
      group={group}
      filters={state}
      onChange={apply}
      onFound={learn}
    />
  )
  const body = (
    <div className="flex flex-col gap-3xl">
      <AdjustSection title={DJ_PANEL.title} lead={DJ_PANEL.lead}>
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
      {groups.lists.length > 0 && (
        <AdjustSection
          title={ADJUST.filters}
          lead={live ? FILTER_SHEET.hint : undefined}
        >
          {live ? (
            <div className="divide-y divide-line">
              {groups.lists.map(section)}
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
      {similar}
      {live
        ? groups.people.map(section)
        : activeCount(state, 'people') > 0 && (
            <FilterFields
              groups={groups.people}
              filters={state}
              nameOf={nameOf}
            />
          )}
      {constraints}
    </div>
  )
  if (!live)
    return (
      <section
        id="ajustar"
        aria-label={ADJUST.title}
        className="scroll-mt-2xl rounded-card border border-rule bg-surface p-xl"
      >
        {!lists && <Hidden state={state} />}
        {body}
      </section>
    )
  const close = () => setOpen(false)
  return (
    <div ref={attach} className="flex flex-col gap-sm">
      <Hidden state={state} />
      <Line summary={summary} onOpen={() => setOpen(true)} />
      <Sheet
        open={open}
        onClose={close}
        title={ADJUST.title}
        size="full"
        footer={
          <Foot
            count={lists ? left : undefined}
            noun={kind === 'show' ? SHOWS : FILMS}
            upTo={uncountedOn(groups.all, state)}
            onClose={close}
          />
        }
      >
        {body}
      </Sheet>
    </div>
  )
}
