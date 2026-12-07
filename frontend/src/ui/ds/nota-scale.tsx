import { useId, type ReactNode } from 'react'
import { cx } from './cx'

// The 1 to 10 scale of a Nota (#990), in the design system: ten cells, two
// rows of five on the phone so each keeps its 44px target, one row once
// its own box has room for ten (a container query: the desktop's sheet is
// a phone's width). Her Nota is something she chose, so its cell is the velvet's
// (The Two Lights Rule), with the number in bold: never the colour alone.
// Each cell is named "Nota N" and the group says what the digits are.
//
// Two ways in. With `submit`, each cell is a submit button of the form
// around it, posting its number as that field: one tap rates, with or
// without the JavaScript. With `onRate`, a tap calls it.

const SCALE = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const

const CELL =
  'grid min-h-11 cursor-pointer place-items-center rounded-md border-(length:--border-width-stroke) font-ui text-control-m tabular-nums transition-colors duration-(--duration-state) ease-(--ease-house) disabled:cursor-default disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink'

const IDLE = 'border-line-strong bg-raised text-fg hover:border-fg'
const CHOSEN = 'border-brand bg-brand font-bold text-on-brand'

export function NotaScale({
  label = 'Nota de 1 a 10',
  hint,
  value = null,
  submit,
  onRate,
  disabled = false,
}: {
  /** The group's name, shown above the cells. */
  label?: string
  /** A line under the cells: what a tap does, the Nota she has now. */
  hint?: ReactNode
  /** The Nota pressed now. */
  value?: number | null
  /** The form field each cell posts its number as. */
  submit?: string
  onRate?: (n: number) => void
  disabled?: boolean
}) {
  const name = useId()
  const help = useId()
  return (
    <div
      role="group"
      aria-labelledby={name}
      aria-describedby={hint ? help : undefined}
      className="@container flex flex-col gap-2 font-ui text-fg"
    >
      <p id={name} className="text-title-s">
        {label}
      </p>
      <div className="grid grid-cols-5 gap-1.5 @min-[32rem]:grid-cols-10">
        {SCALE.map((n) => (
          <button
            key={n}
            type={submit ? 'submit' : 'button'}
            name={submit}
            value={submit ? String(n) : undefined}
            aria-label={`Nota ${n}`}
            aria-pressed={value === n}
            disabled={disabled}
            onClick={onRate ? () => onRate(n) : undefined}
            className={cx(CELL, value === n ? CHOSEN : IDLE)}
          >
            {n}
          </button>
        ))}
      </div>
      {hint && (
        <p id={help} className="text-caption text-fg-2">
          {hint}
        </p>
      )}
    </div>
  )
}
