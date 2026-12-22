// React Native Reusables' Badge (#2748), added by `pnpm --filter
// @filmes/finder ui:add badge`, in Sala de cinema: the overline type on a
// small radius, `mark` the amber of a child's Infantil (#1957), `secondary`
// the sunken tone. A `Text` inside takes the badge's words.
import { cva, type VariantProps } from 'class-variance-authority'
import { View, type ViewProps } from 'react-native'
import { cn } from '@/cn'
import { TextClassContext } from './text'

const badgeVariants = cva(
  'self-center overflow-hidden rounded-sm px-2 py-0.5',
  {
    variants: {
      variant: {
        mark: 'bg-mark',
        secondary: 'bg-muted',
      },
    },
    defaultVariants: { variant: 'mark' },
  },
)

const badgeTextVariants = cva('text-overline', {
  variants: {
    variant: {
      mark: 'text-on-mark',
      secondary: 'text-foreground',
    },
  },
  defaultVariants: { variant: 'mark' },
})

function Badge({
  className,
  variant,
  ...props
}: ViewProps & { className?: string } & VariantProps<typeof badgeVariants>) {
  return (
    <TextClassContext.Provider value={badgeTextVariants({ variant })}>
      <View className={cn(badgeVariants({ variant }), className)} {...props} />
    </TextClassContext.Provider>
  )
}

export { Badge }
