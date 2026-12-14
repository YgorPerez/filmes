import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import {
  SESSION_PARAMS,
  listFieldsOf,
  triName,
  type ListOptions,
  type ListState,
} from '#/content/list-filter-params'
import { ADJUST } from './adjust.copy'
import { FilterFields } from './ds/filter-fields'
import { FilterGroupSection, type FilterGroup } from './ds/filter-sheet'
import { FILTER_SHEET } from './ds/filter-sheet.copy'
import { clearGroup, type FilterState } from './ds/filter-state'
import { useHydrated } from './mutation-submit'
import { LIST_FILTERS } from './list-filters.copy'
import { listGroups } from './list-filter-groups'
import { useLearned } from './list-filters'

// The list filters of Pedir filme and Editar o pedido (#1531, map #1503):
// the Galeria's filter groups, each in a step of its own (the Climas' Só
// de and Nada de in Clima, the people in Parecido, the services in Onde
// assistir, the genres and decades in Gênero e época, country, language,
// prize and curated list in Origem e prêmios, the tags in Tags), with the
// Galeria's pieces, so a filter looks and works the same in both places.
// The Ajustar sheet that held them went away. One state holds every group
// and posts it once, as hidden fields under the names it always posted;
// before the JavaScript, each step's groups are the plain form's
// three-way fields.

const paramNames = Object.values(SESSION_PARAMS).flatMap((p) => [
  p.include,
  p.exclude,
])

const nameOf = (group: string) =>
  triName(SESSION_PARAMS, group as keyof typeof SESSION_PARAMS)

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

/** A section of a step: its title, then its fields; an `h3` under the
 * step's question. `id` is where a link lands. */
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
    <section
      id={id}
      aria-labelledby={heading}
      className="flex scroll-mt-16 flex-col gap-lg"
    >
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

/** The groups as the steps name them: the Climas said as the Session's
 * (#1040), the people as "Com um diretor ou ator?", and the services,
 * under Só o que temos, marked or not (#1645). */
function namedGroups(
  groups: readonly FilterGroup[],
  picked: readonly string[],
): FilterGroup[] {
  const named: Readonly<Record<string, Partial<FilterGroup>>> = {
    moods: {
      title: LIST_FILTERS.sessionMoods,
      hint: LIST_FILTERS.sessionMoodsHint(picked),
      stateLabel: LIST_FILTERS.sessionMoodOf,
    },
    people: { title: ADJUST.people },
    services: { title: ADJUST.services, includeOnly: true },
  }
  return groups.map((group) => ({ ...group, ...named[group.id] }))
}

export type RequestFiltersProps = {
  /** The list filters' options; none, what the request asked rides along
   * as it was. */
  lists?: ListOptions | null
  /** The list filters the request asks already. */
  initial: ListState
  /** The Climas the request asks, for the Climas' group hint. */
  moods?: readonly string[]
  /** The filters changed: the form's data with them (the night on the
   * bar, the summary's lines). */
  onChange?: (data: FormData) => void
}

/** The one state of the list filters, with what the searches found, and
 * the groups as the steps name them. `fields` posts it, inside the
 * form; `groups(ids)` draws some of the groups, where a step shows them. */
export function useRequestFilters({
  lists,
  initial,
  moods = [],
  onChange,
}: RequestFiltersProps) {
  const live = useHydrated()
  const [state, setState] = useState(initial)
  const { learned, learn } = useLearned(state)
  const form = useRef<HTMLFormElement | null>(null)
  const all = namedGroups(lists ? listGroups(lists, state, learned) : [], moods)
  // What the last change left, before the redraw: two changes in one
  // tap build on each other.
  const latest = useRef(state)
  useEffect(() => {
    latest.current = state
  }, [state])
  const apply = (next: FilterState) => {
    latest.current = next
    setState(next)
    if (form.current !== null) onChange?.(formDataWith(form.current, next))
  }
  /** Takes the values of `groups` out; nothing when none is on. */
  const clear = (groups: readonly string[]) => {
    const next = groups.reduce(
      (filters, group) => clearGroup(filters, group),
      latest.current,
    )
    if (groups.some((group) => latest.current[group] !== undefined)) apply(next)
  }
  // The hidden fields come with the hydration: the form's data is read
  // again once they are there, or the summary misses what a link asked.
  const changed = useRef(onChange)
  useEffect(() => {
    changed.current = onChange
  }, [onChange])
  useEffect(() => {
    if (live && lists && form.current !== null)
      changed.current?.(new FormData(form.current))
  }, [live, lists])
  const fields = (
    <div
      className="contents"
      ref={(node) => {
        form.current = node?.closest('form') ?? null
        const target = form.current
        if (!target || (!live && lists)) return
        const collect = ({ formData }: FormDataEvent) => {
          for (const [name, value] of listFieldsOf(state, SESSION_PARAMS))
            formData.append(name, value)
        }
        target.addEventListener('formdata', collect)
        return () => target.removeEventListener('formdata', collect)
      }}
    />
  )
  // The services' group has values to show (#1645).
  const services = all.some(
    (group) => group.id === 'services' && group.options.length > 0,
  )
  return { state, all, apply, clear, learn, live, fields, services }
}

export type RequestFilters = ReturnType<typeof useRequestFilters>

/** Some of the filter groups, by id, in a step: the Galeria's group with
 * its chips and search, or, before the JavaScript, the plain form's
 * three-way fields. A group the options do not have is left out. */
export function FilterGroups({
  filters,
  ids,
}: {
  filters: RequestFilters
  ids: readonly string[]
}) {
  const wanted = new Set(ids)
  const groups = filters.all.filter((group) => wanted.has(group.id))
  if (groups.length === 0) return null
  if (!filters.live)
    return (
      <FilterFields groups={groups} filters={filters.state} nameOf={nameOf} />
    )
  return (
    <div className="flex flex-col">
      <p className="mb-2 text-caption text-fg-2">
        {groups.every((group) => group.includeOnly)
          ? ADJUST.includeHint
          : FILTER_SHEET.hint}
      </p>
      {groups.map((group) => (
        <FilterGroupSection
          key={group.id}
          group={group}
          filters={filters.state}
          onChange={filters.apply}
          onFound={filters.learn}
          rank="sub"
        />
      ))}
    </div>
  )
}
