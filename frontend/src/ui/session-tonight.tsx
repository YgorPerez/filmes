import { tonightSubmit } from '#/content/billboard-mutations'
import { MutationForm } from '#/ui/post-form'
import { AppLink } from '#/ui/app-link'
import type { FilmDetails as Details, WatchProviders } from '@filmes/engine'
import type { FormEventHandler, ReactNode } from 'react'
import { AgeRating } from './age-rating'
import { FilmDetails } from './film-details'
import { buttonVariants } from './session-actions'
import { TONIGHT, type Missing } from './session-tonight.copy'
import { WatchProvidersBlock } from './watch-providers'
import { FilmTitle } from './ds/film-title'
import { InlineIcon } from './ds/icons'

/** Tonight's film as the Cartaz's model has it (`BillboardTonight`),
 * without who is still voting. */
type TonightFilm = {
  film: string
  title: string
  /** Its Motivo; null with none. */
  reason: string | null
  confirmed: boolean
  /** The Votos' match confirmed it (#1511): "Deu match". */
  match?: true
  /** Where to watch it in Brazil (#482); absent when TMDB did not answer
   * or does not know the film. */
  watchProviders?: WatchProviders
}

type Ask = string | (() => void)

const NOBODY: Missing = { you: false, others: [] }

/** Where Confirmar posts tonight's film (`filme`), and how in the app. */
export type Confirm = {
  action: string
  post?: { onSubmit: FormEventHandler<HTMLFormElement>; busy: string | null }
}

type SessionTonightProps = {
  tonight: TonightFilm
  /** Who has not voted yet: the Dono who looks, and the others by name;
   * nobody by default. */
  waiting?: Missing
  /** The suggestion shows: everyone voted, or the Dono asked. */
  shown: boolean
  /** Where Confirmar posts; null for whoever cannot confirm. */
  confirm?: Confirm | null
  /** "Sugerir com os Votos de agora": its address, or what it does where
   * there is none (MCP Apps); null for whoever cannot ask. */
  ask?: Ask | null
  /** "Contar como foi"; null where there is none. */
  feedback?: string | null
  /** The film's Ficha técnica, as its card on the Cartaz has it (#572);
   * null where there is none (the Link da Sessão). */
  details?: Details | null
  /** Every Presente said yes to this very film (#647): the card says so,
   * and Todos toparam has no card of its own (#1036). */
  allYes?: boolean
  /** The film is the first of the list: the card says "O que teve mais
   * sins" (the Ordem is gone, #1529, #1530). A film nobody voted on may
   * sit above it (#1075). */
  first?: boolean
  /** What whoever cannot confirm reads in Confirmar's place; "Quem abriu
   * a Sessão confirma." by default. */
  instead?: ReactNode
  /** Someone sent her Votos: "Sugerir" waits for the first, with nothing
   * to suggest from before it (#1359). */
  voted?: boolean
}

/** Hoje é este (#398), on the Session's page and on the Link da Sessão:
 * tonight's film, the first of the group order, with its Motivo and,
 * where the Cartaz has them, its ClassInd and compact Ficha técnica
 * (#572). Once
 * everyone voted (or the Dono asked: `shown`), the suggestion, with
 * Confirmar for a Dono among the Presentes (`confirm`, posted with
 * `filme`); before, who is still voting and, for the Dono, the way to ask
 * (`ask`). Confirmed, the film, that the Votos closed and "conte como
 * foi" (`feedback`). Both say where to watch it (#482). */
export function SessionTonight({
  tonight,
  waiting = NOBODY,
  shown,
  confirm = null,
  ask = null,
  feedback = null,
  details = null,
  allYes = false,
  first = true,
  instead = null,
  voted = true,
}: SessionTonightProps) {
  if (!tonight.confirmed && !shown)
    return <Waiting waiting={waiting} ask={voted ? ask : null} />
  const heading = headingOf(tonight, allYes)
  // Todos toparam is the title, the reason and Confirmar: the Ficha is
  // on the film's card, below (#1359).
  const ficha = allYes && !tonight.confirmed ? null : details
  return (
    <section
      aria-labelledby="hoje-e-este"
      className="flex flex-col gap-sm rounded-md border border-line bg-raised p-xl"
    >
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <h2 id="hoje-e-este" className="text-caption text-fg-2">
          {heading}
        </h2>
        {tonight.confirmed && <ConfirmedMark />}
      </div>
      <TonightTitle
        tonight={tonight}
        ageRating={ficha?.ageRating}
        first={first}
      />
      <WatchProvidersBlock providers={tonight.watchProviders} />
      {ficha && <FilmDetails details={ficha} density="compact" />}
      {tonight.confirmed ? (
        <Closed feedback={feedback} />
      ) : (
        <Suggestion
          film={tonight.film}
          waiting={waiting}
          confirm={confirm}
          label={heading}
          instead={instead}
        />
      )}
    </section>
  )
}

/** Confirmed: more than the suggestion without its "?" (#1359), a ✓ and
 * the word as plain text, never framed like a button (#1649). */
function ConfirmedMark() {
  return (
    <span className="inline-flex items-center gap-2xs text-caption font-semibold text-fg">
      <InlineIcon name="check" className="size-[14px] text-ok" />
      {TONIGHT.confirmedMark}
    </span>
  )
}

/** Confirmed, suggested, or the one everyone said yes to. */
function headingOf(tonight: TonightFilm, allYes: boolean) {
  if (tonight.match) return TONIGHT.match
  if (tonight.confirmed) return TONIGHT.confirmed
  return allYes ? TONIGHT.allYesTonight : TONIGHT.suggested
}

/** The film's title with its ClassInd seal, and why it comes first. */
function TonightTitle({
  tonight,
  ageRating,
  first,
}: {
  tonight: TonightFilm
  ageRating: Details['ageRating'] | undefined
  first: boolean
}) {
  const why = [
    first ? TONIGHT.first : null,
    tonight.reason ? TONIGHT.reason(tonight.reason) : null,
  ].filter((part) => part !== null)
  return (
    <>
      <div className="flex items-center gap-sm">
        <FilmTitle
          as="p"
          title={tonight.title}
          titleClassName="text-title-m text-balance"
        />
        {ageRating && <AgeRating rating={ageRating} />}
      </div>
      {why.length > 0 && <p className="text-fg-2">{TONIGHT.why(why)}</p>}
    </>
  )
}

/** Still to confirm: who is missing, and Confirmar for a Dono. */
function Suggestion({
  film,
  waiting,
  confirm,
  label,
  instead,
}: {
  film: string
  waiting: Missing
  confirm: Confirm | null
  label: string
  instead: ReactNode
}) {
  return (
    <>
      {(waiting.you || waiting.others.length > 0) && (
        <p className="text-fg-2">{TONIGHT.sofar(waiting)}</p>
      )}
      {confirm ? (
        <ConfirmForm confirm={confirm} film={film} label={label} />
      ) : (
        (instead ?? <p className="text-fg-2">{TONIGHT.ownerConfirms()}</p>)
      )}
    </>
  )
}

/** Before everyone voted: who is missing, and the Dono's ask. */
function Waiting({ waiting, ask }: { waiting: Missing; ask: Ask | null }) {
  return (
    <section
      aria-label={TONIGHT.suggested}
      className="flex flex-wrap items-center gap-sm text-fg-2"
    >
      <p>{TONIGHT.waiting(waiting)}</p>
      {typeof ask === 'string' && (
        <AppLink href={ask} className={buttonVariants({ variant: 'option' })}>
          {TONIGHT.ask}
        </AppLink>
      )}
      {typeof ask === 'function' && (
        <button
          type="button"
          onClick={ask}
          className={buttonVariants({ variant: 'option' })}
        >
          {TONIGHT.ask}
        </button>
      )}
    </section>
  )
}

/** Confirmed: the Votos closed, and "Contar como foi" as a button: the
 * next step, not a link in a sentence (#1036). */
function Closed({ feedback }: { feedback: string | null }) {
  return (
    <div className="flex flex-col items-start gap-sm">
      <p>
        {TONIGHT.closed}
        {feedback && ` ${TONIGHT.after}`}
      </p>
      {feedback && (
        <AppLink
          href={feedback}
          className={buttonVariants({ variant: 'option' })}
        >
          {TONIGHT.tell}
        </AppLink>
      )}
    </div>
  )
}

/** Confirmar: posts `film` as tonight's film, under `label`. */
export function ConfirmForm({
  confirm,
  film,
  label,
  button = TONIGHT.confirm,
  beside = null,
}: {
  confirm: Confirm
  film: string
  label: string
  /** The button's words: "Confirmar", or Surpreenda-me's "Hoje é este"
   * (#935). */
  button?: string
  /** On the button's row, after it: Surpreenda-me's "Outro" (#1457). */
  beside?: ReactNode
}) {
  return (
    <MutationForm
      submit={tonightSubmit}
      values={{ filme: film }}

      action={confirm.action}
      onSubmit={confirm.post?.onSubmit}
      aria-label={label}
      className="flex flex-wrap items-center gap-sm"
    >
      <button
        type="submit"
        name="hoje"
        value="sim"
        disabled={confirm.post != null && confirm.post.busy !== null}
        className={buttonVariants()}
      >
        {button}
      </button>
      {beside}
      {confirm.post?.busy === 'hoje' && (
        <p role="status">{TONIGHT.confirming}</p>
      )}
    </MutationForm>
  )
}
