import { useEffect, useState } from 'react'
import { AccessibilityInfo, AppState } from 'react-native'
import { motionPreference } from './motion'

/** Whether to keep the picture still, including while away and until the
 * system preference has been checked again on return. */
export function useStill() {
  const [still, setStill] = useState(true)
  useEffect(() => {
    const motion = motionPreference(
      () => AccessibilityInfo.isReduceMotionEnabled(),
      setStill,
    )
    const listener = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      (reduced) => motion.changed(reduced),
    )
    const stage = AppState.addEventListener('change', (state) =>
      motion.active(state === 'active'),
    )
    motion.active(AppState.currentState === 'active')
    return () => {
      motion.dispose()
      stage.remove()
      listener.remove()
    }
  }, [])
  return still
}
