import type {
  AwardOption,
  BrowseOption,
  BrowseService,
  CuratedListOption,
  PopularTag,
} from '@filmes/engine'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import {
  LIST_GROUPS,
  NOMINATED,
  type ListState,
} from '#/content/list-filter-params'
import { searchTagsFor } from '#/content/tag-search'
import { FilterBand } from './ds/filter-band'
import {
  FilterSheet,
  type FilterGroup,
  type FilterOption,
} from './ds/filter-sheet'
import { activeCount, type FilterState } from './ds/filter-state'
import { Toast, ToastRegion } from './ds/toast'
import { searchCatalog } from './kit/film-search'
import { LIST_FILTERS } from './list-filters.copy'

// The list filters of the Galeria and of Nova Sessão on the design
// system's sheet (#989, map #985): the groups from the engine's options,
// each value on or off in three states; a draft while the sheet is open,
// with the count of what it leaves asked as she taps (`count`, a beat
// after the last tap); the band of what is on over the results, where a
// tap takes a value out and the toast offers it back. The screen decides
// what applying does (an address, a form's hidden fields).

/** The values each group offers: the engine's, as the Galeria's options
 * give them. */
export type ListOptions = {
  readonly genres: readonly BrowseOption[]
  readonly moods: readonly string[]
  readonly countries: readonly BrowseOption[]
  readonly languages: readonly BrowseOption[]
  readonly services: readonly BrowseService[]
  readonly awards: readonly AwardOption[]
  readonly curatedLists: readonly CuratedListOption[]
  readonly tags: readonly PopularTag[]
}

/** The decades the sheet offers, the newest first. */
const DECADES = Array.from({ length: 11 }, (_, i) => 2020 - i * 10)

/** The names she learned since the page came: values a search found. */
type Learned = Readonly<Record<string, Readonly<Record<string, string>>>>

const findTags = async (text: string): Promise<FilterOption[]> => {
  const answer = await searchTagsFor(text)
  return 'found' in answer
    ? answer.found.map((tag) => ({
        value: tag.name,
        label: tag.label ?? tag.name,
      }))
    : []
}

const findPeople = async (text: string): Promise<FilterOption[]> => {
  const answer = await searchCatalog(text, 'people')
  return answer && 'found' in answer
    ? answer.found.people.map((p) => ({ value: p.id, label: p.label }))
    : []
}

const browse = (options: readonly BrowseOption[]): FilterOption[] =>
  options.map((o) => ({ value: o.id, label: o.label, count: o.films }))

/** What each group offers, before the values on are added. */
function offered(
  options: ListOptions,
): Record<(typeof LIST_GROUPS)[number], FilterOption[]> {
  return {
    genres: browse(options.genres),
    moods: options.moods.map((mood) => ({ value: mood, label: mood })),
    decades: DECADES.map((year) => ({
      value: String(year),
      label: LIST_FILTERS.decadeOf(year),
    })),
    services: options.services.map((s) => ({
      value: String(s.id),
      label: s.name,
    })),
    countries: browse(options.countries),
    languages: browse(options.languages),
    awards: options.awards.map((a) => ({
      value: a.id,
      label: a.label,
      count: a.won,
    })),
    curatedLists: options.curatedLists.map((l) => ({
      value: l.id,
      label: l.label,
      count: l.films,
    })),
    tags: options.tags.map((t) => ({
      value: t.name,
      label: t.label ?? t.name,
      count: t.films,
    })),
    people: [],
  }
}

/** A value's name when the group does not list it: one she found, an
 * award's nominees (an old link's `-indicado`), or the value itself. */
function nameOf(
  group: string,
  value: string,
  listed: readonly FilterOption[],
  learned: Learned,
): string {
  const found = listed.find((o) => o.value === value)?.label
  if (found !== undefined) return found
  if (learned[group]?.[value] !== undefined) return learned[group][value]
  if (group === 'awards' && value.endsWith(NOMINATED)) {
    const award = value.slice(0, -NOMINATED.length)
    return LIST_FILTERS.nominees(
      listed.find((o) => o.value === award)?.label ?? award,
    )
  }
  return value
}

/** The sheet's groups, each with the values on that it does not list (a
 * person, a tag found, an old link's value), so they show and can go. */
export function listGroups(
  options: ListOptions,
  state: ListState,
  learned: Learned = {},
  only: ReadonlyArray<(typeof LIST_GROUPS)[number]> = LIST_GROUPS,
): FilterGroup[] {
  const lists = offered(options)
  return only.map((group) => {
    const listed = lists[group]
    const missing = Object.keys(state[group] ?? {})
      .filter((value) => !listed.some((o) => o.value === value))
      .map((value) => ({
        value,
        label: nameOf(group, value, listed, learned),
      }))
    return {
      id: group,
      title: LIST_FILTERS.groups[group],
      options: [...missing, ...listed],
      ...(group === 'services' && { hint: LIST_FILTERS.servicesHint }),
      ...(group === 'tags' && {
        search: { label: LIST_FILTERS.findTag, find: findTags },
      }),
      ...(group === 'people' && {
        search: { label: LIST_FILTERS.findPerson, find: findPeople },
      }),
    }
  })
}

/** A value's name in the band, from the groups. */
export const labelIn =
  (groups: readonly FilterGroup[]) => (group: string, value: string) =>
    groups.find((g) => g.id === group)?.options.find((o) => o.value === value)
      ?.label ?? value

/** The names she learned, and the people of the state with none yet,
 * looked up by their QID. */
export function useLearned(state: ListState) {
  const [learned, setLearned] = useState<Learned>({})
  const learn = useCallback(
    (group: string, option: FilterOption) =>
      setLearned((now) => ({
        ...now,
        [group]: { ...now[group], [option.value]: option.label },
      })),
    [],
  )
  const unknown = Object.keys(state.people ?? {})
    .filter((id) => learned.people?.[id] === undefined)
    .join(',')
  useEffect(() => {
    if (unknown === '') return
    const stale = new AbortController()
    for (const id of unknown.split(','))
      findPeople(id).then(
        (found) => {
          const person = found.find((p) => p.value === id)
          if (!stale.signal.aborted && person) learn('people', person)
        },
        () => undefined,
      )
    return () => stale.abort()
  }, [unknown, learn])
  return { learned, learn }
}

/** How long the count waits after the last tap. */
const COUNT_DELAY = 300

/** The count of what the draft leaves, asked a beat after the last
 * change, while the sheet is open; null while it is on its way. The draft
 * goes by its JSON, so a draft equal to the last asks nothing; `count`
 * must keep its identity (a module's function, or `useCallback`). */
function useCount<T>(
  draft: T,
  open: boolean,
  count: (draft: T) => Promise<number | null>,
): number | null {
  const [counted, setCounted] = useState<{
    key: string
    n: number | null
  } | null>(null)
  const key = JSON.stringify(draft)
  useEffect(() => {
    if (!open) return
    const stale = new AbortController()
    const timer = setTimeout(() => {
      count(JSON.parse(key) as T).then(
        (n) => {
          if (!stale.signal.aborted) setCounted({ key, n })
        },
        () => {
          if (!stale.signal.aborted) setCounted({ key, n: null })
        },
      )
    }, COUNT_DELAY)
    return () => {
      stale.abort()
      clearTimeout(timer)
    }
  }, [key, open, count])
  return counted?.key === key ? counted.n : null
}

/** The sheet's draft of `applied` while it is open: opening copies the
 * applied filters, closing drops the draft, applying hands it over. */
export function useFilterSheet<T>({
  applied,
  count,
  onApply,
}: {
  applied: T
  count: (draft: T) => Promise<number | null>
  onApply: (next: T) => void
}) {
  const [draft, setDraft] = useState<T | null>(null)
  const open = draft !== null
  const shown = draft ?? applied
  const n = useCount(shown, open, count)
  return {
    open,
    draft: shown,
    count: n,
    setDraft: (next: T) => setDraft(next),
    openSheet: () => setDraft(applied),
    close: () => setDraft(null),
    apply: () => {
      if (draft !== null) onApply(draft)
      setDraft(null)
    },
  }
}

type Removed<T> = { readonly label: string; readonly before: T }

/** The band over the results and the sheet, for the screen's own state
 * `T` (the Galeria's query, Nova Sessão's list state): `listOf` and
 * `withList` read and write its list filters, `extra` draws what else the
 * sheet edits. */
export function ListFilterControls<T>({
  applied,
  groups,
  listOf,
  withList,
  count,
  onApply,
  onFound,
  noun,
  extra,
  on,
}: {
  applied: T
  /** The groups of the state the sheet shows: the draft's while open. */
  groups: (state: ListState) => readonly FilterGroup[]
  listOf: (value: T) => ListState
  withList: (value: T, state: ListState) => T
  count: (draft: T) => Promise<number | null>
  onApply: (next: T) => void
  onFound: (group: string, option: FilterOption) => void
  noun?: { one: string; many: string; none?: string }
  /** The sheet's other controls, over the draft. */
  extra?: (draft: T, set: (next: T) => void) => ReactNode
  /** How many filters the band's button says; the list's own when absent. */
  on?: (value: T) => number
}) {
  const sheet = useFilterSheet({ applied, count, onApply })
  const [removed, setRemoved] = useState<Removed<T> | null>(null)
  const list = listOf(applied)
  const bandGroups = groups(list)
  const label = labelIn(bandGroups)
  const draftList = listOf(sheet.draft)
  return (
    <>
      <FilterBand
        filters={list as FilterState}
        labelOf={label}
        count={on?.(applied) ?? activeCount(list)}
        onOpen={() => {
          setRemoved(null)
          sheet.openSheet()
        }}
        onChange={(next) => {
          const gone = Object.entries(list).flatMap(([group, values]) =>
            Object.entries(values)
              .filter(([value]) => next[group]?.[value] === undefined)
              .map(([value, state]) => ({ group, value, state })),
          )[0]
          if (gone !== undefined) {
            const name = label(gone.group, gone.value)
            setRemoved({
              label:
                gone.state === 'include'
                  ? LIST_FILTERS.removed(name)
                  : LIST_FILTERS.removedExcluded(name),
              before: applied,
            })
          }
          onApply(withList(applied, next))
        }}
      />
      <FilterSheet
        open={sheet.open}
        onClose={sheet.close}
        groups={groups(draftList)}
        filters={draftList as FilterState}
        onChange={(next) => sheet.setDraft(withList(sheet.draft, next))}
        resultCount={sheet.count}
        noun={noun}
        onApply={() => {
          setRemoved(null)
          sheet.apply()
        }}
        onFound={onFound}
        extra={extra?.(sheet.draft, sheet.setDraft)}
      />
      <ToastRegion>
        {removed && (
          <Toast
            message={removed.label}
            action={LIST_FILTERS.undo}
            onAction={() => {
              onApply(removed.before)
              setRemoved(null)
            }}
            onClose={() => setRemoved(null)}
          />
        )}
      </ToastRegion>
    </>
  )
}
