import { formatNumber } from './format-number'
import { FilmCover } from './film-cover'

// A ranking (#611): each row a label, a bar as long as its share of the
// first and the number, with a link and a film's tape when it has them
// ("Diretores mais vistos", "Filmes mais Trocados"). The list is the text a
// screen reader reads; the bar is drawn for the eye only.

export interface BarItem {
  readonly label: string
  readonly value: number
  /** Where the label goes: the Pessoa's, the film's page. */
  readonly href?: string
  /** A film's poster, or `null` for its title on the tape. Left out, the
   * row has no tape. */
  readonly poster?: string | null
}

/** The bar: its length is `share` (0 to 1) of the row's width. The
 * Estatísticas' progress draws its "n de N" with it too (#621). */
export function Bar({ share }: { share: number }) {
  return (
    <svg aria-hidden="true" className="h-2 w-full" focusable="false">
      <rect className="fill-surface-2" height="100%" rx="2" width="100%" />
      <rect
        className="fill-stamp"
        height="100%"
        rx="2"
        width={`${Math.max(share * 100, share > 0 ? 1 : 0)}%`}
      />
    </svg>
  )
}

function Row({ item, max }: { item: BarItem; max: number }) {
  return (
    <li className="flex items-center gap-sm">
      {item.poster === undefined ? null : (
        <FilmCover
          small
          poster={item.poster}
          title={item.label}
          className="w-10"
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-2xs">
        <span className="flex items-baseline justify-between gap-sm text-body">
          {item.href ? (
            <a className="min-w-0 truncate text-ink underline" href={item.href}>
              {item.label}
            </a>
          ) : (
            <span className="min-w-0 truncate text-ink">{item.label}</span>
          )}
          <span className="font-display text-meta-strong text-ink tabular-nums">
            {formatNumber(item.value)}
          </span>
        </span>
        <Bar share={max > 0 ? item.value / max : 0} />
      </div>
    </li>
  )
}

export function BarList({
  caption,
  items,
}: {
  /** The list's name, for a screen reader; the page titles it on screen. */
  caption: string
  /** In the order to show, the biggest usually first. */
  items: readonly BarItem[]
}) {
  const max = Math.max(0, ...items.map((item) => item.value))
  return (
    <ol aria-label={caption} className="flex flex-col gap-md">
      {items.map((item) => (
        <Row key={`${item.label}-${item.href ?? ''}`} item={item} max={max} />
      ))}
    </ol>
  )
}
