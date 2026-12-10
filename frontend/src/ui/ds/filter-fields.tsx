import type { ReactNode } from 'react'
import { cx } from './cx'
import { FILTER_FIELDS } from './filter-sheet.copy'
import type { FilterGroup, FilterOption } from './filter-sheet'
import { stateOf, type FilterState, type TriState } from './filter-state'
import { Icon } from './icons'

// The filter sheet's groups as plain form fields (#989, map #985), for the
// page before its script runs, or with none. Each value is a three-way
// radio drawn as the sheet's tri-chip (#1294): the name is "tanto faz",
// the check includes, the no-entry mark excludes, and the whole seat
// takes the look of what is on. A value she never touched has no radio
// on and sends nothing; one she set sends `triName` + the value (`so`,
// `sem`, or empty), which `listStateOf` reads over the group's two
// fields. A group of more than `FOLD_AFTER` values sits in a native
// disclosure, open when one of its values is on. A group that only
// searches lists the values on.

/** How many values a group shows before it folds. */
export const FOLD_AFTER = 8

/** The look of the seat, by the radio that is on inside it. */
const SEAT = cx(
  'inline-flex min-h-11 items-stretch overflow-hidden rounded-t-seat-top rounded-b-seat-bottom border-(length:--border-width-stroke) border-line-strong bg-raised font-ui text-control-s text-fg',
  'has-[input[value=so]:checked]:border-brand has-[input[value=so]:checked]:bg-brand has-[input[value=so]:checked]:text-on-brand',
  'has-[input[value=sem]:checked]:border-excluded has-[input[value=sem]:checked]:bg-excluded has-[input[value=sem]:checked]:text-on-excluded',
)

const PART =
  'flex min-w-11 cursor-pointer items-center justify-center has-focus-visible:outline-2 has-focus-visible:-outline-offset-4 has-focus-visible:outline-current'

/** One way of the value's three: its radio, hidden, and what it shows. */
function Way({
  name,
  value,
  checked,
  label,
  className,
  children,
}: {
  name: string
  value: string
  checked: boolean
  label: string
  className?: string
  children: ReactNode
}) {
  return (
    <label className={cx(PART, className)}>
      <input
        type="radio"
        name={name}
        value={value}
        defaultChecked={checked}
        aria-label={label}
        className="sr-only"
      />
      {children}
    </label>
  )
}

function ValueSeat({
  group,
  option,
  state,
  name,
}: {
  group: FilterGroup
  option: FilterOption
  state: TriState
  name: string
}) {
  const said = (side: 'include' | 'exclude') =>
    group.stateLabel?.(option.label, side) ??
    (side === 'include'
      ? FILTER_FIELDS.includeOf(option.label)
      : FILTER_FIELDS.excludeOf(option.label))
  return (
    <fieldset className={SEAT}>
      <legend className="sr-only">{option.label}</legend>
      <Way
        name={name}
        value=""
        checked={false}
        label={FILTER_FIELDS.anyOf(option.label)}
        className="px-3 has-[~label>input[value=sem]:checked]:line-through"
      >
        <span aria-hidden="true">{option.label}</span>
      </Way>
      <Way
        name={name}
        value="so"
        checked={state === 'include'}
        label={said('include')}
        className="border-l border-current/25"
      >
        <Icon name="check" size={16} />
      </Way>
      <Way
        name={name}
        value="sem"
        checked={state === 'exclude'}
        label={said('exclude')}
        className="border-l border-current/25"
      >
        <Icon name="exclude" size={16} />
      </Way>
    </fieldset>
  )
}

function GroupFields({
  group,
  filters,
  nameOf,
}: {
  group: FilterGroup
  filters: FilterState
  nameOf: (group: string) => string
}) {
  const on = group.options.filter(
    (o) => stateOf(filters, group.id, o.value) !== 'none',
  ).length
  const seats = (
    <div className="flex flex-wrap gap-2 pt-2">
      {group.options.map((option) => (
        <ValueSeat
          key={option.value}
          group={group}
          option={option}
          state={stateOf(filters, group.id, option.value)}
          name={`${nameOf(group.id)}${option.value}`}
        />
      ))}
    </div>
  )
  const hint = group.hint && (
    <p className="text-caption text-fg-2">{group.hint}</p>
  )
  if (group.options.length <= FOLD_AFTER)
    return (
      <fieldset className="py-3">
        <legend className="mb-1 text-title-s">{group.title}</legend>
        {hint}
        {seats}
      </fieldset>
    )
  return (
    <details className="group/all py-1" open={on > 0}>
      {/* The drawn chevron, not the browser's triangle (#1238). */}
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
        <span className="text-title-s">{group.title}</span>
        <span className="text-caption text-fg-2">
          {FILTER_FIELDS.folded(group.options.length, on)}
        </span>
        <Icon
          name="chevronDown"
          size={18}
          className="ms-auto shrink-0 group-open/all:rotate-180"
        />
      </summary>
      <fieldset className="pb-3">
        <legend className="sr-only">{group.title}</legend>
        {hint}
        {seats}
      </fieldset>
    </details>
  )
}

export function FilterFields({
  groups,
  filters,
  nameOf,
}: {
  groups: readonly FilterGroup[]
  filters: FilterState
  /** The start of a value's three-way field (`triName`): the value's
   * own field is it and the value. */
  nameOf: (group: string) => string
}) {
  return (
    <div className="flex flex-col font-ui text-fg">
      <p className="mb-2 text-caption text-fg-2">{FILTER_FIELDS.hint}</p>
      <div className="divide-y divide-line">
        {groups
          .filter((group) => group.options.length > 0)
          .map((group) => (
            <GroupFields
              key={group.id}
              group={group}
              filters={filters}
              nameOf={nameOf}
            />
          ))}
      </div>
    </div>
  )
}
