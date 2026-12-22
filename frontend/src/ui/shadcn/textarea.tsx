import type { ComponentProps } from 'react'
import { FIELD_BOX } from '../ds/button-class'
import { cn } from './utils'

// shadcn's Textarea (#2747), from the CLI, in the room's field box.

function Textarea({
  className,
  mono = false,
  ...props
}: ComponentProps<'textarea'> & {
  /** The fixed-width letters of code (the admin's SQL). */
  mono?: boolean
}) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        'block min-h-12 w-full resize-y py-3',
        FIELD_BOX,
        mono && 'font-mono',
        className,
      )}
      {...props}
    />
  )
}

export { Textarea }
