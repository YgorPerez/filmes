import type { ComponentProps } from 'react'
import { cn } from './utils'

// shadcn's Badge (#2747), from the CLI (`pnpm --filter frontend shadcn add badge`), redrawn for the room as a
// chip: caption on `sunken`, tabular figures. A plain `<span>`, as the classic shadcn
// Badge is: Base UI's `useRender` would add its module to every page with a chip and nothing a chip uses.

function Badge({ className, ...props }: ComponentProps<'span'>) {
  return (
    <span
      data-slot="badge"
      className={cn(
        'inline-flex items-center rounded-full bg-sunken px-2.25 py-1.25 text-caption text-fg tabular-nums',
        className,
      )}
      {...props}
    />
  )
}

export { Badge }
