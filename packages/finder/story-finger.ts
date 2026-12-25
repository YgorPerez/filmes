// A finger for the plays of the stories (#3482): Gesture Handler hears the
// pointer's events, which Testing Library's click does not make.

export type Finger = {
  down: () => void
  /** To `x`, `y` from where it touched. */
  move: (x: number, y: number) => void
  up: () => void
}

/** The browser captures only its own pointers, and throws for this one. */
const capture = {
  setPointerCapture: () => undefined,
  releasePointerCapture: () => undefined,
  hasPointerCapture: () => true,
}

/** A finger on `node`, `from.x` and `from.y` away from its middle. A second
 * one is another `pointerId`. */
export function fingerOn(
  node: HTMLElement,
  from = { x: 0, y: 0 },
  pointerId = 7,
): Finger {
  Object.assign(node, capture)
  const { left, top, width, height } = node.getBoundingClientRect()
  let x = left + width / 2 + from.x
  let y = top + height / 2 + from.y
  const start = { x, y }
  const tell = (type: string, buttons: number) =>
    node.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        pointerId,
        pointerType: 'touch',
        isPrimary: pointerId === 7,
        buttons,
        clientX: x,
        clientY: y,
      }),
    )
  return {
    down: () => tell('pointerdown', 1),
    move: (dx, dy) => {
      x = start.x + dx
      y = start.y + dy
      tell('pointermove', 1)
    },
    up: () => tell('pointerup', 0),
  }
}
