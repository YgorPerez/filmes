// React Native's Modal, on a page of hers. It is a window of its own, over
// everything: on a page that dissolves (#3958) it would keep the remote from
// the new one, so there it closes at once.
import { createContext, use, type ComponentProps } from 'react'
import { Modal as NativeModal } from 'react-native'

/** The page is the one she left, still dissolving. */
export const LeavingContext = createContext(false)

export function Modal(props: ComponentProps<typeof NativeModal>) {
  return use(LeavingContext) ? null : <NativeModal {...props} />
}
