import type {
  FilmPage,
  FriendsWatched as FriendsWatchedData,
  WatchProviders,
} from '@filmes/engine'
import type { FilmNotice, FilmRefusal } from '#/content/film-action'
import type { ShowDone } from '#/content/show-progress'
import { buttonClass } from './ds/button-class'
import { EmptyState } from './ds/empty-state'
import type { FilmSocial } from '#/platform/film-page'
import { FILM_PAGE } from './film-page.copy'
import { FilmView, FilmViewSkeleton } from './film-view'
import { ScreenBackLink } from './ds/screen'
import { useBack } from './came-from'
import { BACK_TO_EXPLORE } from './tab-landings.copy'

// The film page (#472), `/filme/<id>`, and a Série de TV's (#529),
// `/serie/<id>`: the room's canvas around `FilmView` (#990), the same view
// the Galeria's sheet shows. The column is the phone's first, 16px
// gutters, and keeps the tab bar's room at the foot. Over it, the way back:
// to the page she came from in the app (the Galeria, the Cartaz, a
// search), else to Explorar (#1039).

const MAIN =
  'mx-auto flex w-full max-w-[720px] flex-col bg-canvas px-4 pt-2 pb-tab-room font-ui text-fg min-[900px]:pt-6'

/** The page, or the block that says the engine failed (`null`), with what
 * the last action did (`notice`) or why not (`refusal`); without `friends`
 * (not read, or the read failed), no "Amigos que viram"; without
 * `providers`, no "Onde assistir". A show's page (#529) takes what its last
 * marking did (`done`). */
export function FilmScreen({
  page,
  notice,
  refusal,
  friends = null,
  providers = null,
  social = null,
  done,
}: {
  page: FilmPage | null
  notice?: FilmNotice
  refusal?: FilmRefusal
  friends?: FriendsWatchedData | null
  providers?: WatchProviders | null
  /** The Listas it is in and whose Favoritos (#1174). */
  social?: FilmSocial | null
  done?: ShowDone
}) {
  const back = useBack(BACK_TO_EXPLORE)
  return (
    <main className={MAIN}>
      <ScreenBackLink back={back} />
      {page === null ? (
        <div className="py-10">
          <EmptyState icon="alert" title={FILM_PAGE.unavailableTitle}>
            {FILM_PAGE.unavailable}
          </EmptyState>
        </div>
      ) : (
        <FilmView
          page={page}
          friends={friends}
          providers={providers}
          social={social}
          notice={notice}
          refusal={refusal}
          done={done}
        />
      )}
    </main>
  )
}

/** The page while its film loads (#990). */
export function FilmScreenSkeleton() {
  return (
    <main className={MAIN}>
      <ScreenBackLink back={BACK_TO_EXPLORE} />
      <FilmViewSkeleton />
    </main>
  )
}

/** The 404 of `/filme/<id>`: the Catálogo has no such film. */
export function UnknownFilm() {
  const { unknown } = FILM_PAGE
  return (
    <main className={`${MAIN} py-10`}>
      <EmptyState
        icon="film"
        title={unknown.title}
        titleAs="h1"
        action={
          <a href="/" className={buttonClass()}>
            {unknown.home}
          </a>
        }
      >
        {unknown.lead}
      </EmptyState>
    </main>
  )
}
