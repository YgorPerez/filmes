import {
  useId,
  type InputHTMLAttributes,
  type Ref,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react'
import { Icon, type IconName } from './icons'
import { Input } from '../shadcn/input'
import { Label } from '../shadcn/label'
import { NativeSelect, NativeSelectOption } from '../shadcn/native-select'
import { Textarea } from '../shadcn/textarea'

// Fields (#986): a label always above, never a placeholder in its place; the hint under it, then the error, which
// says what is wrong and how to fix it, with the alert mark (never by colour alone). The box is 48px tall on the
// sunken tone, so a field is told from a button at a glance; the focus is one 2px ring of ink against the box, which
// a border alone did not make plain (#1044); not the velvet's border and ring, a double ring that read as the
// screen's action (#1458).
//
// The select is the browser's own `<select>`, dressed: on a phone it opens the system's picker, which every
// first-time visitor already knows how to use, scrolls a long list well and reads aloud right. A list of many values
// that can be several at once is not a select: it is a group of chips in the filter sheet. No screen draws a
// `<select>` of its own (#2828): `Select` brings the label, the hint and the error, and `NativeSelect` of
// `shadcn/native-select.tsx` is the box alone, for a label the screen draws or grouped options.
//
// The label, the input, the text area and the select are shadcn's (`shadcn/label.tsx`, `input.tsx`, `textarea.tsx`,
// `native-select.tsx`).

function Frame({
  id,
  label,
  hint,
  error,
  hideLabel = false,
  children,
}: {
  id: string
  label: string
  hint?: string
  error?: string
  hideLabel?: boolean
  children: React.ReactNode
}) {
  return (
    <div className="font-ui text-fg">
      <Label htmlFor={id} className={hideLabel ? 'sr-only m-0' : undefined}>
        {label}
      </Label>
      {children}
      {hint && !error && (
        <p id={`${id}-hint`} className="mt-1.5 text-caption text-fg-2">
          {hint}
        </p>
      )}
      {error && (
        <p
          id={`${id}-error`}
          className="mt-1.5 flex items-start gap-1 text-caption text-error"
        >
          <Icon name="alert" size={16} className="shrink-0" />
          {error}
        </p>
      )}
    </div>
  )
}

const describedBy = (id: string, hint?: string, error?: string) =>
  error ? `${id}-error` : hint ? `${id}-hint` : undefined

export function TextField({
  label,
  hint,
  error,
  icon,
  hideLabel,
  className,
  ...input
}: InputHTMLAttributes<HTMLInputElement> & {
  label: string
  /** Only for the screen reader: a search whose lens and placeholder
   * already say what it is. */
  hideLabel?: boolean
  hint?: string
  error?: string
  /** A drawn icon at the start (the search's lens). */
  icon?: IconName
  ref?: Ref<HTMLInputElement>
}) {
  const id = useId()
  return (
    <Frame
      id={id}
      label={label}
      hint={hint}
      error={error}
      hideLabel={hideLabel}
    >
      <div className="relative">
        {icon && (
          <Icon
            name={icon}
            size={20}
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-fg-2"
          />
        )}
        <Input
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, hint, error)}
          lens={icon !== undefined}
          className={className}
          {...input}
        />
      </div>
    </Frame>
  )
}

/** A few lines of free text (#990): what she thinks of a film. */
export function TextArea({
  label,
  hint,
  error,
  className,
  rows = 3,
  hideLabel,
  ...area
}: TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label: string
  /** Only for the screen reader: a row whose title already says it. */
  hideLabel?: boolean
  hint?: string
  error?: string
}) {
  const id = useId()
  return (
    <Frame
      id={id}
      label={label}
      hint={hint}
      error={error}
      hideLabel={hideLabel}
    >
      <Textarea
        id={id}
        rows={rows}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error)}
        className={className}
        {...area}
      />
    </Frame>
  )
}

export function Select({
  clearOnReselect = false,
  label,
  hint,
  error,
  options,
  className,
  ...select
}: SelectHTMLAttributes<HTMLSelectElement> & {
  clearOnReselect?: boolean
  label: string
  hint?: string
  error?: string
  options: readonly { value: string; label: string }[]
}) {
  const id = useId()
  return (
    <Frame id={id} label={label} hint={hint} error={error}>
      <NativeSelect
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error)}
        className={className}
        {...select}
      >
        {/* Native selects emit no change for the selected option. Keep its
            label in the closed control and offer a distinct reset action. */}
        {clearOnReselect && select.value && (
          <NativeSelectOption hidden value={select.value}>
            {options.find((o) => o.value === select.value)?.label}
          </NativeSelectOption>
        )}
        {options.map((o) => (
          <NativeSelectOption
            key={o.value}
            value={clearOnReselect && o.value === select.value ? '' : o.value}
          >
            {o.label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </Frame>
  )
}

/** One of a few choices, each a row of 44px or more with the browser's
 * own radio, in a `fieldset` named by its legend (the reason of a
 * Denúncia). For more than a handful, a `Select`. */
export function Choices({
  legend,
  name,
  options,
  required,
  onChange,
}: {
  legend: string
  name: string
  options: readonly { value: string; label: string }[]
  required?: boolean
  onChange?: (value: string) => void
}) {
  return (
    <fieldset className="font-ui text-fg">
      <legend className="mb-1.5 text-control-s">{legend}</legend>
      <div className="flex flex-col">
        {options.map((option) => (
          <label
            key={option.value}
            className="flex min-h-11 cursor-pointer items-center gap-3 text-body-m"
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              required={required}
              onChange={() => onChange?.(option.value)}
              className="size-5 accent-brand"
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
