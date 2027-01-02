// The tap that asks for a film, for the player's clock (#4327): the start is
// counted from it, not from the player's screen. PlaybackStarts.kt reads it.
import { measure } from './playback-start-guard.ts'
import type { StartTrigger } from './playback-start'

type StartIntent = {
  trigger: StartTrigger
  /** `Date.now()`, the one clock this side shares with the player. */
  pressed: number
}

/** [viewing] with how she asked for it, now. */
export const askedNow = <T extends object>(
  viewing: T,
  trigger: StartTrigger,
): T & { start: StartIntent } => ({
  ...viewing,
  start: { trigger, pressed: Date.now() },
})

/** Take the lab timestamp before assembling the viewing on the JS thread. */
export function watchBody(
  viewing: () => { start: StartIntent },
  labWatch?: () => number,
) {
  const watchAt = labWatch ? measure(labWatch) : undefined
  const body = viewing()
  return JSON.stringify({ ...body, start: { ...body.start, watchAt } })
}

/** Whether the film goes on from where she stopped, or begins. */
export const startOrResume = (position: number | undefined): StartTrigger =>
  position ? 'resume' : 'play'

/** The Termos are asked in place of the film: `refused`, what the player is
 * told of the start that did not happen, and `again`, the body of the one her
 * answer begins. A body with no start has none to tell. */
export function askedFirst(body: string) {
  const viewing = JSON.parse(body) as { start?: StartIntent }
  const { start } = viewing
  return {
    refused: start && JSON.stringify(start),
    again: () =>
      start ? JSON.stringify(askedNow(viewing, start.trigger)) : body,
  }
}
