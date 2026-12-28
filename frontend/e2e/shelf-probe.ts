// What the timing of the shelves (`shelf-navigation.e2e.ts`, #4428) sees at
// each frame (`frame-probe.ts`): where the row stands, the card with the focus
// and the cards in sight with no picture.

import type { Page } from '@playwright/test'
import type { Sample } from '../scripts/shelf-timing'
import { addFrameProbe, seenOf } from './frame-probe'

export { forget, rest } from './frame-probe'

type Look = Omit<Sample, 'at'>

/** The row called `row`. Runs in the page: it sees only what is in it. */
const shelfLook = (row: string) => {
  let section: Element | undefined
  const findRow = () => {
    if (!section?.isConnected)
      section = [...document.querySelectorAll('main section')].find(
        (one) => one.querySelector('h2')?.textContent === row,
      )
    return section
  }
  /** What is wrong with the picture of a card in the window: not there yet, or
   * another's. */
  const faultOf = (item: Element, { top, bottom }: DOMRect, id: string) => {
    if (bottom < 0 || top > innerHeight) return null
    const picture = item.querySelector('img')
    if (!picture?.complete || !picture.naturalWidth) return 'blank'
    return picture.currentSrc.endsWith(`/${id}.jpg`) ? null : 'wrong'
  }
  const cardsIn = (items: Element[], view: DOMRect) => {
    const found = {
      focus: null as string | null,
      whole: [] as string[],
      blank: [] as string[],
      wrong: [] as string[],
    }
    for (const item of items) {
      const box = item.getBoundingClientRect()
      const seen =
        Math.min(box.right, view.right) - Math.max(box.left, view.left)
      if (seen < box.width / 4) continue
      const link = item.querySelector('a')
      const id = link?.pathname.split('/').at(-1)
      if (!link || !id) continue
      if (seen > box.width - 1) {
        found.whole.push(id)
        if (link.matches(':focus-visible')) found.focus = id
      }
      const fault = faultOf(item, box, id)
      if (fault) found[fault].push(id)
    }
    return found
  }
  return (): Look => {
    const heading = document.querySelector('main h1')?.textContent ?? ''
    const page = {
      y: scrollY,
      title: heading && `${location.pathname} ${heading}`,
    }
    const shelf = findRow()
    const view = shelf
      ?.querySelector('[data-slot="carousel-content"]')
      ?.getBoundingClientRect()
    const items = [...(shelf?.querySelectorAll('li') ?? [])]
    if (!view || !items[0])
      return { ...page, x: 0, focus: null, whole: [], blank: [], wrong: [] }
    const start = items[0].getBoundingClientRect()
    return {
      ...page,
      x: Math.round((view.left - start.left) * 10) / 10,
      ...cardsIn(items, view),
    }
  }
}

export const addShelfProbe = (page: Page, name: string) =>
  addFrameProbe(
    page,
    shelfLook,
    (now: Look, before: Look) =>
      now.x === before.x &&
      now.y === before.y &&
      !now.blank.length &&
      !now.wrong.length,
    name,
  )

/** What the page drew and heard since `forget`. */
export const seen = (page: Page) => seenOf<Look>(page)
