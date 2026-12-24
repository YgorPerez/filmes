import { use, useEffect, useEffectEvent, useState } from 'react'
import { BackHandler } from 'react-native'
import { PageFrameContext } from './use-landing'

let drawn = 0
const nextDrawn = () => ++drawn

/** Back closes what is open inside a page, before it leaves the page (#3202).
 * Android asks the last listener first, and the app's own registers again at
 * every draw, so a page's listener lost Back to it as soon as the app drew
 * after the page. The app asks the page she sees instead. A page kept under
 * another on the phone has no say. */
export function usePageBack(open: boolean, close: () => void) {
  const frame = use(PageFrameContext)
  // What is inside is first drawn after what holds it.
  const [order] = useState(nextDrawn)
  const step = useEffectEvent(close)
  useEffect(() => {
    if (!open) return
    if (frame) return frame.closes(order, () => step())
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      step()
      return true
    })
    return () => listener.remove()
  }, [open, frame, order])
}
