import type { ReactNode } from 'react'
import { FilmCover } from './kit/film-cover'
import { FilmTitle } from './kit/film-title'
import type { SearchItem } from './search-items'

// The row of a Catálogo search result (#924), the same in every search:
// the top bar's box, `/buscar`, and each film picker (Diário, the Lista
// editor, the Casa, Dar notas, Indicar, Parecido com, Outro filme). A film
// has its small tape, its title (the Brazilian one, the year and the
// original when it differs), and the directors and the votes; a name, its
// roles. Never the raw id.

/** The tape's width: a phone row of 44px holds it. */
const TAPE = 'w-10'

export function SearchResultRow({
  item,
  poster = null,
  aside,
  below,
}: {
  item: SearchItem
  /** A film's poster, once known; without it, the title written on the tape. */
  poster?: string | null
  /** What the row says after the meta: her Nota, "Na lista". */
  aside?: ReactNode
  /** A line of its own under the meta, in the text's colour: why an
   * Indicação would not enter (#1425). */
  below?: ReactNode
}) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-md">
      {item.film && (
        <FilmCover
          small
          poster={poster}
          title={item.title}
          sizes="40px"
          className={TAPE}
        />
      )}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <FilmTitle
          title={item.title}
          year={item.year}
          original={item.original}
          titleClassName="font-semibold"
        />
        {(item.meta !== '' || aside) && (
          <span className="text-meta text-ink-2">
            {item.meta}
            {item.meta !== '' && aside ? ' · ' : null}
            {aside}
          </span>
        )}
        {below && <span className="text-meta text-fg">{below}</span>}
      </span>
    </span>
  )
}
