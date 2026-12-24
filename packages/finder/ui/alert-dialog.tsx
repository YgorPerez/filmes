// React Native Reusables' AlertDialog (#2748), added by `pnpm --filter
// @filmes/finder ui:add alert-dialog`: a question the screen waits on (save
// or cancel), in `SheetFrame`'s Modal. A press on the room behind cancels it
// (#2871), as Back and its own quiet choice do: no answer that acts runs from
// there.
import {
  Content,
  Description,
  Overlay,
  Root,
  Title,
  useRootContext,
} from '@rn-primitives/alert-dialog'
import * as React from 'react'
import { Pressable } from 'react-native'
import { cn } from '@/cn'
import { PANEL, PanelRoom, ROOM, SheetFrame, type Side } from './sheet-frame'

/** The question's state. It takes no room in the screen's layout. */
function AlertDialog({
  className,
  ...props
}: React.ComponentProps<typeof Root>) {
  return <Root className={cn('absolute', className)} {...props} />
}

function AlertDialogContent({
  className,
  overlayClassName,
  side = 'center',
  children,
  ...props
}: React.ComponentProps<typeof Content> & {
  side?: Side
  overlayClassName?: string
}) {
  const { open, onOpenChange } = useRootContext()
  return (
    <SheetFrame open={open} close={() => onOpenChange(false)} side={side}>
      {/* The primitive's room takes no press; this one is out of the D-pad's
       * way, as the Dialog's. */}
      <Overlay asChild>
        <Pressable
          accessible={false}
          focusable={false}
          onPress={() => onOpenChange(false)}
          className={cn(ROOM, overlayClassName)}
        />
      </Overlay>
      <Content className={cn(PANEL[side], className)} {...props}>
        {children}
        <PanelRoom side={side} />
      </Content>
    </SheetFrame>
  )
}

function AlertDialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof Title>) {
  return (
    <Title
      accessibilityRole="header"
      className={cn('text-title-l text-foreground', className)}
      {...props}
    />
  )
}

function AlertDialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof Description>) {
  return (
    <Description
      className={cn('text-body-l text-muted-foreground', className)}
      {...props}
    />
  )
}

export {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
}
