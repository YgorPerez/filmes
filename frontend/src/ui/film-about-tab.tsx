import {
  TITLE_PAGE,
  themeLinks,
  type AnimeTheme,
  type AnimeScores,
} from '@filmes/finder/title-page'
import { AppLink, Button } from './ds/button'
import { titlePath } from '#/content/paths'
import { buttonClass } from './ds/button-class'
import type { FilmPage } from '@filmes/engine'
import type { TitlePage } from '@filmes/finder/title-page'
import { useState, type ReactNode } from 'react'
import {
  FilmCollectionsAndReviews,
  FilmLinks,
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
import { FilmVideos } from './film-videos'
import { FilmSocial, FriendsWatched } from './film-social'
import { OutsideReviews } from './outside-reviews'
import { TitleNews } from './title-news'
import { TitleWriteups } from './title-writeups'

// Sobre, on a title's page (#2975): the synopsis, why it suits each person (hers, and in a Session each Presente's,
// `people`), Onde assistir, the friends who watched it, the Finder's Resenhas (#3832), the ones from Trakt (#3833), the Notícias (#3850), the prizes and the critics, the films and the Listas it goes
// with, the Ficha and the title elsewhere. A phone reads it in this order. From a 56rem column (the page from 900px,
// never a sheet, #1360) it is two: what she reads at the left, the facts at the right. A visitor has no reasons, so the
// left goes on until the Ficha.

const COLUMNS =
  'flex flex-col gap-section @min-[56rem]:grid @min-[56rem]:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] @min-[56rem]:items-start @min-[56rem]:gap-x-12'

const COLUMN = 'flex min-w-0 flex-col gap-section'

/** The title's and its people's, which a translation keeps as written. */
const namesOf = ({ title, originalTitle, directors, cast }: FilmPage) => [
  title,
  ...(originalTitle ? [originalTitle] : []),
  ...[...directors, ...cast].map(({ name }) => name),
]

export function FilmAboutTab({
  page,
  view,
  people,
}: {
  page: FilmPage
  view: TitlePage | null
  people?: ReactNode
}) {
  const why = hasWhy(page.viewer)
  const around = (
    <>
      <FilmViewWatch providers={view?.watch ?? null} />
      {view?.friends && <FriendsWatched friends={view.friends} />}
      {view?.about.watchOrder && (
        <section
          aria-label={TITLE_PAGE.watchOrder}
          className="flex flex-col gap-2"
        >
          <h2 className="text-title-m">{TITLE_PAGE.watchOrder}</h2>
          <ol className="divide-y divide-line">
            {view.about.watchOrder.map(({ card, label, next, simkl }) => (
              <li
                key={card.id}
                className="flex flex-wrap items-center gap-3 py-3"
              >
                <AppLink
                  href={titlePath(card.id, card.kind ?? 'film')}
                  aria-current={card.id === page.id ? 'page' : undefined}
                  className={
                    next
                      ? 'text-body-l font-bold text-brand-ink underline'
                      : 'text-body-m underline'
                  }
                >
                  {label}
                </AppLink>
                {simkl && (
                  <AppLink
                    href={simkl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-caption underline"
                  >
                    Simkl
                    <span className="sr-only">
                      {' '}
                      · {card.title} (abre em outra aba)
                    </span>
                  </AppLink>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
      {view?.writeups && (
        <TitleWriteups key={view.id} id={view.id} writeups={view.writeups} />
      )}
      {view?.outside && (
        <OutsideReviews
          key={`fora-${view.id}`}
          id={view.id}
          names={namesOf(page)}
        />
      )}
      {view?.news && <TitleNews key={`news-${view.id}`} id={view.id} />}
      <FilmCollectionsAndReviews page={page} related={view?.about.related} />
      {view?.social && <FilmSocial social={view.social} kind={page.kind} />}
    </>
  )
  const full = why || !!people
  return (
    <div className="@container">
      <div className={COLUMNS}>
        <div className={COLUMN}>
          <FilmSynopsis page={page} />
          {view?.about.animeScores && (
            <PublicScores scores={view.about.animeScores} />
          )}
          {why && (
            <WhyLines viewer={page.viewer!} breakdown={view?.you?.breakdown} />
          )}
          {people}
          {!full && around}
        </div>
        <div className={COLUMN}>
          {full && around}
          <FilmViewDetails about={view?.about} details={fichaOf(page)}>
            {hasCrew(page.details) && <FullCrew film={page.id} />}
          </FilmViewDetails>
          {view?.about.foreignReleases && <FilmReleases film={page.id} />}
          {view?.about.otherTitles && <FilmOtherTitles film={page.id} />}
          {page.otherVideos && <FilmVideos film={page.id} />}
          {view?.about.animeThemes && (
            <AnimeThemes themes={view.about.animeThemes} />
          )}
          <FilmLinks
            film={page.id}
            kind={page.kind}
            trailer={page.trailer}
            services={page.viewer?.services}
          />
          <OtherRelease page={page} />
        </div>
      </div>
    </div>
  )
}

function AnimeThemes({ themes }: { themes: readonly AnimeTheme[] }) {
  return (
    <section
      aria-label={TITLE_PAGE.animeThemes}
      className="flex flex-col gap-2"
    >
      <h2 className="text-title-m">{TITLE_PAGE.animeThemes}</h2>
      <ul className="divide-y divide-line">
        {themes.map((theme) => (
          <li
            key={theme.video ?? theme.label}
            className="flex flex-col gap-1 py-3"
          >
            <span className="text-caption text-fg-2">{theme.label}</span>
            <span className="text-body-l break-words">{theme.name}</span>
            {theme.artist && (
              <span className="text-body-m text-fg-2">{theme.artist}</span>
            )}
            <div className="-mx-2 flex flex-wrap gap-2">
              {themeLinks(theme).map(({ label, url }) => (
                <AppLink
                  key={url}
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={buttonClass({ variant: 'quiet' })}
                >
                  {label}
                  <span className="sr-only">
                    {' '}
                    · {theme.name} (abre em outra aba)
                  </span>
                </AppLink>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

function PublicScores({ scores }: { scores: AnimeScores }) {
  const [expanded, setExpanded] = useState(false)
  const shown = expanded ? [...scores.visible, ...scores.more] : scores.visible
  return (
    <section
      aria-label={TITLE_PAGE.animeScores}
      className="flex flex-col gap-2"
    >
      <h2 className="text-title-m">{TITLE_PAGE.animeScores}</h2>
      <div className="-mx-2 flex flex-wrap gap-2">
        {shown.map(({ label, url }) => (
          <AppLink
            key={url}
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClass({ variant: 'quiet' })}
          >
            {label}
          </AppLink>
        ))}
        {scores.more.length > 0 && (
          <Button
            variant="secondary"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? TITLE_PAGE.fewerScores : TITLE_PAGE.moreScores}
          </Button>
        )}
      </div>
    </section>
  )
}
