import { useSyncExternalStore } from 'react'
import { subscribe, useCameFrom } from './came-from'
import {
  FRESH_MS,
  here,
  KEY,
  type KeptSheet,
  type SheetPlace,
  storage,
  type Stored,
  write,
} from './kept-sheet'

// Keeping the sheet of a film for Back (`kept-sheet.ts` says how it works): the links inside it, and the way back to the
// vote it was opened from. With the title's page and the sheet, which are the ones that keep.

const placeIn = (body: Element | null | undefined): SheetPlace | undefined =>
  body
    ? {
        tab:
          body
            .querySelector('[data-title-tabs] [aria-selected="true"]')
            ?.getAttribute('aria-controls') ?? undefined,
        scroll: body.scrollTop,
      }
    : undefined

/** Keeps `kept` for Back to this address. */
const keepSheet = (kept: KeptSheet, body: Element | null | undefined) =>
  write({ ...kept, at: here(), when: Date.now(), place: placeIn(body) })

/** The vote a sheet was kept from (#1585), still fresh: its address,
 * wherever she is now; else null. */
function keptVote(): string | null {
  try {
    const raw = storage()?.getItem(KEY)
    if (!raw) return null
    const kept = JSON.parse(raw) as Partial<Stored>
    return kept.vote === true &&
      typeof kept.at === 'string' &&
      typeof kept.when === 'number' &&
      Date.now() - kept.when <= FRESH_MS
      ? kept.at
      : null
  } catch {
    return null
  }
}

/** Whether a click opens the link here: the left button, no key held,
 * no other tab. */
const plain = (event: MouseEvent, link: Element | null | undefined) =>
  event.button === 0 &&
  !event.metaKey &&
  !event.ctrlKey &&
  !event.shiftKey &&
  !event.altKey &&
  !link?.getAttribute('target')

/** The "Abrir página" link's click (#1585): a plain one keeps the sheet
 * (`kept()`) for Back, as a name's does. */
export const keepOnOpen =
  (kept: () => KeptSheet) =>
  (event: { nativeEvent: MouseEvent; currentTarget: Element }) => {
    if (plain(event.nativeEvent, event.currentTarget))
      keepSheet(
        kept(),
        event.currentTarget
          .closest('dialog')
          ?.querySelector('[data-sheet-body]'),
      )
  }

/** A ref for a sheet's body: a plain click on the link of a name, or of
 * another title (#2978), or of the page of a studio, a country or a language
 * (#3817), inside it keeps the sheet (`kept()`) for Back. A click for a new tab leaves this
 * screen as it is. A native listener in the capture phase, so the link's
 * own click goes on as before. */
export function nameClicks(kept: () => KeptSheet) {
  return (node: HTMLElement | null) => {
    if (node === null) return
    const listen = (event: MouseEvent) => {
      const target = event.target as Element | null
      const link = target?.closest?.('a[href]')
      const href = link?.getAttribute('href') ?? ''
      if (
        !/^\/(?:nome|filme|serie|estudio|pais|idioma)\//.test(href) ||
        !plain(event, link)
      )
        return
      keepSheet(kept(), node.closest('[data-sheet-body]'))
    }
    node.addEventListener('click', listen, true)
    return () => node.removeEventListener('click', listen, true)
  }
}

/** The vote's card she opened this page from (#1585): the address of the
 * vote, which kept the card's sheet as she tapped "Abrir página", when she
 * came here from it (or the way in is not known, a page the server drew);
 * else null. Null on the server: the storage is the tab's. */
export function useVoteBack(): string | null {
  const came = useCameFrom()
  const vote = useSyncExternalStore(subscribe, keptVote, () => null)
  if (vote === null) return null
  // By the path: the router may write the vote's query its own way.
  const path = (href: string) => href.split(/[?#]/)[0]
  return came === null || path(came.href) === path(vote) ? vote : null
}
