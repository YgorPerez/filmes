// What the timing of Explorar's title search (`search-results.e2e.ts`, #4434)
// sees at each frame (`frame-probe.ts`): the text in the box, the titles in
// sight and their pictures, and the sheet of a title.

import type { Page } from '@playwright/test'
import type { SearchSample } from '../scripts/search-timing'
import { addFrameProbe, seenOf } from './frame-probe'

type Look = Omit<SearchSample, 'at'>

type Files = Readonly<Record<string, string>>

/** Runs in the page: it sees only what is in it. `kept`: how many reads the
 * browser keeps, a whole session's; it keeps 250 unless told. */
const searchLook = ({ kept, files }: { kept: number; files: Files }) => {
  performance.setResourceTimingBufferSize(kept)
  /** What is wrong with the picture of a card: not there yet, or another's. */
  const faultOf = (picture: HTMLImageElement | null, id: string) => {
    if (!picture) return null
    if (!picture.complete || !picture.naturalWidth) return 'blank'
    const file = picture.currentSrc.split('/').at(-1)
    return files[id] && file !== files[id] ? 'wrong' : null
  }
  const titlesNow = () => {
    const found = {
      cards: [] as string[],
      blank: [] as string[],
      wrong: [] as string[],
    }
    for (const link of document.querySelectorAll<HTMLAnchorElement>(
      'main .poster-grid a[data-card-title]',
    )) {
      const { top, bottom } = link.getBoundingClientRect()
      if (bottom < 0 || top > innerHeight) continue
      const id = link.pathname.split('/').at(-1)!
      found.cards.push(id)
      const fault = faultOf(link.querySelector('img'), id)
      if (fault) found[fault].push(id)
    }
    return found
  }
  const sheetNow = () => {
    const dialog = document.querySelector('dialog.ds-sheet')
    const { top, left, width, height } =
      dialog?.getBoundingClientRect() ?? new DOMRect()
    // It rises as wide as the phone, and comes from the right elsewhere.
    const shown =
      width < innerWidth
        ? Math.min(innerWidth - left, width)
        : Math.min(innerHeight - top, height)
    // The title's page, or its skeleton with the name on it.
    const name = dialog?.querySelector(
      '[data-sheet-body] :is(article, [aria-busy]) h2',
    )
    return {
      sheet: width ? (name?.textContent ?? '') : null,
      shown: Math.max(0, Math.round(shown)),
    }
  }
  const has = (selector: string) => document.querySelector(selector) !== null
  return (): Look => {
    const box = document.querySelector<HTMLInputElement>(
      'main input[type="search"]',
    )
    const titles = titlesNow()
    const pending = has('main section[aria-busy="true"]')
    return {
      text: box?.value ?? '',
      focused: document.activeElement === box,
      pending,
      empty: !pending && !titles.cards.length && has('main h2'),
      ...titles,
      ...sheetNow(),
    }
  }
}

/** `pictures` has the file of each title's picture; one left out of it is
 * not judged. */
export const addSearchProbe = (page: Page, pictures: Files) =>
  addFrameProbe(
    page,
    searchLook,
    (now: Look, before: Look) =>
      !now.pending &&
      !now.blank.length &&
      !now.wrong.length &&
      now.text === before.text &&
      now.cards.join() === before.cards.join() &&
      now.shown === before.shown &&
      // An open sheet has its title.
      now.sheet !== '',
    { kept: 5000, files: pictures },
  )

/** What the page drew and heard since `forget`. */
export const seen = (page: Page) => seenOf<Look>(page)

/** The page's read of the search of `text`, sent after `since`: when it was
 * sent and when its answer was in, from there. */
export const readOf = (page: Page, text: string, since: number) =>
  page.evaluate(
    ({ quoted, from }) => {
      const read = (
        performance.getEntriesByType(
          'resource',
        ) as unknown as PerformanceResourceTiming[]
      ).find(
        ({ name, startTime }) =>
          performance.timeOrigin + startTime >= from &&
          name.includes('_serverFn') &&
          decodeURIComponent(name).includes(quoted),
      )
      const at = (time: number) => performance.timeOrigin + time - from
      return read
        ? { sent: at(read.startTime), came: at(read.responseEnd) }
        : null
    },
    { quoted: `"s":"${text}"`, from: since },
  )
