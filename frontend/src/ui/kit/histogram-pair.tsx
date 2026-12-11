import { ChartTable } from './chart-table'
import { Avatar } from './person'

// How two Pessoas' Notas spread from 1 to 10, side by side (#622): one
// slot per Nota with a column for each, in her colour, its height the
// share of her Notas that got it, so a Pessoa with ten times the Notas
// does not drown the other. The legend gives each one's initial; the
// table says every share.

export interface HistogramSeries {
  readonly person: {
    readonly color: number
    readonly initial: string
    readonly name: string
  }
  /** How many films got each Nota: index 0 is Nota 1, index 9 is Nota 10. */
  readonly counts: readonly number[]
}

// One class per person colour, written out so Tailwind finds them.
const FILL = [
  'bg-person-1',
  'bg-person-2',
  'bg-person-3',
  'bg-person-4',
  'bg-person-5',
  'bg-person-6',
]

/** The plot's height, in px: tall enough that a Nota with a tenth of her
 * Notas is a column one reads (#1455). */
const PLOT = 176

/** Her share of Notas on each of 1 to 10, 0 to 1. */
const sharesOf = (counts: readonly number[]) => {
  const total = counts.reduce((sum, n) => sum + n, 0)
  return Array.from({ length: 10 }, (_, index) =>
    total > 0 ? (counts[index] ?? 0) / total : 0,
  )
}

const percent = (share: number) => `${Math.round(share * 100)}%`

export function HistogramPair({
  caption,
  series,
}: {
  caption: string
  /** The two Pessoas, in the order of the page. */
  series: readonly [HistogramSeries, HistogramSeries]
}) {
  const shares = series.map((s) => sharesOf(s.counts))
  const max = Math.max(0, ...shares.flat())
  return (
    <figure className="m-0 flex w-full flex-col gap-sm">
      <ul className="flex flex-wrap gap-md text-meta text-ink-2">
        {series.map(({ person }) => (
          <li key={person.name} className="flex items-center gap-2xs">
            <Avatar person={person} />
            {person.name}
          </li>
        ))}
      </ul>
      {/* Boxes, not an SVG, so the plot takes the card's width and the
       * numbers never scale with it (#1455). */}
      <div aria-hidden="true" className="grid w-full grid-cols-10">
        {Array.from({ length: 10 }, (_, index) => (
          <div key={index} className="flex min-w-0 flex-col items-center">
            <div
              className="flex w-full items-end justify-center gap-px border-b border-rule-strong"
              style={{ height: PLOT }}
            >
              {series.map(({ person }, side) => (
                <span
                  key={person.name}
                  className={`block w-[38%] max-w-5 rounded-t-plate ${FILL[(person.color - 1) % FILL.length]}`}
                  style={{
                    height: `${max > 0 ? ((shares[side]?.[index] ?? 0) / max) * PLOT : 0}px`,
                  }}
                />
              ))}
            </div>
            <span className="pt-2xs text-tab text-ink-2">{index + 1}</span>
          </div>
        ))}
      </div>
      <ChartTable
        caption={caption}
        head={['Nota', ...series.map((s) => s.person.name)]}
        rows={Array.from({ length: 10 }, (_, index) => [
          String(index + 1),
          ...shares.map((s) => percent(s[index] ?? 0)),
        ])}
      />
    </figure>
  )
}
