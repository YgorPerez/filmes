// What the timing of the shelves (`shelf-navigation.e2e.ts`, #4428) runs in
// the page: at each frame, where the row stands, the card with the focus and
// the cards in sight with no picture. The page is read right after a frame is
// drawn, when nothing is left to lay out, and the sample takes the time the
// next frame began: it was on the screen by then.

import type { Page } from '@playwright/test'
import type { Sample } from '../scripts/shelf-timing'

/** A press, a key, a wheel's turn, a finger's first move or its lift, by the
 * time the browser gave its event. */
export interface Heard {
  type: string
  at: number
}

interface ShelfProbe {
  samples: Sample[]
  /** Its own work, in ms. */
  cost: number
  still: () => boolean
}
type ProbeWindow = { shelf: ShelfProbe }

const HEARD = 'shelf-heard'

export const addShelfProbe = (page: Page, name: string) =>
  page.addInitScript(
    ({ row, key }) => {
      const now = () => performance.timeOrigin + performance.now()
      const samples: Sample[] = []
      const probe: ShelfProbe = {
        samples,
        cost: 0,
        // Nothing moved nor waited for a picture in the last 12 frames.
        still: () => {
          const last = samples.slice(-12)
          const same = (now: Sample) =>
            now.x === last[0]!.x &&
            now.y === last[0]!.y &&
            !now.blank.length &&
            !now.wrong.length
          return last.length === 12 && last.every(same)
        },
      }
      let section: Element | undefined
      const look = (): Omit<Sample, 'at'> => {
        const heading = document.querySelector('main h1')?.textContent ?? ''
        const base = {
          x: 0,
          y: scrollY,
          focus: null,
          title: heading && `${location.pathname} ${heading}`,
          whole: [],
          blank: [],
          wrong: [],
        }
        if (!section?.isConnected)
          section = [...document.querySelectorAll('main section')].find(
            (one) => one.querySelector('h2')?.textContent === row,
          )
        const view = section
          ?.querySelector('[data-slot="carousel-content"]')
          ?.getBoundingClientRect()
        const items = [...(section?.querySelectorAll('li') ?? [])]
        if (!view || !items[0]) return base
        const [whole, blank, wrong]: [string[], string[], string[]] = [
          [],
          [],
          [],
        ]
        let focus: string | null = null
        const start = items[0].getBoundingClientRect()
        for (const item of items) {
          const box = item.getBoundingClientRect()
          const seen =
            Math.min(box.right, view.right) - Math.max(box.left, view.left)
          if (seen < box.width / 4) continue
          const link = item.querySelector('a')
          const id = link?.pathname.split('/').at(-1)
          if (!link || !id) continue
          const isWhole = seen > box.width - 1
          if (isWhole) whole.push(id)
          if (isWhole && link.matches(':focus-visible')) focus = id
          if (box.bottom < 0 || box.top > innerHeight) continue
          const picture = item.querySelector('img')
          if (!picture?.complete || !picture.naturalWidth) blank.push(id)
          else if (!picture.currentSrc.endsWith(`/${id}.jpg`)) wrong.push(id)
        }
        return {
          ...base,
          x: Math.round((view.left - start.left) * 10) / 10,
          focus,
          whole,
          blank,
          wrong,
        }
      }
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
        'wheel',
        'touchmove',
        'touchend',
      ])
        addEventListener(
          type,
          (event) => {
            const heard = JSON.parse(
              sessionStorage.getItem(key) ?? '[]',
            ) as Heard[]
            // A swipe starts at its first move; the others only follow it.
            if (type === 'touchmove' && heard.at(-1)?.type === type) return
            heard.push({ type, at: performance.timeOrigin + event.timeStamp })
            sessionStorage.setItem(key, JSON.stringify(heard))
          },
          { capture: true, passive: true },
        )
      Object.assign(window, { shelf: probe } satisfies ProbeWindow)
    },
    { row: name, key: HEARD },
  )

/** Forgets what was heard; the last sample stays, to compare with. */
export const forget = (page: Page) =>
  page.evaluate((key) => {
    sessionStorage.removeItem(key)
    const { samples } = (window as unknown as ProbeWindow).shelf
    samples.splice(0, samples.length - 1)
  }, HEARD)

/** Waits for the row to rest, `limit` ms at most. */
export const rest = (page: Page, limit = 4000) =>
  page
    .waitForFunction(
      () => (window as unknown as ProbeWindow).shelf.still(),
      undefined,
      { timeout: limit },
    )
    // What did not come by then is a failure of the command, counted so.
    .catch(() => undefined)

/** What the page drew and heard since `forget`; nothing while it leaves for
 * another document. */
export const seen = (
  page: Page,
): Promise<{ samples: Sample[]; cost: number; heard: Heard[] }> =>
  page
    .evaluate((key) => {
      const { samples, cost } = (window as unknown as ProbeWindow).shelf
      const heard = JSON.parse(sessionStorage.getItem(key) ?? '[]') as Heard[]
      return { samples, cost, heard }
    }, HEARD)
    .catch(() => ({ samples: [], cost: 0, heard: [] }))
