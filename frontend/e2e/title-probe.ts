// What the timing of a title's pages (`title-pages.e2e.ts`, #4437) runs in the
// page: at each frame, the title in sight, the marked tab, its part, the
// pictures missing and the card she opened. As in `shelf-probe.ts`, the page
// is read right after a frame is drawn, and the sample takes the time the next
// one began.

import type { Page } from '@playwright/test'
import type { Sample } from '../scripts/title-timing'

/** A press, a key, a click, a call for Back or the last frame of a document,
 * on the page's clock. */
export interface Heard {
  type: string
  at: number
}

interface TitleProbe {
  samples: Sample[]
  /** Its own work, in ms. */
  cost: number
  /** When the tab of the Parecidos came, which waits for the page to rest. */
  similar: number | null
  /** The browser brought the page back whole. */
  kept: boolean
}
type ProbeWindow = { titles: TitleProbe }

const HEARD = 'title-heard'
const CARD = 'title-card'

/** Runs in the page: it sees only what is in it. */
const watchTitles = ({
  heardKey,
  cardKey,
}: {
  heardKey: string
  cardKey: string
}) => {
  const now = () => performance.timeOrigin + performance.now()
  const probe: TitleProbe = {
    samples: [],
    cost: 0,
    similar: null,
    kept: false,
  }
  const seen = (one: Element) => {
    const box = one.getBoundingClientRect()
    return (
      box.width > 0 &&
      box.bottom > 0 &&
      box.right > 0 &&
      box.top < innerHeight &&
      box.left < innerWidth &&
      one.checkVisibility()
    )
  }
  const visible = (selector: string) =>
    // React keeps the page before it, hidden, while the next one waits.
    [...document.querySelectorAll<HTMLElement>(selector)].filter((one) =>
      one.checkVisibility(),
    )
  /** The part the marked tab opens: the one with a line under its word. */
  const marked = () => {
    const tabs = visible('[data-title-tabs] [role=tab]').filter(
      (tab) =>
        // A page that is still arriving has a tab before its word.
        tab.firstElementChild !== null &&
        getComputedStyle(tab.firstElementChild).borderBottomColor !==
          'rgba(0, 0, 0, 0)',
    )
    return tabs.length === 1 ? tabs[0]!.getAttribute('aria-controls') : null
  }
  /** A picture of a title that is another's: the ones of the fixture are
   * named by their title. */
  const isWrong = (image: HTMLImageElement) => {
    const path =
      image.closest<HTMLAnchorElement>('li a[href*="/tt"]')?.pathname ??
      (image.closest('article header') ? location.pathname : undefined)
    const of = /\/(tt\d+)\.jpg$/u.exec(image.currentSrc)?.[1]
    return path !== undefined && !!of && path.split('/').at(-1) !== of
  }
  /** Whether the poster of the card is drawn as pressed. */
  const isHeld = (card: Element | undefined) =>
    [...(card?.querySelectorAll('.title-card > div > *') ?? [])].some(
      (one) => getComputedStyle(one).scale !== 'none',
    )
  /** The Parecidos keep room for their filters, which load as they open. */
  const waits = (part: HTMLElement | undefined) =>
    part?.id === 'parecidos' &&
    ![...part.querySelectorAll('button')].some((one) =>
      one.textContent.startsWith('Filtros'),
    )
  /** The card she opened, on the page she comes back to. */
  const cardInSight = () => {
    const href = sessionStorage.getItem(cardKey)
    if (location.pathname !== '/' || !href) return undefined
    const cards = document.querySelectorAll(`main li a[href="${href}"]`)
    return [...cards].find(seen)
  }
  const look = (): Omit<Sample, 'at'> => {
    const heading = visible('main article h1')[0]
    const part = visible('main [role=tabpanel]')[0]
    const images = [
      ...document.querySelectorAll<HTMLImageElement>('main img'),
    ].filter(seen)
    const card = cardInSight()
    if (document.getElementById('parecidos-aba')) probe.similar ??= now()
    return {
      title: heading ? `${location.pathname} ${heading.textContent}` : null,
      busy: visible('main [aria-busy=true]').length > 0 || waits(part),
      tab: marked(),
      part: part?.id ?? null,
      items: part?.querySelectorAll('li, p, section').length ?? 0,
      card: card ? Math.round(card.getBoundingClientRect().top) : null,
      held: isHeld(card),
      blank: images.filter((one) => !one.complete).length,
      wrong: images.filter(isWrong).length,
    }
  }
  let loop = 0
  const frame = (own = loop) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => {
      if (own !== loop) return
      const from = performance.now()
      const sample = look()
      probe.cost += performance.now() - from
      requestAnimationFrame(() => {
        const at = now()
        // The page that opens has no look of the one the press was on.
        if (sample.held && !probe.samples.at(-1)?.held) hear('held', at)
        probe.samples.push({ at, ...sample })
        frame(own)
      })
    }
    port2.postMessage(null)
  }
  requestAnimationFrame(() => frame())
  // In the tab's session: a press may open another document.
  const hear = (type: string, at: number) => {
    const heard = JSON.parse(
      sessionStorage.getItem(heardKey) ?? '[]',
    ) as Heard[]
    heard.push({ type, at })
    sessionStorage.setItem(heardKey, JSON.stringify(heard))
  }
  for (const type of ['pointerdown', 'keydown', 'click'])
    addEventListener(
      type,
      (event) => hear(type, performance.timeOrigin + event.timeStamp),
      { capture: true, passive: true },
    )
  addEventListener('pageshow', ({ persisted }) => {
    probe.kept = persisted
    if (!persisted) return
    // The message it waited for is lost with the page it left.
    loop++
    frame()
  })
  addEventListener('pagehide', () => {
    const last = probe.samples.at(-1)
    if (last) hear('left', last.at)
  })
  Object.assign(window, { titles: probe } satisfies ProbeWindow)
}

export const addTitleProbe = (page: Page) =>
  page.addInitScript(watchTitles, { heardKey: HEARD, cardKey: CARD })

/** The card to look for on the page she comes back to. */
export const watchCard = (page: Page, href: string) =>
  page.evaluate(({ key, href }) => sessionStorage.setItem(key, href), {
    key: CARD,
    href,
  })

/** Forgets what was heard; the last sample stays, to compare with. */
export const forget = (page: Page) =>
  page.evaluate((key) => {
    sessionStorage.removeItem(key)
    const { titles } = window as unknown as ProbeWindow
    titles.samples.splice(0, titles.samples.length - 1)
    titles.cost = 0
  }, HEARD)

/** What the page drew and heard since `forget`; nothing while it leaves for
 * another document. */
export const seen = (page: Page): Promise<TitleProbe & { heard: Heard[] }> =>
  page
    .evaluate(
      (key) => ({
        ...(window as unknown as ProbeWindow).titles,
        heard: JSON.parse(sessionStorage.getItem(key) ?? '[]') as Heard[],
      }),
      HEARD,
    )
    .catch(() => ({
      samples: [],
      cost: 0,
      similar: null,
      kept: false,
      heard: [],
    }))

/** Whether the browser had kept this page whole (its back/forward cache), and
 * why not. */
export const keptPage = (page: Page) =>
  page.evaluate(() => {
    const [visit] = performance.getEntriesByType('navigation') as {
      notRestoredReasons?: { reasons?: { reason: string }[] } | null
    }[]
    return {
      kept: (window as unknown as ProbeWindow).titles.kept,
      why: visit?.notRestoredReasons?.reasons?.map(({ reason }) => reason),
    }
  })

/** Goes back in the history, the browser's own command, which no key or tap
 * gives in a headless window: it counts from the call. */
export const goBack = (page: Page) =>
  page.evaluate((key) => {
    const at = performance.timeOrigin + performance.now()
    const heard = JSON.parse(sessionStorage.getItem(key) ?? '[]') as Heard[]
    heard.push({ type: 'back', at })
    sessionStorage.setItem(key, JSON.stringify(heard))
    history.back()
  }, HEARD)

// The destination document has a new clock. Put its milestones on the
// press clock, even when the old document is in the back/forward cache.
export const titleArrival = (page: Page, pressed: number) =>
  page.evaluate((start) => {
    const [visit] = performance.getEntriesByType(
      'navigation',
    ) as PerformanceNavigationTiming[]
    if (!visit || performance.timeOrigin < start) return undefined
    const offset = performance.timeOrigin - start
    const [paint] = performance.getEntriesByName('first-contentful-paint')
    return {
      navigation: offset,
      firstByte: offset + visit.responseStart,
      lastByte: offset + visit.responseEnd,
      paint: paint && offset + paint.startTime,
      bytes: visit.encodedBodySize,
    }
  }, pressed)
