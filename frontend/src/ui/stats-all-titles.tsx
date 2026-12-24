import { useCallback } from 'react'
import { STATS_PAGE } from '@filmes/finder/stats-page'
import SheetDialog from './ds/sheet-dialog'
import { LoadMore, useNearEnd } from './ds/virtual-grid'
import { usePosterImage } from './poster-grid'
import { TitlePoster, useTitles, type TitlesSource } from './stats-titles'

// "Ver todos" of the Estatísticas (#3193): the whole list behind a value, as posters with the day under each. It loads
// the first time one opens (`AllTitles`, in `stats-behind.tsx`).

export type AllTitlesProps = {
  source: TitlesSource
  of: string
  caption: string
  open: boolean
  onClose: () => void
}

export default function AllTitlesSheet({
  open,
  onClose,
  ...list
}: AllTitlesProps) {
  return (
    <SheetDialog open={open} onClose={onClose} title={list.caption} size="tall">
      {open && <AllList {...list} />}
    </SheetDialog>
  )
}

function AllList({
  source,
  of,
  caption,
}: Pick<AllTitlesProps, 'source' | 'of' | 'caption'>) {
  const { query, titles } = useTitles(source, of)
  const { hasNextPage, isError, fetchNextPage } = query
  const more = useCallback(() => void fetchNextPage(), [fetchNextPage])
  const end = useNearEnd(hasNextPage && !isError ? more : undefined)
  const sizes = usePosterImage()
  return (
    <div className="flex flex-col gap-4 pb-4">
      <ul
        aria-label={caption}
        className="grid grid-cols-3 gap-3 min-[560px]:grid-cols-4"
      >
        {titles.map((title) => (
          <li key={title.id} className="min-w-0">
            <TitlePoster title={title} sizes={sizes} day />
          </li>
        ))}
      </ul>
      {(hasNextPage || isError) && (
        // Another end after each page: one still near then calls the next.
        <div key={titles.length} ref={end}>
          <LoadMore
            loading={query.isFetchingNextPage}
            failed={isError}
            words={STATS_PAGE.pages}
            onMore={more}
          />
        </div>
      )}
    </div>
  )
}
