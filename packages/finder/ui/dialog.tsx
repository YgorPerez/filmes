// React Native Reusables' Dialog (#2748), added by `pnpm --filter
// @filmes/finder ui:add dialog`, without the animation and icon packages the
// registry brings (reanimated, react-native-screens, lucide). It opens in
// `SheetFrame`'s Modal. A press on the room behind closes it, and so does
// Back.
import { Content, Overlay, Root, useRootContext } from '@rn-primitives/dialog'
import * as React from 'react'
import { cn } from '@/cn'
import { PANEL, PanelRoom, ROOM, SheetFrame, type Side } from './sheet-frame'

/** The dialog's state. It takes no room in the screen's layout. */
function Dialog({ className, ...props }: React.ComponentProps<typeof Root>) {
  return <Root className={cn('absolute', className)} {...props} />
}

function DialogContent({
  className,
  overlayClassName,
  side = 'center',
  back,
  children,
  ...props
}: React.ComponentProps<typeof Content> & {
  side?: Side
  /** What Back does first, while a step is open inside the panel. */
  back?: () => void
  /** The room behind, when a screen dims it otherwise (`bg-scrim`). */
  overlayClassName?: string
}) {
  const { open, onOpenChange } = useRootContext()
  return (
    <SheetFrame
      open={open}
      close={back ?? (() => onOpenChange(false))}
      side={side}
    >
      {/* The room behind: one press-catcher, out of the D-pad's way. */}
      <Overlay
        accessible={false}
        focusable={false}
        className={cn(ROOM, overlayClassName)}
      />
      <Content className={cn(PANEL[side], className)} {...props}>
        {children}
        <PanelRoom side={side} />
      </Content>
    </SheetFrame>
  )
}

export { Dialog, DialogContent }
