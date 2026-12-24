import { FILM_PAGE, viewerFacts } from './film-declared'
import { FilmActionStatus, FilmActions, RatedWhy } from './film-actions'
import type { MediaSlot } from './film-more'
import type { FilmPage, FilmPageViewer } from '@filmes/engine'
import { filmActionPath } from '#/content/person-action'
import { type FilmNotice, type FilmRefusal } from '#/content/film-search'

export type OwnPartProps = {
  page: FilmPage
  /** What the last action did, or why not. */
  notice?: FilmNotice
  refusal?: FilmRefusal
  /** When Não vi's "Desfazer" stops (epoch ms, the server's hold, #2029). */
  undoUntil?: number
  /** The page's whole address (#1175), which Compartilhar sends. The sheet
   * has none. */
  address?: string
  /** Nobody is logged in (#1175): the way in where her part would be. */
  visitor?: boolean
}

/** Her part of the first screen (#2948): her marks, her stars and what the
 * last one did. A visitor's lead to Entrar; with no viewer otherwise (the
 * sheet of a read that had none), only what the last action said. */
export function OwnActions({
  address,
  mediaSlot,
  page,
  notice,
  refusal,
  undoUntil,
  visitor = false,
}: OwnPartProps & { mediaSlot?: MediaSlot }) {
  const { kind } = page
  const status = (
    <FilmActionStatus
      notice={notice}
      refusal={refusal}
      kind={kind}
      action={filmActionPath(page.id)}
      undoUntil={undoUntil}
    />
  )
  if (!page.viewer && !visitor) return status
  return (
    <section aria-label={kind === 'show' ? FILM_PAGE.youShow : FILM_PAGE.you}>
      <FilmActions
        page={page}
        address={address}
        mediaSlot={mediaSlot}
        status={status}
      />
    </section>
  )
}

/** Under the first screen, over the tabs: why she rated the title so, and what the app knows she did with the title. */
export function OwnPart({
  page,
  notice,
}: Pick<OwnPartProps, 'page' | 'notice'>) {
  const { viewer } = page
  if (!viewer) return null
  // On a show, her progress says what she watched, beside the seasons.
  const facts = viewerFacts(
    page.kind === 'show' ? { ...viewer, seen: null } : viewer,
  )
  return (
    <div className="flex flex-col gap-5 empty:hidden">
      <RatedWhy page={{ ...page, viewer }} notice={notice} />
      <ViewerFacts facts={facts} />
      <Reviews statements={viewer.statements} />
    </div>
  )
}

function ViewerFacts({ facts }: { facts: readonly string[] }) {
  if (facts.length === 0) return null
  return (
    <ul className="flex flex-col gap-1.5 text-body-m">
      {facts.map((fact) => (
        <li key={fact} className="flex gap-2">
          <span
            aria-hidden="true"
            className="mt-[0.6em] size-1.5 shrink-0 rounded-full bg-line-strong"
          />
          {fact}
        </li>
      ))}
    </ul>
  )
}

/** Her reviews from the Letterboxd, each as her own text, without quotes around it (#930). */
function Reviews({ statements }: { statements: FilmPageViewer['statements'] }) {
  const reviews = statements.filter((s) => s.kind === 'review')
  if (reviews.length === 0) return null
  return (
    <section aria-label={FILM_PAGE.review} className="flex flex-col gap-2">
      <h2 className="text-title-s">{FILM_PAGE.review}</h2>
      {reviews.map((review) => (
        <blockquote
          key={review.id}
          className="max-w-[65ch] rounded-md bg-sunken px-3.5 py-3 text-body-m whitespace-pre-line text-pretty"
        >
          {review.text}
        </blockquote>
      ))}
    </section>
  )
}
