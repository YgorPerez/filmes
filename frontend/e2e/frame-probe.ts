// What the timings of a flow on the web run in the page
// (`shelf-navigation.e2e.ts`, #4428, and `search-results.e2e.ts`, #4434): a
// look at the page at each frame, and the inputs it heard. The page is read
// right after a frame is drawn, when nothing is left to lay out, and the
// sample takes the time the next frame began: it was on the screen by then.

import type { Page } from '@playwright/test'

/** A press, a key, a text, a wheel's turn, a finger's first move or its
 * lift, by the time the browser gave its event. */
export interface Heard {
  type: string
  at: number
}

type Sampled<Look> = Look & { at: number }
interface FrameProbe<Look> {
  samples: Sampled<Look>[]
  /** Its own work, in ms. */
  cost: number
  still: () => boolean
}
type ProbeWindow = { frameProbe: FrameProbe<object> }

/** Where the tab keeps what was heard. */
export const HEARD = 'probe-heard'

/** Looks at the page with `reader(arg)` at each frame. `rests` says whether
 * a look is one at rest, given an earlier one. Both run in the page: they
 * see only what they are given. */
export const addFrameProbe = <Look extends object, Arg>(
  page: Page,
  reader: (arg: Arg) => () => Look,
  rests: (now: Look, before: Look) => boolean,
  arg: Arg,
) =>
  page.addInitScript(
    `(${String(install)})(${String(reader)}, ${String(rests)}, ${JSON.stringify(arg)}, '${HEARD}')`,
  )

function install<Look extends object, Arg>(
  reader: (arg: Arg) => () => Look,
  rests: (now: Look, before: Look) => boolean,
  arg: Arg,
  key: string,
) {
  const now = () => performance.timeOrigin + performance.now()
  const samples: Sampled<Look>[] = []
  const probe: FrameProbe<Look> = {
    samples,
    cost: 0,
    // Nothing moved nor waited for a picture in the last 12 frames.
    still: () => {
      const last = samples.slice(-12)
      return last.length === 12 && last.every((one) => rests(one, last[0]!))
    },
  }
  const look = reader(arg)
  const frame = () => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => {
      const from = performance.now()
      const seen = look()
      probe.cost += performance.now() - from
      requestAnimationFrame(() => {
        samples.push({ at: now(), ...seen })
        frame()
      })
    }
    port2.postMessage(null)
  }
  requestAnimationFrame(frame)
  // In the tab's session: a press may open another document.
  for (const type of [
    'pointerdown',
    'keydown',
    'beforeinput',
    'wheel',
    'touchmove',
    'touchend',
  ])
    addEventListener(
      type,
      (event) => {
        const heard = JSON.parse(sessionStorage.getItem(key) ?? '[]') as Heard[]
        // A swipe starts at its first move; the others only follow it.
        if (type === 'touchmove' && heard.at(-1)?.type === type) return
        heard.push({ type, at: performance.timeOrigin + event.timeStamp })
        sessionStorage.setItem(key, JSON.stringify(heard))
      },
      { capture: true, passive: true },
    )
  Object.assign(window, { frameProbe: probe })
}

/** Forgets what was heard; the last sample stays, to compare with. */
export const forget = (page: Page) =>
  page.evaluate((key) => {
    sessionStorage.removeItem(key)
    const { samples } = (window as unknown as ProbeWindow).frameProbe
    samples.splice(0, samples.length - 1)
  }, HEARD)

/** Waits for the page to rest, `limit` ms at most. */
export const rest = (page: Page, limit = 4000) =>
  page
    .waitForFunction(
      () => (window as unknown as ProbeWindow).frameProbe.still(),
      undefined,
      { timeout: limit },
    )
    // What did not come by then is a failure of the command, counted so.
    .catch(() => undefined)

/** What the page drew after `since`, and what it heard, since `forget`;
 * nothing while it leaves for another document. */
export const seenOf = <Look>(
  page: Page,
  since = 0,
): Promise<{ samples: Sampled<Look>[]; cost: number; heard: Heard[] }> =>
  page
    .evaluate(
      ([key, from]) => {
        const { samples, cost } = (window as unknown as ProbeWindow).frameProbe
        const heard = JSON.parse(sessionStorage.getItem(key) ?? '[]') as Heard[]
        const news = samples.filter(({ at }) => at > from)
        return { samples: news as Sampled<Look>[], cost, heard }
      },
      [HEARD, since] as const,
    )
    .catch(() => ({ samples: [], cost: 0, heard: [] }))

/** The last look alone. A long motion asks for it again and again, and to
 * hand over every sample would take the page's own thread for longer each
 * time. */
export const lastOf = <Look>(page: Page): Promise<Sampled<Look>> =>
  page.evaluate(
    () =>
      (window as unknown as ProbeWindow).frameProbe.samples.at(
        -1,
      ) as Sampled<Look>,
  )
