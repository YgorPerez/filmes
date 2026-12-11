/** Scrolls the sheet's body, and only it, to `target`'s top (#1590): the
 * header with the X stays where it is. Outside a sheet, nothing moves. */
export function scrollSheetTo(target: HTMLElement | null) {
  const body = target?.closest<HTMLElement>('[data-sheet-body]')
  if (!target || !body) return
  const by =
    target.getBoundingClientRect().top - body.getBoundingClientRect().top
  body.scrollTop += by - SHEET_BODY_GAP
}

/** The body's own top padding (`py-4`), kept above a section scrolled to. */
const SHEET_BODY_GAP = 16
