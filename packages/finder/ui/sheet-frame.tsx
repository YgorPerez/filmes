// The window of the React Native Reusables overlays (#2748): Dialog and
// AlertDialog open in a Modal rather than the Portal, so
// the TV's D-pad stays inside them (a portal leaves the screen behind
// focusable) and the screen's palette reaches them. Back is the Modal's
// `onRequestClose`. `side` puts the panel at the bottom (the phone's sheet)
// or in the middle (the TV and a dialog).
import type { ReactNode } from 'react'
import { KeyboardAvoidingView, View } from 'react-native'
import { Modal } from '../page-modal'
import { useInsets } from '../viewport-root'

export type Side = 'center' | 'bottom'

/** The room behind the panel, under the panel's own press-catcher. */
export const ROOM = 'absolute inset-0 bg-background opacity-80'

/** The panel's tone, radius and height on each side. */
export const PANEL: Record<Side, string> = {
  bottom: 'max-h-[80%] w-full rounded-t-lg bg-popover',
  center: 'max-h-[90%] w-full max-w-xl rounded-lg bg-popover',
}

/** Under what the bottom panel says: the gesture bar's room, in its tone. */
export function PanelRoom({ side }: { side: Side }) {
  const { bottom } = useInsets()
  if (side !== 'bottom' || !bottom) return null
  return <View style={{ height: bottom }} />
}

export function SheetFrame({
  open,
  close,
  side,
  children,
}: {
  open: boolean
  close: () => void
  side: Side
  /** The room's press-catcher, then the panel. */
  children: ReactNode
}) {
  const { top, bottom } = useInsets()
  return (
    <Modal
      visible={open}
      transparent
      animationType="fade"
      onRequestClose={close}
    >
      {/* A phone's sheet with a field stands on the keyboard. */}
      <KeyboardAvoidingView
        behavior="padding"
        enabled={side === 'bottom'}
        style={{ flex: 1 }}
      >
        <View
          className={
            side === 'bottom'
              ? 'flex-1 justify-end'
              : 'flex-1 items-center justify-center p-4'
          }
          style={
            side === 'bottom'
              ? { paddingTop: top }
              : { paddingTop: 16 + top, paddingBottom: 16 + bottom }
          }
        >
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}
