import { useState } from 'react'
import { STATS_PAGE } from '@filmes/finder/stats-page'
import { Button } from './ds/button'
import { FinderCardSkeleton } from './ds/finder-card'
import { onDemand, useOnceOpen } from './ds/on-demand'
import type { AllTitlesProps } from './stats-all-titles'
import { TitlePoster, useTitles, type TitlesSource } from './stats-titles'

// What shows under the value she chose in the Estatísticas (#3193): its name, a row of posters and "Ver todos".

const all = onDemand(async () => (await import('./stats-all-titles')).default)

/** The whole list behind a value; nothing until it first opens. */
export function AllTitles(props: AllTitlesProps) {
  const drawn = useOnceOpen(all, props.open)
  return drawn && all.draw(drawn === 'now', props, null)
}

/** How many posters stand in a row before "Ver todos". */
export const ROW = 12
/** What a phone shows of the row at once. */
const IN_SIGHT = 3
const TILE = 'w-20 shrink-0 min-[600px]:w-24'

type Behind = {
  source: TitlesSource
  /** The value's key, for the engine. */
  of: string
  caption: string
  detail: string | null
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
          className="scrollbar-pointer -mx-1 -my-1 flex gap-2 overflow-x-auto p-1"
        >
          {query.isPending ? <WaitingRow /> : <PosterRow titles={titles} />}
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

function BehindHead({
  caption,
  detail,
  more,
  onAll,
}: Behind & { more: boolean; onAll: () => void }) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-3">
      <p aria-live="polite" className="text-body-m text-fg">
        {caption}
        {detail !== null && (
          <span className="block text-caption text-fg-2">{detail}</span>
        )}
      </p>
      {more && (
        <Button
          variant="quiet"
          aria-haspopup="dialog"
          aria-label={STATS_PAGE.allOf(caption)}
          onClick={onAll}
          className="-mr-2 shrink-0"
        >
          {STATS_PAGE.all}
        </Button>
      )}
    </div>
  )
}

function PosterRow({
  titles,
}: {
  titles: ReturnType<typeof useTitles>['titles']
}) {
  return titles.slice(0, ROW).map((title) => (
    <li key={title.id} className={TILE}>
      <TitlePoster title={title} sizes="(min-width: 600px) 96px, 80px" />
    </li>
  ))
}

function WaitingRow() {
  return [0, 1, 2, 3].map((n) => (
    <li key={n} className={TILE}>
      <FinderCardSkeleton caption={false} />
    </li>
  ))
}
