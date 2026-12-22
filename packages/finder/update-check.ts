import { AppState } from 'react-native'
import * as Updates from 'expo-updates'

// The app checks the site for an update at every cold start (`updates` in
// app.config.ts, #2757). A TV or a phone left open for days would never
// start cold, so on coming back to the front, at most once an hour, it also
// asks and downloads; the update starts at the next launch, never in the
// middle of a film.

const HOUR = 60 * 60 * 1000
let checkedAt = Date.now()

async function check() {
  checkedAt = Date.now()
  try {
    const { isAvailable } = await Updates.checkForUpdateAsync()
    if (isAvailable) await Updates.fetchUpdateAsync()
  } catch {
    // Offline, or the site is down: the next start asks again.
  }
}

if (Updates.isEnabled)
  AppState.addEventListener('change', (state) => {
    if (state === 'active' && Date.now() - checkedAt > HOUR) void check()
  })
