import type { ComponentProps } from 'react'
import { FIELD_BOX } from '../ds/button-class'
import { cn } from './utils'

// shadcn's Input (#2747), from the CLI, in the room's field box (DESIGN.md,
// Campos): sunken, 48px tall, one ring of ink on focus. The plain `<input>`
// of shadcn's classic Input, not Base UI's: that one only adds the wiring of
// Base UI's Field, which no form here uses, and about 15 KB to each page.

function Input({
  className,
  lens = false,
  code,
  ...props
}: ComponentProps<'input'> & {
  /** Room at the start for a drawn icon (the search's lens). */
  lens?: boolean
  /** A join code, spaced and in capitals; `display` is the big one. */
  code?: 'text' | 'display'
}) {
  return (
    <input
      data-slot="input"
      className={cn(
        'block min-h-12 w-full',
        FIELD_BOX,
        lens && 'pl-10',
        code && 'tracking-widest uppercase',
        code === 'display' && 'text-display font-stretch-condensed',
        className,
      )}
      {...props}
    />
  )
}

export { Input }
