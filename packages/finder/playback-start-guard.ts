// Measuring a playback start never stops a film (#4323). Each call a player
// makes to it, and each event it listens to by itself, goes through `measure`:
// a throw ends that measuring, says its kind once, and the player goes on.
// Every page loads this one, and the page of a TV runs it on Chromium 68.

const said = new Set<string>()

/** Says that the measuring broke, once for each kind of error. */
export function notMeasured(error: unknown) {
  try {
    const kind = error instanceof Error ? error.name : typeof error
    if (said.has(kind)) return
    said.add(kind)
    console.warn('playback start: not measured:', kind)
  } catch {
    // Not even the console works: there is nobody left to tell.
  }
}

/** What `what` gives, or nothing when it throws, which only `broke` hears. */
export function measure<T>(
  what: () => T,
  broke: (error: unknown) => void = notMeasured,
): T | undefined {
  try {
    return what()
  } catch (error) {
    broke(error)
    return undefined
  }
}

/** `what`, for a player to call. */
export const measuring =
  <Asked extends unknown[]>(
    what: (...asked: Asked) => void,
    broke?: (error: unknown) => void,
  ) =>
  (...asked: Asked): void => {
    measure(() => what(...asked), broke)
  }
