// React Native Reusables' ToggleGroup (#2748), added by `pnpm --filter
// @filmes/finder ui:add toggle-group`: one choice of a few (`single`, a
// radio group to the reader) or several (`multiple`), each drawn as the
// site's buttons (choice-look.ts), the chosen one in the velvet outline. The group
// wraps, so the TV's D-pad reaches each item. `segment` is the site's segmented
// (DESIGN.md): one sunken track, the chosen one lifted off it.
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

type GroupSize = 'default' | 'chip' | 'seat' | 'segment'
const Size = React.createContext<GroupSize>('default')

function ToggleGroup({
  className,
  size = 'default',
  children,
  ...props
}: React.ComponentProps<typeof ToggleGroupRoot> & {
  size?: GroupSize
}) {
  return (
    <ToggleGroupRoot
      className={cn(
        size === 'segment'
          ? 'flex-row rounded-md bg-sunken p-px'
          : 'flex-row flex-wrap gap-2',
        className,
      )}
      {...props}
    >
      <Size.Provider value={size}>{children}</Size.Provider>
    </ToggleGroupRoot>
  )
}

/** A segment of the track: its box keeps the focus ring, as a button's. */
const segmentLook = (selected: boolean) => ({
  box: 'min-h-[50px] flex-1 items-center justify-center rounded-md border-[3px] border-transparent px-1 focus:border-fg active:opacity-82',
  face: selected
    ? 'pointer-events-none absolute inset-0 rounded-[9px] bg-lifted'
    : undefined,
  label: cn('text-title-s', selected ? 'text-fg' : 'text-fg-2'),
})

function ToggleGroupItem({
  className,
  children,
  ...props
}: React.ComponentProps<typeof ToggleGroupItemPrimitive> & {
  children?: React.ReactNode
}) {
  const size = React.useContext(Size)
  const { value } = useToggleGroupRoot()
  const selected = toggleGroupUtils.getIsSelected(value, props.value)
  const look =
    size === 'segment'
      ? segmentLook(selected)
      : choiceLook({
          compact: size === 'chip',
          quiet: false,
          card: false,
          primary: false,
          disabled: !!props.disabled,
          shape: size === 'seat' ? size : undefined,
          selected,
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
