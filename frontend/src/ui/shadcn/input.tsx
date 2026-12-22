import { Input as InputPrimitive } from '@base-ui/react/input'
import type { ComponentProps } from 'react'
import { FIELD_BOX } from '../ds/button-class'
import { cn } from './utils'

// shadcn's Input (#2747), from the CLI, on Base UI's Input, in the room's
// field box (DESIGN.md, Campos): sunken, 48px tall, one ring of ink on focus.

function Input({
  className,
  lens = false,
  ...props
}: ComponentProps<'input'> & {
  /** Room at the start for a drawn icon (the search's lens). */
  lens?: boolean
}) {
  return (
    <InputPrimitive
      data-slot="input"
      className={cn(
        'block min-h-12 w-full',
        FIELD_BOX,
        lens && 'pl-10',
        className,
      )}
      {...props}
    />
  )
}

export { Input }
