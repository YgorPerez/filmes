import type { ReactNode } from 'react'
import { NOT_SEEN } from '#/content/quick-reaction-address'
import type { QuickReactionView } from '#/platform/quick-reaction'
import { buttonVariants } from './kit/button-variants'
import { FilmCover } from './kit/film-cover'
import { PostForm } from './kit/post-form'
import { Alert } from './kit/status'
import { QUICK_REACTION } from './quick-reaction.copy'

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
 * <nome>?", ten buttons 1 to 10 that wrap on a phone and "Não vi"; once
 * she answered, "Anotado: 8 de 10" with Mudar and, for a Dono, the way to
 * the Session. A refused key says the link expired; without a film yet, a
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
      <Message
        title={QUICK_REACTION.expired}
        lead={QUICK_REACTION.expiredLead}
      />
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
    <div className="flex flex-col gap-xl">
      <div className="mx-auto w-[140px]">
        <FilmCover
          poster={film.poster}
          title={film.title}
          sizes="140px"
          load="priority"
        />
      </div>
      <h1 className="text-center font-display text-page-title text-balance">
        {QUICK_REACTION.ask(film.title, name)}
      </h1>
      {done === null ? (
        <Buttons action={action} chave={chave} failed={failed} />
      ) : (
        <div className="flex flex-col items-center gap-md">
          <p role="status" className="font-display text-title">
            {done}
          </p>
          <div className="flex flex-wrap justify-center gap-lg">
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

/** The ten Notas in one row that wraps, then "Não vi". */
function Buttons({
  action,
  chave,
  failed,
}: {
  action: string
  chave: string
  failed: boolean
}) {
  return (
    <PostForm action={action} className="flex flex-col items-center gap-lg">
      {(busy) => (
        <>
          {failed && <Alert>{QUICK_REACTION.failed}</Alert>}
          <input type="hidden" name="chave" value={chave} />
          <p className="text-ink-2">{QUICK_REACTION.lead}</p>
          <div className="flex flex-wrap justify-center gap-sm">
            {RATINGS.map((n) => (
              <button
                key={n}
                type="submit"
                name="nota"
                value={n}
                disabled={busy}
                aria-label={QUICK_REACTION.ratingLabel(n)}
                className={buttonVariants({
                  variant: 'option',
                  className: 'min-w-touch px-0',
                })}
              >
                {n}
              </button>
            ))}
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
    <div className="flex flex-col gap-sm">
      <h1 className="font-display text-page-title text-balance">{title}</h1>
      <p className="max-w-[60ch] text-pretty text-ink-2">{lead}</p>
      {children}
    </div>
  )
}
