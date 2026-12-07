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

// The film page's actions (#473): the logged-in Dono gives or changes her
// Nota, marks Já vi (or Já vi, mas reveria), vetoes the film ("nunca
// mais") or takes the Veto out, says what she thinks of it (a Declarado
// for or against), opens a new Sessão of films like it, or the film on
// IMDb and Letterboxd. A Série de TV's page (#529) has the same actions
// in a series' words, without Letterboxd, which has no TV (#930). Each
// form posts to `/filme/<id>/acao`, which runs
// the `pessoa` action the engine already has and comes back to the page.

const RATINGS = Array.from({ length: 10 }, (_, i) => String(i + 1))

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
      <Elsewhere film={film} kind={kind} />
    </section>
  )
}

/** Her Nota, 1 to 10; a change edits the current one in place. */
function RatingForm({
  action,
  rating,
}: {
  action: string
  rating: FilmPageViewer['rating']
}) {
  return (
    <PostForm action={action} className="flex flex-wrap items-end gap-sm">
      {(busy) => (
        <>
          <input type="hidden" name="acao" value="nota" />
          {rating && <input type="hidden" name="substitui" value={rating.id} />}
          <FieldLabel
            label={FILM_ACTIONS.rating}
            hint={FILM_ACTIONS.ratingHint}
          >
            <select
              name="nota"
              defaultValue={rating ? String(rating.value) : ''}
              required
              className={FIELD}
            >
              <option value="" disabled>
                –
              </option>
              {RATINGS.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </FieldLabel>
          <button
            type="submit"
            disabled={busy}
            className={buttonVariants({ variant: 'commit' })}
          >
            {rating ? FILM_ACTIONS.change : FILM_ACTIONS.rate}
          </button>
        </>
      )}
    </PostForm>
  )
}

/** Já vi without a Nota, and Já vi, mas reveria: each gone once marked. */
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

/** A new Sessão with the film as its Parecido (of shows, for a show), and
 * the film elsewhere: Letterboxd only for a film. */
function Elsewhere({ film, kind }: { film: string; kind: Kind }) {
  const id = encodeURIComponent(film)
  const outside = { target: '_blank', rel: 'noopener noreferrer' }
  return (
    <div className="flex flex-wrap items-center gap-x-lg gap-y-sm">
      <a
        href={`/sessoes/nova?parecido=${id}${kind === 'show' ? '&tipo=serie' : ''}`}
        className={buttonVariants({ variant: 'option' })}
      >
        {FILM_ACTIONS.similar[kind]}
      </a>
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
