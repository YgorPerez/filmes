// What the timing of the tabs and menus (`page-transitions.e2e.ts`, #4431)
// runs in the page: at each frame, the marked tab, the page in sight, where it
// stands and the open menu. As in `shelf-probe.ts`, the page is read right
// after a frame is drawn, and the sample takes the time the next one began.

import type { Page } from '@playwright/test'
import type { Sample } from '../scripts/transition-timing'

/** A press, a key, a click or a call for Back, on the page's clock. */
export interface Heard {
  type: string
  at: number
}

interface TransitionProbe {
  samples: Sample[]
  heard: Heard[]
  /** Its own work, in ms. */
  cost: number
}
type ProbeWindow = { transition: TransitionProbe }

export const addTransitionProbe = (page: Page) =>
  page.addInitScript(() => {
    const now = () => performance.timeOrigin + performance.now()
    const probe: TransitionProbe = { samples: [], heard: [], cost: 0 }
    /** Each room has its own colours: the current tab is the one unlike the
     * others, which look the same. By its tint on the wide bar, where a
     * pointer over a tab changes its words. */
    const marked = (tabs: readonly HTMLElement[]) => {
      const looks = tabs.map((tab) => {
        const { color, backgroundColor } = getComputedStyle(tab)
        return innerWidth < 900 ? color : backgroundColor
      })
      const alone = looks.filter(
        (one) => looks.indexOf(one) === looks.lastIndexOf(one),
      )
      if (alone.length !== 1 || new Set(looks).size !== 2) return null
      return tabs[looks.indexOf(alone[0]!)]!.dataset.tab ?? null
    }
    const look = (): Omit<Sample, 'at'> => {
      const tabs = [
        ...document.querySelectorAll<HTMLElement>('nav a[data-tab]'),
        // React keeps the page before it, hidden, while the next one waits.
      ].filter((tab) => tab.checkVisibility())
      const heading =
        [...document.querySelectorAll('main h1')].find((one) =>
          one.checkVisibility(),
        ) ?? null
      const menu = [
        ...document.querySelectorAll(
          'dialog[open], [role=dialog], [role=menu]',
        ),
      ].find((one) => one.checkVisibility({ opacityProperty: true }))
      const middle = document.elementFromPoint(innerWidth / 2, innerHeight / 2)
      return {
        tab: marked(tabs),
        current:
          tabs.find((tab) => tab.getAttribute('aria-current') === 'page')
            ?.dataset.tab ?? null,
        page: heading?.textContent ?? null,
        busy: document.querySelector('main[aria-busy=true]') !== null,
        hit:
          heading !== null &&
          (middle?.closest('main') === heading.closest('main') ||
            // A short page ends above the middle: nothing else is there.
            middle?.closest('[data-app-frame]') !== null),
        y: Math.round(scrollY),
        menu: menu ? menu.querySelectorAll('a, button').length : null,
        look: menu
          ? `${Math.round(menu.getBoundingClientRect().top)} ${getComputedStyle(menu).opacity}`
          : '',
      }
    }
    const frame = () => {
      const { port1, port2 } = new MessageChannel()
      port1.onmessage = () => {
        const from = performance.now()
        const seen = look()
        probe.cost += performance.now() - from
        requestAnimationFrame(() => {
          probe.samples.push({ at: now(), ...seen })
          frame()
        })
      }
      port2.postMessage(null)
    }
    requestAnimationFrame(frame)
    for (const type of ['pointerdown', 'keydown', 'click'])
      addEventListener(
        type,
        (event) =>
          probe.heard.push({
            type,
            at: performance.timeOrigin + event.timeStamp,
          }),
        { capture: true, passive: true },
      )
    Object.assign(window, { transition: probe } satisfies ProbeWindow)
  })

/** Forgets what was drawn and heard, but for the last frame: what a command changes is told against it. */
export const forget = (page: Page) =>
  page.evaluate(() => {
    const probe = (window as unknown as ProbeWindow).transition
    probe.samples.splice(0, probe.samples.length - 1)
    probe.heard.length = 0
    probe.cost = 0
  })

/** What the page drew and heard since `forget`. */
export const seen = (page: Page): Promise<TransitionProbe> =>
  page
    .evaluate(() => (window as unknown as ProbeWindow).transition)
    // A press that opened another document: it is asked again there.
    .catch(() => ({ samples: [], heard: [], cost: 0 }))

/** Goes back in the history, the browser's own command, which no key or tap
 * gives in a headless window: it counts from the call. */
export const goBack = (page: Page) =>
  page.evaluate(() => {
    const { heard } = (window as unknown as ProbeWindow).transition
    heard.push({ type: 'back', at: performance.timeOrigin + performance.now() })
    history.back()
  })
