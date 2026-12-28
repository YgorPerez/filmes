// What the timing of the shelves (`shelf-navigation.e2e.ts`, #4428) sees at
// each frame (`frame-probe.ts`): where the row stands, the card with the focus
// and the cards in sight with no picture.

import type { Page } from '@playwright/test'
import type { Sample } from '../scripts/shelf-timing'
import { addFrameProbe, seenOf } from './frame-probe'

export { forget, rest } from './frame-probe'

type Look = Omit<Sample, 'at'>

export const addShelfProbe = (page: Page, name: string) =>
  addFrameProbe(
    page,
    (row: string) => {
      let section: Element | undefined
      return (): Omit<Sample, 'at'> => {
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
    },
    (now: Look, before: Look) =>
      now.x === before.x &&
      now.y === before.y &&
      !now.blank.length &&
      !now.wrong.length,
    name,
  )

/** What the page drew and heard since `forget`. */
export const seen = (page: Page) => seenOf<Look>(page)
