import { cx } from './cx'
import type { TriState } from './filter-state'
import { Icon, InlineIcon } from './icons'
import type { ReactNode } from 'react'

// A chip (DESIGN.md, Card do filme): year, duration or genre on
// `surface-2`, Archivo 12px, tabular figures. A genre's chip is its name
// alone: the coloured dot of the old shelf is gone (#1213), since the room
// has two colours with a role each and a genre is neither.

export function Chip({ children }: { children: string }) {
  return (
    <span className="inline-flex items-center rounded-pill bg-surface-2 px-2.25 py-1.25 font-display text-chip text-ink tabular-nums">
      {children}
    </span>
  )
}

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

/** A field's label (DESIGN.md, Campos): Archivo 700 14px, with the hint in
 * the system's 14px `ink-2` beside it, over the field. With `error`, what
 * is wrong with the field, under it: ink with the alert icon (an error
 * takes no sticker colour); the field names it in `aria-describedby`. */
export function FieldLabel({
  label,
  hint,
  error,
  children,
}: {
  label: string
  hint?: string
  error?: { id: string; text: string }
  children: ReactNode
}) {
  return (
    <label className="flex flex-col gap-xs">
      <span className="font-display text-field-label">
        {label}
        {hint && (
          <>
            {' '}
            <span className="font-body font-normal text-ink-2">{hint}</span>
          </>
        )}
      </span>
      {children}
      {error && (
        <span
          id={error.id}
          className="flex items-start gap-2xs text-meta text-ink"
        >
          <InlineIcon name="alert" className="mt-px size-4 shrink-0" />
          {error.text}
        </span>
      )}
    </label>
  )
}
