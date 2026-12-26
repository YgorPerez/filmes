// React Native Reusables' Skeleton (#2748), added by `pnpm --filter
// @filmes/finder ui:add skeleton`, without reanimated, which only the vote's
// card uses (#3482): a still block in the sunken tone (shadcn's `bg-muted`), as the web's
// PageSkeleton draws it. The page reads "loading" once, never the blocks.
import { View, type ViewProps } from 'react-native'
import { cn } from '@/cn'

function Skeleton({ className, ...props }: ViewProps & { className?: string }) {
  return <View className={cn('rounded-md bg-muted', className)} {...props} />
}

export { Skeleton }
