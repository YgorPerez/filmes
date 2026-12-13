import type { GallerySearch } from '#/content/gallery-search'
import { FoldRow } from './kit/fold-row'
import type { PersonStats } from '@filmes/engine'
import { Bar } from './kit/bar-list'
import { Panel } from './ds/panel'
import { PREVIEW, ShowAll, StatsTitles } from './stats-ranking'
import { STATS } from './stats.copy'

// The progress of the Estatísticas (#621), Letterboxd's "n de N": each
// curated list and the top rated, the winners of each prize, the Séries de
// filmes she completed or almost did, her watchlist, and her Listas and
// those of whom she follows (#631). Her Perfil (#627) leaves out the
// watchlist and the Listas. A row she saw none of says nothing and is left
// out; each group shows its first five and folds the rest (#1362).
// "Ver na Galeria" asks Explorar for the films she has not seen, and
// Explorar reads that of whoever is logged in: on someone else's page the
// link keeps only the list, and her watchlist has none.

type Progress = Omit<PersonStats['progress'], 'watchlist' | 'filmLists'> &
  Partial<Pick<PersonStats['progress'], 'watchlist' | 'filmLists'>>

interface Row {
  readonly key: string
  readonly titles: Progress['topRated']['titles']
  readonly search: GallerySearch
  readonly label: string
  readonly seen: number
  readonly total: number
  /** What follows "n de N": "completa", "falta X". */
  readonly note?: string
}

/** The Galeria of a row: the films she has not seen, on her own page. */
const unseenIn = (search: GallerySearch, own: boolean): GallerySearch =>
  own ? { ...search, visto: 'nao' } : search

function RowList({
  caption,
  rows,
  start,
  own,
}: {
  caption: string
  rows: ReadonlyArray<Row>
  start?: number
  own: boolean
}) {
  return (
    <ol aria-label={caption} start={start} className="flex flex-col gap-md">
      {rows.map((row) => (
        <li key={row.key}>
          <FoldRow
            rule={false}
            summary={
              <span className="flex min-w-0 flex-1 flex-col gap-2xs">
                <span className="flex flex-wrap items-baseline justify-between gap-x-sm text-body">
                  <span className="min-w-0 wrap-anywhere text-ink">
                    {row.label}
                  </span>
                  <span className="min-w-0 wrap-anywhere text-meta text-ink-2 tabular-nums">
                    {STATS.progress.of(row.seen, row.total)}
                    {row.note === undefined ? '' : ` · ${row.note}`}
                  </span>
                </span>
                <Bar share={row.total > 0 ? row.seen / row.total : 0} />
              </span>
            }
          >
            <StatsTitles
              titles={row.titles}
              search={unseenIn(row.search, own)}
            />
          </FoldRow>
        </li>
      ))}
    </ol>
  )
}

const anySeen = (rows: ReadonlyArray<Row>) => rows.some((row) => row.seen > 0)

function Rows({
  title,
  rows,
  feminine = true,
  own,
}: {
  title: string
  rows: ReadonlyArray<Row>
  own: boolean
  /** Whether the fold says "Ver todas" ("Listas") or "Ver todos". */
  feminine?: boolean
}) {
  const seen = rows.filter((row) => row.seen > 0)
  if (seen.length === 0) return null
  const rest = seen.slice(PREVIEW)
  return (
    <div className="flex flex-col gap-sm">
      <h3 className="font-display text-meta-strong text-ink">{title}</h3>
      <RowList caption={title} rows={seen.slice(0, PREVIEW)} own={own} />
      {rest.length > 0 && (
        <ShowAll
          count={seen.length}
          label={STATS.progress.showAll(seen.length, feminine)}
        >
          <RowList
            caption={STATS.restCaption(title)}
            rows={rest}
            start={PREVIEW + 1}
            own={own}
          />
        </ShowAll>
      )}
    </div>
  )
}

/** A label as a sentence starts: "Trilogia X", not "trilogia X". */
const sentence = (label: string) =>
  label.charAt(0).toUpperCase() + label.slice(1)

const seriesRows = ({ complete, almostComplete }: Progress['series']) => [
  ...complete.map((s) => ({
    ...s,
    label: sentence(s.label),
    search: { saga: s.key },
    note: STATS.progress.complete,
  })),
  ...almostComplete.map(({ missing, ...s }) => ({
    ...s,
    label: sentence(s.label),
    search: { saga: s.key },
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
  /** Whether the one looking is she. */
  own: boolean
}

export function ProgressSlip({
  progress,
  person,
  year,
  own,
}: ProgressSlipProps) {
  const copy = STATS.progress
  const { topRated, watchlist } = progress
  const lists: ReadonlyArray<Row> = [
    ...progress.lists.map((list) => ({
      ...list,
      label: copy.listName(list.label),
      search: { curadoria: list.key },
    })),
    ...(topRated.total > 0
      ? [
          {
            key: 'top-rated',
            search: { maior_nota: 'sim' as const },
            label: copy.topRated(topRated.total),
            ...topRated,
          },
        ]
      : []),
  ]
  const awards = progress.awards.map((award) => ({
    ...award,
    search: { premio: award.key },
  }))
  const series = seriesRows(progress.series)
  const filmLists: ReadonlyArray<Row> = (progress.filmLists ?? []).map(
    (list) => ({
      key: list.id,
      search: { lista_id: list.id },
      titles: list.titles,
      label: list.title,
      seen: list.seen,
      total: list.total,
      ...(list.owner === person ? {} : { note: copy.by(list.ownerName) }),
    }),
  )
  if (
    ![filmLists, lists, awards, series].some(anySeen) &&
    (watchlist?.listed ?? 0) === 0
  )
    return null
  return (
    <Panel id="progresso" title={copy.title} lead={copy.lead(year)}>
      <Rows title={copy.lists} rows={lists} own={own} />
      <Rows title={copy.awards} rows={awards} feminine={false} own={own} />
      <Rows title={copy.series} rows={series} own={own} />
      <Rows title={copy.filmLists} rows={filmLists} own={own} />
      {watchlist !== undefined && watchlist.listed > 0 && (
        <div className="flex flex-col gap-sm">
          <h3 className="font-display text-meta-strong text-ink">
            {copy.watchlist}
          </h3>
          <FoldRow
            rule={false}
            summary={
              <span className="text-body text-ink">
                {copy.watchlistLead(
                  watchlist.current,
                  watchlist.listed,
                  watchlist.seen,
                  year,
                )}
              </span>
            }
          >
            <StatsTitles
              titles={watchlist.titles}
              search={own ? { lista: 'sim', visto: 'nao' } : null}
            />
          </FoldRow>
        </div>
      )}
    </Panel>
  )
}
