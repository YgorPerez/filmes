import { useCallback, useEffect, useState, type ReactNode } from 'react'
import type { ListState } from '#/content/list-filter-params'
import { FilterBand, type OtherChip } from './ds/filter-band'
import {
  FilterSheet,
  type FilterGroup,
  type FilterOption,
} from './ds/filter-sheet'
import { activeCount, type FilterState } from './ds/filter-state'
import { Toast, ToastRegion } from './ds/toast'
import { findPeople, type Learned } from './list-filter-groups'
import { LIST_FILTERS } from './list-filters.copy'

// The list filters of the Galeria and of Nova Sessão on the design
// system's sheet (#989, map #985): the groups from the engine's options,
// each value on or off in three states; a draft while the sheet is open,
// with the count of what it leaves asked as she taps (`count`, a beat
// after the last tap); the band of what is on over the results, where a
// tap takes a value out and the toast offers it back. The screen decides
// what applying does (an address, a form's hidden fields).

/** A value's name in the band, from the groups. */
const labelIn =
  (groups: readonly FilterGroup[]) => (group: string, value: string) =>
    groups.find((g) => g.id === group)?.options.find((o) => o.value === value)
      ?.label ?? value

/** How long "Tirei X. Desfazer" stays (#1043). */
const TOAST_MS = 6000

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
function useFilterSheet<T>({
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

/** A chip of a filter that is no list's value, and the state without it. */
export type OtherFilterChip<T> = OtherChip & { readonly without: T }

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
  use,
  onOpen,
  others,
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
  /** The sheet fills a form: its button says "Usar filtros". */
  use?: boolean
  /** The sheet opens: the screen reads what it shows beside it. */
  onOpen?: () => void
  /** The filters on that are no list's value (#1102), each a chip in the
   * band, and the state without it. */
  others?: (value: T) => ReadonlyArray<OtherFilterChip<T>>
}) {
  const sheet = useFilterSheet({ applied, count, onApply })
  const [removed, setRemoved] = useState<Removed<T> | null>(null)
  const list = listOf(applied)
  const bandGroups = groups(list)
  const label = labelIn(bandGroups)
  const draftList = listOf(sheet.draft)
  const otherChips = others?.(applied) ?? []
  return (
    <>
      <FilterBand
        filters={list as FilterState}
        labelOf={label}
        count={on?.(applied) ?? activeCount(list)}
        onOpen={() => {
          setRemoved(null)
          onOpen?.()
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
        others={otherChips}
        onRemoveOther={(key) => {
          const chip = otherChips.find((other) => other.key === key)
          if (chip === undefined) return
          setRemoved({
            label: LIST_FILTERS.removed(chip.label),
            before: applied,
          })
          onApply(chip.without)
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
        use={use}
        extra={extra?.(sheet.draft, sheet.setDraft)}
      />
      <ToastRegion>
        {removed && (
          <Toast
            key={removed.label}
            message={removed.label}
            action={LIST_FILTERS.undo}
            onAction={() => {
              onApply(removed.before)
              setRemoved(null)
            }}
            onClose={() => setRemoved(null)}
            closeAfter={TOAST_MS}
          />
        )}
      </ToastRegion>
    </>
  )
}
