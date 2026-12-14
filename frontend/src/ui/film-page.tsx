import { AppLink } from './ds/button'
import { QueryClientContext } from '@tanstack/react-query'
import { useContext } from 'react'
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
import { FILM_PAGE } from './film-declared'
import { FilmView, FilmViewSkeleton } from './film-view'
import { answerOf } from './film-view-query'
import { stampPoster } from './gallery-query'
import { PostAnswers } from './post-form'
import { ScreenBackLink } from './ds/screen'
import { useBack, useVoteBack } from './came-from'
import { BACK_TO_EXPLORE } from './navigation'

// The film page (#472), `/filme/<id>`, and a Série de TV's (#529),
// `/serie/<id>`: the room's canvas around `FilmView` (#990), the same view
// the Galeria's sheet shows. The column is the phone's first, 16px
// gutters, the wide one from 900px (#1290), and keeps the tab bar's room
// at the foot. Over it, the way back:
// to the page she came from in the app (the Galeria, the Cartaz, a
// search), else to Explorar (#1039). Anyone opens it (#1175): a visitor
// reads the Catálogo's part in the outside shell, with no way back into
// the app. Opened from a vote's card, the way back is "Voltar à votação",
// to that card (#1585), for a guest too, and the velvet of her part says
// it too (#1648). An action that comes back to the page stamps the
// film's poster in the Explorar she came from (#1695), which then reads
// no page again.

const MAIN =
  'mx-auto flex w-full max-w-page flex-col bg-canvas px-4 pt-2 pb-tab-room font-ui text-fg min-[900px]:max-w-wide min-[900px]:pt-6'

type FilmScreenProps = {
  page: FilmPage | null
  notice?: FilmNotice
  refusal?: FilmRefusal
  friends?: FriendsWatchedData | null
  providers?: WatchProviders | null
  /** The Listas it is in and whose Favoritos (#1174). */
  social?: FilmSocial | null
  done?: ShowDone
  /** The page's whole address, for its share button (#1175). */
  address?: string
  /** Nobody is logged in (#1175): the Catálogo's part, with the way in,
   * and no way back into the app. */
  visitor?: boolean
}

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
  address,
  visitor = false,
}: FilmScreenProps) {
  const back = useBack(BACK_TO_EXPLORE)
  // Opened from a vote's card (#1585), the guest's too: back to that card.
  const vote = useVoteBack()
  const stamp = useStampOnAnswer(page?.id)
  return (
    <PostAnswers onAnswer={stamp}>
      <main className={MAIN}>
        {vote !== null ? (
          <ScreenBackLink back={{ href: vote, label: FILM_PAGE.backToVote }} />
        ) : (
          !visitor && <ScreenBackLink back={back} />
        )}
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
            address={address}
            visitor={visitor}
            vote={vote}
          />
        )}
      </main>
    </PostAnswers>
  )
}

/** An action's answer on title `id`'s page: the page goes to it as
 * always and, when it comes back to the title, the title's poster in the
 * Galerias the app holds says what she just did (#1695). */
function useStampOnAnswer(id: string | undefined) {
  // None in a story or a test that renders the page alone.
  const client = useContext(QueryClientContext)
  return (to: string) =>
    client !== undefined && id !== undefined && answerOf(to, id) !== null
      ? () => void stampPoster(client, id)
      : false
}

/** The page while its film loads (#990). */
export function FilmScreenSkeleton({ visitor = false }: { visitor?: boolean }) {
  return (
    <main className={MAIN}>
      {!visitor && <ScreenBackLink back={BACK_TO_EXPLORE} />}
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
          <AppLink href="/" className={buttonClass()}>
            {unknown.home}
          </AppLink>
        }
      >
        {unknown.lead}
      </EmptyState>
    </main>
  )
}
