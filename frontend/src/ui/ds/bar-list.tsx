import { AppLink } from '#/ui/app-link'
import type { ReactNode } from 'react'
import { FoldRow } from './fold-row'
import { formatNumber } from './format-number'
import { FilmCover } from './film-cover'
import { ties } from './bar-ties'

// A ranking (#611): each row a label, a bar as long as its share of the
// first and the number, with a link and a film's tape when it has them
// ("Diretores mais vistos", "Filmes mais Trocados"). The list is the text a
// screen reader reads; the bar is drawn for the eye only. When every value
// ties (five directors at 9, one film at 1), the bars would all be full and
// say nothing: the list goes without them (#1362).

export interface BarItem {
  readonly label: string
  readonly value: number
  /** Where the label goes: the Pessoa's, the film's page. */
  readonly href?: string
  /** A line under the label: who swapped the film (#1428). */
  readonly detail?: string
  /** Details revealed by opening the row. */
  readonly expanded?: ReactNode
  /** A film's poster, or `null` for its title on the tape. Left out, the
   * row has no tape. */
  readonly poster?: string | null
}

// One class per person colour, written out so Tailwind finds them.
const FILL = [
  'fill-person-1',
  'fill-person-2',
  'fill-person-3',
  'fill-person-4',
  'fill-person-5',
  'fill-person-6',
]

/** The bar: its length is `share` (0 to 1) of the row's width, in ink's
 * stamp or a Pessoa's colour. The Estatísticas' progress draws its "n de
 * N" with it too (#621). */
export function Bar({ share, color }: { share: number; color?: number }) {
  return (
    <svg aria-hidden="true" className="h-2 w-full" focusable="false">
      <rect className="fill-surface-2" height="100%" rx="2" width="100%" />
      <rect
        className={
          color === undefined ? 'fill-stamp' : FILL[(color - 1) % FILL.length]
        }
        height="100%"
        rx="2"
        width={`${Math.max(share * 100, share > 0 ? 1 : 0)}%`}
      />
    </svg>
  )
}

function Row({
  item,
  max,
  color,
  bar,
}: {
  item: BarItem
  max: number
  color?: number
  /** Whether the row draws its bar. */
  bar: boolean
}) {
  const summary = (
    <span className="flex min-w-0 flex-1 flex-col gap-2xs">
      <span className="flex items-baseline justify-between gap-sm text-body">
        {item.href ? (
          <AppLink
            className="min-w-0 wrap-anywhere text-ink underline"
            href={item.href}
          >
            {item.label}
          </AppLink>
        ) : (
          <span className="min-w-0 wrap-anywhere text-ink">{item.label}</span>
        )}
        <span className="font-display text-meta-strong text-ink tabular-nums">
          {formatNumber(item.value)}
        </span>
      </span>
      {item.detail === undefined ? null : (
        <span className="text-meta text-ink-2">{item.detail}</span>
      )}
      {bar && <Bar share={max > 0 ? item.value / max : 0} color={color} />}
    </span>
  )
  return (
    <li className="flex items-center gap-sm">
      {item.poster === undefined ? null : (
        <FilmCover
          small
          poster={item.poster}
          title={item.label}
          sizes="40px"
          className="w-10"
        />
      )}
      {item.expanded === undefined ? (
        summary
      ) : (
        <FoldRow rule={false} className="min-w-0 flex-1" summary={summary}>
          {item.expanded}
        </FoldRow>
      )}
    </li>
  )
}

export function BarList({
  caption,
  items,
  color,
  max: scale,
  start,
  flat,
}: {
  /** The list's name, for a screen reader; the page titles it on screen. */
  caption: string
  /** In the order to show, the biggest usually first. */
  items: readonly BarItem[]
  /** A Pessoa's colour, 1 to 6, when the list is hers beside another's
   * (#622); left out, the bars are the stamp. */
  color?: number
  /** The value of a full bar, when the list goes on in another one (the
   * rest under "Ver todos", #1289); left out, its biggest value. */
  max?: number
  /** The first row's number, when the list goes on from another one. */
  start?: number
  /** Whether every value of the whole list ties, so no row draws a bar;
   * left out, whether every value of `items` does. */
  flat?: boolean
}) {
  const max = scale ?? Math.max(0, ...items.map((item) => item.value))
  const bars = !(flat ?? ties(items))
  return (
    <ol
      aria-label={caption}
      data-chart
      start={start}
      className="flex flex-col gap-md"
    >
      {items.map((item) => (
        <Row
          key={`${item.label}-${item.href ?? ''}`}
          item={item}
          max={max}
          color={color}
          bar={bars}
        />
      ))}
    </ol>
  )
}
