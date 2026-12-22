// React Native Reusables' ToggleGroup (#2748), added by `pnpm --filter
// @filmes/finder ui:add toggle-group`: one choice of a few (`single`, a
// radio group to the reader) or several (`multiple`), each drawn as the
// site's buttons (choice-look.ts), the chosen one in the velvet outline. The group
// wraps, so the TV's D-pad reaches each item.
import {
  Item as ToggleGroupItemPrimitive,
  Root as ToggleGroupRoot,
  useRootContext as useToggleGroupRoot,
  utils as toggleGroupUtils,
} from '@rn-primitives/toggle-group'
import * as React from 'react'
import { View } from 'react-native'
import { cn } from '@/cn'
import { choiceLook } from '../choice-look'
import { TextClassContext } from './text'

const Size = React.createContext<'default' | 'chip' | 'seat'>('default')

function ToggleGroup({
  className,
  size = 'default',
  children,
  ...props
}: React.ComponentProps<typeof ToggleGroupRoot> & {
  size?: 'default' | 'chip' | 'seat'
}) {
  return (
    <ToggleGroupRoot
      className={cn('flex-row flex-wrap gap-2', className)}
      {...props}
    >
      <Size.Provider value={size}>{children}</Size.Provider>
    </ToggleGroupRoot>
  )
}

function ToggleGroupItem({
  className,
  children,
  ...props
}: React.ComponentProps<typeof ToggleGroupItemPrimitive> & {
  children?: React.ReactNode
}) {
  const size = React.useContext(Size)
  const { value } = useToggleGroupRoot()
  const look = choiceLook({
    compact: size === 'chip',
    quiet: false,
    card: false,
    primary: false,
    disabled: !!props.disabled,
    shape: size === 'seat' ? size : undefined,
    selected: toggleGroupUtils.getIsSelected(value, props.value),
  })
  return (
    <TextClassContext.Provider value={look.label}>
      <ToggleGroupItemPrimitive
        focusable
        className={cn(look.box, className)}
        {...props}
      >
        {look.face && <View className={look.face} />}
        {children}
      </ToggleGroupItemPrimitive>
    </TextClassContext.Provider>
  )
}

export { ToggleGroup, ToggleGroupItem }
