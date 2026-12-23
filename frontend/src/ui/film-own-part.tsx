import { FILM_PAGE, viewerFacts } from './film-declared'
import { signInPath, titlePath } from '#/content/paths'
import { AppLink } from './ds/button'
import { buttonClass } from './ds/button-class'
import { FilmActionStatus, FilmActions, FilmDiary } from './film-actions'
import { FilmShortcuts } from './film-shortcuts'
import type { FilmPage, FilmPageViewer } from '@filmes/engine'
import {
  type FilmNotice,
  type FilmRefusal,
  filmActionPath,
} from '#/content/person-action'

/** Where her own part would be, for whoever has no Conta: Entrar, and each thing an account does with the film, saying what
 * it does; every one leads to `/entrar` and back to this page (`back`, its path). */
function FilmSignIn({ back, kind }: { back: string; kind: 'film' | 'show' }) {
  const { signIn } = FILM_PAGE
  const href = signInPath(back)
  return (
    <section
      aria-label={kind === 'show' ? FILM_PAGE.youShow : FILM_PAGE.you}
      className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-4"
    >
      <p className="max-w-[60ch] text-body-m text-pretty">
        {signIn.lead[kind]}
      </p>
      <AppLink
        href={href}
        className={buttonClass({ className: 'sm:self-start' })}
      >
        {signIn.enter}
      </AppLink>
      <ul className="grid gap-2 min-[560px]:grid-cols-3">
        {signIn.actions.map((action) => (
          <li key={action.label}>
            <AppLink
              href={href}
              className="flex h-full min-h-11 flex-col gap-0.5 rounded-md border border-line bg-canvas px-3 py-2.5 text-fg no-underline hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
            >
              <span className="text-control-m">{action.label}</span>
              <span className="text-caption text-pretty text-fg-2">
                {action.does[kind]}
              </span>
            </AppLink>
          </li>
        ))}
      </ul>
    </section>
  )
}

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
 * last one did. A visitor's lead to Entrar, and in a sheet each says what it
 * does (#1175); with no viewer otherwise (the sheet of a read that had none),
 * only what the last action said. */
export function OwnActions({
  address,
  page,
  notice,
  refusal,
  undoUntil,
  visitor = false,
}: OwnPartProps) {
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
  if (!page.viewer && address === undefined)
    return <FilmSignIn back={titlePath(page.id, kind)} kind={kind} />
  return (
    <section aria-label={kind === 'show' ? FILM_PAGE.youShow : FILM_PAGE.you}>
      <FilmActions page={page} address={address} status={status} />
    </section>
  )
}

/** Under the first screen: the diary of a watch and why she rated it so, the
 * shortcuts, and what the app knows she did with the title. */
export function OwnPart({
  address,
  page,
  notice,
}: Pick<OwnPartProps, 'page' | 'address' | 'notice'>) {
  const { viewer } = page
  if (!viewer) return <FilmShortcuts page={page} address={address} />
  // On a show, her progress says what she watched, beside the seasons.
  const facts = viewerFacts(
    page.kind === 'show' ? { ...viewer, seen: null } : viewer,
  )
  return (
    <div className="flex flex-col gap-5">
      <FilmDiary page={{ ...page, viewer }} notice={notice} />
      <FilmShortcuts page={page} address={address} />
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
