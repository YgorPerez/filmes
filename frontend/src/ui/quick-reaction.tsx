import type { ReactNode } from 'react'
import { NOT_SEEN } from '#/content/quick-reaction-address'
import type { QuickReactionView } from '#/platform/quick-reaction'
import { buttonVariants } from './session-actions'
import { Poster } from './ds/poster'
import { PostForm } from './kit/post-form'
import { Alert } from './kit/status'
import { QUICK_REACTION } from './quick-reaction.copy'
import { RATING_SCALE } from './rating-scale.copy'

const RATINGS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const

type QuickReactionProps = {
  view: QuickReactionView
  /** Where the tap posts. */
  action: string
  chave: string
  /** The page again with the buttons: "Mudar". */
  change: string
  /** Mudar was tapped: the buttons, even with her Nota. */
  changing?: boolean
  /** She tapped "Não vi" (nothing was written). */
  notSeen?: boolean
  failed?: boolean
}

/** The Como foi page (#581): the film's cover and "Como foi <filme>,
 * <nome>?", the ten Notas in two rows of five, anchored at both ends, and "Não vi"; once
 * she answered, "Anotado: 8 de 10" with Mudar and, for a Dono, the way to
 * the Session. A refused key says the link expired, with the way to the
 * home (#1239); without a film yet, a
 * Dono goes to Contar como foi and anyone else waits, with the way back to
 * the Link da Sessão (#939). */
export function QuickReaction({
  view,
  action,
  chave,
  change,
  changing = false,
  notSeen = false,
  failed = false,
}: QuickReactionProps) {
  if (view.state === 'expired')
    return (
      <Message title={QUICK_REACTION.expired} lead={QUICK_REACTION.expiredLead}>
        <a
          href="/"
          className={buttonVariants({
            variant: 'option',
            className: 'self-start',
          })}
        >
          {QUICK_REACTION.expiredHome}
        </a>
      </Message>
    )
  if (view.state === 'noFilm')
    return view.tell === null ? (
      <Message title={QUICK_REACTION.noFilm} lead={QUICK_REACTION.noFilmLead}>
        {view.link && (
          <a
            href={view.link}
            className={buttonVariants({
              variant: 'option',
              className: 'self-start',
            })}
          >
            {QUICK_REACTION.toLink}
          </a>
        )}
      </Message>
    ) : (
      <Message title={QUICK_REACTION.tell} lead={QUICK_REACTION.tellLead}>
        <a
          href={view.tell}
          className={buttonVariants({ className: 'self-start' })}
        >
          {QUICK_REACTION.tellLink}
        </a>
      </Message>
    )
  const { film, name, rating, session } = view
  const done = changing
    ? null
    : rating !== null
      ? QUICK_REACTION.rated(rating)
      : notSeen
        ? QUICK_REACTION.notSeenDone
        : null
  return (
    <div className="flex flex-col gap-6 font-ui text-fg">
      <div className="mx-auto w-[120px]">
        <Poster src={film.poster} title={film.title} sizes="120px" priority />
      </div>
      <h1 className="text-center text-display font-stretch-condensed text-balance">
        {QUICK_REACTION.ask(film.title, name)}
      </h1>
      {done === null ? (
        <Buttons
          action={action}
          chave={chave}
          failed={failed}
          current={changing ? rating : null}
        />
      ) : (
        <div className="flex flex-col items-center gap-3">
          <p role="status" className="text-title-m">
            {done}
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <a href={change} className={buttonVariants({ variant: 'option' })}>
              {QUICK_REACTION.change}
            </a>
            {session !== null && (
              <a href={session} className={buttonVariants({ variant: 'link' })}>
                {QUICK_REACTION.session}
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

/** The ten Notas in one row that wraps, then "Não vi"; on Mudar, her
 * saved Nota is marked (#1074). */
function Buttons({
  action,
  chave,
  failed,
  current,
}: {
  action: string
  chave: string
  failed: boolean
  current: number | null
}) {
  return (
    <PostForm action={action} className="flex flex-col items-center gap-4">
      {(busy) => (
        <>
          {failed && <Alert>{QUICK_REACTION.failed}</Alert>}
          <input type="hidden" name="chave" value={chave} />
          <p className="text-body-m text-fg-2">{QUICK_REACTION.lead}</p>
          <div className="w-full max-w-[360px]">
            <div className="grid grid-cols-5 gap-2">
              {RATINGS.map((n) => (
                <button
                  key={n}
                  type="submit"
                  name="nota"
                  value={n}
                  disabled={busy}
                  aria-label={QUICK_REACTION.ratingLabel(n)}
                  aria-pressed={current === null ? undefined : current === n}
                  className="min-h-13 rounded-md border border-line-strong aria-pressed:border-2 aria-pressed:border-fg bg-raised text-title-s text-fg tabular-nums transition-[background-color] duration-(--duration-state) hover:bg-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:opacity-60"
                >
                  {n}
                </button>
              ))}
            </div>
            <p
              aria-hidden="true"
              className="mt-2 flex justify-between text-caption text-fg-2"
            >
              <span>{RATING_SCALE.low}</span>
              <span>{RATING_SCALE.high}</span>
            </p>
          </div>
          <button
            type="submit"
            name="nota"
            value={NOT_SEEN}
            disabled={busy}
            className={buttonVariants({ variant: 'link' })}
          >
            {QUICK_REACTION.notSeen}
          </button>
        </>
      )}
    </PostForm>
  )
}

function Message({
  title,
  lead,
  children,
}: {
  title: string
  lead: string
  children?: ReactNode
}) {
  return (
    <div className="flex flex-col gap-3 font-ui text-fg">
      <h1 className="text-display font-stretch-condensed text-balance">
        {title}
      </h1>
      <p className="max-w-[60ch] text-body-m text-pretty text-fg-2">{lead}</p>
      {children}
    </div>
  )
}
