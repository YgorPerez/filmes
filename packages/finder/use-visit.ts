import { useEffect, useState } from 'react'
import { BackHandler, DeviceEventEmitter } from 'react-native'
import { appVisit } from './visit'

/** This visit to the app (#3633). */
export const visit = appVisit(DeviceEventEmitter)

// Until her pages are drawn again none of them hears Back, and Android would
// close the app. This listener is the first, so it is asked last.
BackHandler.addEventListener('hardwareBackPress', visit.returning)

/** A state that stays through the visit, whatever Android does with the
 * activity. */
export function useVisitState<T>(key: string, first: () => T) {
  const state = useState(() => visit.last(key, first))
  const [value] = state
  useEffect(() => visit.keep(key, value), [key, value])
  return state
}
