import { deviceStorage, tellCuts } from '@filmes/finder/pending-starts'
import { playbackCodes } from '@filmes/finder/playback-code'
import {
  playbackStarts,
  type PlaybackStarts,
} from '@filmes/finder/playback-start-gather'
import {
  isTold,
  startId,
  startOutbox,
} from '@filmes/finder/playback-start-report'
import type { StartFailure } from '@filmes/finder/playback-start'
import type { Asking } from './site'
import type { NoSource } from './sources'

// The playback starts of a TV's own browser (#4326). The viewing tells them to
// whatever `PlaybackStarts` its stage was given, and to none when it got none:
// the receiver of a Cast gives one that opens its half.

export const tvStarts = (
  ask: Asking,
  profile?: () => string | undefined,
): PlaybackStarts => {
  const { rememberCode } = playbackCodes(true)
  const told = async (body: object) =>
    isTold((await ask('desfecho', body))?.status)
  const outbox = startOutbox('tv', (start) => told({ start }))
  // What waited went first.
  void outbox.resumed.then(() =>
    tellCuts(['tv'], (_, body) => told(body), deviceStorage()),
  )
  return playbackStarts(
    (sample) => ({
      id: rememberCode(startId(), profile?.() ?? ''),
      mode: 'tv-browser',
      // A browser a test drives is no real start.
      sample: navigator.webdriver ? 'controlled' : sample,
      events: [],
    }),
    outbox,
  )
}

/** `recoveryKind` would bring its whole table to this page. */
const REFUSED = [
  'age_rating',
  'file_restricted',
  'invalid_key',
  'locked',
  'playback_off',
  'playback_terms',
  'provider_denied',
  'unauthorized',
]
/** Why nothing of the title played. */
export function whyFailed({ error, tried }: NoSource): StartFailure {
  if (REFUSED.includes(error)) return 'refused'
  if (error !== 'no_source' && error !== 'preparing') return 'network'
  return tried > 0 ? 'media' : 'no-source'
}
