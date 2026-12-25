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

/** A finger on the middle of `node`. */
export function fingerOn(node: HTMLElement): Finger {
  Object.assign(node, capture)
  const { left, top, width, height } = node.getBoundingClientRect()
  let x = left + width / 2
  let y = top + height / 2
  const start = { x, y }
  const tell = (type: string, buttons: number) =>
    node.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        pointerId: 7,
        pointerType: 'touch',
        isPrimary: true,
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
