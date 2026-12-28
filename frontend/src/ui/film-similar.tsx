import type { FilmPage } from '@filmes/engine'
import type { TitleCard } from '@filmes/finder/title-card'
import {
  SIMILAR_VIEW_LABEL,
  SIMILAR_VIEWS,
  TITLE_PAGE,
  themeFilters,
  type SimilarThemeRow,
  type SimilarView,
} from '@filmes/finder/title-page'
import { capitalized } from '@filmes/finder/words'
import { lazy, Suspense, startTransition, useEffect, useState } from 'react'
import type { CardSends } from './card-marks'
import { AppLink } from './ds/button'
import { buttonClass } from './ds/button-class'
import { Icon } from './ds/icons'
import { Segmented } from './ds/segmented'
import { ShelfItem, ShelfRow } from './ds/shelf-row'
import { useKeptChoice } from './kept-choice'
import { galleryHref, similarPath } from '#/content/gallery-search'
import { FilmGrid } from './film-grid'
import { FilmCard, MarkedCards } from './home'

// Parecidos, the last tab of a title's page (#2978, map #2937 D25): what the Parecido finds from it, in its order, and
// on top the Nova Sessão parecida that filters by it. "Todos" is the grid; "Por tema" (#3842) has the same titles in a
// row per theme they share with it, when there are any. `similar-titles.ts` reads both. Once the tab is open, "Todos"
// goes on to 100 titles, with Explorar's filters (#3841): `similar-list.tsx`, which loads then.

/** The room of the list's filters until they come. */
const FILTERS_ROOM = <div className="box-content h-24 pb-2" />

const SimilarList = lazy(async () => ({
  default: (await import('./similar-list')).SimilarList,
}))

export function SimilarTitles({
  page,
  titles,
  themes,
  sends,
  open,
  paged,
}: {
  page: FilmPage
  titles: readonly TitleCard[]
  themes: readonly SimilarThemeRow[]
  /** What the cards post; none for a visitor. */
  sends?: CardSends | null
  /** The tab is the open one. */
  open: boolean
  /** On the title's own page, whose address says the filters. */
  paged: boolean
}) {
  // Back from a title, or from the Explorar of a theme, finds the same view.
  const [view, choose] = useKeptChoice<SimilarView>('parecidos', 'all')
  return (
    <div className="flex flex-col items-start gap-group">
      {page.viewer && (
        <AppLink
          href={similarPath(page)}
          className={buttonClass({ variant: 'secondary' })}
        >
          <Icon name="film" size={20} />
          {TITLE_PAGE.similar[page.anime ? 'anime' : page.kind]}
        </AppLink>
      )}
      {themes.length > 0 && (
        <div className="w-full max-w-md">
          <Segmented
            label={SIMILAR_VIEW_LABEL}
            options={VIEWS}
            value={view}
            onChange={choose}
          />
        </div>
      )}
      <MarkedCards sends={sends ?? undefined}>
        {view === 'themes' && themes.length > 0 ? (
          <Themes themes={themes} />
        ) : (
          <AllTitles page={page} titles={titles} open={open} paged={paged} />
        )}
      </MarkedCards>
    </div>
  )
}

/** "Todos": the first titles, which go on to 100 once the tab is open. */
function AllTitles({
  page,
  titles,
  open,
  paged,
}: Pick<
  Parameters<typeof SimilarTitles>[0],
  'page' | 'titles' | 'open' | 'paged'
>) {
  // Once she opens the tab, the list stays while she looks at another.
  const [opened, setOpened] = useState(open)
  // The first titles stay until the list is there: React holds one that takes
  // the place of a fallback for 300 ms (#4754).
  useEffect(() => {
    if (open) startTransition(() => setOpened(true))
  }, [open])
  const first = (
    <>
      {FILTERS_ROOM}
      <FilmGrid films={titles} />
    </>
  )
  return (
    <Suspense fallback={first}>
      {opened ? (
        <SimilarList
          page={page}
          opening={titles}
          room={FILTERS_ROOM}
          paged={paged}
        />
      ) : (
        first
      )}
    </Suspense>
  )
}

const VIEWS = (['all', 'themes'] as const).map((value) => ({
  value,
  label: SIMILAR_VIEWS[value],
}))

/** The name of a theme's row: 44px to tap, over the 24px of the title. */
const ThemeLink = ({ href, children }: { href: string; children: string }) => (
  <AppLink
    href={href}
    className="-my-2.5 inline-flex min-h-11 items-center gap-1 underline-offset-4 hover:underline"
  >
    {children}
    <Icon name="chevronRight" size={20} />
  </AppLink>
)

/** A row per theme, or per themes together; its name opens Explorar with its
 * tags. */
function Themes({ themes }: { themes: readonly SimilarThemeRow[] }) {
  return (
    <div className="flex w-full min-w-0 flex-col gap-section">
      {themes.map(({ tags, label, titles }) => (
        <ShelfRow
          key={tags.join()}
          deferDrag
          title={capitalized(label)}
          name={(title) => (
            <ThemeLink href={galleryHref(themeFilters(tags))}>
              {title}
            </ThemeLink>
          )}
        >
          {titles.map((film) => (
            <ShelfItem key={film.id}>
              <FilmCard film={film} heading="h3" />
            </ShelfItem>
          ))}
        </ShelfRow>
      ))}
    </div>
  )
}
