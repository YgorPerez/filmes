// What a TV page shows without scrolling, and that no words of it are cut
// (#3553), for the plays of the screens' stories.

const SCREEN = { width: 960, height: 540 }

/** The TV pages' reading limit, in dp (`READING` in page-parts.tsx). */
const READING = 640

const shown = (piece: Element) => piece.getBoundingClientRect().width > 0

/** The pieces that hold words. react-native-web marks each with `dir`. */
const words = (root: Element) =>
  [...root.querySelectorAll<HTMLElement>('[dir="auto"]')].filter(shown)

/** Each of `pieces` is whole on the screen. */
export function onScreen(pieces: Iterable<Element>) {
  for (const piece of pieces) {
    const { top, right, bottom, left } = piece.getBoundingClientRect()
    if (top < 0 || left < 0 || right > SCREEN.width || bottom > SCREEN.height)
      throw new Error(
        `Off the screen: ${piece.ariaLabel ?? piece.textContent}, down to ${Math.round(bottom)} and out to ${Math.round(right)}`,
      )
  }
}

/** No words of `root` are cut, by their own box, by the button they are in or
 * by the screen's sides. */
export function uncut(root: Element) {
  for (const piece of words(root)) {
    const box = piece.getBoundingClientRect()
    const button = piece.closest('[role="button"]')?.getBoundingClientRect()
    if (
      piece.scrollWidth > piece.clientWidth + 1 ||
      piece.scrollHeight > piece.clientHeight + 2 ||
      box.right > SCREEN.width ||
      (button &&
        (box.top < button.top - 1 ||
          box.bottom > button.bottom + 1 ||
          box.left < button.left - 1 ||
          box.right > button.right + 1))
    )
      throw new Error('Cut: ' + piece.textContent)
  }
}

/** Running text, what is long enough for a second line, keeps the limit. */
export function readable(root: Element) {
  for (const piece of words(root)) {
    const { width } = piece.getBoundingClientRect()
    if (piece.textContent.length > 80 && width > READING)
      throw new Error(`${Math.round(width)} wide: ${piece.textContent}`)
  }
}

/** The first screen of a title's page on the TV: every piece of its header
 * and the tabs, with the page at its top. */
export function titleOnScreen(root: Element, synopsis: string) {
  const text = words(root).find((piece) => piece.textContent === synopsis)
  if (!text) throw new Error('No synopsis over the tabs')
  const buttons = [...root.querySelectorAll('[role="button"]')]
  const button = (name: string) => {
    const found = buttons.find(
      (piece) => (piece.ariaLabel ?? piece.textContent) === name,
    )
    if (!found) throw new Error('No ' + name)
    return found
  }
  const score = (name: string) => {
    const found = words(root).find((piece) =>
      piece.textContent.startsWith(name),
    )
    if (!found) throw new Error('No ' + name)
    return found
  }
  onScreen([
    root.querySelector('[role="heading"]')!,
    score('IMDb'),
    score('pra você'),
    text,
    button('Minha lista'),
    button('Já vi'),
    button('5 de 5 estrelas'),
    root.querySelector(
      '[role="tab"][aria-selected]:not([data-testid="menu"] *)',
    )!,
  ])
}
