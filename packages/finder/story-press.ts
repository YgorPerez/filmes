// Presses in the plays of the screen stories: a Modal is drawn outside the
// canvas, so they look in the whole document.

import { Platform } from 'react-native'

export type Play = {
  userEvent: { click: (element: Element) => Promise<void> }
}

/** Runs a play as on a TV, where the app says where the remote starts and lands:
 * a browser's `Platform` is no TV. */
export async function onTv(play: () => Promise<void>) {
  const platform = Platform as { isTV?: boolean }
  platform.isTV = true
  try {
    await play()
  } finally {
    delete platform.isTV
  }
}

/** The first of `selector` that says `words`, once it is there, in as many
 * frames as `tries`. */
export async function find(selector: string, words: string, tries = 60) {
  for (let i = 0; i < tries; i++) {
    const found = [...document.querySelectorAll(selector)].find(
      (node) => (node.getAttribute('aria-label') ?? node.textContent) === words,
    )
    if (found) return found
    await new Promise(requestAnimationFrame)
  }
  throw new Error('No ' + words)
}

const frames = async (count: number) => {
  for (let i = 0; i < count; i++) await new Promise(requestAnimationFrame)
}

/** `check` throws until what it looks for is there: a page that scrolls says
 * so some frames later. Once there, it stays there. */
export async function settles(check: () => void) {
  for (let i = 0; i < 120; i++) {
    try {
      check()
      break
    } catch {
      // The last try, below, says what is missing.
      await frames(1)
    }
  }
  await frames(12)
  check()
}

/** The logo of the TV's menu, at the top of the safe area (5% of the
 * 960 by 540 page) on every page, open or closed (#3263). */
export function pinnedLogo() {
  const logo = document.querySelector('[aria-label="Finder"]')
  if (!logo) throw new Error('No logo in the menu')
  const box = logo.getBoundingClientRect()
  // In the 320 by 112 wordmark, the F goes from 4 to 76 and from 15 to 99.
  const left = box.left + (4 * box.width) / 320
  const top = box.top + (15 * box.height) / 112
  if (Math.abs(left - 13) > 1 || Math.abs(top - 27) > 1)
    throw new Error(`The logo is at ${left}, ${top}`)
  return { logo, bottom: box.top + (99 * box.height) / 112 }
}

export const press = (userEvent: Play['userEvent']) => async (words: string) =>
  userEvent.click(await find('[role=button]', words))

/** A button of the open sheet. */
export const inSheet = (words: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="dialog"] *')].find(
    (piece) => piece.role === 'button' && piece.textContent === words,
  )

/** OK held on `card`, until its sheet is open: react-native-web takes a long
 * press from the pointer alone. */
export async function holdOk(card: HTMLElement) {
  const hand = (type: string) =>
    card.dispatchEvent(new MouseEvent(type, { bubbles: true, buttons: 1 }))
  hand('mousedown')
  for (const start = performance.now(); !inSheet('Ver detalhes');) {
    if (performance.now() - start > 15_000) throw new Error('No sheet')
    await new Promise(requestAnimationFrame)
  }
  hand('mouseup')
}
