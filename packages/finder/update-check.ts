import * as Updates from 'expo-updates'
import { AppState, DeviceEventEmitter } from 'react-native'
import {
  checkApk,
  checkForUpdate,
  linksOpened,
  restarts,
  safeToRestart,
} from './app-update'
import { downloading, type DownloadEvent } from './client'

// The app checks the site for its JavaScript at every cold start (`updates`
// in app.config.ts, #2757), and here for its APK. A TV or a phone left open
// for days would never start cold, so on coming back to the front, at most
// once an hour, it asks for both and downloads the JavaScript. What is
// downloaded starts by itself (#3328): before her pages at the first start of
// an APK, or when she comes back with nothing to lose, never in the middle of
// a use.

const HOUR = 60 * 60 * 1000
/** How long the first start of an APK may look for its newest JavaScript. */
const FIRST_START_MS = 10_000
let checkedAt = Date.now()

/** Offline, or the site is down: the next start asks again. */
const later = () => undefined

/** Ends when her pages may open. */
export const pagesMayOpen = Updates.isEnabled
  ? restarts.opening(FIRST_START_MS)
  : undefined

void checkApk().catch(later)

/** The titles on their way to this device: a restart would begin them again. */
let downloads: readonly string[] = []
DeviceEventEmitter.addListener('FinderDownload', (data: string) => {
  downloads = downloading(downloads, JSON.parse(data) as DownloadEvent)
})

const safe = async () => !downloads.length && (await safeToRestart())

async function cameBack() {
  if (await restarts.cameBack({ safe })) return
  if (Date.now() - checkedAt <= HOUR) return
  checkedAt = Date.now()
  await checkForUpdate().catch(later)
}

AppState.addEventListener('change', (state) => {
  if (state === 'active') void cameBack()
  else linksOpened()
})
