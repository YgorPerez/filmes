import type { ComponentProps } from 'react'
import { cn } from './utils'

// shadcn's Skeleton (#2747), from the CLI (`pnpm --filter frontend shadcn add skeleton`), redrawn for the room: the
// sunken tone that breathes slowly (`animate-pulse-soft`) and holds still with reduced motion. A `<span>` drawn as a
// block, so it also stands in for a word inside a button. A skeleton takes the shape of what it waits for: `shape` is
// the corner of a poster (`sm`), a card (`md`), a face (`full`) or a filter's chip (`seat`), and `tone="on-brand"` is the one inside the velvet button.

const SHAPES = {
  xs: 'rounded-xs',
  sm: 'rounded-sm',
  md: 'rounded-md',
  full: 'rounded-full',
  seat: 'rounded-t-seat-top rounded-b-seat-bottom',
} as const

const TONES = {
  sunken: 'bg-sunken',
  'on-brand': 'bg-on-brand/30',
} as const

function ShadcnSkeleton({
  className,
  shape = 'xs',
  tone = 'sunken',
  ...props
}: ComponentProps<'span'> & {
  shape?: keyof typeof SHAPES
  tone?: keyof typeof TONES
}) {
  return (
    <span
      data-slot="skeleton"
      aria-hidden="true"
      className={cn(
        'block animate-pulse-soft motion-reduce:animate-none',
        SHAPES[shape],
        TONES[tone],
        className,
      )}
      {...props}
    />
  )
}

export { ShadcnSkeleton }
