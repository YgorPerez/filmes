// Checkboxes kept in React state, on a form that also posts without the
// JavaScript: one marked before the page hydrates stays marked (React
// keeps what the box shows), but no `onChange` tells the state. Once the
// page hydrates, the state starts from the boxes as the screen shows them
// (#984).

import { useEffect, useState, type RefObject } from 'react'

/** The values of the checkboxes marked under `ref`, from `initial` and
 * then from the boxes as the page hydrates; `mark` follows each change. */
export function useMarkedAtHydration(
  ref: RefObject<HTMLElement | null>,
  initial: () => Iterable<string>,
) {
  const [marked, setMarked] = useState<ReadonlySet<string>>(
    () => new Set(initial()),
  )
  useEffect(() => {
    const boxes = ref.current?.querySelectorAll<HTMLInputElement>(
      'input[type=checkbox]:checked',
    )
    if (boxes) setMarked(new Set([...boxes].map((box) => box.value)))
  }, [ref])
  const mark = (value: string, on: boolean) =>
    setMarked((now) => {
      const next = new Set(now)
      if (on) next.add(value)
      else next.delete(value)
      return next
    })
  return { marked, mark }
}
