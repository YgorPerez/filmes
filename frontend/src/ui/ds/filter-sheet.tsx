import { OPEN_VALUES, openValues } from '@filmes/finder/filter-navigation'
import { FILTER_LAYOUT_WORDS } from '@filmes/finder/filter-layout'
import { byLetter } from '@filmes/finder/long-list'
import { searchNotice, useTypedSearch } from '@filmes/finder/typed-search'
import { useState } from 'react'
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
import { SearchingChips } from './searching'
import { Icon } from './icons'

// A group of filters as three-state chips (#986, map #985), in Nova Sessão's Ajustar: several values at once, each
// included or excluded, with "Limpar" beside a group that has something on. A long group shows its first values and
// opens the rest in place. The chips carry no count of their own (#1040). Filtros itself is `filter-panel.tsx`.

export type FilterOption = {
  value: string
  label: string
  /** What the band's chip says, away from the group's title: "Lançados este
   * ano". */
  chip?: string
  /** The variants it joins (#3372), which a search finds too. */
  also?: readonly { value: string; label: string }[]
}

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
  /** A tap only marks and unmarks: no "excluded" state, where leaving a
   * value out means nothing (the services under Só o que temos, #1645). */
  includeOnly?: boolean
  /** A long list of names (#3372): Ver todos shows them by letter. */
  letters?: boolean
  /** A group too large to list (people, tags): a field that finds values
   * as she types, shown as chips under it. */
  search?: {
    label: string
    find: (text: string) => Promise<readonly FilterOption[]>
  }
}

/** The values `find` gives for what she typed, the ones in sight above
 * left out. */
function useFound(
  search: FilterGroup['search'],
  inSight: readonly FilterOption[],
) {
  const [text, setText] = useState('')
  const asked = text.trim()
  const { answer, searching } = useTypedSearch(asked, search?.find)
  const known = new Set(inSight.map((o) => o.value))
  const all = answer?.said === 'found' ? answer.found : []
  return {
    text,
    setText,
    searching,
    found: all.filter((o) => !known.has(o.value)),
    // One in sight above is found too.
    notice: searchNotice(answer, asked, all.length === 0),
  }
}

/** How many values of a group are on one side: included or excluded. */
const sideCount = (
  filters: FilterState,
  group: string,
  side: 'include' | 'exclude',
) => Object.values(filters[group] ?? {}).filter((on) => on === side).length

type GroupProps = {
  group: FilterGroup
  filters: FilterState
  onChange: (filters: FilterState) => void
  onFound?: (group: string, option: FilterOption) => void
  /** Said in the title's place, where the page already has the title. */
  instead?: string
}

/** A group's head: its title, how many values are on and "Limpar". */
function GroupHead({
  group,
  filters,
  onChange,
  instead,
  id,
}: GroupProps & { id: string }) {
  const on = activeCount(filters, group.id)
  return (
    <div className="-mt-2 mb-1 flex min-h-11 items-center gap-2">
      <h3 id={id} className={instead ? 'sr-only' : 'text-title-s'}>
        {group.title}
      </h3>
      {instead && <p className="text-caption text-fg-2">{instead}</p>}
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
function GroupSearch({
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
      <div className={search.text.trim() === '' ? undefined : 'min-h-control'}>
        {(search.searching || search.found.length > 0) && (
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
            {search.searching && <SearchingChips />}
          </div>
        )}
        <p
          role="status"
          className={search.notice ? 'text-body-m text-fg-2' : 'sr-only'}
        >
          {search.notice ?? (search.searching && FILTER_LAYOUT_WORDS.searching)}
        </p>
      </div>
    </div>
  )
}

/** A value's chip, in the group's words when it has its own. */
function ValueChip({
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

/** Values of a group as chips; each tap is a step of its cycle. */
function ValueChips({
  group,
  options,
  filters,
  onChange,
}: {
  group: FilterGroup
  options: readonly FilterOption[]
  filters: FilterState
  onChange: (filters: FilterState) => void
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((option) => (
        <ValueChip
          key={option.value}
          group={group}
          option={option}
          state={stateOf(filters, group.id, option.value)}
          onCycle={() => onChange(tapValue(group, filters, option.value))}
        />
      ))}
    </div>
  )
}

/** Ver todos os N under a long group: opens the rest in place. */
function AllButton({
  group,
  open,
  onToggle,
}: {
  group: FilterGroup
  open: boolean
  onToggle: () => void
}) {
  return (
    <Button
      variant="quiet"
      // On its own row: the words line up with the options (#1462).
      className="mt-2 -ml-2"
      aria-expanded={open}
      onClick={onToggle}
    >
      {open
        ? FILTER_SHEET.showFewer
        : FILTER_SHEET.showAll(group.options.length)}
    </Button>
  )
}

/** One group of a page of O que assistir? (#1157, #3191): its title, its chips and its search. */
export function FilterGroupSection(props: GroupProps) {
  const { group, filters, onChange } = props
  const [all, setAll] = useState(false)
  const long = group.options.length > OPEN_VALUES
  const byLetters = all && group.letters
  const shown =
    all && !byLetters
      ? group.options
      : openValues(
          group.options,
          (o) => stateOf(filters, group.id, o.value) !== 'none',
        )
  const search = useFound(group.search, shown)
  const heading = `filtro-${group.id}`
  return (
    <section aria-labelledby={heading} className="not-last:mb-5">
      <GroupHead {...props} id={heading} />
      {group.hint && (
        <p className="-mt-1 mb-3 text-caption text-fg-2">{group.hint}</p>
      )}
      <ValueChips
        group={group}
        options={shown}
        filters={filters}
        onChange={onChange}
      />
      {byLetters &&
        byLetter(group.options).map(([letter, options]) => (
          <fieldset key={letter} className="m-0 mt-4 min-w-0 border-0 p-0">
            <legend className="mb-2 p-0 text-control-s text-fg-2">
              <span className="sr-only">{group.title}, </span>
              {letter}
            </legend>
            <ValueChips
              group={group}
              options={options}
              filters={filters}
              onChange={onChange}
            />
          </fieldset>
        ))}
      {group.note && <Notice className="mt-3">{group.note}</Notice>}
      <GroupSearch {...props} search={search} />
      {long && (
        <AllButton group={group} open={all} onToggle={() => setAll(!all)} />
      )}
    </section>
  )
}

// The band of what is on (#986), in the row over the results (#2715): each value that is on, in its state, so the
// filters stay in view while the results scroll. A tap on a value takes it out. The screen's filters that are no
// list's value (a minimum, a mark) come after them as `others`, each a chip that takes it out too (#1102).

export type OtherChip = {
  readonly key: string
  readonly label: string
  /** One she takes out (the Top 250, #3173), drawn as a list's. */
  readonly state?: 'exclude' | 'single'
}

/** What a chip of the band says as it takes the filter out. */
const removeWords = (label: string, excluded: boolean) =>
  `Tirar ${excluded ? `sem ${label}` : label}`

/** A filter on, as a chip that takes it out. */
function BandChip({
  label,
  excluded,
  onRemove,
}: {
  label: string
  excluded: boolean
  onRemove: () => void
}) {
  return (
    <Button
      type="button"
      onClick={onRemove}
      aria-label={removeWords(label, excluded)}
      size="seat"
      selected={!excluded}
      excluded={excluded}
      className="shrink-0"
    >
      <span
        className={cx(
          'text-control-s',
          excluded && 'line-through decoration-2',
        )}
      >
        {label}
      </span>
      <Icon name="close" size={16} className="-ml-0.5" />
    </Button>
  )
}

export function FilterBand({
  filters,
  labelOf,
  onChange,
  others = [],
  onRemoveOther,
}: {
  filters: FilterState
  /** The value's name, as the sheet shows it. */
  labelOf: (group: string, value: string) => string
  onChange: (filters: FilterState) => void
  /** The other filters on, after the list's values. */
  others?: ReadonlyArray<OtherChip>
  onRemoveOther?: (key: string) => void
}) {
  return (
    <div className="contents font-ui">
      {activeFilters(filters).map(({ group, value, state }) => (
        <BandChip
          key={`${group}:${value}`}
          label={labelOf(group, value)}
          excluded={state === 'exclude'}
          onRemove={() => onChange(setState(filters, group, value, 'none'))}
        />
      ))}
      {others.map(({ key, label, state }) => (
        <BandChip
          key={key}
          label={label}
          excluded={state === 'exclude'}
          onRemove={() => onRemoveOther?.(key)}
        />
      ))}
    </div>
  )
}
