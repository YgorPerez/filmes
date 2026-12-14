import { AppLink } from '#/ui/app-link'
import { filmPath } from '#/content/releases-address'
import type { ShelfFilm } from '#/platform/shelves'
import { buttonClass } from './ds/button-class'
import { EmptyState } from './ds/empty-state'
import { LoadMore } from './ds/load-more'
import { PosterCard, PosterCardSkeleton } from './ds/poster-card'
import { SkeletonText } from './ds/skeleton'
import type { MorePages } from './kit/more-button'
import { VirtualGrid, type GridColumns } from './kit/virtual-grid'
import { SHELF_PAGE } from './shelves.copy'
import { SocialPage } from './social-page'

// A shelf's own page (#1479): `/prateleiras/<slug>`, where "Ver todos" of
// a Hoje row leads. Every film the shelf keeps (up to 100), in her taste
// order (the Recomendação's), as a grid of posters that grows as it
// scrolls, as the Galeria's (#894): the next page comes when its end nears
// the screen, and "Mais filmes" at the foot asks for it by hand. The way
// back is Hoje, and the bar marks Hoje's tab.

/** The grid's columns, as its classes lay them out. */
const COLUMNS: GridColumns = [
  { from: 0, count: 3 },
  { from: 560, count: 4 },
]

/** A row of cards before it is measured: the 2:3 poster and its lines. */
const POSTER_ROW = 250

/** The pages read so far, as one. */
export type ShelfScreenPage = {
  readonly title: string
  readonly total: number
  readonly films: ReadonlyArray<ShelfFilm>
  readonly next: number | null
}

const BACK = { href: '/', label: SHELF_PAGE.back }

export function ShelfScreen({
  page,
  more,
}: {
  page: ShelfScreenPage
  /** The next page; none, the grid holds what it has. */
  more?: MorePages
}) {
  const hasMore = page.next !== null && more !== undefined
  const auto = hasMore && !more.failed ? more.more : undefined
  return (
    <SocialPage
      title={page.title}
      lead={SHELF_PAGE.lead(page.total)}
      back={BACK}
    >
      <VirtualGrid
        items={page.films}
        keyOf={(film) => film.id}
        columns={COLUMNS}
        estimateRow={POSTER_ROW}
        onEnd={auto}
        label={SHELF_PAGE.grid(page.title)}
        ordered
        className="grid grid-cols-3 gap-x-3 gap-y-5 min-[560px]:grid-cols-4"
        renderItem={(film, i) => (
          <PosterCard
            href={filmPath(film.id)}
            film={{
              title: film.title,
              year: film.year,
              posterUrl: film.poster,
              predicted: film.predicted,
              confidence: film.confidence,
            }}
            priority={i < 6}
          />
        )}
      />
      {hasMore && (
        <LoadMore
          loading={more.loading}
          failed={more.failed}
          words={SHELF_PAGE.pages}
          onMore={more.more}
        />
      )}
    </SocialPage>
  )
}

/** While the first page comes: the title's bar and the cards' shape. */
export function ShelfSkeleton() {
  return (
    <SocialPage title={<SkeletonText width="45%" />} back={BACK} busy>
      <div className="grid grid-cols-3 gap-x-3 gap-y-5 min-[560px]:grid-cols-4">
        {[0, 1, 2, 3, 4, 5].map((n) => (
          <PosterCardSkeleton key={n} />
        ))}
      </div>
    </SocialPage>
  )
}

/** A shelf she has none of today: her Climas change with her Sessões. */
export function UnknownShelf() {
  const { unknown } = SHELF_PAGE
  return (
    <SocialPage title={unknown.title} back={BACK}>
      <EmptyState
        icon="film"
        title={unknown.title}
        action={
          <AppLink href="/" className={buttonClass({ variant: 'secondary' })}>
            {unknown.home}
          </AppLink>
        }
      >
        {unknown.lead}
      </EmptyState>
    </SocialPage>
  )
}
