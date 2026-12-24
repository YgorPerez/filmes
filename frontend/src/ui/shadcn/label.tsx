import type { ComponentProps } from 'react'
import { cn } from './utils'

// shadcn's Label (#2747), from the CLI: a field's name, above it, in the
// room's small control type.

function Label({ className, ...props }: ComponentProps<'label'>) {
  return (
    <label
      data-slot="label"
      className={cn('mb-1.5 block text-control-s', className)}
      {...props}
    />
  )
}

export { Label }
