import { cx } from './cx'
import {
  activeCount,
  activeFilters,
  setState,
  type FilterState,
} from './filter-state'
import { Icon } from './icons'

// The band over the results (#986): the "Filtros" button with how many are
// on, then each value that is on, in its state, so the filters followed
// stay in view while the results scroll. A tap on a value takes it out; the
// band scrolls sideways when it is long. The screen's filters that are no
// list's value (a minimum, a mark) come after them as `others`, each a chip
// that takes it out too (#1102): every filter on has a chip.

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
}) {
  const on = count ?? activeCount(filters)
  const values = activeFilters(filters)
  if (!button && values.length === 0 && others.length === 0) return null
  return (
    <div className="-mx-4 flex gap-2 overflow-x-auto px-4 py-2 font-ui [scrollbar-width:none]">
      {button && (
        <button
          type="button"
          onClick={onOpen}
          className={cx(
            'inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-sm border-(length:--border-width-stroke) px-3 text-control-s focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink',
            on > 0
              ? 'border-brand-ink bg-brand-tint text-brand-ink'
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
                ? 'bg-brand text-on-brand'
                : 'bg-excluded text-on-excluded',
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
          className={cx(CHIP, 'bg-brand text-on-brand')}
        >
          <span>{label}</span>
          <Icon name="close" size={16} />
        </button>
      ))}
    </div>
  )
}

const CHIP =
  'inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1 rounded-t-seat-top rounded-b-seat-bottom px-3 text-control-s focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink'
