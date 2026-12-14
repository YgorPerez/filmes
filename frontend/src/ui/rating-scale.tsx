import { useId, type ReactNode } from 'react'
import { CHOSEN_CHECKED, CHOSEN_PRESSED } from './ds/chosen'
import { Option } from './ds/option'

const RATING_SCALE = {
  /** The group's name, unless the screen gives its own. */
  label: 'Nota de 1 a 10',
  /** Each option's name. */
  option: (n: number) => `Nota ${n}`,
  low: '1 · não gostei',
  high: 'adorei · 10',
  none: 'sem Nota',
} as const

// The one 1–10 scale of a Nota (#923; DESIGN.md, Escala de nota): Dar
// notas, the Diário, the film's page and Contar como foi give the same Nota
// through it. Ten cells, two rows of five on a phone so each keeps a 44px
// target, one row once its own box is 480px. The chosen cell is the velvet, in bold, the
// one chosen look of `ds/chosen.ts` (#1215), since the Nota is hers and
// amber is what the app thinks (#1035, Two Lights Rule). Every screen that
// asks a Nota uses this one, the Cartaz's Já vi and Como foi too (#1215). The
// group is named "Nota de 1 a 10" (or the screen's own words) and each cell
// "Nota N", so a screen reader hears what the digits are.
//
// Two ways in. With `name`, the cells are radios of a form that posts
// before the JavaScript (`formValue` gives each one's value, `none` adds the
// "sem Nota" option). With `onRate`, they are buttons that rate on a tap,
// `value` pressed. With `submit` (#970), they are the form's submit buttons,
// each posting its Nota as that field: one tap rates, with or without the
// JavaScript. A checked "sem Nota" takes the one chosen look, the velvet
// outline on the light velvet (#1350, #1423), and the filled velvet stays
// the screen's action.

const SCALE = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const

const CELL = `relative grid h-touch min-w-0 cursor-pointer place-items-center rounded-rail border-(length:--border-width-stroke) border-rule bg-surface font-display text-field-label text-ink tabular-nums transition-colors duration-(--duration-state) hover:border-ink disabled:cursor-default disabled:opacity-50 has-checked:border-2 aria-pressed:border-2 ${CHOSEN_CHECKED} ${CHOSEN_PRESSED} has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus`

/** Two rows of five until the scale's own box has room for ten 44px cells
 * (a container query: a Cartaz card or a sheet is narrower than the window). */
const GRID = 'grid grid-cols-5 gap-0.75 @min-[30rem]:grid-cols-10'

type Common = {
  /** The group's name; "Nota de 1 a 10" by default. */
  label?: string
  /** The name shown above the cells; false keeps it for the screen reader
   * only, when the screen titles the scale itself. */
  showLabel?: boolean
  /** A line under the name: the Nota she has now, and where from. */
  hint?: ReactNode
  /** "1 · não gostei" and "adorei · 10" under the cells. */
  ends?: boolean
}

type FieldProps = Common & {
  /** The form field the radios post. */
  name: string
  defaultValue?: number | null
  /** Each Nota's value in the form; the number by default. */
  formValue?: (n: number) => string
  /** The "sem Nota" option, posting ''; its words, or none. */
  none?: string
  required?: boolean
  onRate?: never
  submit?: never
}

type TapProps = Common & {
  /** A tap on a cell. */
  onRate: (n: number) => void
  /** The Nota pressed. */
  value?: number | null
  name?: never
  submit?: never
}

type SubmitProps = Common & {
  /** The form field each cell, a submit button, posts its Nota as. */
  submit: string
  /** The Nota pressed. */
  value?: number | null
  /** The form is posting. */
  disabled?: boolean
  name?: never
  onRate?: never
}

export type RatingScaleProps = FieldProps | TapProps | SubmitProps

/** The ends of the scale, which the cells' names already say; the
 * Galeria's rating strip shows them too (#1297). */
export function RatingEnds() {
  return (
    <div
      aria-hidden="true"
      className="flex justify-between text-meta text-fg-2"
    >
      <span>{RATING_SCALE.low}</span>
      <span>{RATING_SCALE.high}</span>
    </div>
  )
}

function Radios({
  name,
  defaultValue,
  formValue = String,
  required,
}: Pick<FieldProps, 'name' | 'defaultValue' | 'formValue' | 'required'>) {
  return (
    <div className="@container">
      <div className={GRID}>
        {SCALE.map((n) => (
          <label key={n} className={CELL}>
            <input
              type="radio"
              name={name}
              value={formValue(n)}
              defaultChecked={defaultValue === n}
              required={required}
              aria-label={RATING_SCALE.option(n)}
              className="absolute inset-0 m-0 size-full cursor-pointer opacity-0"
            />
            <span aria-hidden="true">{n}</span>
          </label>
        ))}
      </div>
    </div>
  )
}

function Buttons({
  onRate,
  submit,
  value,
  disabled,
}: {
  onRate?: (n: number) => void
  submit?: string
  value?: number | null
  disabled?: boolean
}) {
  return (
    <div className="@container">
      <div className={GRID}>
        {SCALE.map((n) => (
          <button
            key={n}
            type={submit === undefined ? 'button' : 'submit'}
            name={submit}
            value={submit === undefined ? undefined : String(n)}
            disabled={disabled}
            aria-label={RATING_SCALE.option(n)}
            aria-pressed={value === n}
            onClick={onRate && (() => onRate(n))}
            className={`${CELL} outline-none`}
          >
            <span aria-hidden="true">{n}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

export function RatingScale(props: RatingScaleProps) {
  const id = useId()
  const {
    label = RATING_SCALE.label,
    showLabel = true,
    hint,
    ends = true,
  } = props
  const nameClass = showLabel
    ? 'mb-xs font-display text-field-label'
    : 'sr-only'
  const hintLine = hint && <p className="text-meta text-fg-2">{hint}</p>
  if (props.onRate || props.submit !== undefined)
    return (
      <div role="group" aria-labelledby={id} className="flex flex-col gap-xs">
        <span id={id} className={nameClass}>
          {label}
        </span>
        {hintLine}
        <Buttons
          onRate={props.onRate}
          submit={props.submit}
          value={props.value}
          disabled={'disabled' in props ? props.disabled : undefined}
        />
        {ends && <RatingEnds />}
      </div>
    )
  return (
    <fieldset className="flex min-w-0 flex-col gap-xs">
      <legend className={nameClass}>{label}</legend>
      {hintLine}
      <Radios
        name={props.name}
        defaultValue={props.defaultValue}
        formValue={props.formValue}
        required={props.required}
      />
      {ends && <RatingEnds />}
      {props.none !== undefined && (
        <div className="flex flex-wrap gap-xs">
          <Option
            type="radio"
            name={props.name}
            value=""
            defaultChecked={
              props.defaultValue === null || props.defaultValue === undefined
            }
          >
            {props.none}
          </Option>
        </div>
      )}
    </fieldset>
  )
}
