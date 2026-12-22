import { useEffect, useState } from 'react'
import { Button } from './button'
import { TextField } from './field'
import { cx } from './cx'
import {
  FILTER_SHEET,
  activeCount,
  clearGroup,
  tapValue,
  setState,
  stateOf,
  type FilterState,
  type TriState,
  activeFilters,
} from './filter-state'
import { Notice } from './notice'
import { TriChip } from './chip'
import { Icon } from './icons'

// The filter sheet (#986, map #985): every list filter of a screen (genre, Clima, tag, country, language, decade,
// streaming service, prize, curated list, person) on the whole screen, as three-state chips. Several values at once
// in each group, each included or excluded; the footer's button says how many results the filters leave, live, and
// shows them, with the rule of the taps right over it, in view wherever she scrolled (#1040). "Limpar tudo" in the
// header, "Limpar" beside each group that has something on. A long group shows its first values and opens the rest in
// place. The chips carry no count of their own: one counted over the whole Catálogo disagreed with the button's,
// which counts the selection (#1040).

export type FilterOption = { value: string; label: string }

export type FilterGroup = {
  id: string
  title: string
  options: readonly FilterOption[]
  /** A line under the title: what the group counts, a source. */
  hint?: string
  /** A line under the chips about what is on: a genre excluded that the
   * night asked (#1424). */
  note?: string
  /** What a value's chip says when it is on, when the group's two states
   * are words of their own ("só leve", "nada de leve", #1294); the chip
   * then shows them in place of the strike. */
  stateLabel?: (label: string, state: 'include' | 'exclude') => string
  /** The count leaves the group out (the streaming services, asked film
   * by film): with a value on, the button says "até". */
  uncounted?: boolean
  /** A tap only marks and unmarks: no "excluded" state, where leaving a
   * value out means nothing (the services under Só o que temos, #1645). */
  includeOnly?: boolean
  selection?: 'include' | 'exclude'
  /** A group too large to list (people, tags): a field that finds values
   * as she types, shown as chips under it. */
  search?: {
    label: string
    find: (text: string) => Promise<readonly FilterOption[]>
  }
}

/** How long the search waits after the last key. */
const SEARCH_DELAY = 250

/** The values `find` gives for what she typed, the ones the group lists
 * left out; none under two letters. */
export function useFound(
  search: FilterGroup['search'],
  listed: readonly FilterOption[],
) {
  const [text, setText] = useState('')
  const [found, setFound] = useState<{
    text: string
    options: readonly FilterOption[]
  } | null>(null)
  const asked = text.trim()
  useEffect(() => {
    if (search === undefined || asked.length < 2) return
    const stale = new AbortController()
    const timer = setTimeout(() => {
      search.find(asked).then(
        (options) => {
          if (!stale.signal.aborted) setFound({ text: asked, options })
        },
        () => undefined,
      )
    }, SEARCH_DELAY)
    return () => {
      stale.abort()
      clearTimeout(timer)
    }
  }, [search, asked])
  const known = new Set(listed.map((o) => o.value))
  const shown = asked.length >= 2 && found?.text === asked ? found.options : []
  return { text, setText, found: shown.filter((o) => !known.has(o.value)) }
}

/** How many chips a long group shows before "Ver todos". */
export const GROUP_PREVIEW = 12

/** How a group stands where it is drawn: `group`, one of the Filtros
 * sheet's, an `h3` under the sheet's title; `sub`, a group inside a
 * section of Nova Sessão's Ajustar (#1157), an `h4` under the section's
 * `h3`; `section`, a group that is a section of Ajustar by itself (who
 * made the film), with a section's title and room (#1158). */
/** How many values of a group are on one side: included or excluded. */
const sideCount = (
  filters: FilterState,
  group: string,
  side: 'include' | 'exclude',
) => Object.values(filters[group] ?? {}).filter((on) => on === side).length

const RANKS = {
  group: { heading: 'h3', title: 'text-title-s', box: 'py-4 first:pt-0' },
  sub: { heading: 'h4', title: 'text-title-s', box: 'py-4 first:pt-0' },
  section: {
    heading: 'h3',
    title: 'scroll-mt-16 font-display text-title',
    box: 'py-8 first:pt-0 last:pb-0',
  },
} as const

export type GroupProps = {
  group: FilterGroup
  filters: FilterState
  onChange: (filters: FilterState) => void
  onFound?: (group: string, option: FilterOption) => void
}

/** A group's head: its title, how many values are on and "Limpar". */
function GroupHead({
  group,
  filters,
  onChange,
  id,
  rank,
}: GroupProps & { id: string; rank: keyof typeof RANKS }) {
  const { heading: Heading, title } = RANKS[rank]
  const on = activeCount(filters, group.id)
  return (
    <div className="mb-3 flex min-h-11 items-center gap-2">
      <Heading id={id} className={title}>
        {group.title}
      </Heading>
      {on > 0 && (
        <span className="text-caption text-fg-2">
          {FILTER_SHEET.groupCount(
            sideCount(filters, group.id, 'include'),
            sideCount(filters, group.id, 'exclude'),
          )}
        </span>
      )}
      {on > 0 && (
        <Button
          variant="quiet"
          className="ml-auto"
          onClick={() => onChange(clearGroup(filters, group.id))}
        >
          {FILTER_SHEET.clearGroup}
          <span className="sr-only"> {group.title}</span>
        </Button>
      )}
    </div>
  )
}

/** A group's search: the field, and what it found as chips under it. */
export function GroupSearch({
  group,
  filters,
  onChange,
  onFound,
  search,
}: GroupProps & { search: ReturnType<typeof useFound> }) {
  if (!group.search) return null
  return (
    <div className="mt-3 flex flex-col gap-2">
      <TextField
        type="search"
        icon="search"
        label={group.search.label}
        hideLabel
        placeholder={group.search.label}
        value={search.text}
        onChange={(event) => search.setText(event.target.value)}
      />
      {search.found.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {search.found.map((option) => (
            <TriChip
              key={option.value}
              label={option.label}
              state="none"
              onCycle={() => {
                onFound?.(group.id, option)
                onChange(tapValue(group, filters, option.value))
              }}
            />
          ))}
        </div>
      )}
    </div>
  )
}

/** A value's chip, in the group's words when it has its own. */
export function ValueChip({
  group,
  option,
  state,
  onCycle,
}: {
  group: FilterGroup
  option: FilterOption
  state: TriState
  onCycle: () => void
}) {
  const words =
    state === 'none' ? undefined : group.stateLabel?.(option.label, state)
  return (
    <TriChip
      label={words ?? option.label}
      state={state}
      strike={words === undefined}
      onCycle={onCycle}
    />
  )
}

/** The values a group shows: all of them, or, folded, the first ones and
 * any that is on, which stays in view. */
const shownOf = (group: FilterGroup, filters: FilterState, all: boolean) =>
  all
    ? group.options
    : group.options.filter(
        (o, i) =>
          i < GROUP_PREVIEW || stateOf(filters, group.id, o.value) !== 'none',
      )

/** One group of the sheet: its title, its chips and its search. On its own
 * in Nova Sessão's Ajustar sheet (#1157). */
export function FilterGroupSection({
  rank = 'group',
  ...props
}: GroupProps & { rank?: keyof typeof RANKS }) {
  const { group, filters, onChange } = props
  const [all, setAll] = useState(false)
  const search = useFound(group.search, group.options)
  const long = group.options.length > GROUP_PREVIEW
  const heading = `filtro-${group.id}`
  return (
    <section aria-labelledby={heading} className={RANKS[rank].box}>
      <GroupHead {...props} id={heading} rank={rank} />
      {group.hint && (
        <p className="-mt-2 mb-3 text-caption text-fg-2">{group.hint}</p>
      )}
      <div className="flex flex-wrap gap-2">
        {shownOf(group, filters, all || !long).map((option) => (
          <ValueChip
            key={option.value}
            group={group}
            option={option}
            state={stateOf(filters, group.id, option.value)}
            onCycle={() => onChange(tapValue(group, filters, option.value))}
          />
        ))}
      </div>
      {group.note && <Notice className="mt-3">{group.note}</Notice>}
      <GroupSearch {...props} search={search} />
      {long && (
        <Button
          variant="quiet"
          // On its own row: the words line up with the options (#1462).
          className="mt-2 -ml-2"
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {all
            ? FILTER_SHEET.showFewer
            : FILTER_SHEET.showAll(group.options.length)}
        </Button>
      )}
    </section>
  )
}

// The band over the results (#986): the "Filtros" button with how many are on, then each value that is on, in its
// state, so the filters followed stay in view while the results scroll. A tap on a value takes it out; the band
// scrolls sideways when it is long. The screen's filters that are no list's value (a minimum, a mark) come after them
// as `others`, each a chip that takes it out too (#1102): every filter on has a chip.

export type OtherChip = {
  readonly key: string
  readonly label: string
}

export function FilterBand({
  filters,
  labelOf,
  onChange,
  onOpen,
  count,
  others = [],
  onRemoveOther,
  button = true,
  inline = false,
}: {
  filters: FilterState
  /** The value's name, as the sheet shows it. */
  labelOf: (group: string, value: string) => string
  onChange: (filters: FilterState) => void
  onOpen: () => void
  /** How many filters the button says, when the screen filters more than
   * the band shows (a minimum, an order); the band's own when absent. */
  count?: number
  /** The other filters on, after the list's values. */
  others?: ReadonlyArray<OtherChip>
  onRemoveOther?: (key: string) => void
  /** The "Filtros" button first; without it, the screen opens the sheet
   * its own way (Explorar's Mais filtros, #1478), and the band is only
   * what is on, nothing when nothing is. */
  button?: boolean
  /** Its chips are items of the row it is in (Explorar's chip row,
   * #2715), with no box of their own. */
  inline?: boolean
}) {
  const on = count ?? activeCount(filters)
  const values = activeFilters(filters)
  if (!button && values.length === 0 && others.length === 0) return null
  return (
    <div
      className={
        inline
          ? 'contents font-ui'
          : '-mx-4 flex gap-2 overflow-x-auto px-4 py-2 font-ui [scrollbar-width:none]'
      }
    >
      {button && (
        <button
          type="button"
          onClick={onOpen}
          className={cx(
            'inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-t-seat-top rounded-b-seat-bottom border-(length:--border-width-stroke) px-3 text-control-s focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink',
            on > 0
              ? 'border-brand bg-brand-tint font-bold text-fg'
              : 'border-line-strong bg-raised text-fg',
          )}
        >
          <Icon name="filter" size={18} />
          Filtros
          {on > 0 && <span className="tabular-nums">· {on}</span>}
        </button>
      )}
      {values.map(({ group, value, state }) => {
        const label = labelOf(group, value)
        return (
          <button
            key={`${group}:${value}`}
            type="button"
            onClick={() => onChange(setState(filters, group, value, 'none'))}
            aria-label={`Tirar ${state === 'include' ? label : `sem ${label}`}`}
            className={cx(
              CHIP,
              state === 'include'
                ? CHIP_ON
                : 'border-excluded bg-excluded text-on-excluded',
            )}
          >
            <span
              className={cx(state === 'exclude' && 'line-through decoration-2')}
            >
              {label}
            </span>
            <Icon name="close" size={16} />
          </button>
        )
      })}
      {others.map(({ key, label }) => (
        <button
          key={key}
          type="button"
          onClick={() => onRemoveOther?.(key)}
          aria-label={`Tirar ${label}`}
          className={cx(CHIP, CHIP_ON)}
        >
          <span>{label}</span>
          <Icon name="close" size={16} />
        </button>
      ))}
    </div>
  )
}

const CHIP =
  'inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1 rounded-t-seat-top rounded-b-seat-bottom border-(length:--border-width-stroke) px-3 text-control-s focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink'

/** A filter that is on: the chosen look, never the action's full velvet. */
const CHIP_ON = 'border-brand bg-brand-tint text-fg'
