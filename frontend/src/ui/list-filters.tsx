import type { ListState } from '#/content/gallery-search'
import { FilterBand, type OtherChip } from './ds/filter-band'
import type { FilterGroup, FilterOption } from './ds/filter-sheet'
import {
  Suspense,
  useCallback,
  useEffect,
  useState,
  type ReactNode,
  type MouseEvent,
} from 'react'
import type { FilterState } from './ds/filter-state'
import { Toast, ToastRegion } from './ds/toast'
import { type Learned, ITEM_SEARCHES, labelIn } from './gallery-query'
import { LIST_FILTERS } from '@filmes/finder/filter-options'
import { AppLink } from './ds/button'
import { cx } from './ds/cx'

// What a screen with filters has over its results (#989, #3176): its header, the chips of what is on, where a tap takes
// a value out and the toast offers it back, and Filtros (`filter-panel.tsx`), read when she first opens it.

/** How long "Tirei X. Desfazer" stays (#1043). */
const TOAST_MS = 6000

/** The names she learned, and the items of the state with none yet,
 * looked up by their QID. */
export function useLearned(state: ListState) {
  const [learned, setLearned] = useState<Learned>({})
  const learn = useCallback(
    (group: string, option: FilterOption) =>
      setLearned((now) => ({
        ...now,
        [group]: { ...now[group], [option.value]: option.chip ?? option.label },
      })),
    [],
  )
  const unknown = Object.keys(ITEM_SEARCHES)
    .flatMap((group) =>
      Object.keys(state[group] ?? {})
        .filter((id) => learned[group]?.[id] === undefined)
        .map((id) => `${group}:${id}`),
    )
    .join(',')
  useEffect(() => {
    if (unknown === '') return
    const stale = new AbortController()
    const lookups = unknown.split(',').map(async (key) => {
      const [group, id] = key.split(':')
      if (!group || !id) return
      const found = await ITEM_SEARCHES[group]?.find(id)
      const item = found?.find((option) => option.value === id)
      return item && { group, item }
    })
    void Promise.allSettled(lookups).then((results) => {
      if (stale.signal.aborted) return
      for (const result of results)
        if (result.status === 'fulfilled' && result.value)
          learn(result.value.group, result.value.item)
    })
    return () => stale.abort()
  }, [unknown, learn])
  return { learned, learn }
}

type Removed<T> = { readonly label: string; readonly before: T }

/** A chip of a filter that is no list's value, and the state without it. */
type OtherFilterChip<T> = OtherChip & { readonly without: T }

/** How the page opens Filtros: on a filter's page, or on all of them. */
export type FilterPanelOpening = { start?: string }

type ListFilterProps<T> = {
  applied: T
  /** The groups of a state, which name the band's chips. */
  groups: (state: ListState) => readonly FilterGroup[]
  listOf: (value: T) => ListState
  withList: (value: T, state: ListState) => T
  /** Goes to the state without a chip she took out, or back to it. */
  onApply: (next: T) => void
  /** The filters on that are no list's value (#1102), each a chip in the
   * band, and the state without it. */
  others?: (value: T) => ReadonlyArray<OtherFilterChip<T>>
  /** The screen's header: `open` opens Filtros, or a filter's page of it;
   * `band`, the chips of what is on, for the end of its row (#2715). */
  opener: (open: (start?: string) => void, band: ReactNode) => ReactNode
  /** Filtros over what is applied, read as she first opens it (#3176). */
  panel: (opening: FilterPanelOpening) => ReactNode
}

/** What the toast says of the first value of `list` that `next` no longer
 * has; undefined when none went. */
function removedFrom(
  list: ListState,
  next: FilterState,
  label: (group: string, value: string) => string,
) {
  const gone = Object.entries(list).flatMap(([group, values]) =>
    Object.entries(values)
      .filter(([value]) => next[group]?.[value] === undefined)
      .map(([value, state]) => ({ group, value, state })),
  )[0]
  if (gone === undefined) return undefined
  const name = label(gone.group, gone.value)
  return gone.state === 'include'
    ? LIST_FILTERS.removed(name)
    : LIST_FILTERS.removedExcluded(name)
}

/** The band of what is on: a tap on a chip takes its value out, and
 * `onRemoved` hears what the toast says of it. */
function Band<T>({
  controls,
  onRemoved,
}: {
  controls: ListFilterProps<T>
  onRemoved: (label: string) => void
}) {
  const { applied, listOf, withList, onApply } = controls
  const list = listOf(applied)
  const label = labelIn(controls.groups(list))
  const otherChips = controls.others?.(applied) ?? []
  return (
    <FilterBand
      filters={list as FilterState}
      labelOf={label}
      onChange={(next) => {
        const gone = removedFrom(list, next, label)
        if (gone !== undefined) onRemoved(gone)
        onApply(withList(applied, next))
      }}
      others={otherChips}
      onRemoveOther={(key) => {
        const chip = otherChips.find((other) => other.key === key)
        if (chip === undefined) return
        onRemoved(
          chip.state === 'exclude'
            ? LIST_FILTERS.removedExcluded(chip.label)
            : LIST_FILTERS.removed(chip.label),
        )
        onApply(chip.without)
      }}
    />
  )
}

/** The screen's header with the band of what is on, and Filtros over them,
 * for the screen's own state `T` (the Galeria's query, Lançamentos'). */
export function ListFilterControls<T>(props: ListFilterProps<T>) {
  const { applied, onApply } = props
  const [removed, setRemoved] = useState<Removed<T> | null>(null)
  // Closed, it stays until the next opening, which starts from what is on.
  const [opening, setOpening] = useState<FilterPanelOpening & { n: number }>()
  const open = (start?: string) => {
    setRemoved(null)
    setOpening((last) => ({ start, n: (last?.n ?? 0) + 1 }))
  }
  return (
    <>
      {props.opener(
        open,
        <Band
          controls={props}
          onRemoved={(label) => setRemoved({ label, before: applied })}
        />,
      )}
      {opening && (
        <Suspense key={opening.n} fallback={null}>
          {props.panel({ start: opening.start })}
        </Suspense>
      )}
      <UndoToast
        removed={removed}
        onUndo={(before) => onApply(before)}
        onClose={() => setRemoved(null)}
      />
    </>
  )
}

/** The toast of the value a chip took out, with Desfazer. */
function UndoToast<T>({
  removed,
  onUndo,
  onClose,
}: {
  removed: Removed<T> | null
  onUndo: (before: T) => void
  onClose: () => void
}) {
  return (
    <ToastRegion>
      {removed && (
        <Toast
          key={removed.label}
          message={removed.label}
          action={LIST_FILTERS.undo}
          onAction={() => {
            onUndo(removed.before)
            onClose()
          }}
          onClose={onClose}
          closeAfter={TOAST_MS}
        />
      )}
    </ToastRegion>
  )
}

// The toggle triplo (#1543): a filter of three states right in the filter row, one tap each and no menu ("Tanto faz ·
// Já vi · Não vi"). Each state is a link, so a state is an address (a new tab opens it); with `go`, a tap stays on
// the page. The filter on has the chosen look of the row's other chips (#2830); the first state ("Tanto faz", the filter
// off) is only lifted. The state on is heavier and says so with `aria-current`, not by tone alone.

export type TriToggleOption = {
  readonly key: string
  readonly label: string
  readonly href: string
  readonly current: boolean
}

export function TriToggle({
  label,
  options,
  go,
  dense = false,
}: {
  /** What the filter is about, for the screen reader. */
  label: string
  /** Three states, the first the filter off. */
  options: readonly TriToggleOption[]
  /** Goes to the state `key` in place. */
  go?: (key: string) => void
  /** Narrower states, for a row that keeps one line on a phone (#1646). */
  dense?: boolean
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex shrink-0 rounded-t-seat-top rounded-b-seat-bottom border-(length:--border-width-stroke) border-line-strong bg-sunken font-ui"
    >
      {options.map((option, i) => (
        <AppLink
          key={option.key}
          href={option.href}
          aria-current={option.current ? 'true' : undefined}
          onClick={go && inPlace(go, option.key)}
          className={cx(
            'flex min-h-11 items-center rounded-t-seat-top rounded-b-seat-bottom border-(length:--border-width-stroke) text-control-s whitespace-nowrap no-underline transition-colors duration-(--duration-state) focus-visible:outline-2 focus-visible:outline-brand-ink',
            dense ? 'px-2' : 'px-3',
            !option.current && 'border-transparent text-fg-2 hover:text-fg',
            option.current &&
              (i === 0
                ? 'border-transparent bg-lifted font-bold text-fg'
                : 'border-brand bg-brand-tint font-bold text-fg'),
          )}
        >
          {option.label}
        </AppLink>
      ))}
    </div>
  )
}

/** A plain click goes in place; with a modifier key, the browser does
 * what it always does (a new tab, a new window). */
function inPlace(go: (key: string) => void, key: string) {
  return (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return
    event.preventDefault()
    go(key)
  }
}
