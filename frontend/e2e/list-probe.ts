// What the timing of a long list (`long-lists.e2e.ts`, #4440) sees at each
// frame (`frame-probe.ts`): where the page stands, the titles in sight and
// their place in the list, the room with no row drawn, and the sheet or the
// page of a title.

import type { Page } from '@playwright/test'
import type { ListSample } from '../scripts/list-timing'
import { addFrameProbe, lastOf, seenOf } from './frame-probe'

export { forget, rest } from './frame-probe'

/** `reading`: the open sheet has the title's name, not yet its page. */
type Look = Omit<ListSample, 'at'> & { reading: boolean }

/** Runs in the page: it sees only what is in it. */
const listLook = () => {
  const hasPicture = (link: Element) => {
    const picture = link.querySelector('img')
    return picture?.complete && picture.naturalWidth
  }
  /** The titles in sight, from the rows with their boxes. */
  const titlesIn = (rows: { item: Element; box: DOMRect }[], first: number) => {
    const cards: [number, string, number][] = []
    const blank: string[] = []
    let focus: string | null = null
    let next = first
    for (const { item, box } of rows) {
      // A run of rows after a hole says where it starts.
      const i = Number(item.getAttribute('data-first') ?? next)
      next = i + 1
      if (box.bottom <= 0 || box.top >= innerHeight) continue
      const link = item.querySelector<HTMLAnchorElement>('a[data-card-title]')
      if (!link) continue
      const id = link.pathname.split('/').at(-1)!
      cards.push([i, id, Math.round(box.top * 10) / 10])
      if (!hasPicture(link)) blank.push(id)
      if (link.matches(':focus-visible')) focus = id
    }
    return { cards, blank, focus }
  }
  /** Union of the visible row intervals, including the grid's normal gap.
   * A focused row can be far from the other rows in the DOM. */
  const bareOf = (list: Element, boxes: DOMRect[]) => {
    const whole = list.getBoundingClientRect()
    const start = Math.max(whole.top, 0)
    const end = Math.min(whole.bottom, innerHeight)
    const gap = Number.parseFloat(getComputedStyle(list).rowGap) || 0
    let covered = start
    let bare = 0
    for (const box of boxes.sort((a, b) => a.top - b.top)) {
      if (box.top >= end) break
      bare += Math.max(0, box.top - covered)
      covered = Math.max(covered, box.bottom + gap)
    }
    return Math.round(bare + Math.max(0, end - covered))
  }
  const listed = (list: Element | null) => {
    if (!list) return { cards: [], blank: [], focus: null, bare: 0 }
    const first = Number(list.getAttribute('data-first'))
    const rows = [...list.children].map((item) => ({
      item,
      box: item.getBoundingClientRect(),
    }))
    const bare = bareOf(
      list,
      rows.map(({ box }) => box),
    )
    return { ...titlesIn(rows, first), bare }
  }
  const sheetNow = () => {
    const sheet = document.querySelector('dialog.ds-sheet')
    const { top, left, width, height } =
      sheet?.getBoundingClientRect() ?? new DOMRect()
    // It rises as wide as the phone, and comes from the right elsewhere.
    const shown =
      width < innerWidth
        ? Math.min(innerWidth - left, width)
        : Math.min(innerHeight - top, height)
    // The title's page, or its skeleton with the name on it.
    const name = sheet?.querySelector(
      '[data-sheet-body] :is(article, [aria-busy]) h2',
    )
    return {
      sheet: width ? (name?.textContent ?? '') : null,
      shown: Math.max(0, Math.round(shown)),
      reading: !!width && !sheet?.querySelector('[data-sheet-body] article'),
    }
  }
  const text = (selector: string) =>
    document.querySelector(selector)?.textContent ?? ''
  return (): Look => {
    const list = document.querySelector('main ul.poster-grid[data-first]')
    // The button that asks for more, or the skeletons over it.
    const foot = list?.nextElementSibling?.getBoundingClientRect()
    return {
      y: scrollY,
      left: document.documentElement.scrollHeight - innerHeight - scrollY,
      waiting: !!foot && foot.top < innerHeight && foot.bottom > 0,
      ...listed(list),
      ...sheetNow(),
      title: list ? '' : text('main h1'),
    }
  }
}

export const addListProbe = (page: Page) =>
  addFrameProbe(
    page,
    listLook,
    (now: Look, before: Look) =>
      now.y === before.y &&
      now.left === before.left &&
      now.shown === before.shown &&
      !now.blank.length &&
      !now.reading,
    null,
  )

/** What the page drew and heard since `forget`. */
export const seen = (page: Page) => seenOf<Look>(page)

/** Where the page stands now. */
export const latest = (page: Page) => lastOf<Look>(page)
