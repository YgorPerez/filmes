import {
  createContext,
  use,
  useCallback,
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

/** What came up after she asked for it comes into view (#3202); the ref and the
 * `onLayout` go on the piece. */
export function useBroughtIn() {
  const frame = use(PageFrameContext)
  const node = useRef<ViewNode>(null)
  const onLayout = useCallback(() => {
    if (node.current) frame?.bring(node.current)
  }, [frame])
  return { ref: node, onLayout }
}

/** Takes the piece by which the remote comes into a column of the TV
 * (`tv-columns.tsx`). */
export const ColumnEntryContext = createContext<
  ((piece: ViewNode) => void) | null
>(null)

/** The ref of the piece the remote comes in by, when it is this one. With
 * none, it is the column's first. */
export function useColumnEntry(entry: boolean) {
  const enters = use(ColumnEntryContext)
  const node = useRef<ViewNode>(null)
  useEffect(() => {
    if (entry && node.current) enters?.(node.current)
  }, [entry, enters])
  return node
}

/** A TV page's `fadingEdgeLength`: Android keeps this much of it past the
 * piece the remote reaches, above and below, so none stands cut by the
 * screen's edge (#2709). Only the foot fades: React Native would fade the top
 * of a page that has not scrolled too. */
export const focusRoom = Platform.isTV ? { start: 0, end: 40 } : 0

/** The room under a scroll's last piece, clear of that fade. */
export const focusFoot = Platform.isTV ? 40 : undefined

/** Where the TV's focus lands comes into view with it (#2884): Android scrolls
 * to a new focus only once the page has a layout, so a row under the fold
 * took the focus of a page that comes back while the page stayed at its top.
 * Give the ref and the `onFocus` it returns to the piece that has `hasTVPreferredFocus`. */
export function useLanding(
  landing: boolean,
  ref?: Ref<ComponentRef<typeof View>>,
  /** What stays clear between the piece and the page's edge, for one that
   * fills the page's height (#3327). */
  room?: number,
) {
  const frame = use(PageFrameContext)
  const node = useRef<ViewNode>(null)
  const pending = useRef(false)
  useEffect(() => {
    if (!Platform.isTV || !landing || !node.current) return
    pending.current = true
    frame?.rest(node.current)
    // Asked again here: Android drops `hasTVPreferredFocus` when the button
    // she pressed leaves in the same commit, or when a piece already on the
    // page becomes the next step (#2709).
    node.current.requestTVFocus()
    frame?.bring(node.current, room)
  }, [landing, frame, room])
  useImperativeHandle<
    ComponentRef<typeof View> | null,
    ComponentRef<typeof View> | null
  >(ref, () => node.current, [])
  // A scroll asked with the piece still on its way runs before it is on the
  // screen, and the focus it takes there, with no size yet, sends the page to
  // its top. The focus event comes after both (#2709).
  const onFocus = useCallback(() => {
    if (!pending.current || !node.current) return
    pending.current = false
    frame?.bring(node.current, room)
  }, [frame, room])
  return [node, onFocus] as const
}
