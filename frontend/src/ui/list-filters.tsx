import type { ListState } from '#/content/gallery-search'
import {
  type FilterGroup,
  type FilterOption,
  FilterBand,
  type OtherChip,
} from './ds/filter-sheet'
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useState,
  type ReactNode,
  type MouseEvent,
} from 'react'
import { activeCount, type FilterState } from './ds/filter-state'
import { Toast, ToastRegion } from './ds/toast'
import {
  LIST_FILTERS,
  type Learned,
  ITEM_SEARCHES,
  labelIn,
} from './gallery-query'
import { AppLink } from './ds/button'
import { cx } from './ds/cx'
import {
  back,
  CLOSED_FILTERS,
  openFacet,
  openFilters,
  type FilterNavigation,
} from '@filmes/finder/filter-navigation'
import { useBackLevels } from './ds/back-levels'

// The list filters of the Galeria and of Nova Sessão on the design system's sheet (#989, map #985): the groups from
// the engine's options, each value on or off in three states; a draft while the sheet is open, with the count of what
// it leaves asked as she taps (`count`, a beat after the last tap); the band of what is on over the results, where a
// tap takes a value out and the toast offers it back. The screen decides what applying does (an address, a form's
// hidden fields).

/** Where the filters are the two full screens, with `pages` (#2717). */
const PHONE = '(width < 900px)'

/** The phone's screens, read when she first opens them: Base UI's Dialog
 * stays out of the pages that never filter (#2717). */
const FilterPages = lazy(async () => ({
  default: (await import('./ds/filter-pages')).FilterPages,
}))

/** The sheet, read when she first opens it: Base UI's Dialog and the
 * segmented control stay out of the screens until then (#2747). */
const FilterSheet = lazy(async () => ({
  default: (await import('./ds/filter-sheet-panel')).FilterSheet,
}))

/** The history entries each level holds: Back pops one (#2717). */
const LEVELS = { closed: 0, facets: 1, facet: 2 } as const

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
        [group]: { ...now[group], [option.value]: option.label },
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
 * applied filters, closing drops the draft. */
function useFilterSheet<T>({
  applied,
  count,
}: {
  applied: T
  count: (draft: T) => Promise<number | null>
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
  }
}

type Removed<T> = { readonly label: string; readonly before: T }

/** A chip of a filter that is no list's value, and the state without it. */
type OtherFilterChip<T> = OtherChip & { readonly without: T }

type ListFilterProps<T> = {
  applied: T
  /** The groups of a state: the draft's while the sheet is open. */
  groups: (state: ListState) => readonly FilterGroup[]
  listOf: (value: T) => ListState
  withList: (value: T, state: ListState) => T
  count: (draft: T) => Promise<number | null>
  onApply: (next: T) => void
  onFound: (group: string, option: FilterOption) => void
  noun?: { one: string; many: string; none?: string }
  /** Rápidos, the row's quick filters over the draft (#2969); on the phone,
   * `openFacet` opens a facet's screen over it. */
  quick?: (
    draft: T,
    set: (next: T) => void,
    openFacet: (facet: string) => void,
  ) => ReactNode
  /** How many filters are on under Mais filtros. */
  more?: (value: T) => number
  /** Limpar: the state with every filter off; the lists' alone when
   * absent. */
  clear?: (draft: T) => T
  /** The sheet's other controls, over the draft. */
  extra?: (draft: T, set: (next: T) => void) => ReactNode
  /** How many filters the band's button says; the list's own when absent. */
  on?: (value: T) => number
  /** The filters on that are no list's value (#1102), each a chip in the
   * band, and the state without it. */
  others?: (value: T) => ReadonlyArray<OtherFilterChip<T>>
  /** The screen's own way to open the sheet, over the band (Explorar's
   * search row, #2715): the band then has no Filtros
   * button. `open` opens the sheet, or on a phone with `pages` straight
   * into a facet; `on`, how many filters are on. */
  opener?: (
    open: (facet?: string) => void,
    on: number,
    band?: ReactNode,
  ) => ReactNode
  /** On a phone, the two full screens of `FilterPages` (spec #2709 D7,
   * #2717), in place of the sheet. */
  pages?: boolean
  /** The chips of what is on go to the opener, at the end of its row
   * (Explorar's chip row, #2715), and not in a band of their own. */
  inline?: boolean
  /** The sheet's title and size: Explorar's sits in the middle. */
  sheet?: {
    title: string
    size: 'full' | 'center'
  }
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
  onOpen,
  onRemoved,
}: {
  controls: ListFilterProps<T>
  onOpen: () => void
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
      count={controls.on?.(applied) ?? activeCount(list)}
      onOpen={onOpen}
      button={controls.opener === undefined}
      onChange={(next) => {
        const gone = removedFrom(list, next, label)
        if (gone !== undefined) onRemoved(gone)
        onApply(withList(applied, next))
      }}
      others={otherChips}
      inline={controls.inline}
      onRemoveOther={(key) => {
        const chip = otherChips.find((other) => other.key === key)
        if (chip === undefined) return
        onRemoved(LIST_FILTERS.removed(chip.label))
        onApply(chip.without)
      }}
    />
  )
}

/** Which of the phone's levels shows (#2717), each a history entry Back
 * pops; none on a desktop or without `pages`. Applying waits for the
 * entries to go, so one Back from the new address comes back here. */
function useFilterLevels<T>(
  sheet: ReturnType<typeof useFilterSheet<T>>,
  pages: boolean,
  onApply: (next: T) => void,
) {
  const [navigation, setNavigation] = useState<FilterNavigation>(CLOSED_FILTERS)
  const navigate = (next: FilterNavigation) => {
    setNavigation(next)
    if (next.level === 'closed') sheet.close()
  }
  const leave = useBackLevels(LEVELS[navigation.level], () =>
    navigate(back(navigation)),
  )
  return {
    navigation: sheet.open ? navigation : CLOSED_FILTERS,
    paged: navigation.level !== 'closed',
    navigate,
    open: (facet?: string) => {
      if (pages && window.matchMedia(PHONE).matches)
        setNavigation(openFilters(facet))
      sheet.openSheet()
    },
    apply: () => {
      const next = sheet.draft
      navigate(CLOSED_FILTERS)
      leave(() => onApply(next))
    },
  }
}

/** Limpar over the draft, or none when it would take nothing off. */
function clearOf<T>(
  { listOf, withList, on, clear }: ListFilterProps<T>,
  sheet: ReturnType<typeof useFilterSheet<T>>,
) {
  const { draft, setDraft } = sheet
  const count = on ?? ((value: T) => activeCount(listOf(value)))
  const cleared = clear ? clear(draft) : withList(draft, {})
  if (count(cleared) === count(draft)) return undefined
  return () => setDraft(cleared)
}

/** What the sheet and the phone's screens both take, over the draft. */
function sharedProps<T>(
  props: ListFilterProps<T>,
  sheet: ReturnType<typeof useFilterSheet<T>>,
  onApply: () => void,
  openFacet: (facet: string) => void,
) {
  return {
    filters: props.listOf(sheet.draft) as FilterState,
    onChange: (next: FilterState) =>
      sheet.setDraft(props.withList(sheet.draft, next)),
    resultCount: sheet.count,
    noun: props.noun,
    onApply,
    onFound: props.onFound,
    title: props.sheet?.title,
    more: props.more?.(sheet.draft),
    onClear: clearOf(props, sheet),
    quick: props.quick?.(sheet.draft, sheet.setDraft, openFacet),
  }
}

/** The band over the results and the sheet, for the screen's own state
 * `T` (the Galeria's query, Nova Sessão's list state): `listOf` and
 * `withList` read and write its list filters, `extra` draws what else the
 * sheet edits. On a phone with `pages`, the two full screens in place of
 * the sheet. */
export function ListFilterControls<T>(props: ListFilterProps<T>) {
  const { applied, groups, listOf, onApply, extra } = props
  const sheet = useFilterSheet({ applied, count: props.count })
  const levels = useFilterLevels(sheet, props.pages === true, onApply)
  const [removed, setRemoved] = useState<Removed<T> | null>(null)
  // Once opened, the sheet stays in the page, closed, as every sheet does.
  const [opened, setOpened] = useState(false)
  if (sheet.open && !levels.paged && !opened) setOpened(true)
  const draftList = listOf(sheet.draft)
  const open = (facet?: string) => {
    setRemoved(null)
    levels.open(facet)
  }
  const band = (
    <Band
      controls={props}
      onOpen={() => open()}
      onRemoved={(label) => setRemoved({ label, before: applied })}
    />
  )
  const shared = sharedProps(
    props,
    sheet,
    () => {
      setRemoved(null)
      levels.apply()
    },
    (facet) => levels.navigate(openFacet(levels.navigation, facet)),
  )
  return (
    <>
      {props.opener?.(
        open,
        props.on?.(applied) ?? activeCount(listOf(applied)),
        props.inline ? band : undefined,
      )}
      {!props.inline && band}
      {levels.paged && (
        <Suspense fallback={null}>
          <FilterPages
            {...shared}
            navigation={levels.navigation}
            onNavigate={levels.navigate}
            groups={groups(draftList)}
            extra={extra?.(sheet.draft, sheet.setDraft)}
          />
        </Suspense>
      )}
      {opened && (
        <Suspense fallback={null}>
          <FilterSheet
            {...shared}
            open={sheet.open && !levels.paged}
            onClose={sheet.close}
            groups={groups(draftList)}
            extra={!levels.paged && extra?.(sheet.draft, sheet.setDraft)}
            size={props.sheet?.size}
          />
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
