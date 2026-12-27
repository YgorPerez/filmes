// What the timing of the first command (`first-command.e2e.ts`, #4426) runs in
// the page: when the press reached the browser, and when the page drew what
// it asked for. A press before hydration ends in another document, so both are
// kept in the tab's session, on `performance.timeOrigin`'s clock.

import type { Page } from '@playwright/test'

/** What the page must draw: the current tab's look on the tab to `href` and
 * on no other, or an open menu. */
export type Wanted = { tab: string } | { menu: true }

export interface Timed {
  /** The press, by the time the browser gave its event. */
  pressed: number
  /** Whether React had the page by then. */
  hydrated: boolean
  /** When the page got to the click: what it waited since the press beyond
   * the hold is the browser's or a busy thread's. */
  clicked: number | null
  /** The frame with the right picture left the page's thread, and the next
   * one began: it reached the screen between the two. */
  painted: number | null
  nextFrame: number | null
  /** Presses and clicks the page heard. */
  heard: string[]
}

interface ProbeWindow {
  probe: { want: (wanted: Wanted) => void; clear: () => void }
}

export const addProbe = (page: Page) =>
  page.addInitScript(() => {
    const KEY = 'command-probe'
    type State = Timed & { wanted: Wanted }
    const now = () => performance.timeOrigin + performance.now()
    const read = () =>
      JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as State | null
    const save = (state: State) =>
      sessionStorage.setItem(KEY, JSON.stringify(state))
    const tabs = () => [
      ...document.querySelectorAll<HTMLElement>('nav a[data-tab]'),
    ]
    const right = ({ wanted }: State) => {
      if ('menu' in wanted)
        return [
          ...document.querySelectorAll('[role=dialog], [role=menu]'),
        ].some((menu) => menu.checkVisibility({ opacityProperty: true }))
      // Each room has its own colours: the current tab is the one unlike the
      // others, which look the same.
      const others = new Set<string>()
      let asked = ''
      for (const link of tabs()) {
        const { color } = getComputedStyle(link)
        if (link.getAttribute('href') === wanted.tab) asked = color
        else others.add(color)
      }
      return asked !== '' && others.size === 1 && !others.has(asked)
    }
    function watch() {
      const state = read()
      if (!state || state.painted !== null) return
      if (state.pressed && right(state)) {
        const { port1, port2 } = new MessageChannel()
        port1.onmessage = () => {
          save({ ...read()!, painted: now() })
          requestAnimationFrame(() => save({ ...read()!, nextFrame: now() }))
        }
        // Heard after this frame is done.
        port2.postMessage(null)
        return
      }
      requestAnimationFrame(watch)
    }
    for (const type of ['pointerdown', 'keydown', 'click'])
      addEventListener(
        type,
        (event) => {
          const state = read()
          if (!state) return
          state.heard.push(type)
          if (type === 'click') state.clicked ??= now()
          if (!state.pressed && type !== 'click') {
            state.pressed = performance.timeOrigin + event.timeStamp
            state.hydrated = Object.keys(tabs()[0] ?? {}).some((key) =>
              key.startsWith('__reactProps$'),
            )
          }
          save(state)
        },
        true,
      )
    Object.assign(window, {
      probe: {
        want(wanted: Wanted) {
          save({
            wanted,
            pressed: 0,
            hydrated: false,
            clicked: null,
            painted: null,
            nextFrame: null,
            heard: [],
          })
          requestAnimationFrame(watch)
        },
        clear: () => sessionStorage.removeItem(KEY),
      },
    } satisfies ProbeWindow)
    requestAnimationFrame(watch)
  })

/** Watches for what the next press asks for. */
export const want = (page: Page, wanted: Wanted) =>
  page.evaluate(
    (asked) => (window as unknown as ProbeWindow).probe.want(asked),
    wanted,
  )

/** What the page saw of the press, once it drew it or `limit` ms passed. */
export async function timed(page: Page, limit: number): Promise<Timed> {
  const seen = () =>
    page
      .evaluate(
        () => JSON.parse(sessionStorage.getItem('command-probe')!) as Timed,
      )
      // The press opened another document meanwhile: it is asked again there.
      .catch(() => undefined)
  const until = Date.now() + limit
  for (;;) {
    const state = await seen()
    if (state && (state.nextFrame !== null || Date.now() > until)) return state
    if (Date.now() > until + limit) throw new Error('the page never answered')
    await page.waitForTimeout(50)
  }
}
