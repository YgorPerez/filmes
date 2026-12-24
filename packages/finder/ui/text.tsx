// React Native Reusables' Text (#2748), added by `pnpm --filter
// @filmes/finder ui:add text`, in the Sala de cinema type scale: each variant
// is a `text-*` token of tokens.css (DESIGN.md), never a size of Tailwind's.
// A parent (a Button) passes its words' classes through `TextClassContext`.
import { Slot } from '@rn-primitives/slot'
import { cva, type VariantProps } from 'class-variance-authority'
import * as React from 'react'
import { Text as RNText, type Role } from 'react-native'
import { cn } from '@/cn'

const textVariants = cva('text-foreground', {
  variants: {
    variant: {
      default: 'text-body-m',
      // Room for a "g" or a "j", which Android cuts at the line's height,
      // and none of it in the layout (#3202).
      display: 'text-display pb-2 -mb-2',
      h1: 'text-title-l',
      h2: 'text-title-m',
      h3: 'text-title-s',
      lead: 'text-body-l',
      control: 'text-control-m',
      muted: 'text-body-m text-muted-foreground',
      small: 'text-caption text-muted-foreground',
      overline: 'text-overline text-muted-foreground',
    },
  },
  defaultVariants: { variant: 'default' },
})

type TextVariant = NonNullable<VariantProps<typeof textVariants>['variant']>

const ROLE: Partial<Record<TextVariant, Role>> = {
  display: 'heading',
  h1: 'heading',
  h2: 'heading',
  h3: 'heading',
}

const TextClassContext = React.createContext<string | undefined>(undefined)

function Text({
  className,
  asChild = false,
  variant = 'default',
  ...props
}: React.ComponentProps<typeof RNText> &
  VariantProps<typeof textVariants> & { asChild?: boolean }) {
  const textClass = React.useContext(TextClassContext)
  const Component = asChild ? Slot : RNText
  return (
    <Component
      className={cn(textVariants({ variant }), textClass, className)}
      role={variant ? ROLE[variant] : undefined}
      {...props}
    />
  )
}

export { Text, TextClassContext }
