import { AppState } from 'react-native'
import { checkApk, checkForUpdate } from './app-update'

// The app checks the site for its JavaScript at every cold start (`updates`
// in app.config.ts, #2757), and here for its APK. A TV or a phone left open
// for days would never start cold, so on coming back to the front, at most
// once an hour, it asks for both and downloads the JavaScript; the update
// starts at the next launch or on her tap, never in the middle of a film.

const HOUR = 60 * 60 * 1000
let checkedAt = Date.now()

/** Offline, or the site is down: the next start asks again. */
const later = () => undefined

void checkApk().catch(later)

AppState.addEventListener('change', (state) => {
  if (state !== 'active' || Date.now() - checkedAt <= HOUR) return
  checkedAt = Date.now()
  void checkForUpdate().catch(later)
})
