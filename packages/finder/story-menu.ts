// The TV's menu over a page (#3552), for the plays of the screens in her
// shell: closed it is the icons alone, and entering it moves nothing.

import { RAIL_WIDTH } from './viewport'

const box = (piece: Element) => piece.getBoundingClientRect()

async function until(what: string, found: () => boolean) {
  for (const start = performance.now(); !found();) {
    if (performance.now() - start > 10_000) throw new Error('No ' + what)
    await new Promise(requestAnimationFrame)
  }
}

/** Closed over the page, then open with `current` in focus. The story ends
 * with it open. */
export const menuOver =
  (current: string) =>
  async ({ canvasElement }: { canvasElement: HTMLElement }) => {
    const menu = canvasElement.querySelector<HTMLElement>(
      '[data-testid="menu"]',
    )!
    const items = [...menu.querySelectorAll<HTMLElement>('[role="tab"]')]
    const closed = (when: string) => {
      // A face with no Avatar has its initial.
      const named = [...items, menu].some((piece) =>
        /[a-z]{2}/i.test(piece.textContent),
      )
      if (box(menu).width !== RAIL_WIDTH || named)
        throw new Error('The menu is open ' + when)
    }
    // What scrolls sideways goes under the menu: its own box starts beside it.
    const page = () =>
      [...canvasElement.querySelectorAll('*')].filter(
        (piece) => !menu.contains(piece) && !piece.contains(menu),
      )
    const places = () =>
      page()
        .map((piece) => {
          const { x, y, width, height } = box(piece)
          return [x, y, width, height].map(Math.round).join()
        })
        .join(' ')
    const focus = async (piece: HTMLElement) => {
      piece.focus({ preventScroll: true })
      await new Promise(requestAnimationFrame)
    }

    closed('on the page')
    // A TV may cut what is nearer the edge (#4147).
    for (const item of items) {
      const left = box(item.querySelector('img, svg') ?? item).x
      if (left < 48) throw new Error(item.ariaLabel + ' starts at ' + left)
    }
    for (const piece of page())
      if (
        piece.matches('[tabindex="0"], [role="heading"]') &&
        // A tab that is not on has no size.
        box(piece).width &&
        box(piece).x < RAIL_WIDTH
      )
        throw new Error('Under the menu: ' + piece.textContent)
    const names = items.map((item) => item.ariaLabel?.split(',')[0]).join(', ')
    if (names !== 'Início, Explorar, Para ver, Sessões, Buscar, Você')
      throw new Error('A screen reader hears ' + names)
    // react-native-web drops `accessibilityState`: the ground tells.
    const here = items.filter(
      (item) => getComputedStyle(item).backgroundColor !== 'rgba(0, 0, 0, 0)',
    )
    if (here.map((item) => item.ariaLabel?.split(',')[0]).join() !== current)
      throw new Error('The menu is on ' + here.map((item) => item.ariaLabel))

    // The picture and the fonts of the page have come.
    await document.fonts.ready
    let still = ''
    await until('page at rest', () => still === (still = places()))
    await focus(here[0]!)
    await until('open menu', () => box(menu).width === 279)
    if (!menu.textContent?.includes('InícioExplorarPara verSessõesBuscarVocê'))
      throw new Error('The open menu says ' + menu.textContent)
    if (places() !== still) throw new Error('The page moved under the menu')
    here[0]!.blur()
    await until('closed menu', () => box(menu).width === RAIL_WIDTH)
    closed('after she left it')
    if (places() !== still) throw new Error('The page moved with the menu')
    await focus(here[0]!)
  }

/** How many of `pieces` stand on the first line. */
export function firstLine(pieces: Iterable<Element>) {
  const tops = [...pieces].map((piece) => Math.round(box(piece).y))
  return tops.filter((top) => top === tops[0]).length
}
