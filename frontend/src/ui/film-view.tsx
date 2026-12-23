import type { FilmPage } from '@filmes/engine'
import type { TitlePage } from '@filmes/finder/title-page'
import type { ShowDone } from '#/content/person-action'
import { type ReactNode, useState } from 'react'
import { useShowControls } from './show-controls'
import { FilmHeaderSkeleton } from './ds/film-header'
import { FilmHead, FilmWatch } from './film-head'
import { OwnPart, type OwnPartProps } from './film-own-part'
import {
  FilmViewWatch,
  FilmSynopsis,
  FilmCollectionsAndReviews,
  FilmLinks,
} from './film-about'
import { hasWhy, fichaOf } from './film-sections'
import { FILM_PAGE } from './film-declared'
import { WhyLines } from './film-reasons'
import { ShowSeasons } from './film-seasons'
import { FriendsWatched, FilmSocial } from './film-social'
import { FilmViewDetails } from './film-details'
import { Skeleton, SkeletonText } from './ds/skeleton'

// A film's (or a Série de TV's) whole page (#990), one component for `/filme/<id>`, `/serie/<id>` and the Galeria's
// sheet. Mobile first, in the design system, in the order the phone reads it:
//
// 1. the head: the backdrop fading into the room, the poster, the title
//    (the Brazilian one, the original under it), the facts that matter
//    (year, duration, genres, the ClassInd seal) and the two Notas;
// 2. her part, right under it and so in the thumb's reach: the first
//    button (#970), the one-tap actions, her 1 to 10 Nota, what the last
//    one did, and what the app knows she did with the film;
// 3. Onde assistir, the synopsis, and "Por que" with every line of her
//    Evidência (#472);
// 4. then the rest: the seasons of a show (#529), Amigos que viram (#600),
//    the Listas it is in and whose Favoritos (#1174),
//    what she thinks in words, the film series, the prizes and lists, the
//    critics, the Ficha técnica (#570), and the film elsewhere.
//
// Each part is a file of its own (#2974), and this one only puts them in order: `film-head`, `film-own-part` (with
// `film-actions`, `film-rating` and `film-shortcuts`), `film-about`, `film-reasons`, `film-seasons`, `film-social`,
// `film-details` (the Ficha, with `film-cast`). What opens the page around it: `film-screen`, `film-sheet`, `session-film-sheet`.

export type FilmViewProps = OwnPartProps & {
  /** The title page's view model (#2153), the app's too: Onde assistir,
   * Amigos que viram, the Listas and Favoritos, how her Nota prevista came
   * about; null when not read. */
  view?: TitlePage | null
  /** What a show's last marking did (#529). */
  done?: ShowDone
  /** The title's heading: `h1` on the page, `h2` in the sheet. */
  heading?: 'h1' | 'h2'
  /** Opened from a Session (#1534): the night's actions (`top`), right under the head, and each Presente's Evidência
   * (`people`), after "Por que". */
  session?: { top?: ReactNode; people?: ReactNode }
}

// From a 56rem column (the page from 900px, never the Galeria's sheet, #1360), two columns under the head: her part
// and Onde assistir at the left, in a 20rem column, so every button of hers is in one grid of that width; the
// synopsis, "Por que", the Ficha and the rest at the right. Under it, the two wrappers are `contents`: the phone
// reads the same one column, in the same order.
const COLUMNS =
  'contents @min-[56rem]:grid @min-[56rem]:grid-cols-[20rem_minmax(0,1fr)] @min-[56rem]:items-start @min-[56rem]:gap-x-10'

const SIDE =
  'contents @min-[56rem]:flex @min-[56rem]:flex-col @min-[56rem]:gap-8'

const READ =
  'contents @min-[56rem]:flex @min-[56rem]:min-w-0 @min-[56rem]:flex-col @min-[56rem]:gap-8'

function usePageShowControls(page: FilmPage, view: TitlePage | null) {
  const playback = page.viewer?.episodePlayback
  return useShowControls(
    playback
      ? page.seasons.flatMap((s) =>
          s.episodes.filter(
            (e) => playback.households[e.season + ':' + e.number],
          ),
        )
      : [],
    view?.viewerProgress && {
      ...view.viewerProgress,
      interrupted: playback?.interrupted,
    },
  )
}

export function FilmView({
  page,
  view = null,
  done,
  heading = 'h1',
  address,
  session,
  ...own
}: FilmViewProps) {
  const show = usePageShowControls(page, view)
  const [extras, mediaSlot] = useState<HTMLElement | null>(null)
  const paged = address !== undefined
  return (
    <article className="@container flex flex-col gap-8 font-ui text-fg">
      <FilmHead page={page} heading={heading} />
      {show.controls}
      <FilmWatch page={page} paged={paged} extras={extras} />
      {session?.top}
      <div className={COLUMNS}>
        <div className={SIDE}>
          <OwnPart
            {...own}
            address={address}
            page={page}
            mediaSlot={mediaSlot}
          />
          <FilmViewWatch providers={view?.watch ?? null} />
        </div>
        <div className={READ}>
          <FilmSynopsis page={page} />
          {hasWhy(page.viewer) && (
            <WhyLines viewer={page.viewer} breakdown={view?.you?.breakdown} />
          )}
          {session?.people}
          {page.kind === 'show' && (
            <ShowSeasons
              show={show}
              page={page}
              done={done}
              viewerProgress={view?.progress}
            />
          )}
          {view?.friends && (
            <FriendsWatched friends={view.friends} kind={page.kind} />
          )}
          {view?.social && <FilmSocial social={view.social} kind={page.kind} />}
          <FilmCollectionsAndReviews page={page} />
          <FilmViewDetails details={fichaOf(page)} />
          <FilmLinks film={page.id} kind={page.kind} trailer={page.trailer} />
        </div>
      </div>
    </article>
  )
}

/** The page while it loads (#990): its head, the first button, her actions (the page's row, or the sheet's
 * buttons and the Nota's ten cells) and a section, in their sizes, so nothing jumps when the film lands. */
export function FilmViewSkeleton({ paged = false }: { paged?: boolean }) {
  return (
    <div aria-busy="true" className="flex flex-col gap-8 font-ui">
      <p className="sr-only" role="status">
        {FILM_PAGE.loading}
      </p>
      <FilmHeaderSkeleton />
      <div aria-hidden="true" className="@container flex flex-col gap-3">
        <Skeleton
          shape="md"
          className={paged ? 'h-11 min-[560px]:max-w-88' : 'h-11'}
        />
        {paged ? (
          <div className="grid grid-cols-4 gap-1">
            {Array.from({ length: 4 }, (_, n) => (
              <Skeleton shape="md" key={n} className="h-14" />
            ))}
          </div>
        ) : (
          <>
            <Skeleton shape="md" className="h-11" />
            <Skeleton shape="md" className="h-11" />
            <SkeletonText width="5rem" className="mt-2 text-title-s" />
            <div className="grid grid-cols-5 gap-1.5 @min-[32rem]:grid-cols-10">
              {Array.from({ length: 10 }, (_, n) => (
                <Skeleton shape="md" key={n} className="h-11" />
              ))}
            </div>
          </>
        )}
      </div>
      <div aria-hidden="true">
        <SkeletonText width="40%" className="text-title-m" />
        <SkeletonText width="100%" className="mt-3 text-body-m" />
        <SkeletonText width="85%" className="text-body-m" />
      </div>
    </div>
  )
}
