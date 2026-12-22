import { useEffect, useId, useRef, type ComponentProps } from 'react'
import { Input } from './shadcn/input'
import { Label } from './shadcn/label'
import { NativeSelect, NativeSelectOption } from './shadcn/native-select'

// The two fields only the Casas draw (#2836), with the label of `ds/field`.

/** A key or a password the page never shows again: once a post ends, the
 * field forgets it. */
export function SecretField({
  label,
  busy,
  ...input
}: ComponentProps<typeof Input> & { label: string; busy: boolean }) {
  const id = useId()
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!busy && field.current) field.current.value = ''
  }, [busy])
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        ref={field}
        type="password"
        required
        autoComplete="new-password"
        {...input}
      />
    </div>
  )
}

/** A select with no answer until she picks one (#938): the first Pessoa was
 * a guest a tap on "Pôr na Casa" put in without a choice. */
export function PickField({
  label,
  choose,
  options,
  className,
  ...select
}: ComponentProps<typeof NativeSelect> & {
  label: string
  /** The first line, which cannot be picked: "Escolha uma Pessoa". */
  choose: string
  options: readonly { value: string; label: string }[]
}) {
  const id = useId()
  return (
    <div className={className}>
      <Label htmlFor={id}>{label}</Label>
      <NativeSelect id={id} required defaultValue="" {...select}>
        <NativeSelectOption value="" disabled>
          {choose}
        </NativeSelectOption>
        {options.map((o) => (
          <NativeSelectOption key={o.value} value={o.value}>
            {o.label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </div>
  )
}
