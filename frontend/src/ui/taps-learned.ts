import { useEffect, useState } from 'react'
import { TAPS_LEARNED } from '@filmes/finder/filter-layout'
import { openStorage } from './open-storage'

/** Whether she has excluded something on this device, now (`excludes`) or
 * before: the line that explains the taps waits for it (#3176). */
export function useTapsLearned(excludes: boolean) {
  const [known] = useState(() => openStorage()?.getItem(TAPS_LEARNED) != null)
  const [learned, setLearned] = useState(false)
  if (excludes && !learned) setLearned(true)
  useEffect(() => {
    if (learned) openStorage()?.setItem(TAPS_LEARNED, '1')
  }, [learned])
  return known || learned || excludes
}
