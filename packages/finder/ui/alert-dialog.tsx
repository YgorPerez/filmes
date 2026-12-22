// React Native Reusables' AlertDialog (#2748), added by `pnpm --filter
// @filmes/finder ui:add alert-dialog`: a question the screen waits on (save
// or cancel), in `SheetFrame`'s Modal. The room behind does not close it;
// Back is its cancel, and so is its own quiet choice.
import {
  Content,
  Description,
  Overlay,
  Root,
  Title,
  useRootContext,
} from '@rn-primitives/alert-dialog'
import * as React from 'react'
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
      <Overlay className={cn(ROOM, overlayClassName)} />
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
