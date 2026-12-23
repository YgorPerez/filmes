import { Platform } from 'react-native'
import { useViewport } from './viewport-root'

/** Whether a line has room for six posters: the TV, and a phone on its side or a tablet. */
export const useWideRow = () => {
  const { width } = useViewport()
  return Platform.isTV || width >= 600
}
