import type { ComponentProps } from 'react'
import { FIELD_BOX } from '../ds/button-class'
import { cn } from './utils'

// shadcn's Textarea (#2747), from the CLI, in the room's field box.

function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        'block min-h-12 w-full resize-y py-3',
        FIELD_BOX,
        className,
      )}
      {...props}
    />
  )
}

export { Textarea }
