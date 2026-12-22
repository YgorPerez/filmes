import { type RefObject, useEffectEvent, useLayoutEffect } from 'react'

/** What she typed in `input` before React took it over (#2831, #2869):
 * React does not know that text, and would put the field back to its own
 * `value`. As the field hydrates, `take` gets it as if typed then. A field
 * React draws itself already holds `value`, and takes nothing. */
export function useTypedEarly(
  input: RefObject<HTMLInputElement | null>,
  value: string,
  take: (text: string) => void,
) {
  const adopt = useEffectEvent(() => {
    const typed = input.current?.value
    if (typed !== undefined && typed !== value) take(typed)
  })
  useLayoutEffect(() => adopt(), [])
}
