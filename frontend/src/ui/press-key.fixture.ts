// A key pressed on a field as a person presses it, for a story's play
// (#1450). In the stories test (`stories.browser.test.tsx`) it is Chrome's
// own keyboard, whose trusted events let the browser run its microtask
// checkpoint between two listeners, where a re-render out of turn put the
// Painel's range back on its old step; Testing Library's keyboard does not
// move a range at all. In Storybook's own page, the range's step and the
// event the key gives.

type Press = (keys: string) => Promise<void>

const SLOT = '__filmesPressKey'

const slot = globalThis as typeof globalThis & { [SLOT]?: Press }

/** The real keyboard, set by the stories test. */
export function setRealKeyboard(press: Press) {
  slot[SLOT] = press
}

/** ArrowRight on the range, as the keyboard moves it one step. */
export async function pressArrowRight(range: HTMLInputElement) {
  range.focus()
  const press = slot[SLOT]
  if (press) return press('{ArrowRight}')
  range.stepUp()
  range.dispatchEvent(new Event('input', { bubbles: true }))
}
