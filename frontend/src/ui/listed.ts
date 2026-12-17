// A list in words (#2029): "a, b e c", and "a, b ou c" for choices. The one join of the app's copy.

/** "a, b e c"; `last` is the word before the last item ("ou" for choices). */
export const listed = (items: readonly string[], last: 'e' | 'ou' = 'e') =>
  items.length <= 1
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} ${last} ${items.at(-1)}`
