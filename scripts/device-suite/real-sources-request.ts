// The request for the starts with real sources (#5901), which the keeper of a
// device reads and carries out in the Finder it keeps signed in.

import { REAL_SOURCES_TITLES, type RealSourceEvidence } from './real-sources.ts'
import type { DeviceId } from './schema.ts'

/** The official Finder, or the debug one where that is the one signed in. */
const FINDER_PACKAGES = [
  'cloud.temestudo.finder',
  'cloud.temestudo.finder.debug',
] as const
/** How long a title may take to show a picture. */
const FIRST_FRAME_SECONDS = 60
/** Too little to put the title in "Continuar assistindo". */
const PLAY_SECONDS = 5

const EVIDENCE: Record<keyof RealSourceEvidence, string> = {
  connection:
    '"reached" when the device reached the Finder server, or "no_route", "dns" or "timeout" when it did not',
  server: 'what /saude says from the device: "ok" or "unavailable"',
  resolver:
    '{"status": the HTTP status of /api/tv/resolver, "noSource": true when its error is no_source, else false}',
  source:
    '{"status": the HTTP status of the external source or null, "timedOut": true or false, "bytesDelivered": true or false}',
  player:
    '"error" when the player or a decoder failed, "timeout" when it only never showed a picture',
}

export function buildRealSourcesRequest(options: {
  readonly device: DeviceId
  readonly minutes: number
  readonly requester: string
  readonly date: string
}) {
  const { device, minutes, requester, date } = options
  return {
    format: 1,
    emulation: false,
    suite: true,
    device,
    only_this_device: true,
    requester,
    purpose: `daily run (${date}): starts with real sources, which only inform`,
    setup: 'finder signed in, real sources',
    apps: FINDER_PACKAGES,
    build: { installed: true },
    steps: [
      'open the Finder that is signed in to the test account, the official one or else the debug one, and enter the profile "Teste"; if neither is signed in, return the request',
      `on the home screen, take the first row other than "Continuar assistindo" and its first ${REAL_SOURCES_TITLES} titles that can be played`,
      `open the first of them and press play; wait for the first picture for at most ${FIRST_FRAME_SECONDS} seconds`,
      `${PLAY_SECONDS} seconds after the first picture, or as soon as the start fails, press BACK until the home screen is there`,
      'do the last two steps once with the next title',
      `stop after ${minutes} minutes in all, and give the starts made until then`,
    ],
    measure: [
      'only this JSON as the whole result, with one entry for each start: {"attempts": [{"slotIndex": 0, "firstFrameMs": 2100, "evidence": null}]}',
      'slotIndex: 0 for the first start and 1 for the second',
      'firstFrameMs: milliseconds from the press on play to the first picture, or null without a picture',
      `evidence: null when there was a picture; else an object with these fields, each null when it was not seen: ${Object.entries(
        EVIDENCE,
      )
        .map(([field, what]) => `${field}: ${what}`)
        .join('; ')}`,
      'no title, account, address, link, key, picture or recording anywhere in the result; one makes the whole result be refused',
    ],
    minutes,
    quiet: true,
    urgency: 'idle',
  } as const
}
