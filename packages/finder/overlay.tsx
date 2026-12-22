import type { ReactNode } from 'react'
import { ScrollView } from 'react-native'
import { Dialog, DialogContent } from './ui/dialog'

// How every menu of the app closes (#2712, spec #2709): it opens over the
// screen, a press anywhere outside it closes it (the room behind is one
// press-catcher, the button that opened it included, so a second press there
// closes too), and so does Back on the phone and the remote, before Back
// leaves the screen. The panel sits at the bottom on the phone and in the
// middle on the TV, where the D-pad starts on its `preferred` choice. It is
// React Native Reusables' Dialog (#2748, ui/dialog.tsx).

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
    <Dialog open onOpenChange={(open) => open || close()}>
      <DialogContent side={tv ? 'center' : 'bottom'}>
        <ScrollView contentContainerClassName="gap-3 p-4">
          {children}
        </ScrollView>
      </DialogContent>
    </Dialog>
  )
}
