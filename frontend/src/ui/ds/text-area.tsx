import { useId, type TextareaHTMLAttributes } from 'react'
import { Textarea } from '../shadcn/textarea'
import { describedBy } from './described-by'
import { Frame } from './field-frame'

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
