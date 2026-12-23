import { useEffect, useId, useRef, type ComponentProps } from 'react'
import { Input } from './shadcn/input'
import { Label } from './shadcn/label'
import { NativeSelect, NativeSelectOption } from './shadcn/native-select'

// The fields only the Casas draw (#2836), with the label and the box of
// `ds/field`, whose own fields bring a hint and an error these do not have.

/** A label over an input that has to be filled. */
export function RequiredField({
  label,
  ...input
}: ComponentProps<typeof Input> & { label: string }) {
  const id = useId()
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} required {...input} />
    </div>
  )
}

/** A key or a password the page never shows again: once a post ends, the
 * field forgets it. */
export function SecretField({
  busy,
  ...field
}: ComponentProps<typeof RequiredField> & { busy: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!busy && input.current) input.current.value = ''
  }, [busy])
  return (
    <RequiredField
      ref={input}
      type="password"
      autoComplete="new-password"
      {...field}
    />
  )
}

/** A select. With `choose`, it has no answer until she picks one (#938): the
 * first Pessoa was a guest a tap on "Pôr na Casa" put in without a choice. */
export function PickField({
  label,
  choose,
  options,
  className,
  ...select
}: ComponentProps<typeof NativeSelect> & {
  label: string
  /** The first line, which cannot be picked: "Escolha uma Pessoa". */
  choose?: string
  options: readonly { value: string; label: string }[]
}) {
  const id = useId()
  return (
    <div className={className}>
      <Label htmlFor={id}>{label}</Label>
      <NativeSelect id={id} required defaultValue={choose && ''} {...select}>
        {choose && (
          <NativeSelectOption value="" disabled>
            {choose}
          </NativeSelectOption>
        )}
        {options.map((o) => (
          <NativeSelectOption key={o.value} value={o.value}>
            {o.label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </div>
  )
}
