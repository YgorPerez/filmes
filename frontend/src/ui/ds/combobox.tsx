import {
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
  useState,
} from 'react'
import { onDemand } from './on-demand'

// A field that opens a list under it as she types (#2745, spec #2709): shadcn's Combobox over Base UI's, which walks
// the options with the arrows, takes one with Enter or a tap and closes on Esc and a press outside; a second tap of
// the field closes it too, and Back (`dismiss.ts`). The screen keeps what was typed, what the list holds and whether
// it shows; this draws it. The catalog's search (`catalog-combobox.tsx`) and "Chamar mais alguém" are these.
//
// Base UI's part comes in a chunk of its own, asked for as the field renders: until it lands the field is a plain
// input of the same look that takes what she types, and the focus moves over with it.

export type ComboboxProps<T> = {
  /** The options, in the list's order, already chosen by what was typed. */
  items: readonly T[]
  keyOf: (item: T) => string
  /** The option's words, for the keys that look an option up. */
  textOf: (item: T) => string
  renderItem: (item: T) => ReactNode
  /** The list shows. */
  open: boolean
  onOpenChange: (open: boolean) => void
  inputValue: string
  onInputValueChange: (text: string) => void
  onPick: (item: T) => void
  /** The list's name for a screen reader. */
  listLabel: string
  /** A line inside the list, before the options ("Ninguém com esse nome"). */
  note?: ReactNode
  /** The first option is walked to as the list opens: Enter takes it. */
  autoHighlight?: boolean
  /** Hears the option the arrows or the pointer walk to. */
  onHighlight?: (item: T | undefined) => void
  inputRef?: Ref<HTMLInputElement>
  /** The field's own attributes (`id`, `className`, `placeholder`,
   * `onKeyDown`, `aria-describedby`…). */
  inputProps: InputHTMLAttributes<HTMLInputElement> &
    Readonly<Record<`data-${string}`, string | boolean | undefined>>
}

// Drawn at once when its module is in, and `preloadCombobox` brings it in
// sooner (the stories load it before each one draws, #2723).
const loaded = onDemand(
  async () => (await import('./overlay-parts')).LoadedCombobox,
)

export const preloadCombobox = loaded.preload

export function Combobox<T>(props: ComboboxProps<T>) {
  const { inputRef, inputProps, inputValue, onInputValueChange } = props
  const [focused, setFocused] = useState(false)
  return loaded.draw(
    true,
    { ...(props as ComboboxProps<unknown>), focused },
    <input
      {...inputProps}
      ref={inputRef}
      autoComplete="off"
      value={inputValue}
      onChange={(event) => onInputValueChange(event.target.value)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    />,
  )
}
