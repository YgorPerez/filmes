import { useEffect, useState } from 'react'
import { AccessibilityInfo } from 'react-native'

/** Whether the device asks for less motion, also when she changes it with the
 * app open. */
export function useStill() {
  const [still, setStill] = useState(false)
  useEffect(() => {
    let active = true
    void AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (active) setStill(reduced)
    })
    const listener = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      setStill,
    )
    return () => {
      active = false
      listener.remove()
    }
  }, [])
  return still
}
