import { useId } from 'react'
import type { FilmPageViewer } from '@filmes/engine'
import {
  filmActionPath,
  REWATCH_STATEMENT,
  type FilmNotice,
  type FilmRefusal,
} from '#/content/film-action'
import { buttonVariants } from './kit/button-variants'
import { FIELD } from './kit/field'
import { FieldLabel } from './kit/field-label'
import { PostForm } from './kit/post-form'
import { Option } from './kit/option'
import { Alert, Notice } from './kit/status'
import { FILM_ACTIONS } from './film-actions.copy'
import { RatingScale } from './rating-scale'

// The film page's actions (#473): the logged-in Dono gives or changes her
// Nota, marks Já vi (or Já vi, mas reveria), vetoes the film ("nunca
// mais") or takes the Veto out, says what she thinks of it (a Declarado
// for or against), opens a new Sessão of films like it, or the film on
// IMDb and Letterboxd. A Série de TV's page (#529) has the same actions
// in a series' words, without Letterboxd, which has no TV (#930). Each
// form posts to `/filme/<id>/acao`, which runs
// the `pessoa` action the engine already has and comes back to the page.
//
// The critique (#970): the page's first button fits where she is with the
// film (`FilmLead`): on one she saw, "Registrar no diário"; on one she has
// not, "Quero ver" (her Lista do filmes, #564), and once it is on a list of
// hers, "Nova Sessão parecida com este". The Nota is one tap: each number
// of the scale posts it.

type Kind = 'film' | 'show'

/** What the last form did, or why not, over the actions. */
export function FilmActionStatus({
  notice,
  refusal,
  kind = 'film',
}: {
  notice?: FilmNotice
  refusal?: FilmRefusal
  kind?: Kind
}) {
  if (refusal) return <Alert>{FILM_ACTIONS.refusals[refusal]}</Alert>
  if (!notice) return null
  const shown =
    (kind === 'show' &&
      (FILM_ACTIONS.showNotices as Partial<Record<FilmNotice, string>>)[
        notice
      ]) ||
    FILM_ACTIONS.notices[notice]
  return <Notice>{shown}</Notice>
}

/** The new Sessão with the film as its Parecido (of shows, for a show). */
const similarPath = (film: string, kind: Kind) =>
  `/sessoes/nova?parecido=${encodeURIComponent(film)}${kind === 'show' ? '&tipo=serie' : ''}`

/** The page's first button (#970): what fits a film she saw, one she
 * wants, one she has not met. */
export type Lead = 'diary' | 'want' | 'similar'

export const leadOf = (viewer: FilmPageViewer): Lead =>
  viewer.seen || viewer.rating ? 'diary' : viewer.watchlist ? 'similar' : 'want'

/** Her Lista do filmes, not an import's: the page can take the film off
 * it (the engine's Fonte "filmes", or "filmes, por <slug>"). */
const onOwnList = (viewer: FilmPageViewer) =>
  viewer.watchlist !== null && /^filmes(?:,|$)/.test(viewer.watchlist.source)

/** The page's first button, orange, and the Diário beside it when it is
 * not the first. */
export function FilmLead({
  film,
  viewer,
  kind = 'film',
}: {
  film: string
  viewer: FilmPageViewer
  kind?: Kind
}) {
  const lead = leadOf(viewer)
  const diary = (
    <a
      href={`/diario?filme=${encodeURIComponent(film)}`}
      className={buttonVariants({
        variant: lead === 'diary' ? 'primary' : 'option',
      })}
    >
      {FILM_ACTIONS.logDiary}
    </a>
  )
  if (lead === 'diary') return <div className="flex">{diary}</div>
  return (
    <div className="flex flex-wrap items-center gap-sm">
      {lead === 'want' ? (
        <PostForm action={filmActionPath(film)}>
          {(busy) => (
            <>
              <input type="hidden" name="acao" value="quero-ver" />
              <button
                type="submit"
                disabled={busy}
                className={buttonVariants()}
              >
                {FILM_ACTIONS.want}
              </button>
            </>
          )}
        </PostForm>
      ) : (
        <a href={similarPath(film, kind)} className={buttonVariants()}>
          {FILM_ACTIONS.similar[kind]}
        </a>
      )}
      {diary}
    </div>
  )
}

/** The actions on film (or show) `film` for her, as the page knows her
 * part. */
export function FilmActions({
  film,
  viewer,
  kind = 'film',
}: {
  film: string
  viewer: FilmPageViewer
  kind?: Kind
}) {
  const action = filmActionPath(film)
  return (
    <section
      aria-label={FILM_ACTIONS.title[kind]}
      className="flex flex-col gap-lg"
    >
      <h2 className="font-display text-label text-ink-2 uppercase">
        {FILM_ACTIONS.title[kind]}
      </h2>
      <RatingForm action={action} rating={viewer.rating} />
      <SeenButtons action={action} viewer={viewer} />
      <VetoForms action={action} vetoes={viewer.vetoes} />
      <StatementForm action={action} kind={kind} />
      <Elsewhere
        film={film}
        kind={kind}
        similar={leadOf(viewer) !== 'similar'}
      />
    </section>
  )
}

/** Her Nota, 1 to 10, in one tap; a change edits the current one in
 * place. */
function RatingForm({
  action,
  rating,
}: {
  action: string
  rating: FilmPageViewer['rating']
}) {
  return (
    <PostForm action={action}>
      {(busy) => (
        <>
          <input type="hidden" name="acao" value="nota" />
          {rating && <input type="hidden" name="substitui" value={rating.id} />}
          <RatingScale
            submit="nota"
            value={rating?.value ?? null}
            disabled={busy}
            hint={
              rating
                ? `${FILM_ACTIONS.ratingNow(rating.value)} ${FILM_ACTIONS.rateHint}`
                : FILM_ACTIONS.rateHint
            }
          />
        </>
      )}
    </PostForm>
  )
}

/** Já vi without a Nota, and Já vi, mas reveria: each gone once marked;
 * and the film off her Lista do filmes while it is on it. */
function SeenButtons({
  action,
  viewer,
}: {
  action: string
  viewer: FilmPageViewer
}) {
  const rewatch = viewer.statements.some((s) => s.text === REWATCH_STATEMENT)
  const buttons = [
    ...(viewer.seen ? [] : [['visto', FILM_ACTIONS.seen] as const]),
    ...(rewatch ? [] : [['reveria', FILM_ACTIONS.rewatch] as const]),
    ...(onOwnList(viewer)
      ? [['tirar-da-lista', FILM_ACTIONS.unwant] as const]
      : []),
  ]
  if (buttons.length === 0) return null
  return (
    <div className="flex flex-wrap gap-sm">
      {buttons.map(([kind, label]) => (
        <OneButton key={kind} action={action} kind={kind} label={label} />
      ))}
    </div>
  )
}

/** A form that is only its button. */
function OneButton({
  action,
  kind,
  label,
  fields = {},
}: {
  action: string
  kind: string
  label: string
  fields?: Record<string, string>
}) {
  return (
    <PostForm action={action}>
      {(busy) => (
        <>
          <input type="hidden" name="acao" value={kind} />
          {Object.entries(fields).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          <button
            type="submit"
            disabled={busy}
            className={buttonVariants({ variant: 'option' })}
          >
            {label}
          </button>
        </>
      )}
    </PostForm>
  )
}

/** "Nunca mais" while no Veto is on the film itself; then one button per
 * such Veto to take it out. A Veto on a director or a genre is taken out
 * on Meu gosto. */
function VetoForms({
  action,
  vetoes,
}: {
  action: string
  vetoes: FilmPageViewer['vetoes']
}) {
  const own = vetoes.filter((v) => v.onFilm)
  if (own.length > 0)
    return (
      <div className="flex flex-wrap gap-sm">
        {own.map((veto) => (
          <OneButton
            key={veto.id}
            action={action}
            kind="remover-veto"
            label={FILM_ACTIONS.unveto(veto.text)}
            fields={{ id: veto.id }}
          />
        ))}
      </div>
    )
  return (
    <PostForm action={action} className="flex flex-wrap items-end gap-sm">
      {(busy) => (
        <>
          <input type="hidden" name="acao" value="vetar" />
          <FieldLabel label={FILM_ACTIONS.vetoText}>
            <input name="texto" maxLength={200} className={FIELD} />
          </FieldLabel>
          <button
            type="submit"
            disabled={busy}
            className={buttonVariants({ variant: 'option' })}
          >
            {FILM_ACTIONS.veto}
          </button>
        </>
      )}
    </PostForm>
  )
}

/** A Declarado about the film: what she thinks, and whether it counts for
 * or against it. */
function StatementForm({ action, kind }: { action: string; kind: Kind }) {
  const side = useId()
  return (
    <PostForm action={action} className="flex flex-col gap-sm">
      {(busy) => (
        <>
          <input type="hidden" name="acao" value="declarar" />
          <FieldLabel
            label={FILM_ACTIONS.statement[kind]}
            hint={FILM_ACTIONS.statementHint}
          >
            <textarea name="texto" required rows={2} className={FIELD} />
          </FieldLabel>
          <div className="flex flex-wrap items-center gap-sm">
            <div
              role="radiogroup"
              aria-labelledby={side}
              className="flex flex-wrap items-center gap-sm"
            >
              <span id={side} className="text-meta text-ink-2">
                {FILM_ACTIONS.side}
              </span>
              <Option type="radio" name="lado" value="a-favor" defaultChecked>
                {FILM_ACTIONS.inFavour}
              </Option>
              <Option type="radio" name="lado" value="contra">
                {FILM_ACTIONS.against}
              </Option>
            </div>
            <button
              type="submit"
              disabled={busy}
              className={buttonVariants({ variant: 'commit' })}
            >
              {FILM_ACTIONS.state}
            </button>
          </div>
        </>
      )}
    </PostForm>
  )
}

/** A new Sessão with the film as its Parecido, unless it is the page's
 * first button, and the film elsewhere: Letterboxd only for a film. */
function Elsewhere({
  film,
  kind,
  similar,
}: {
  film: string
  kind: Kind
  similar: boolean
}) {
  const id = encodeURIComponent(film)
  const outside = { target: '_blank', rel: 'noopener noreferrer' }
  return (
    <div className="flex flex-wrap items-center gap-x-lg gap-y-sm">
      {similar && (
        <a
          href={similarPath(film, kind)}
          className={buttonVariants({ variant: 'option' })}
        >
          {FILM_ACTIONS.similar[kind]}
        </a>
      )}
      <a
        href={`https://www.imdb.com/title/${id}/`}
        {...outside}
        className={buttonVariants({ variant: 'link' })}
      >
        {FILM_ACTIONS.imdb}
      </a>
      {kind === 'film' && (
        <a
          href={`https://letterboxd.com/imdb/${id}/`}
          {...outside}
          className={buttonVariants({ variant: 'link' })}
        >
          {FILM_ACTIONS.letterboxd}
        </a>
      )}
    </div>
  )
}
