import type { FilmPage } from '@filmes/engine'
import type { TitlePage } from '@filmes/finder/title-page'
import type { ShowDone } from '#/content/person-action'
import { type CSSProperties, type ReactNode, useState } from 'react'
import { useShowControls } from './show-controls'
import { FilmHeaderSkeleton } from './ds/film-header'
import { FilmHead, FilmWatch } from './film-head'
import { OwnActions, OwnPart, type OwnPartProps } from './film-own-part'
import { FILM_PAGE } from './film-declared'
import { FilmAboutTab } from './film-about-tab'
import { PageCast } from './film-cast'
import { playerOf } from './episode-player'
import { ShowSeasons, useLinkedSeason } from './film-seasons'
import { isRestored } from './kept-sheet'
import { SimilarTitles } from './film-similar'
import { useSimilarTitles } from './similar-titles'
import { FilmTabPanel, FilmTabs } from './film-tabs'
import type { TitleTab } from './film-sections'
import { useTitleTabs } from './title-tabs'
import { SkeletonText } from './ds/skeleton'
import { cx } from './ds/cx'
import { FilmMore, TitleTop } from './film-more'
import { SendToTv, SendsToTv } from './send-to-tv'
import { ShowOnTv } from './show-on-tv'
import { hasMenu } from './film-marks'

// A film's (or a Série de TV's) whole page (#990), one component for `/filme/<id>`, `/serie/<id>` and the Galeria's
// sheet. Mobile first, in the design system, in the order the phone reads it:
//
// 1. the first screen (#2948): the art, the poster beside the title (the
//    Brazilian one, the original under it), the facts that matter (year,
//    duration, genres, the ClassInd seal) and the two Notas; then Assistir,
//    Minha lista, Já vi, her stars and the diary of a watch, all in the
//    thumb's reach. What she seldom does is in the ⋯ at its top;
// 2. why she rated it so, and what the app knows she did with it;
// 3. the tabs (#2975), which stay at the top, and the part one of them opens:
//    Episódios, a series' seasons (#529), which it opens on; Sobre, what a
//    film opens on (`film-about-tab`); Elenco; and Parecidos (#2978), once
//    they are read (`film-similar`).
//
// Each part is a file of its own (#2974), and this one only puts them in order: `film-head`, `film-more` (the ⋯),
// `film-own-part` (with `film-actions` and `film-rating`), `film-tabs`, `film-seasons`, `film-about-tab` (with
// `film-about`, `film-reasons`, `film-social` and the Ficha of `film-details`), `film-cast`. What opens the page around
// it: `film-screen`, `film-sheet`, `session-film-sheet`.

export type FilmViewProps = OwnPartProps & {
  /** The title page's view model (#2153), the app's too: Onde assistir,
   * Amigos que viram, the Listas and Favoritos, how her Nota prevista came
   * about; null when not read. */
  view?: TitlePage | null
  /** What a show's last marking did (#529). */
  done?: ShowDone
  /** The season a show opens at (#4085); none, hers. */
  season?: number
  /** The title's heading: `h1` on the page, `h2` in the sheet. */
  heading?: 'h1' | 'h2'
  /** The way back, at the top of the page. */
  back?: ReactNode
  /** The tab it opens on, when not its first. */
  tab?: TitleTab
  loadingShowtimes?: boolean
  cinema?: ReactNode
  /** Opened from a Session (#1534): the night's actions (`top`), right under Assistir, and each Presente's Evidência
   * (`people`), after "Por que". */
  session?: { top?: ReactNode; people?: ReactNode }
}

/** The page's column; the art alone runs past it, as wide as the window. */
const PAGE = 'mx-auto w-full max-w-page px-gutter min-[900px]:max-w-wide'

/** The room the tabs take over the Episódios, their line with it; in a sheet
 * they cover its body's margin, and what stays under them has its ground. */
const UNDER_TABS = { '--tabs-room': '49px' } as CSSProperties
const UNDER_SHEET_TABS = {
  '--tabs-room': '33px',
  '--ground': 'var(--color-raised)',
} as CSSProperties

function usePageShowControls(
  page: FilmPage,
  view: TitlePage | null,
  open: () => void,
) {
  const playback = page.viewer?.episodePlayback
  return useShowControls(
    playback
      ? page.seasons.flatMap((s) =>
          s.episodes.filter(
            (e) => playback.households[e.season + ':' + e.number],
          ),
        )
      : [],
    (episode) => {
      const player = playerOf(page, episode, episode.title)
      return player && { ...player, position: 0 }
    },
    view?.viewerProgress && {
      ...view.viewerProgress,
      interrupted: playback?.interrupted,
    },
    open,
    (episode) => {
      const player = playerOf(page, episode, episode.title)
      return player && <SendToTv title={player} />
    },
  )
}

// Wait for the first visit, then keep seat checks and filters across tab changes.
function CinemaPanel({
  open,
  children,
}: {
  open: boolean
  children: ReactNode
}) {
  const [opened, setOpened] = useState(open)
  if (open && !opened) setOpened(true)
  return opened ? children : null
}

export function FilmView({
  page,
  view = null,
  done,
  season,
  heading = 'h1',
  address,
  back,
  tab,
  cinema,
  loadingShowtimes,
  session,
  ...own
}: FilmViewProps) {
  const paged = address !== undefined
  const similar = useSimilarTitles(page)
  const parts = useTitleTabs(page, {
    paged,
    first: tab,
    cinema: Boolean(cinema),
    similar: similar.titles.length,
  })
  const linked = useLinkedSeason(page, season)
  const show = usePageShowControls(linked, view, () => parts.choose('episodes'))
  const [extras, mediaSlot] = useState<HTMLElement | null>(null)
  const column = paged ? PAGE : undefined
  const more = paged && hasMenu(page, address)
  return (
    <SendsToTv page={page}>
      <article className="flex flex-col gap-section font-ui text-fg">
        <FilmHead
          page={page}
          brazil={view?.about.brazil}
          heading={heading}
          column={column}
          top={
            (back || more) && (
              <TitleTop back={back}>
                {more && (
                  <FilmMore
                    page={page}
                    address={address}
                    mediaSlot={mediaSlot}
                  />
                )}
              </TitleTop>
            )
          }
        >
          {show.controls && <ShowOnTv film={page.id} show={show} />}
          <FilmWatch page={page} paged={paged} extras={extras} />
          {session?.top}
          <OwnActions
            key={page.id}
            {...own}
            address={address}
            mediaSlot={mediaSlot}
            page={page}
          />
        </FilmHead>
        <div className={cx('[&:not(:has(>*>*))]:hidden', column)}>
          <OwnPart page={page} notice={own.notice} />
        </div>
        <div>
          {loadingShowtimes && !cinema && (
            <div className={column}>
              <p role="status" className="text-caption text-fg-2">
                Consultando horários de cinema…
              </p>
            </div>
          )}
          <FilmTabs {...parts} column={column} linked={paged} />
          <div className={column} data-paged={paged || undefined}>
            <FilmTabPanel
              {...parts}
              name="episodes"
              style={paged ? UNDER_TABS : UNDER_SHEET_TABS}
            >
              <ShowSeasons
                show={show}
                page={linked}
                done={done}
                season={season}
                viewerProgress={view?.progress}
                returns={paged || isRestored(page.id)}
              />
            </FilmTabPanel>
            <FilmTabPanel {...parts} name="about">
              <FilmAboutTab page={page} view={view} people={session?.people} />
            </FilmTabPanel>
            <FilmTabPanel {...parts} name="cinema">
              <CinemaPanel key={page.id} open={parts.tab === 'cinema'}>
                {cinema}
              </CinemaPanel>
            </FilmTabPanel>
            <FilmTabPanel {...parts} name="cast">
              <PageCast cast={page.details.cast} />
            </FilmTabPanel>
            <FilmTabPanel {...parts} name="similar">
              <SimilarTitles
                page={page}
                {...similar}
                open={parts.tab === 'similar'}
                paged={paged}
              />
            </FilmTabPanel>
          </div>
        </div>
      </article>
    </SendsToTv>
  )
}

/** The page while it loads (#990): its first screen and a section, in their
 * sizes, so nothing jumps when the film lands. */
export function FilmViewSkeleton({
  back,
  paged = false,
}: {
  back?: ReactNode
  paged?: boolean
}) {
  return (
    <div aria-busy="true" className="flex flex-col gap-section font-ui">
      <p className="sr-only" role="status">
        {FILM_PAGE.loading}
      </p>
      <FilmHeaderSkeleton
        column={paged ? PAGE : undefined}
        top={back && <TitleTop back={back} />}
      />
      <div aria-hidden="true" className={paged ? PAGE : undefined}>
        <SkeletonText width="40%" className="text-title-m" />
        <SkeletonText width="100%" className="mt-3 text-body-m" />
        <SkeletonText width="85%" className="text-body-m" />
      </div>
    </div>
  )
}
