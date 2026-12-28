import type { PlaybackPreferences } from '@filmes/finder/settings'
import type { TvTitle } from '@filmes/finder/live'
import { CAST_CAPABILITIES, CAST_HEIGHT } from './cast-files'

// What the page of a TV asks the resolver for a title. The server builds the
// same request while a Chromecast starts (#4334, `platform/cast-early.ts`), and
// its answer is only used for a receiver that asks exactly this.

export const CONTEXT = { device: 'tv', network: 'unknown' }
/** `crypto.randomUUID` came after these browsers. */
export const playId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')

/** The title is resolved for a Chromecast, whatever the profile asks for. */
export const castHeight = (height: number) =>
  height > 0 && height <= CAST_HEIGHT ? height : CAST_HEIGHT

type Asked = {
  household: string
  person: string
  title: TvTitle
  tastes: PlaybackPreferences
  /** What she took when the title had none of her languages: any, with no code. */
  accepted?: { code?: string }
  capabilities: object
  resumed: boolean
  play: string
}

export function playRequest({
  household,
  person,
  title: { film, season, episode, episodeId },
  tastes,
  accepted,
  capabilities,
  resumed,
  play,
}: Asked) {
  const { preferredAudioLanguage: first, audioLanguages = [] } = tastes
  const code = accepted?.code
  // Any other plays: no list, and hers goes behind.
  const any = accepted !== undefined && !code
  return {
    household,
    attendees: [person],
    ...(episodeId === undefined ? { film } : { film, season, episode }),
    chooser: person,
    browser: true,
    sources: true,
    ...(episodeId === undefined
      ? { title: true, details: true }
      : { successor: true }),
    audio: code || first,
    fallback: tastes.fallbackAudioLanguage,
    acceptedAudio:
      tastes.onlyAudioLanguages && !any
        ? (code ? [code] : []).concat(audioLanguages)
        : undefined,
    avoidAudio: any ? first : undefined,
    maxResolution: tastes.maxResolution,
    // With nothing observed, the server still counts the resume (#4962).
    resumed,
    pickedQuality: false,
    play,
    context: CONTEXT,
    capabilities: { ...capabilities, convertLinks: true, skipUnplayable: true },
  }
}

/** The first request of a receiver that has just started, as the server gets
 * it: with no field that is undefined, which JSON leaves out. */
export function firstCastRequest(
  asked: Omit<Asked, 'accepted' | 'capabilities'>,
): Record<string, unknown> {
  const tastes = {
    ...asked.tastes,
    maxResolution: castHeight(asked.tastes.maxResolution),
  }
  const request = { ...asked, tastes, capabilities: CAST_CAPABILITIES }
  // The page keeps it for the converter.
  const { fallback: _, ...body } = playRequest(request)
  // She pressed Play for it, and it knows how to wait for a download (#4669).
  const first = { from: 0, failedFiles: [], waits: true, pressed: true }
  const sent = { ...body, ...first }
  return Object.fromEntries(
    Object.entries(sent).filter(([, value]) => value !== undefined),
  )
}
