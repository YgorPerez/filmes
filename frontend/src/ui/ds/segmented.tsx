import { useId } from 'react'
import { cx } from './cx'

// The segmented control (#986): two to four choices of one kind, side by
// side, one always on (Filmes · Séries, Lista · Grade). It is a group of
// radios, so the arrows move between them and the screen reader says
// "1 de 2". The chosen one is lifted onto the raised surface with its name
// in the heavier weight, the rest sit in the sunken track.

export function Segmented<V extends string>({
  label,
  options,
  value,
  onChange,
  name,
  showLabel = false,
}: {
  /** What the choice is about, for the screen reader. */
  label: string
  /** Shows `label` above the track, as a field shows its label. */
  showLabel?: boolean
  options: readonly { value: V; label: string }[]
  value: V
  onChange: (value: V) => void
  /** The form field, when the choice goes in a form. */
  name?: string
}) {
  const fallback = useId()
  const labelId = useId()
  const group = (
    <div
      role="radiogroup"
      aria-label={showLabel ? undefined : label}
      aria-labelledby={showLabel ? labelId : undefined}
      className="inline-flex w-full rounded-md bg-sunken p-1 font-ui"
    >
      {options.map((o) => {
        const on = o.value === value
        return (
          <label
            key={o.value}
            className={cx(
              'flex min-h-10 flex-1 cursor-pointer items-center justify-center rounded-sm px-3 text-control-s transition-colors duration-(--duration-state) has-focus-visible:outline-2 has-focus-visible:outline-brand-ink',
              on ? 'bg-lifted font-bold text-fg' : 'text-fg-2 hover:text-fg',
            )}
          >
            <input
              type="radio"
              className="sr-only"
              name={name ?? fallback}
              value={o.value}
              checked={on}
              onChange={() => onChange(o.value)}
            />
            {o.label}
          </label>
        )
      })}
    </div>
  )
  if (!showLabel) return group
  return (
    <div className="font-ui text-fg">
      <p id={labelId} className="mb-1.5 text-control-s">
        {label}
      </p>
      {group}
    </div>
  )
}
