// React Native Reusables' DropdownMenu (#2748), added by `pnpm --filter
// @filmes/finder ui:add dropdown-menu`, without reanimated,
// react-native-screens and lucide: every menu of the app (#2712). Its
// trigger opens it and, pressed again, closes it; it opens in
// `SheetFrame`'s Modal (a sheet on the phone, a panel in the middle of the
// TV, where the D-pad starts on the `preferred` item), not anchored to the
// trigger. A press on the room behind, an item and Back close it.
import {
  Content,
  Item,
  Label,
  Overlay,
  Root,
  Trigger,
  useRootContext,
} from '@rn-primitives/dropdown-menu'
import * as React from 'react'
import { ScrollView } from 'react-native'
import { cn } from '@/cn'
import { PANEL, PanelRoom, ROOM, SheetFrame, type Side } from './sheet-frame'

const DropdownMenu = Root

const DropdownMenuTrigger = Trigger

const DropdownMenuItem = Item

function DropdownMenuContent({
  className,
  side = 'bottom',
  children,
  ...props
}: Omit<React.ComponentProps<typeof Content>, 'side' | 'children'> & {
  side?: Side
  children?: React.ReactNode
}) {
  const { open, onOpenChange } = useRootContext()
  return (
    <SheetFrame open={open} close={() => onOpenChange(false)} side={side}>
      {/* The room behind: one press-catcher, out of the D-pad's way. */}
      <Overlay accessible={false} focusable={false} className={ROOM} />
      <Content
        disablePositioningStyle
        className={cn(PANEL[side], className)}
        {...props}
      >
        <ScrollView contentContainerClassName="gap-3 p-4">
          {children}
        </ScrollView>
        <PanelRoom side={side} />
      </Content>
    </SheetFrame>
  )
}

function DropdownMenuLabel({
  className,
  ...props
}: React.ComponentProps<typeof Label>) {
  return (
    <Label
      accessibilityRole="header"
      className={cn('text-title-l text-foreground', className)}
      {...props}
    />
  )
}

export {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
}
