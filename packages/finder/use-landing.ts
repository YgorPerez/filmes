import {
  createContext,
  use,
  useEffect,
  useImperativeHandle,
  useRef,
  type ComponentRef,
  type Ref,
} from 'react'
import { Platform, type View } from 'react-native'
import type { ViewNode } from './native-refs'
import type { PageFrame } from './page-frame'

/** The scroll of the page a piece stands on. */
export const PageFrameContext = createContext<PageFrame | null>(null)

/** Where the TV's focus lands comes into view with it (#2884): Android scrolls
 * to a new focus only once the page has a layout, so a row under the fold
 * took the focus of a page that comes back while the page stayed at its top.
 * Give the ref it returns to the piece that has `hasTVPreferredFocus`. */
export function useLanding(
  landing: boolean,
  ref?: Ref<ComponentRef<typeof View>>,
) {
  const frame = use(PageFrameContext)
  const node = useRef<ViewNode>(null)
  useEffect(() => {
    if (Platform.isTV && landing && node.current) frame?.bring(node.current)
  }, [landing, frame])
  useImperativeHandle<
    ComponentRef<typeof View> | null,
    ComponentRef<typeof View> | null
  >(ref, () => node.current, [])
  return node
}
