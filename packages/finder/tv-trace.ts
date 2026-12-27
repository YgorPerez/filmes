// Where the time of an arrow goes on the Fire Stick's Início (#4409): the
// key, the UI thread, the JavaScript thread and the RenderThread, from one
// system trace (atrace) of a launch. The device side is the `trace` command
// of tv-latency-run.ts; this file holds what can be proved without a device.
// The procedure and its findings are in
// docs/research/2026-12-27-tv-focus-trace.md.

const KEYS = { down: 20, left: 21, right: 22, select: 23 } as const
type KeyName = keyof typeof KEYS

/** A remote's press (#4350: a median of 42 ms). */
const PRESS_MS = 45
/** From one key down to the next, by pace. Slow taps leave the page still
 * past `REST_MS` (home-rest.ts), so its rest work starts between them; quick
 * ones come after `CARD_REST_MS` (home-place.ts), so each card still opens. */
const PACE_MS = { slow: 1500, quick: 300, rapid: 150 } as const
const STARTUP_MS = 8000
const SETTLE_MS = 1500

/** The key presser's script for one traced launch, from the profile picker
 * with the profile focused: the first arrow, then four taps each way on the
 * second row at each pace. No dump in between, which would load the device. */
export function tracePlan() {
  const lines = ['clock']
  let index = 0
  const press = (kind: string, key: KeyName, gap: number) =>
    lines.push(
      `mark trial ${index++} ${kind} ${key}`,
      `down ${KEYS[key]}`,
      `wait ${PRESS_MS}`,
      `up ${KEYS[key]}`,
      `wait ${gap - PRESS_MS}`,
    )
  press('startup', 'select', STARTUP_MS)
  press('first', 'right', SETTLE_MS)
  press('tap', 'left', SETTLE_MS)
  press('vertical', 'down', SETTLE_MS)
  for (const [pace, gap] of Object.entries(PACE_MS))
    for (const key of ['right', 'left'] as const)
      for (let step = 0; step < 4; step++)
        press(pace, key, step === 3 ? SETTLE_MS : gap)
  lines.push('clock')
  return lines.join('\n') + '\n'
}
