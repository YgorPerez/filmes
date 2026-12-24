// React Native Reusables' Switch (#2748), added by `pnpm --filter
// @filmes/finder ui:add switch`, in Sala de cinema: the velvet track when
// on, the `line-strong` one (shadcn's `input`) when off, the ink thumb, and
// the 3px focus ring of every control on the TV.
import { Root as SwitchRoot, Thumb as SwitchThumb } from '@rn-primitives/switch'
import { View } from 'react-native'
import { cn } from '@/cn'
import { RING } from '@/focus-ring'

function Switch({
  className,
  ...props
}: React.ComponentProps<typeof SwitchRoot>) {
  return (
    <SwitchRoot
      hitSlop={10}
      className={cn(
        'h-9 w-[60px] shrink-0 justify-center rounded-full',
        RING,
        props.disabled && 'opacity-50',
        className,
      )}
      {...props}
    >
      <View
        className={cn(
          'h-7 w-[54px] flex-row items-center rounded-full px-0.5',
          props.checked ? 'justify-end bg-primary' : 'justify-start bg-input',
        )}
      >
        <SwitchThumb className="size-6 rounded-full bg-foreground" />
      </View>
    </SwitchRoot>
  )
}

export { Switch }
