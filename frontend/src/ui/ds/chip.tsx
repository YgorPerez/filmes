import { Badge } from '../shadcn/badge'
import { ShadcnButton } from '../shadcn/button'
import { cx } from './cx'
import { stateWord, type TriState } from '@filmes/finder/filter-cycle'
import { Icon, InlineIcon } from './icons'
import { Skeleton } from './skeleton'
import type { ReactNode } from 'react'

// A chip: year, duration or genre on `sunken`, in caption, tabular
// figures. A genre's chip is its name alone (#1213): the room has two
// colours with a role each and a genre is neither. It is shadcn's Badge (`shadcn/badge.tsx`).

export function Chip({ children }: { children: string }) {
  return <Badge>{children}</Badge>
}

// The three-state chip (#986), the design system's signature: a seat in a
// cinema's seat map. Free (nothing) is an outline; mine (included) is the
// chosen look of `chosen.ts`, the velvet outline on the light velvet,
// with a check (#1350); taken (excluded) is filled in the
// fg colour, with the no-entry mark and the name struck through. The three
// differ in fill, icon and line, never by colour alone. The shape is a
// seat: rounder on top than at the foot.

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
    <ShadcnButton
      type="button"
      data-state={state}
      onClick={onCycle}
      size="seat"
      selected={state === 'include'}
      excluded={state === 'exclude'}
    >
      {state === 'include' && <Icon name="check" size={16} />}
      {state === 'exclude' && <Icon name="exclude" size={16} />}
      <span
        className={cx(
          'text-control-s',
          strike && state === 'exclude' && 'line-through decoration-2',
        )}
      >
        {label}
      </span>
      {state !== 'none' && <span className="sr-only">{stateWord(state)}</span>}
    </ShadcnButton>
  )
}

/** The chips of a search on its way (#3370), as tall as the ones it brings,
 * in the row that takes them. */
export function SearchingChips() {
  return (
    <span data-searching className="contents">
      {['6rem', '8rem', '5rem', '7rem'].map((width) => (
        <Skeleton
          key={width}
          width={width}
          className="h-control rounded-t-seat-top rounded-b-seat-bottom"
        />
      ))}
    </span>
  )
}

/** A field's label (DESIGN.md, Campos): Archivo 700 14px, with the hint
 * on the line under it, over the field (#2990). With `error`, what
 * is wrong with the field, under it: ink with the alert icon (an error
 * takes no colour of its own); the field names it in `aria-describedby`. */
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
    <label className="flex flex-col gap-1.5">
      <span className="text-control-s leading-snug">
        {label}
        {hint && (
          <span className="mt-0.5 block text-caption text-fg-2">{hint}</span>
        )}
      </span>
      {children}
      {error && (
        <span
          id={error.id}
          className="flex items-start gap-1 text-caption text-fg"
        >
          <InlineIcon name="alert" className="mt-px size-4 shrink-0" />
          {error.text}
        </span>
      )}
    </label>
  )
}
