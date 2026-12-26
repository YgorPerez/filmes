// The player's frame and its buttons' look, shared by the player and the screen before it.

export const tap =
  'grid place-items-center rounded-full text-fg transition-colors hover:bg-fg/15 focus-visible:outline-2 focus-visible:outline-fg data-hidden:hidden data-disabled:opacity-40'

// The player fits the screen with the app's bar (the tabs at a phone's foot,
// the header from 900px), held sideways too, and scrolls clear of it. Its
// own classes: a generic one here (mx-auto) would be generated again after
// the app's stylesheet and beat its responsive variants (finder-player.css).
const fit =
  '[--player-room:calc(var(--spacing-tab-room)+var(--tabs-room,0px))] min-[900px]:[--player-room:calc(4rem+var(--tabs-room,0px))] ms-auto me-auto max-w-[calc((100dvh-var(--player-room)-var(--bar-room,1rem))*16/9)] scroll-mb-(--player-room) min-[900px]:scroll-mt-(--player-room) min-[900px]:scroll-mb-0'

export const frameClass =
  fit +
  ' @container group/player relative aspect-video w-full overflow-hidden rounded-md bg-canvas font-ui text-fg scheme-dark'

/** `Toque para tela cheia` (whole-player.tsx), under the player's top bar. */
export const fullscreenPill =
  'absolute inset-x-0 top-16 z-40 m-auto size-fit min-h-11 rounded-full bg-canvas/90 px-4 font-ui text-control-m text-fg transition-opacity duration-200 focus-visible:outline-2 focus-visible:outline-fg'

/** The button of the panel `kind` on the screen: the one pressed may have left
 * with the loading screen. */
const openerOf = (kind: string) =>
  Array.from(
    document.querySelectorAll<HTMLElement>(`[data-opens="${kind}"]`),
  ).find((button) => {
    const away = button.closest('[hidden]')
    // At the top of the screen it shows from a season that is not open.
    return !away || away.querySelector('[data-stuck]')
  })

/** On the small player one button opens them all (#3654); turned sideways,
 * the panel it opened is Opções', as Episódios always is there (#3780). */
export const shownOpener = (kind: string) =>
  openerOf(kind) ?? openerOf('choices') ?? openerOf('options')

/** Brings the whole player into view as it starts (it may sit below the
 * ficha's header), and leaves it alone when it already is. */
export function reveal(frame: HTMLElement | null) {
  // At the top of an upright phone it is in view already (#3654).
  if (frame?.closest('[data-stuck]')) return
  // A statement: a browser's scrollIntoView may return a promise, which
  // React would take for a cleanup.
  frame?.scrollIntoView({ block: 'nearest' })
}
