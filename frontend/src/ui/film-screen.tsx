import type { FilmPage } from '@filmes/engine'
import type { FilmNotice, FilmRefusal, ShowDone } from '#/content/person-action'
import type { TitlePage } from '@filmes/finder/title-page'
import { useTitleBack } from './title-back'
import { BACK_TO_EXPLORE } from './dates'
import { PostAnswers } from './post-form'
import { ScreenBackLink } from './ds/screen-back-link'
import { FILM_PAGE } from './film-declared'
import { EmptyState } from './ds/notice'
import { FilmView, FilmViewSkeleton } from './film-view'
import { useContext } from 'react'
import { QueryClientContext } from '@tanstack/react-query'
import { answerOf } from './my-taste-queries'
import { stampPoster } from './gallery-query'
import { AppLink } from './ds/button'
import { buttonClass } from './ds/button-class'

// The film page (#472), `/filme/<id>`, and a Série de TV's (#529), `/serie/<id>`: the room's canvas around `FilmView`
// (#990), the same view the Galeria's sheet shows. The column is the phone's first, 16px gutters, the wide one from 900px
// (#1290), and keeps the tab bar's room at the foot. Over it, the way back: to the page she came from in the app (the
// Galeria, the Cartaz, a search), else to Explorar (#1039). Anyone opens it (#1175): a visitor reads the Catálogo's part in
// the outside shell, with no way back into the app. Opened from a vote's card, the way back is "Voltar à votação", to that
// card (#1585), for a guest too, and the velvet of her part says it too (#1648). An action that comes back to the page
// stamps the film's poster in the Explorar she came from (#1695), which then reads no page again.

const MAIN =
  'mx-auto flex w-full max-w-page flex-col bg-canvas px-gutter pt-2 font-ui text-fg min-[900px]:max-w-wide min-[900px]:pt-6'

type FilmScreenProps = {
  page: FilmPage | null
  notice?: FilmNotice
  refusal?: FilmRefusal
  /** When Não vi's "Desfazer" stops (epoch ms, #2029). */
  undoUntil?: number
  /** The title page's view model (#2153). */
  view?: TitlePage | null
  done?: ShowDone
  /** The page's whole address, for its share button (#1175). */
  address?: string
  /** Nobody is logged in (#1175): the Catálogo's part, with the way in, and no way back into the app. */
  visitor?: boolean
}

/** The page, or the block that says the engine failed (`null`), with what the last action did (`notice`) or why not
 * (`refusal`); its `view` gives Onde assistir, Amigos que viram and the Listas, each when read. A show's page (#529) takes what its last marking did (`done`). */
export function FilmScreen({
  page,
  notice,
  refusal,
  undoUntil,
  view = null,
  done,
  address,
  visitor = false,
}: FilmScreenProps) {
  const { back, vote } = useTitleBack(visitor)
  const stamp = useStampOnAnswer(page?.id)
  return (
    <PostAnswers onAnswer={stamp}>
      <main className={MAIN}>
        {back && <ScreenBackLink back={back} />}
        {page === null ? (
          <div className="pt-10">
            <EmptyState icon="alert" title={FILM_PAGE.unavailableTitle}>
              {FILM_PAGE.unavailable}
            </EmptyState>
          </div>
        ) : (
          <FilmView
            page={page}
            view={view}
            notice={notice}
            refusal={refusal}
            undoUntil={undoUntil}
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

/** An action's answer on title `id`'s page: the page goes to it as always and, when it comes back to the title, the title's
 * poster in the Galerias the app holds says what she just did (#1695). */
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
      <FilmViewSkeleton paged />
    </main>
  )
}

/** The 404 of `/filme/<id>`: the Catálogo has no such film. */
export function UnknownFilm() {
  const { unknown } = FILM_PAGE
  return (
    <main className={`${MAIN} pt-10`}>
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
