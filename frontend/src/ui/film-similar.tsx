import type { FilmPage } from '@filmes/engine'
import type { TitleCard } from '@filmes/finder/title-card'
import { TITLE_PAGE } from '@filmes/finder/title-page'
import type { CardSends } from './card-marks'
import { AppLink } from './ds/button'
import { buttonClass } from './ds/button-class'
import { Icon } from './ds/icons'
import { similarPath } from '#/content/gallery-search'
import { FilmCard, MarkedCards } from './home'
import { usePosterImage } from './poster-grid'

// Parecidos, the last tab of a title's page (#2978, map #2937 D25): what the Parecido finds from it, in its order, and
// on top the Nova Sessão parecida that filters by it. `similar-titles.ts` reads them.

export function SimilarTitles({
  page,
  titles,
  sends,
}: {
  page: FilmPage
  titles: readonly TitleCard[]
  /** What the cards post; none for a visitor. */
  sends?: CardSends | null
}) {
  const sizes = usePosterImage()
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
      <MarkedCards sends={sends ?? undefined}>
        <ol className="poster-grid w-full">
          {titles.map((film) => (
            <li key={film.id}>
              <FilmCard film={film} sizes={sizes} heading="h3" />
            </li>
          ))}
        </ol>
      </MarkedCards>
    </div>
  )
}
