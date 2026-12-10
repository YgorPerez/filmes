import { cx } from './cx'
import type { TriState } from './filter-state'
import { Icon } from './icons'

// The three-state chip (#986), the design system's signature: a seat in a
// cinema's seat map. Free (nothing) is an outline; mine (included) is the
// chosen look of `chosen.ts`, the velvet outline on the light velvet,
// with a check (#1350); taken (excluded) is filled in the
// fg colour, with the no-entry mark and the name struck through. The three
// differ in fill, icon and line, never by colour alone. The shape is a
// seat: rounder on top than at the foot.

const TRI_STATE_WORDS: Record<TriState, string> = {
  include: 'incluído',
  exclude: 'excluído',
  none: '',
}

const LOOKS: Record<TriState, string> = {
  none: 'border-line-strong bg-raised text-fg hover:border-fg',
  include: 'border-brand bg-brand-tint text-fg',
  exclude: 'border-excluded bg-excluded text-on-excluded',
}

export function TriChip({
  label,
  state,
  onCycle,
  strike = true,
}: {
  label: string
  state: TriState
  onCycle: () => void
  /** The excluded name struck through; off when the label already says
   * it ("nada de leve"). */
  strike?: boolean
}) {
  return (
    <button
      type="button"
      data-state={state}
      onClick={onCycle}
      className={cx(
        'inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-t-seat-top rounded-b-seat-bottom border-(length:--border-width-stroke) px-3 font-ui text-control-s transition-[background-color,border-color,color] duration-(--duration-state) ease-(--ease-house) select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink',
        LOOKS[state],
      )}
    >
      {state === 'include' && <Icon name="check" size={16} />}
      {state === 'exclude' && <Icon name="exclude" size={16} />}
      <span
        className={cx(
          strike && state === 'exclude' && 'line-through decoration-2',
        )}
      >
        {label}
      </span>
      {state !== 'none' && (
        <span className="sr-only">, {TRI_STATE_WORDS[state]}</span>
      )}
    </button>
  )
}
