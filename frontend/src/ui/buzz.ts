/** The device vibrates, where the browser has it and lets the page use it: a
 * short buzz, unless it is given another pattern. */
export function buzz(pattern: number | number[] = 12) {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator)
    navigator.vibrate(pattern)
}
