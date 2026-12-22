// React Native Reusables' Dialog (#2748), added by `pnpm --filter
// @filmes/finder ui:add dialog`, without the animation and icon packages the
// registry brings (reanimated, react-native-screens, lucide): the app is bare
// react-native-tvos. The content opens in a Modal, not the Portal, so the
// TV's D-pad stays inside it (a portal leaves the screen behind focusable)
// and the palette of the screen reaches it. A press on the room behind
// closes it, and so does Back (the Modal's `onRequestClose`, and the
// primitive's BackHandler). `side` puts the panel at the bottom (the phone's
// sheet) or in the middle (the TV).
import { Content, Overlay, Root, useRootContext } from '@rn-primitives/dialog'
import * as React from 'react'
import { Modal, View } from 'react-native'
import { cn } from '@/cn'

/** The dialog's state. It takes no room in the screen's layout. */
function Dialog({ className, ...props }: React.ComponentProps<typeof Root>) {
  return <Root className={cn('absolute', className)} {...props} />
}

/** The room behind the panel: one press-catcher, out of the D-pad's way. */
function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof Overlay>) {
  return (
    <Overlay
      accessible={false}
      focusable={false}
      className={cn('absolute inset-0 bg-background opacity-80', className)}
      {...props}
    />
  )
}

function DialogContent({
  className,
  side = 'center',
  children,
  ...props
}: React.ComponentProps<typeof Content> & {
  side?: 'center' | 'bottom'
}) {
  const { open, onOpenChange } = useRootContext()
  return (
    <Modal
      visible={open}
      transparent
      animationType="fade"
      onRequestClose={() => onOpenChange(false)}
    >
      <View
        className={
          side === 'bottom'
            ? 'flex-1 justify-end'
            : 'flex-1 items-center justify-center p-4'
        }
      >
        <DialogOverlay />
        <Content
          className={cn(
            side === 'bottom'
              ? 'max-h-[80%] w-full rounded-t-lg bg-popover'
              : 'max-h-[90%] w-full max-w-xl rounded-lg bg-popover',
            className,
          )}
          {...props}
        >
          {children}
        </Content>
      </View>
    </Modal>
  )
}

export { Dialog, DialogContent }
