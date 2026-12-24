// A long page of the phone and the TV in blocks of a few lines (#2983, #3195): the page scrolls as one, so only the
// blocks near the screen are drawn (`block-list.tsx`) and the others keep their room.

export type Block<T> = {
  readonly key: string
  /** Over the first block of a part: a month of the Diário. */
  readonly title?: string
  readonly items: readonly T[]
}

/** `items` in blocks of `size`. */
export const blocksOf = <T>(
  items: readonly T[],
  size: number,
): readonly Block<T>[] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, at) => ({
    key: String(at),
    items: items.slice(at * size, (at + 1) * size),
  }))

/** The first and the last of the blocks, one under the other, that stand between `from` and `to`. */
export function blocksInView(
  heights: readonly number[],
  from: number,
  to: number,
): [number, number] {
  const end = heights.length - 1
  let first = 0
  let bottom = heights[0] ?? 0
  while (first < end && bottom <= from) bottom += heights[++first]!
  let last = first
  while (last < end && bottom < to) bottom += heights[++last]!
  return [first, last]
}
