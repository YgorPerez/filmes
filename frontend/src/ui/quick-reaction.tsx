import { quickReactionSubmit } from '#/content/billboard-mutations'
import { AppLink } from '#/ui/app-link'
import type { ReactNode } from 'react'
import { NOT_SEEN } from '#/content/quick-reaction-address'
import type { QuickReactionView } from '#/platform/quick-reaction'
import { buttonVariants } from './session-actions'
import { Poster } from './ds/poster'
import { GuestTasteInvite } from './guest-link'
import { GUEST_IMPORT } from './guest-link.copy'
import { ValidatedForm } from './post-form'
import { Alert } from './ds/status'
import { QUICK_REACTION } from './quick-reaction.copy'
import { RatingScale } from './rating-scale'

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

/** The page without a film to rate: the link expired, or the film is not
 * known yet. */
function Unavailable({
  view,
}: {
  view: Exclude<QuickReactionView, { state: 'film' }>
}) {
  if (view.state === 'expired')
    return (
      <Message title={QUICK_REACTION.expired} lead={QUICK_REACTION.expiredLead}>
        <AppLink
          href="/"
          className={buttonVariants({
            variant: 'option',
            className: 'self-start',
          })}
        >
          {QUICK_REACTION.expiredHome}
        </AppLink>
      </Message>
    )
  return view.tell === null ? (
    <Message title={QUICK_REACTION.noFilm} lead={QUICK_REACTION.noFilmLead}>
      {view.link && (
        <AppLink
          href={view.link}
          className={buttonVariants({
            variant: 'option',
            className: 'self-start',
          })}
        >
          {QUICK_REACTION.toLink}
        </AppLink>
      )}
    </Message>
  ) : (
    <Message title={QUICK_REACTION.tell} lead={QUICK_REACTION.tellLead}>
      <AppLink
        href={view.tell}
        className={buttonVariants({ className: 'self-start' })}
      >
        {QUICK_REACTION.tellLink}
      </AppLink>
    </Message>
  )
}

/** Como foi's "Este link expirou", for its Trazer gosto page too (#1356). */
export function QuickReactionExpired() {
  return <Unavailable view={{ state: 'expired' }} />
}

/** The Como foi page (#581): the film's cover and "Como foi <filme>,
 * <nome>?", the ten Notas in two rows of five, anchored at both ends, and "Não vi"; once
 * she answered, "Anotado: 8 de 10" with Mudar and, for a Dono, the way to
 * the Session; for a guest, open Session or counted, Traga o seu gosto
 * (#1295, #1356). A refused key says the link expired, with the way to the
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
  if (view.state !== 'film') return <Unavailable view={view} />
  const { film, name, rating, session, taste } = view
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
            <AppLink
              href={change}
              className={buttonVariants({ variant: 'option' })}
            >
              {QUICK_REACTION.change}
            </AppLink>
            {session !== null && (
              <AppLink
                href={session}
                className={buttonVariants({ variant: 'link' })}
              >
                {QUICK_REACTION.session}
              </AppLink>
            )}
          </div>
        </div>
      )}
      {done !== null && taste !== null && (
        <GuestTasteInvite href={taste} lead={GUEST_IMPORT.afterRatingLead} />
      )}
    </div>
  )
}

/** The one Nota scale (`rating-scale.tsx`, #1215), each cell posting its
 * Nota, then "Não vi"; on Mudar, her saved Nota is marked (#1074). */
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
    <ValidatedForm
      submit={quickReactionSubmit}
      values={{ chave: chave }}
      action={action}
      className="flex flex-col items-center gap-4"
    >
      {(busy) => (
        <>
          {failed && <Alert>{QUICK_REACTION.failed}</Alert>}

          <p className="text-body-m text-fg-2">{QUICK_REACTION.lead}</p>
          <div className="w-full max-w-[360px]">
            <RatingScale
              submit="nota"
              value={current}
              disabled={busy}
              showLabel={false}
            />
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
    </ValidatedForm>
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
