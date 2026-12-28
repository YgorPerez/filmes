// What the timing of Explorar's title search (`search-results.e2e.ts`, #4434)
// sees at each frame (`frame-probe.ts`): the text in the box, the titles in
// sight and their pictures, and the sheet of a title.

import type { Page } from '@playwright/test'
import type { SearchSample } from '../scripts/search-timing'
import { addFrameProbe, seenOf } from './frame-probe'

type Look = Omit<SearchSample, 'at'>

/** `pictures` has the file of each title's picture; one left out of it is
 * not judged. */
export const addSearchProbe = (
  page: Page,
  pictures: Readonly<Record<string, string>>,
) =>
  addFrameProbe(
    page,
    // A whole session's reads: the browser keeps 250 unless told.
    ({ kept, files }: { kept: number; files: typeof pictures }) => {
      performance.setResourceTimingBufferSize(kept)
      return (): Look => {
        const box = document.querySelector<HTMLInputElement>(
          'main input[type="search"]',
        )
        const [cards, blank, wrong]: [string[], string[], string[]] = [
          [],
          [],
          [],
        ]
        for (const link of document.querySelectorAll<HTMLAnchorElement>(
          'main .poster-grid a[data-card-title]',
        )) {
          const { top, bottom } = link.getBoundingClientRect()
          if (bottom < 0 || top > innerHeight) continue
          const id = link.pathname.split('/').at(-1)!
          cards.push(id)
          const picture = link.querySelector('img')
          if (!picture) continue
          if (!picture.complete || !picture.naturalWidth) blank.push(id)
          else if (
            files[id] &&
            picture.currentSrc.split('/').at(-1) !== files[id]
          )
            wrong.push(id)
        }
        const dialog = document.querySelector('dialog.ds-sheet')
        const { top, left, width, height } =
          dialog?.getBoundingClientRect() ?? new DOMRect()
        // It rises as wide as the phone, and comes from the right elsewhere.
        const shown =
          width < innerWidth
            ? Math.min(innerWidth - left, width)
            : Math.min(innerHeight - top, height)
        const busy = document.querySelector('main section[aria-busy="true"]')
        return {
          text: box?.value ?? '',
          focused: document.activeElement === box,
          pending: busy !== null,
          empty:
            !busy &&
            !cards.length &&
            document.querySelector('main h2') !== null,
          cards,
          sheet: width
            ? (dialog!.querySelector(
                // The title's page, or its skeleton with the name on it.
                '[data-sheet-body] :is(article, [aria-busy]) h2',
              )?.textContent ?? '')
            : null,
          shown: Math.max(0, Math.round(shown)),
          blank,
          wrong,
        }
      }
    },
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
