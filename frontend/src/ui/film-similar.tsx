import type { FilmPage } from '@filmes/engine'
import type { TitleCard } from '@filmes/finder/title-card'
import { TITLE_PAGE } from '@filmes/finder/title-page'
import { queryOptions, useQuery } from '@tanstack/react-query'
import { readSimilarTitles } from '#/content/film-page'
import type { CardSends } from './card-marks'
import { AppLink } from './ds/button'
import { buttonClass } from './ds/button-class'
import { Icon } from './ds/icons'
import { similarPath } from './film-marks'
import { FilmCard, MarkedCards } from './home'
import { homeSends } from './last-shelves'
import { usePageClient } from './my-taste-queries'
import { usePosterImage } from './poster-grid'

// Parecidos, the last tab of a title's page (#2978, map #2937 D25): what the Parecido finds from it, in its order, and
// on top the Nova Sessão parecida that filters by it. The page asks for them once it is up, and has the tab when they
// come: a title the engine finds nothing like has none.

/** The Parecidos of a title as `person` sees them, or a visitor. */
export const similarQuery = (id: string, person: string | undefined) =>
  queryOptions({
    queryKey: ['parecidos', id, person ?? null],
    queryFn: (): Promise<TitleCard[]> => readSimilarTitles({ data: id }),
  })

/** They, once read, and what marking one of them posts. */
export function useSimilarTitles({ id, viewer }: FilmPage) {
  const client = usePageClient()
  const query = similarQuery(id, viewer?.person)
  const { data } = useQuery(query, client)
  const { queryKey } = query
  return {
    titles: data ?? [],
    sends: viewer && {
      ...homeSends(client, viewer.person),
      // What she marks is on the cards already; the next page reads it.
      keep: () =>
        void client.invalidateQueries({ queryKey, refetchType: 'none' }),
    },
  }
}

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
          {TITLE_PAGE.similar[page.kind]}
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
