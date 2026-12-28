import type { FilmPage } from '@filmes/engine'
import type { TitlePage } from '@filmes/finder/title-page'
import type { ReactNode } from 'react'
import {
  FilmLinks,
  FilmPrizes,
  FilmSynopsis,
  FilmViewWatch,
  OtherRelease,
} from './film-about'
import { FullCrew } from './film-crew'
import { FilmViewDetails } from './film-details'
import { hasCrew } from './ficha-words'
import { WhyLines } from './film-reasons'
import { fichaOf, hasWhy } from './film-sections'
import { FilmReleases } from './film-releases'
import { FilmOtherTitles } from './film-other-titles'
import { FilmSagas } from './film-sagas'
import { FilmVideos } from './film-videos'
import { FilmSocial, FriendsWatched } from './film-social'
import { OutsideReviews } from './outside-reviews'
import { TitleNews } from './title-news'
import { TitleWriteups } from './title-writeups'

// Sobre, on a title's page (#2975), in the order of the spec #4515: the synopsis, why it suits each person (hers, and in
// a Session each Presente's, `people`), Onde assistir, the videos, the prizes and the critics, the friends who watched
// it, the Finder's Resenhas (#3832), the ones from Trakt (#3833), the Notícias (#3850), the films and the Listas it goes
// with, the Ficha, its dates and its names in other countries, and the title elsewhere. A phone reads it in this order.
// From a 56rem column (the page from 900px, never a sheet, #1360) it is two, which the same order fills one after the
// other: whether to watch it at the left, who saw it and the facts at the right. A visitor has no reasons, so the left
// goes on until the Ficha.

const COLUMNS =
  'flex flex-col gap-section @min-[56rem]:grid @min-[56rem]:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] @min-[56rem]:items-start @min-[56rem]:gap-x-12'

const COLUMN = 'flex min-w-0 flex-col gap-section'

/** The title's and its people's, which a translation keeps as written. */
const namesOf = ({ title, originalTitle, directors, cast }: FilmPage) => [
  title,
  ...(originalTitle ? [originalTitle] : []),
  ...[...directors, ...cast].map(({ name }) => name),
]

type Views = { page: FilmPage; view: TitlePage | null }

/** What others say of it, and what it goes with. */
const Others = ({ page, view }: Views) =>
  view && (
    <>
      {view.friends && <FriendsWatched friends={view.friends} />}
      {view.writeups && (
        <TitleWriteups key={view.id} id={view.id} writeups={view.writeups} />
      )}
      {view.outside && (
        <OutsideReviews
          key={`fora-${view.id}`}
          id={view.id}
          names={namesOf(page)}
        />
      )}
      {view.news && <TitleNews key={`news-${view.id}`} id={view.id} />}
      <FilmSagas
        key={`sagas-${page.id}`}
        film={page.id}
        sagas={view.about.sagas}
      />
      {view.social && <FilmSocial social={view.social} kind={page.kind} />}
    </>
  )

/** The Ficha, and the title in other countries and elsewhere. */
const Facts = ({ page, view }: Views) => (
  <>
    <FilmViewDetails details={fichaOf(page)}>
      {hasCrew(page.details) && <FullCrew film={page.id} />}
    </FilmViewDetails>
    {view?.about.foreignReleases && <FilmReleases film={page.id} />}
    {view?.about.otherTitles && <FilmOtherTitles film={page.id} />}
    <FilmLinks film={page.id} kind={page.kind} />
    <OtherRelease page={page} />
  </>
)

export function FilmAboutTab({
  page,
  view,
  people,
}: Views & { people?: ReactNode }) {
  const why = hasWhy(page.viewer)
  const full = why || !!people
  const others = <Others page={page} view={view} />
  return (
    <div className="@container">
      <div className={COLUMNS}>
        <div className={COLUMN}>
          <FilmSynopsis page={page} />
          {why && (
            <WhyLines viewer={page.viewer!} breakdown={view?.you?.breakdown} />
          )}
          {people}
          <FilmViewWatch providers={view?.watch ?? null} />
          {(page.trailer || page.otherVideos) && (
            <FilmVideos key={page.id} page={page} />
          )}
          <FilmPrizes page={page} />
          {!full && others}
        </div>
        <div className={COLUMN}>
          {full && others}
          <Facts page={page} view={view} />
        </div>
      </div>
    </div>
  )
}
