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
import type { CardSends } from './card-marks'
import { AppLink } from './ds/button'
import { buttonClass } from './ds/button-class'
import { Icon } from './ds/icons'
import { Segmented } from './ds/segmented'
import { ShelfItem, ShelfRow } from './ds/shelf-row'
import { useKeptChoice } from './kept-choice'
import { galleryHref, similarPath } from '#/content/gallery-search'
import { FilmCard, MarkedCards } from './home'
import { usePosterImage } from './poster-grid'

// Parecidos, the last tab of a title's page (#2978, map #2937 D25): what the Parecido finds from it, in its order, and
// on top the Nova Sessão parecida that filters by it. "Todos" is the grid; "Por tema" (#3842) has the same titles in a
// row per theme they share with it, when there are any. `similar-titles.ts` reads both.

export function SimilarTitles({
  page,
  titles,
  themes,
  sends,
}: {
  page: FilmPage
  titles: readonly TitleCard[]
  themes: readonly SimilarThemeRow[]
  /** What the cards post; none for a visitor. */
  sends?: CardSends | null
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
          <AllTitles titles={titles} />
        )}
      </MarkedCards>
    </div>
  )
}

const VIEWS = (['all', 'themes'] as const).map((value) => ({
  value,
  label: SIMILAR_VIEWS[value],
}))

function AllTitles({ titles }: { titles: readonly TitleCard[] }) {
  const sizes = usePosterImage()
  return (
    <ol className="poster-grid w-full">
      {titles.map((film) => (
        <li key={film.id}>
          <FilmCard film={film} sizes={sizes} heading="h3" />
        </li>
      ))}
    </ol>
  )
}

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
          href={galleryHref(themeFilters(tags))}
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
