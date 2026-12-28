import { Linking } from 'react-native'
import { reportFailure } from './failure-report'
import { toast } from './toast'

/** Opens `url` in the browser or in the app that takes it. A phone with
 * nothing to open it says `failed`, and the cause goes in a report. */
export const openOutside = (url: string, failed: string) =>
  void Linking.openURL(url).catch((error: unknown) => {
    toast(failed)
    reportFailure({ operation: 'action', error })
  })
