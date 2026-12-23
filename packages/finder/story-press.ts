// Presses in the plays of the screen stories: a Modal is drawn outside the
// canvas, so they look in the whole document.

export type Play = {
  userEvent: { click: (element: Element) => Promise<void> }
}

/** The first of `selector` that says `words`, once it is there. */
export async function find(selector: string, words: string) {
  for (let i = 0; i < 60; i++) {
    const found = [...document.querySelectorAll(selector)].find(
      (node) => (node.getAttribute('aria-label') ?? node.textContent) === words,
    )
    if (found) return found
    await new Promise(requestAnimationFrame)
  }
  throw new Error('No ' + words)
}

export const press = (userEvent: Play['userEvent']) => async (words: string) =>
  userEvent.click(await find('[role=button]', words))
