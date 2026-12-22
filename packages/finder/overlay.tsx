import type { ReactNode } from 'react'
import { Modal, Pressable, ScrollView, View } from 'react-native'

// How every menu of the app closes (#2712, spec #2709): it opens over the
// screen, a press anywhere outside it closes it (the room behind is one
// press-catcher, the button that opened it included, so a second press there
// closes too), and so does Back on the phone and the remote, before Back
// leaves the screen (the Modal's `onRequestClose` is Android's Back while it
// shows). The panel sits at the bottom on the phone and in the middle on the
// TV, where the D-pad starts on its `preferred` choice.

export function Overlay({
  close,
  tv,
  children,
}: {
  close: () => void
  tv: boolean
  children: ReactNode
}) {
  return (
    <Modal transparent animationType="fade" onRequestClose={close}>
      <View
        className={
          tv ? 'flex-1 items-center justify-center p-4' : 'flex-1 justify-end'
        }
      >
        <Pressable
          accessible={false}
          focusable={false}
          className="absolute inset-0 bg-canvas opacity-80"
          onPress={close}
        />
        <View
          className={
            tv
              ? 'max-h-[90%] w-full max-w-xl rounded-lg bg-raised'
              : 'max-h-[80%] w-full rounded-t-lg bg-raised'
          }
        >
          <ScrollView contentContainerClassName="gap-3 p-4">
            {children}
          </ScrollView>
        </View>
      </View>
    </Modal>
  )
}
