// A file name that wraps only where it has a separator (#1363): a break
// after each `_`, `-`, `.` or `/`, so "minhas_notas_2024.csv" goes to the
// next line as "minhas_" and "notas_2024.csv", never "minhas_no" and
// "tas_2024.csv". A word longer than the line, with no separator in it,
// still breaks, so nothing runs out of the card.
import { Fragment } from 'react'

const SEPARATED = /(?<=[_\-./])/

/** Each part with where it starts in the text: its key. */
const pieces = (text: string) => {
  let at = 0
  return text.split(SEPARATED).map((part) => {
    const piece = { at, part }
    at += part.length
    return piece
  })
}

export function Breakable({ text }: { text: string }) {
  const parts = pieces(text)
  return (
    <span className="break-words">
      {parts.map(({ at, part }, i) => (
        <Fragment key={at}>
          {part}
          {i < parts.length - 1 && <wbr />}
        </Fragment>
      ))}
    </span>
  )
}
