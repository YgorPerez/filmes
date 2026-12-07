import type { PersonStats } from '@filmes/engine'
import { Bar } from './kit/bar-list'
import { Slip } from './kit/slip'
import { STATS } from './stats.copy'

// The progress of the Estatísticas (#621), Letterboxd's "n de N": each
// curated list and the top rated, the winners of each prize, the Séries de
// filmes she completed or almost did, her watchlist, and her Listas and
// those of whom she follows (#631). Her Perfil (#627) leaves out the
// watchlist and the Listas.

type Progress = Omit<PersonStats['progress'], 'watchlist' | 'filmLists'> &
  Partial<Pick<PersonStats['progress'], 'watchlist' | 'filmLists'>>

interface Row {
  readonly key: string
  readonly label: string
  readonly seen: number
  readonly total: number
  /** What follows "n de N": "completa", "falta X". */
  readonly note?: string
}

function Rows({ title, rows }: { title: string; rows: ReadonlyArray<Row> }) {
  if (rows.length === 0) return null
  return (
    <div className="flex flex-col gap-sm">
      <h3 className="font-display text-meta-strong text-ink">{title}</h3>
      <ol aria-label={title} className="flex flex-col gap-md">
        {rows.map((row) => (
          <li key={row.key} className="flex flex-col gap-2xs">
            <span className="flex items-baseline justify-between gap-sm text-body">
              <span className="min-w-0 truncate text-ink">{row.label}</span>
              <span className="shrink-0 text-meta text-ink-2 tabular-nums">
                {STATS.progress.of(row.seen, row.total)}
                {row.note === undefined ? '' : ` · ${row.note}`}
              </span>
            </span>
            <Bar share={row.total > 0 ? row.seen / row.total : 0} />
          </li>
        ))}
      </ol>
    </div>
  )
}

const seriesRows = ({ complete, almostComplete }: Progress['series']) => [
  ...complete.map((s) => ({ ...s, note: STATS.progress.complete })),
  ...almostComplete.map(({ missing, ...s }) => ({
    ...s,
    note: STATS.progress.missing(
      `${missing.title}${missing.year === null ? '' : ` (${missing.year})`}`,
    ),
  })),
]

type ProgressSlipProps = {
  progress: Progress
  /** Her slug: a Lista of someone else names its owner. */
  person: string
  /** The year shown; null is all time. */
  year: number | null
}

export function ProgressSlip({ progress, person, year }: ProgressSlipProps) {
  const copy = STATS.progress
  const { topRated, watchlist } = progress
  const lists: ReadonlyArray<Row> = [
    ...progress.lists.map((list) => ({
      ...list,
      label: copy.listName(list.label),
    })),
    ...(topRated.total > 0
      ? [
          {
            key: 'top-rated',
            label: copy.topRated(topRated.total),
            ...topRated,
          },
        ]
      : []),
  ]
  const series = seriesRows(progress.series)
  const filmLists: ReadonlyArray<Row> = (progress.filmLists ?? []).map(
    (list) => ({
      key: list.id,
      label: list.title,
      seen: list.seen,
      total: list.total,
      ...(list.owner === person ? {} : { note: copy.by(list.ownerName) }),
    }),
  )
  if (
    filmLists.length === 0 &&
    lists.length === 0 &&
    progress.awards.length === 0 &&
    series.length === 0 &&
    (watchlist?.listed ?? 0) === 0
  )
    return null
  return (
    <Slip id="progresso" title={copy.title} lead={copy.lead(year)}>
      <Rows title={copy.lists} rows={lists} />
      <Rows title={copy.awards} rows={progress.awards} />
      <Rows title={copy.series} rows={series} />
      <Rows title={copy.filmLists} rows={filmLists} />
      {watchlist !== undefined && watchlist.listed > 0 && (
        <div className="flex flex-col gap-sm">
          <h3 className="font-display text-meta-strong text-ink">
            {copy.watchlist}
          </h3>
          <p className="text-body text-ink">
            {copy.watchlistLead(
              watchlist.current,
              watchlist.listed,
              watchlist.seen,
              year,
            )}
          </p>
        </div>
      )}
    </Slip>
  )
}
