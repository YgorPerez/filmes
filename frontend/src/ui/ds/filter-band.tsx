import { Button } from './button'
import { cx } from './cx'
import { activeFilters, setState, type FilterState } from './filter-state'
import { Icon } from './icons'

// The band of what is on (#986), in the row over the results (#2715): each value that is on, in its state, so the
// filters stay in view while the results scroll. A tap on a value takes it out. The screen's filters that are no
// list's value (a minimum, a mark) come after them as `others`, each a chip that takes it out too (#1102).
// Amigos and the lists load it, so it stays apart from the groups' long lists and searches (#3420).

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
