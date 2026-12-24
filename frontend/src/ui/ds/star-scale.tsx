import {
  useId,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import {
  HALVES,
  halfAt,
  nearestHalf,
  STAR_SCALE,
  starsLabel,
  starsText,
} from '@filmes/finder/stars'
import { cx } from './cx'
import { HalfStar } from './icons'
import { Option } from './option'

// The scale of a Nota in stars (#2939; DESIGN.md, Escala de nota) whose written form is `stars.tsx`. A Nota stays the stored
// 1 to 10 in and out, half a star each. Ten halves stand in one row, each at least 44px tall and named "4,5 de 5
// estrelas". Tapping a half gives it, dragging across the row gives the one she lifts on, and the arrows walk the
// halves. Hers is the velvet; the amber is a Nota prevista's (The Two Lights Rule).
//
// Three ways in, as the scale of ten it replaces. With `name`, the halves are radios of a form (`formValue` gives each
// one's value, `none` adds "sem nota"); with `onRate`, buttons that rate on a tap; with `submit`, the form's submit
// buttons, each posting its Nota as that field. On buttons an arrow only previews, and Enter gives the Nota.

type Common = {
  /** The group's name; "Nota em estrelas" by default. */
  label?: string
  /** False keeps the name for the screen reader, when the screen titles the scale itself. */
  showLabel?: boolean
  /** A line under the name. */
  hint?: ReactNode
  /** "não gostei" and "adorei" under the stars. */
  ends?: boolean
  /** The stars in the middle of a sheet of whole-width buttons, the digits
   * between the two ends (#2947). */
  centred?: boolean
}

type FieldProps = Common & {
  /** The form field the radios post. */
  name: string
  defaultValue?: number | null
  /** Each Nota's value in the form; the 1 to 10 by default. */
  formValue?: (rating: number) => string
  /** The "sem nota" option, posting ''; its words, or none. */
  none?: string
  required?: boolean
  onRate?: never
  submit?: never
}

type TapProps = Common & {
  onRate: (rating: number) => void
  /** Her Nota, 1 to 10. */
  value?: number | null
  disabled?: boolean
  name?: never
  submit?: never
}

type SubmitProps = Common & {
  /** The form field each half, a submit button, posts its Nota as. */
  submit: string
  /** Her Nota, 1 to 10. */
  value?: number | null
  disabled?: boolean
  name?: never
  onRate?: never
}

export type StarScaleProps = FieldProps | TapProps | SubmitProps

const ROW = 'star-scale relative grid touch-pan-y grid-cols-10 select-none'
const rowClass = (centred?: boolean) =>
  cx(
    ROW,
    centred
      ? 'w-full max-w-70'
      : // The first star's point stands on the page's margin, not its half's edge.
        '-ml-2 w-[calc(100%+8px)] max-w-82 pr-12',
  )

const HALF =
  'star-half h-control cursor-pointer rounded-sm outline-none focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-brand-ink has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-1 has-[:focus-visible]:outline-brand-ink disabled:cursor-default disabled:opacity-50'

const STEPS: Record<string, number> = {
  ArrowRight: 1,
  ArrowUp: 1,
  ArrowLeft: -1,
  ArrowDown: -1,
  Home: -10,
  End: 10,
}

/** The half's own control: its radio, or itself. */
const controlOf = (half: Element | undefined) =>
  half?.querySelector('input') ?? (half as HTMLElement | undefined)

/** What she points at, drags to or focuses, over the Nota given. */
function usePreview() {
  const [preview, setPreview] = useState<number | null>(null)
  const pressed = useRef<number | null>(null)
  const dragged = useRef(false)
  const at = (event: PointerEvent<HTMLElement>) => {
    const row = event.currentTarget
    const left = row.getBoundingClientRect().left
    const width =
      row.clientWidth - parseFloat(getComputedStyle(row).paddingRight)
    return halfAt(event.clientX - left, width)
  }
  const end = () => {
    pressed.current = null
    setPreview(null)
  }
  return {
    preview,
    handlers: {
      onPointerDown(event: PointerEvent<HTMLElement>) {
        if (!event.isPrimary || event.button !== 0) return
        dragged.current = false
        pressed.current = at(event)
      },
      onPointerMove(event: PointerEvent<HTMLElement>) {
        const half = at(event)
        if (
          pressed.current !== null &&
          half !== pressed.current &&
          !dragged.current
        ) {
          dragged.current = true
          event.currentTarget.setPointerCapture(event.pointerId)
        }
        if (dragged.current && pressed.current !== null) setPreview(half)
        else if (event.pointerType === 'mouse') setPreview(half)
      },
      onPointerUp(event: PointerEvent<HTMLElement>) {
        const drags = dragged.current && pressed.current !== null
        const half = at(event)
        const row = event.currentTarget
        end()
        if (drags) controlOf(row.children[half - 1])?.click()
      },
      onPointerCancel: end,
      onPointerLeave() {
        if (pressed.current === null) setPreview(null)
      },
      // The browser may send the drag's own click to the half it began on.
      onClickCapture(event: MouseEvent) {
        if (!event.isTrusted || event.detail === 0 || !dragged.current) return
        event.preventDefault()
        event.stopPropagation()
      },
      onBlur: () => setPreview(null),
    },
    show: setPreview,
  }
}

/** The previewed halves' marks (`star-scale.css`). */
const marks = (rating: number, preview: number | null) => ({
  'data-on': preview !== null && rating <= preview ? '' : undefined,
  'data-now': rating === preview ? '' : undefined,
})

/** A half's drawing, and its Nota in digits at the row's end while it is the one shown. */
function Face({ rating, centred }: { rating: number; centred?: boolean }) {
  const left = rating % 2 === 1
  return (
    <>
      <span className={cx('flex h-full items-center', left && 'justify-end')}>
        <HalfStar side={left ? 'left' : 'right'} className="h-9 w-full" />
      </span>
      <span
        aria-hidden="true"
        className={cx(
          'star-now absolute text-title-m text-fg tabular-nums',
          centred
            ? 'top-full left-1/2 -translate-x-1/2'
            : 'top-1/2 right-0 w-9 -translate-y-1/2 text-right',
        )}
      >
        {starsText(rating)}
      </span>
    </>
  )
}

function Radios({
  name,
  defaultValue,
  formValue = String,
  required,
  centred,
}: Pick<
  FieldProps,
  'name' | 'defaultValue' | 'formValue' | 'required' | 'centred'
>) {
  const { preview, handlers } = usePreview()
  const chosen = defaultValue == null ? null : nearestHalf(defaultValue)
  return (
    <div
      className={rowClass(centred)}
      data-preview={preview ?? undefined}
      {...handlers}
    >
      {HALVES.map((rating) => (
        <label
          key={rating}
          className={cx(HALF, 'grid *:col-start-1 *:row-start-1')}
          {...marks(rating, preview)}
        >
          <input
            type="radio"
            name={name}
            value={formValue(rating)}
            defaultChecked={chosen === rating}
            required={required}
            aria-label={starsLabel(rating)}
            // As big as its half: a screen reader's tap lands on the radio itself.
            className="size-full cursor-pointer appearance-none opacity-0"
          />
          <Face rating={rating} centred={centred} />
        </label>
      ))}
    </div>
  )
}

function Buttons({
  onRate,
  submit,
  value,
  disabled,
  centred,
}: Pick<TapProps, 'value' | 'disabled' | 'centred'> & {
  onRate?: (rating: number) => void
  submit?: string
}) {
  const { preview, handlers, show } = usePreview()
  const given = value == null ? null : nearestHalf(value)
  // One stop for Tab: her Nota, or the first half.
  const stop = given ?? 1
  function walk(event: KeyboardEvent<HTMLElement>, from: number) {
    const step = STEPS[event.key]
    if (step === undefined || event.altKey || event.ctrlKey || event.metaKey)
      return
    event.preventDefault()
    const row = event.currentTarget.parentElement
    controlOf(row?.children[nearestHalf(from + step) - 1])?.focus()
  }
  function focused(event: FocusEvent<HTMLElement>, rating: number) {
    if (event.currentTarget.matches(':focus-visible')) show(rating)
  }
  return (
    <div
      className={rowClass(centred)}
      data-preview={preview ?? undefined}
      {...handlers}
    >
      {HALVES.map((rating) => (
        <button
          key={rating}
          type={submit === undefined ? 'button' : 'submit'}
          name={submit}
          value={submit === undefined ? undefined : String(rating)}
          disabled={disabled}
          tabIndex={rating === stop ? 0 : -1}
          aria-label={starsLabel(rating)}
          aria-pressed={given === rating}
          onClick={onRate && (() => onRate(rating))}
          onKeyDown={(event) => walk(event, rating)}
          onFocus={(event) => focused(event, rating)}
          className={HALF}
          {...marks(rating, preview)}
        >
          <Face rating={rating} centred={centred} />
        </button>
      ))}
    </div>
  )
}

/** The ends of the scale, under the stars. */
function Ends({ centred }: { centred?: boolean }) {
  return (
    <div
      aria-hidden="true"
      className={cx(
        'flex w-full justify-between text-caption text-fg-2',
        centred ? 'max-w-70' : 'max-w-80 pr-12',
      )}
    >
      <span>{STAR_SCALE.low}</span>
      <span>{STAR_SCALE.high}</span>
    </div>
  )
}

/** The choice of no Nota, on the same field as the stars. */
function None({
  name,
  checked,
  children,
}: {
  name: string
  checked: boolean
  children: ReactNode
}) {
  return (
    <div className="flex pt-1">
      <Option type="radio" name={name} value="" defaultChecked={checked}>
        {children}
      </Option>
    </div>
  )
}

export function StarScale(props: StarScaleProps) {
  const id = useId()
  const {
    label = STAR_SCALE.label,
    showLabel = true,
    hint,
    ends = true,
    centred,
  } = props
  const nameClass = showLabel ? 'text-control-m text-fg' : 'sr-only'
  const hintLine = hint && <p className="text-caption text-fg-2">{hint}</p>
  if (props.name === undefined)
    return (
      <div
        role="group"
        aria-labelledby={id}
        className={cx('flex flex-col gap-1', centred && 'items-center')}
      >
        <span id={id} className={nameClass}>
          {label}
        </span>
        {hintLine}
        <Buttons
          onRate={props.onRate}
          submit={props.submit}
          value={props.value}
          disabled={props.disabled}
          centred={centred}
        />
        {ends && <Ends centred={centred} />}
      </div>
    )
  return (
    <fieldset
      className={cx('flex min-w-0 flex-col gap-1', centred && 'items-center')}
    >
      <legend className={nameClass}>{label}</legend>
      {hintLine}
      <Radios
        name={props.name}
        defaultValue={props.defaultValue}
        formValue={props.formValue}
        required={props.required}
        centred={centred}
      />
      {ends && <Ends centred={centred} />}
      {props.none !== undefined && (
        <None name={props.name} checked={props.defaultValue == null}>
          {props.none}
        </None>
      )}
    </fieldset>
  )
}
