import type { ChangeEvent, ReactNode } from 'react'
import { CHOSEN_CHECKED } from './button-class'
import { InlineIcon as Icon } from './icons'

// An option to mark: a 44px pill with a 1.5px `line-strong` outline, as the time chips and the
// free seat (#1353), on `raised`, in control-s; marked, the one chosen look (`ds/button-class.ts`, #1215, #1350): the
// velvet outline, 2px, on the light velvet, in ink and bold, with the 16px ✓ before the text. Here the option is a
// native checkbox or radio inside its label, so a plain form posts it, the keyboard and the screen reader get the
// real control, and the pill only draws its state (`has-checked`) and the focus ring of the input in it.
// `shape="seat"` is a filter's chip (`chip.tsx`), for a line of chips; it grows by the ✓ as that one does (#3191).
// `shape="row"` is the same option for a text too long for a pill (a Regra, a film): a 10px corner, and the text
// wraps. With `checked`, the page holds the state (the Cartaz's Clima chips) and `onChange` gets each tap. The option
// checked as the form's default (a "sem nota") has the same chosen look as any other (#1423).
//
// Marking never moves the row (#268): the marked pill has the same width as the unmarked one. Unmarked, 22px each
// side inside the 1.5px outline; marked, 9.5px each side inside the 2px one, around the ✓ (16px) and its 8px gap,
// which is the same 47px; and the text keeps the room of its bold weight in both (`MarkText`). The ✓ answers only to
// the option's own input (`group/option`), not to a checked control elsewhere in a `<details>` or a fieldset around
// it.

/** The padding of a markable pill: the room of the ✓ while unmarked. With
 * `aria-pressed` (a button) instead of a checked input, see `PRESSED_PILL` in
 * `button-class.ts`. */
const MARK_PILL = 'rounded-full px-5.5 has-checked:px-[9.5px]'

const SHAPES = {
  pill: MARK_PILL,
  seat: 'rounded-t-seat-top rounded-b-seat-bottom px-3',
  row: 'w-full rounded-md px-3 py-2 leading-snug',
} as const

/** The option's text with the width of its bold, marked weight kept in
 * both states: a hidden bold copy of a plain text, in `::after`, holds the
 * room without a second node for the screen reader or a query. */
export function MarkText({ children }: { children: ReactNode }) {
  if (typeof children !== 'string')
    return <span className="min-w-0">{children}</span>
  return (
    <span
      data-text={children}
      className="grid min-w-0 after:invisible after:h-0 after:font-bold after:content-[attr(data-text)]"
    >
      {children}
    </span>
  )
}

/** The ink a part of an option takes once the option is chosen: the
 * chip's own (ink on the light velvet, #1350) at 80%, never a grey of its
 * own (#1281). `CHOSEN_PART_TEXT` for a text, `CHOSEN_PART_LINE` for
 * a line around one (the DONO tag). */
export const CHOSEN_PART_TEXT =
  'group-has-checked/option:text-current group-has-checked/option:opacity-80'
export const CHOSEN_PART_LINE = 'group-has-checked/option:border-current'

/** A quieter line inside an option (the "padrão" of a choice, what a
 * visibility means): `fg-2` while unmarked, the chip's ink at 80% once
 * marked. */
export function OptionHint({ children }: { children: ReactNode }) {
  return (
    <span className={`font-normal text-fg-2 ${CHOSEN_PART_TEXT}`}>
      {children}
    </span>
  )
}

export function Option({
  type = 'checkbox',
  name,
  value = 'sim',
  defaultChecked,
  checked,
  onChange,
  required,
  shape = 'pill',
  children,
}: {
  type?: 'checkbox' | 'radio'
  name: string
  value?: string
  defaultChecked?: boolean
  checked?: boolean
  onChange?: (checked: boolean) => void
  /** The form does not post until one of the group is marked. */
  required?: boolean
  shape?: keyof typeof SHAPES
  children: ReactNode
}) {
  // The input covers the whole option, outline included, transparent: a
  // tap anywhere on it is a tap on the control itself, and the control
  // itself is the 44px of the pill (#277).
  const input = {
    name,
    value,
    required,
    ...(checked === undefined
      ? { defaultChecked }
      : {
          checked,
          onChange: (e: ChangeEvent<HTMLInputElement>) =>
            onChange?.(e.target.checked),
        }),
    className:
      'absolute -inset-0.5 m-0 size-[calc(100%+4px)] cursor-pointer opacity-0',
  }
  return (
    <label
      className={`group/option relative inline-flex min-h-control cursor-pointer items-center gap-2 border-(length:--border-width-stroke) border-line-strong bg-raised text-control-s text-fg select-none has-checked:border-2 ${CHOSEN_CHECKED} has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-ink ${SHAPES[shape]}`}
    >
      {type === 'radio' ? (
        <input type="radio" {...input} />
      ) : (
        <input type="checkbox" {...input} />
      )}
      <Icon
        name="check"
        className="hidden size-4 shrink-0 group-has-checked/option:block"
      />
      {shape === 'row' ? (
        <span className="min-w-0">{children}</span>
      ) : (
        <MarkText>{children}</MarkText>
      )}
    </label>
  )
}
