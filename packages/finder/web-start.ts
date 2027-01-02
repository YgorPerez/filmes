import { playbackCodes } from './playback-code.ts'
// The playback starts of the site's own player (#4326): which mode this
// browser is, and why a play ended without a film.
import { browserContext } from './playback-outcome.ts'
import { recoveryKind } from './playback-recovery.ts'
import { playbackStarts } from './playback-start-gather.ts'
import { sendWebStart, startId } from './playback-start-report.ts'
import type { PlaybackMode, StartFailure } from './playback-start.ts'

/** What the browsers of TVs say of themselves. */
const TV = /SMART-TV|SmartTV|\bTV\b|Web0S|Kepler|\bAFT\w+|BRAVIA|VIDAA/

function modeHere(): Exclude<PlaybackMode, 'cast'> {
  if (TV.test(navigator.userAgent)) return 'tv-browser'
  return browserContext()?.device === 'desktop' ? 'computer' : 'phone'
}

export const webStarts = (
  shared: boolean,
  person: string,
  observe: Parameters<typeof playbackStarts>[2],
) => {
  const { rememberCode } = playbackCodes()
  return playbackStarts(
    (sample) => ({
      id: rememberCode(startId(), person),
      mode: modeHere(),
      // A browser a test drives is no real start.
      sample: navigator.webdriver ? 'controlled' : sample,
      events: [],
    }),
    sendWebStart({ shared }),
    observe,
  )
}

const NO_ANSWER = ['network', 'server', 'provider', 'request', 'app']
const NO_FILE = ['none', 'preparing', 'unknown']

/** Why nothing else is tried. `code` is a resolver's; `mediaFailed`, that the
 * last file did not play. */
export function whyFailed({
  code,
  mediaFailed,
  terms,
  recordings,
}: {
  code?: string
  mediaFailed?: boolean
  terms?: boolean
  /** Only gravações de cinema are left, which play by her hand alone. */
  recordings?: readonly unknown[]
}): StartFailure {
  if (terms) return 'refused'
  if (recordings) return 'no-source'
  const kind = recoveryKind(code)
  if (NO_ANSWER.includes(kind)) return 'network'
  if (!NO_FILE.includes(kind)) return 'refused'
  return mediaFailed || code?.startsWith('preview_') ? 'media' : 'no-source'
}
