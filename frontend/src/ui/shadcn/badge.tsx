import type { ComponentProps } from 'react'
import { cn } from './utils'

// shadcn's Badge (#2747), from the CLI (`pnpm --filter frontend shadcn add badge`), redrawn for the room as the chip of
// DESIGN.md (Card do filme): Archivo 12px on `surface-2`, tabular figures. A plain `<span>`, as the classic shadcn
// Badge is: Base UI's `useRender` would add its module to every page with a chip and nothing a chip uses.

function Badge({ className, ...props }: ComponentProps<'span'>) {
  return (
    <span
      data-slot="badge"
      className={cn(
        'inline-flex items-center rounded-pill bg-surface-2 px-2.25 py-1.25 font-display text-chip text-ink tabular-nums',
        className,
      )}
      {...props}
    />
  )
}

export { Badge }
