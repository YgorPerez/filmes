import {
  sagaCardLabel,
  sagaPlace,
  SAGAS,
  sagaStart,
  sagaTitle,
  type SagaFilm,
  type TitleSaga,
} from '@filmes/finder/sagas'
import { useState } from 'react'
import { titlePath } from '#/content/paths'
import { AppLink, Button } from './ds/button'
import { cx } from './ds/cx'
import { CARD_LINK, FinderCard } from './ds/finder-card'
import { SECTION_IDS } from './film-sections'
import { PreviewCard, PreviewSection } from './preview-section'

// "Sagas e coleções" (#4535), on a title's page: a chip for each saga over one rail of numbered posters, which opens at
// this title. "Ver tudo" has the saga in a grid. The app's is `packages/finder/title-sagas.tsx`.

/** A shelf's poster (`ShelfItem`), and its two lines under it. */
const CARD = {
  width: 'w-[7.25rem] min-[600px]:w-36',
  height: 'h-55.5 min-[600px]:h-66',
}
const SIZES = '(min-width: 600px) 144px, 116px'

export function FilmSagas({
  film,
  sagas,
}: {
  /** The page's title. */
  film: string
  sagas: readonly TitleSaga[] | undefined
}) {
  const [chosen, choose] = useState<string>()
  const saga = sagas?.find(({ id }) => id === chosen) ?? sagas?.[0]
  if (!sagas || !saga) return null
  return (
    <PreviewSection
      id={SECTION_IDS.sagas}
      words={{ title: sagaTitle(sagas) }}
      // The page brought them: nothing is asked for.
      query={{
        queryKey: ['title-sagas', film, saga.id],
        initialData: saga.films,
      }}
      card={CARD}
      start={sagaStart(saga)}
      rail={saga.id}
      above={() =>
        sagas.length > 1 && (
          <Chips sagas={sagas} chosen={saga} choose={choose} />
        )
      }
      sheetTitle={saga.name}
      sheet={() => (
        <ol className="grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-x-3 gap-y-5 min-[600px]:grid-cols-[repeat(auto-fill,minmax(8rem,1fr))]">
          {saga.films.map((film) => (
            <li key={film.id}>
              <SagaCard film={film} />
            </li>
          ))}
        </ol>
      )}
    >
      {/* Not the query's list, which stays as it first came: hers has her
          marks of now. */}
      {() =>
        saga.films.map((film) => (
          <PreviewCard key={film.id}>
            <SagaCard film={film} />
          </PreviewCard>
        ))
      }
    </PreviewSection>
  )
}

/** One line that a finger rolls; on a wide page, as many as they take. */
const Chips = ({
  sagas,
  chosen,
  choose,
}: {
  sagas: readonly TitleSaga[]
  chosen: TitleSaga
  choose: (id: string) => void
}) => (
  <div
    role="group"
    aria-label={SAGAS.chips}
    className="-mx-gutter flex gap-2 overflow-x-auto px-gutter py-1 [scrollbar-width:none] min-[900px]:mx-0 min-[900px]:flex-wrap min-[900px]:px-0"
  >
    {sagas.map((saga) => (
      <Button
        key={saga.id}
        size="seat"
        selected={saga === chosen}
        aria-pressed={saga === chosen}
        className="shrink-0"
        onClick={() => choose(saga.id)}
      >
        {saga.name}
      </Button>
    ))}
  </div>
)

/** The poster under its place; this title has a frame, says "Este" and leads
 * nowhere. */
function SagaCard({ film }: { film: SagaFilm }) {
  const face = (
    <div aria-hidden="true" className="relative">
      <FinderCard film={film} sizes={SIZES} />
      {film.current && (
        <span
          className="absolute inset-x-0 top-0 aspect-[2/3] rounded-md border-fg"
          style={{ borderWidth: 4 }}
        />
      )}
      <span className="absolute top-1.5 left-1.5 rounded-xs bg-canvas px-1.5 py-0.5 text-title-s text-fg tabular-nums">
        {sagaPlace(film)}
      </span>
    </div>
  )
  return film.current ? (
    <div aria-current="page">
      <span className="sr-only">{sagaCardLabel(film)}</span>
      {face}
    </div>
  ) : (
    <AppLink
      href={titlePath(film.id, film.kind === 'show' ? 'show' : 'film')}
      aria-label={sagaCardLabel(film)}
      // Inside the rail's edge, which cuts what is out of it.
      className={cx(CARD_LINK, 'focus-visible:-outline-offset-2')}
    >
      {face}
    </AppLink>
  )
}
