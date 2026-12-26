import { useEffect, useState } from 'react'
import { AccessibilityInfo } from 'react-native'

/** Whether the phone asks for less motion. */
export function useStill() {
  const [still, setStill] = useState(false)
  useEffect(() => {
    let active = true
    void AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (active) setStill(reduced)
    })
    return () => {
      active = false
    }
  }, [])
  return still
}
