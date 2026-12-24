/** The faces of "Quem vai assistir?" (#3312). On the phone, two on a line up
 * to four profiles, three from five on; on the TV, one line while they fit.
 * The last line stands in the middle, so no count leaves a hole. A large
 * font keeps two on a line: a name needs the room. */
export function faceGrid({
  count,
  room,
  fontScale,
  television,
}: {
  count: number
  /** The width between the page's margins. */
  room: number
  fontScale: number
  television: boolean
}) {
  const gap = television ? 16 : 12
  const columns = television
    ? Math.min(count, 7)
    : Math.min(count, count > 4 && fontScale < 1.3 ? 3 : 2)
  const largest = television ? (count > 5 ? 116 : 148) : 176
  const cell = Math.min(
    largest,
    Math.floor((room - (columns - 1) * gap) / columns),
  )
  return {
    gap,
    columns,
    cell,
    avatar: Math.min(
      cell - 12,
      television ? 104 : columns > 2 ? 88 : columns > 1 ? 112 : 136,
    ),
    width: columns * cell + (columns - 1) * gap,
  }
}
