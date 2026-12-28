import { useState, type ReactNode } from 'react'
import { posterKey, STATS_PAGE, STATS_ROW } from '@filmes/finder/stats-page'
import { Button } from './ds/button'
import { FinderCardSkeleton } from './ds/finder-card-skeleton'
import { onDemand, useOnceOpen } from './ds/on-demand'
import type { AllEntriesProps, AllTitlesProps } from './stats-all-titles'
import { TitlePoster, useTitles, type StatsSource } from './stats-titles'

// What shows under the value she chose in the Estatísticas (#3193): its name, a row of posters and "Ver todos".

const all = onDemand(
  async () => (await import('./stats-all-titles')).AllTitlesSheet,
)
const entries = onDemand(
  async () => (await import('./stats-all-titles')).AllEntriesSheet,
)

/** The whole list behind a value; nothing until it first opens. */
export function AllTitles(props: AllTitlesProps) {
  const drawn = useOnceOpen(all, props.open)
  return <>{drawn && all.draw(drawn === 'now', props, null)}</>
}

/** A whole list of who or what appears most, or of the progress. */
export function AllEntries(props: AllEntriesProps) {
  const drawn = useOnceOpen(entries, props.open)
  return <>{drawn && entries.draw(drawn === 'now', props, null)}</>
}

/** What a phone shows of the row at once. */
const IN_SIGHT = 3
const TILE = 'w-20 shrink-0 min-[600px]:w-24'
const POSTERS = 'scrollbar-pointer -mx-1 -my-1 flex gap-2 overflow-x-auto p-1'
/** With what each one said under it. */
const WIDE_TILE = 'w-28 shrink-0 min-[600px]:w-32'

type Behind = {
  source: StatsSource
  /** The value's key, for the engine. */
  of: string
  caption: string
  detail?: string | null
  /** In place of the caption, where what it says stands right above; null
   * for nothing. */
  shown?: string | null
  /** The part's own title, when the row is all of it: "Ver todos" stands
   * beside it. */
  head?: ReactNode
}

/** The posters behind the value chosen, its name over them. */
export function Behind(props: Behind) {
  const { source, of, caption } = props
  const [open, setOpen] = useState(false)
  const { query, total, titles } = useTitles(source, of)
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <BehindHead
        {...props}
        more={total !== null && total > IN_SIGHT}
        onAll={() => setOpen(true)}
      />
      {query.isError && titles.length === 0 ? (
        <p className="flex flex-wrap items-center gap-x-3 text-body-m text-fg-2">
          {STATS_PAGE.pages.failed}
          <Button variant="quiet" onClick={() => void query.refetch()}>
            {STATS_PAGE.pages.retry}
          </Button>
        </p>
      ) : (
        <ul
          key={of}
          aria-label={caption}
          aria-busy={query.isPending}
          className={POSTERS}
        >
          {query.isPending ? (
            <WaitingRow />
          ) : (
            <PosterRow of={of} titles={titles} />
          )}
        </ul>
      )}
      <AllTitles
        source={source}
        of={of}
        caption={caption}
        open={open}
        onClose={() => setOpen(false)}
      />
    </div>
  )
}

/** "Ver todos", by the name of what it opens. */
export function SeeAll({ of, onAll }: { of: string; onAll: () => void }) {
  return (
    <Button
      variant="quiet"
      aria-haspopup="dialog"
      aria-label={STATS_PAGE.allOf(of)}
      onClick={onAll}
      className="-mr-2 shrink-0"
    >
      {STATS_PAGE.all}
    </Button>
  )
}

function BehindHead({
  caption,
  shown = caption,
  detail = null,
  head,
  more,
  onAll,
}: Behind & { more: boolean; onAll: () => void }) {
  if (head === undefined && shown === null && !more) return null
  return (
    // As tall without "Ver todos", so two side by side start on one line.
    <div className="flex min-h-11 items-center justify-between gap-3">
      {head ?? (
        <p aria-live="polite" className="text-body-m text-fg">
          {shown}
          {detail !== null && (
            <span className="block text-caption text-fg-2">{detail}</span>
          )}
        </p>
      )}
      {more && <SeeAll of={caption} onAll={onAll} />}
    </div>
  )
}

function PosterRow({
  of,
  titles,
}: {
  of: string
  titles: ReturnType<typeof useTitles>['titles']
}) {
  const wide = titles.some(({ said = [] }) => said.length > 0)
  return titles.slice(0, STATS_ROW).map((title) => (
    <li key={posterKey(title)} className={wide ? WIDE_TILE : TILE}>
      <TitlePoster
        of={of}
        title={title}
        sizes={
          wide
            ? '(min-width: 600px) 128px, 112px'
            : '(min-width: 600px) 96px, 80px'
        }
      />
    </li>
  ))
}

/** A row of posters whose value is still on the way, as tall as it. */
export function WaitingBehind() {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="min-h-11" />
      <ul aria-hidden="true" className={POSTERS}>
        <WaitingRow />
      </ul>
    </div>
  )
}

function WaitingRow() {
  return [0, 1, 2, 3].map((n) => (
    <li key={n} className={TILE}>
      <FinderCardSkeleton caption={false} />
    </li>
  ))
}
