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
}
type ProbeWindow = { titles: TitleProbe }

const HEARD = 'title-heard'
const CARD = 'title-card'

export const addTitleProbe = (page: Page) =>
  page.addInitScript(
    ({ heardKey, cardKey }) => {
      const now = () => performance.timeOrigin + performance.now()
      const probe: TitleProbe = { samples: [], cost: 0, similar: null }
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
            getComputedStyle(tab.firstElementChild!).borderBottomColor !==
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
      /** The Parecidos keep room for their filters, which load as they open. */
      const waits = (part: HTMLElement | undefined) =>
        part?.id === 'parecidos' &&
        ![...part.querySelectorAll('button')].some((one) =>
          one.textContent.startsWith('Filtros'),
        )
      const look = (): Omit<Sample, 'at'> => {
        const heading = visible('main article h1')[0]
        const part = visible('main [role=tabpanel]')[0]
        const images = [
          ...document.querySelectorAll<HTMLImageElement>('main img'),
        ].filter(seen)
        const href = sessionStorage.getItem(cardKey)
        const card =
          location.pathname === '/' && href
            ? [...document.querySelectorAll(`main li a[href="${href}"]`)].find(
                seen,
              )
            : undefined
        if (document.getElementById('parecidos-aba')) probe.similar ??= now()
        return {
          title: heading ? `${location.pathname} ${heading.textContent}` : null,
          busy: visible('main [aria-busy=true]').length > 0 || waits(part),
          tab: marked(),
          part: part?.id ?? null,
          items: part?.querySelectorAll('li, p, section').length ?? 0,
          card: card ? Math.round(card.getBoundingClientRect().top) : null,
          blank: images.filter((one) => !one.complete).length,
          wrong: images.filter(isWrong).length,
        }
      }
      const frame = () => {
        const { port1, port2 } = new MessageChannel()
        port1.onmessage = () => {
          const from = performance.now()
          const sample = look()
          probe.cost += performance.now() - from
          requestAnimationFrame(() => {
            probe.samples.push({ at: now(), ...sample })
            frame()
          })
        }
        port2.postMessage(null)
      }
      requestAnimationFrame(frame)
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
      addEventListener('pagehide', () => {
        const last = probe.samples.at(-1)
        if (last) hear('left', last.at)
      })
      Object.assign(window, { titles: probe } satisfies ProbeWindow)
    },
    { heardKey: HEARD, cardKey: CARD },
  )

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
    .catch(() => ({ samples: [], cost: 0, similar: null, heard: [] }))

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
