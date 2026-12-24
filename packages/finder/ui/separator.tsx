// React Native Reusables' Separator (#2748), added by `pnpm --filter
// @filmes/finder ui:add separator`: a 1px rule in `line` (shadcn's
// `border`), hidden from the reader unless it says something.
import { Root as SeparatorRoot } from '@rn-primitives/separator'
import { cn } from '@/cn'

function Separator({
  className,
  orientation = 'horizontal',
  decorative = true,
  ...props
}: React.ComponentProps<typeof SeparatorRoot>) {
  return (
    <SeparatorRoot
      decorative={decorative}
      orientation={orientation}
      className={cn(
        'shrink-0 bg-border',
        orientation === 'horizontal' ? 'h-px w-full' : 'h-full w-px',
        className,
      )}
      {...props}
    />
  )
}

export { Separator }
