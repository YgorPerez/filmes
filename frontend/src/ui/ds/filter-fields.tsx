import { cx } from './cx'
import { FILTER_FIELDS, FILTER_SHEET } from './filter-sheet.copy'
import {
  GROUP_PREVIEW,
  type FilterGroup,
  type FilterOption,
} from './filter-sheet'
import { stateOf, type FilterState } from './filter-state'
import { Icon } from './icons'

// The filter sheet's groups as plain form fields (#989, map #985), for the
// page before its script runs, or with none: each value is two checkboxes,
// include and exclude, whose fields are the group's two (`nameOf`), so a
// GET form sends `genero=Drama&sem-genero=Horror` as the sheet would. A
// long group shows its first values and the ones on, and the rest behind
// "Ver todos", a native disclosure. A group that only searches lists the
// values on.

/** One of the value's two boxes: a seat with its word, filled when on. */
function SeatBox({
  name,
  value,
  checked,
  side,
  label,
}: {
  name: string
  value: string
  checked: boolean
  side: 'include' | 'exclude'
  label: string
}) {
  return (
    <label
      className={cx(
        'inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1 rounded-t-seat-top rounded-b-seat-bottom border-(length:--border-width-stroke) border-line-strong px-2.5 text-caption has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand-ink',
        side === 'include'
          ? 'has-checked:border-brand has-checked:bg-brand has-checked:text-on-brand'
          : 'has-checked:border-excluded has-checked:bg-excluded has-checked:text-on-excluded',
      )}
    >
      <input
        type="checkbox"
        name={name}
        value={value}
        defaultChecked={checked}
        aria-label={
          side === 'include'
            ? FILTER_FIELDS.includeOf(label)
            : FILTER_FIELDS.excludeOf(label)
        }
        className="sr-only"
      />
      <Icon name={side === 'include' ? 'check' : 'exclude'} size={16} />
      <span aria-hidden="true">
        {side === 'include' ? FILTER_FIELDS.include : FILTER_FIELDS.exclude}
      </span>
    </label>
  )
}

function ValueRow({
  group,
  option,
  filters,
  nameOf,
}: {
  group: string
  option: FilterOption
  filters: FilterState
  nameOf: (group: string, side: 'include' | 'exclude') => string
}) {
  const state = stateOf(filters, group, option.value)
  return (
    <li className="flex items-center gap-2 py-1">
      <span className="min-w-0 flex-1 text-control-s">{option.label}</span>
      <SeatBox
        name={nameOf(group, 'include')}
        value={option.value}
        checked={state === 'include'}
        side="include"
        label={option.label}
      />
      <SeatBox
        name={nameOf(group, 'exclude')}
        value={option.value}
        checked={state === 'exclude'}
        side="exclude"
        label={option.label}
      />
    </li>
  )
}

export function FilterFields({
  groups,
  filters,
  nameOf,
}: {
  groups: readonly FilterGroup[]
  filters: FilterState
  /** The field of a group's included values, or of its excluded ones. */
  nameOf: (group: string, side: 'include' | 'exclude') => string
}) {
  return (
    <div className="flex flex-col font-ui text-fg">
      <p className="mb-2 text-caption text-fg-2">{FILTER_FIELDS.hint}</p>
      <div className="divide-y divide-line">
        {groups.map((group) => {
          const on = (o: FilterOption) =>
            stateOf(filters, group.id, o.value) !== 'none'
          const first = group.options.filter(
            (o, i) => i < GROUP_PREVIEW || on(o),
          )
          const rest = group.options.filter(
            (o, i) => i >= GROUP_PREVIEW && !on(o),
          )
          if (first.length === 0) return null
          const row = (option: FilterOption) => (
            <ValueRow
              key={option.value}
              group={group.id}
              option={option}
              filters={filters}
              nameOf={nameOf}
            />
          )
          return (
            <fieldset key={group.id} className="py-3">
              <legend className="mb-1 text-title-s">{group.title}</legend>
              {group.hint && (
                <p className="text-caption text-fg-2">{group.hint}</p>
              )}
              <ul>{first.map(row)}</ul>
              {rest.length > 0 && (
                <details className="group/all">
                  {/* The drawn chevron, not the browser's triangle (#1238). */}
                  <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 text-control-s text-brand-ink [&::-webkit-details-marker]:hidden">
                    {FILTER_SHEET.showAll(group.options.length)}
                    <Icon
                      name="chevronDown"
                      size={18}
                      className="shrink-0 group-open/all:rotate-180"
                    />
                  </summary>
                  <ul>{rest.map(row)}</ul>
                </details>
              )}
            </fieldset>
          )
        })}
      </div>
    </div>
  )
}
