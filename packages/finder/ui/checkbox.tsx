// React Native Reusables' Checkbox (#2748), added by `pnpm --filter
// @filmes/finder ui:add checkbox`, without lucide (the APK does not carry
// it): a row whose box is the `line-strong` outline (shadcn's `input`),
// filled with the velvet and a check when chosen, and its words beside it.
// The row is the control, with the 3px focus ring of the TV.
import {
  Indicator as CheckboxIndicator,
  Root as CheckboxRoot,
} from '@rn-primitives/checkbox'
import { Text, View } from 'react-native'
import { cn } from '@/cn'
import { RING } from '@/focus-ring'

function Checkbox({
  className,
  children,
  ...props
}: Omit<React.ComponentProps<typeof CheckboxRoot>, 'children'> & {
  children?: React.ReactNode
}) {
  return (
    <CheckboxRoot
      className={cn(
        'min-h-12 flex-row items-center gap-3 rounded-md px-1.5 py-2 focus:bg-lifted active:bg-lifted',
        RING,
        props.disabled && 'opacity-50',
        className,
      )}
      {...props}
    >
      <View
        className={cn(
          'size-6 items-center justify-center overflow-hidden rounded-xs border-[1.5px]',
          props.checked ? 'border-primary bg-primary' : 'border-input',
        )}
      >
        <CheckboxIndicator>
          <Text className="text-control-s text-primary-foreground">✓</Text>
        </CheckboxIndicator>
      </View>
      {children}
    </CheckboxRoot>
  )
}

export { Checkbox }
