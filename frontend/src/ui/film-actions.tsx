import { useId, type ReactNode } from 'react'
import type { FilmPageViewer } from '@filmes/engine'
import {
  filmActionPath,
  REWATCH_STATEMENT,
  type FilmNotice,
  type FilmRefusal,
} from '#/content/film-action'
import { FILM_RATING_ID } from '#/content/releases-address'
import { buttonClass } from './ds/button-class'
import { TextArea, TextField } from './ds/field'
import { Icon, type IconName } from './ds/icons'
import { CHOSEN_CHECKED } from './ds/chosen'
import { PostForm } from './kit/post-form'
import { RatingScale } from './rating-scale'
import { FILM_ACTIONS } from './film-actions.copy'
import { shortDate } from './dates'

// The film page's actions (#473): the logged-in Dono gives or changes her
// Nota, marks Já vi (or Já vi, mas reveria), vetoes the film ("nunca
// mais") or takes the Veto out, says what she thinks of it (a Declarado
// for or against), opens a new Sessão of films like it, or the film on
// IMDb and Letterboxd. A Série de TV's page (#529) has the same actions
// in a series' words, without Letterboxd, which has no TV (#930). Each
// form posts to `/filme/<id>/acao`, which runs the `pessoa` action the
// engine already has and comes back to the page; with the JavaScript it
// posts by `fetch` (`PostForm`), and the Galeria's sheet keeps the answer
// in place (#990).
//
// The critique (#970): the first button fits where she is with the film
// (`leadOf`): on one she saw, "Registrar no diário"; on one she has not,
// "Quero ver" (her Lista do filmes, #564), and once it is on a list of
// hers, "Nova Sessão parecida com este". The Nota is one tap.
//
// The redesign (#990): what she does most sits together under the head,
// within the thumb's reach on a phone: the first button, the one velvet of
// the screen, across the width; the other one-tap actions in one row of
// compact outline buttons under it (#1454: a column of four full-width
// buttons and the scale filled the phone's first screen, and "O que o
// filmes sabe" started under the tab bar). The 1 to 10 scale under them.
// The Veto has one path, the form with its reason in `FilmTaste` (an empty
// reason is "nunca mais"); at the top, "Nunca mais" is only a quiet link
// to it, beside the other answers under the scale (#1454: a danger button
// right under the first one, even on a film she gave 8, and the same Veto
// twice on the page).

type Kind = 'film' | 'show'

/** What the last form did, or why not, under the actions. */
export function FilmActionStatus({
  notice,
  refusal,
  kind = 'film',
}: {
  notice?: FilmNotice
  refusal?: FilmRefusal
  kind?: Kind
}) {
  if (refusal)
    return (
      <p
        role="alert"
        className="flex items-start gap-2 rounded-md border border-error bg-raised px-3.5 py-3 text-body-m text-error"
      >
        <Icon name="alert" size={20} className="mt-0.5 shrink-0" />
        <span>{FILM_ACTIONS.refusals[refusal]}</span>
      </p>
    )
  if (!notice) return null
  const shown =
    (kind === 'show' &&
      (FILM_ACTIONS.showNotices as Partial<Record<FilmNotice, string>>)[
        notice
      ]) ||
    FILM_ACTIONS.notices[notice]
  return (
    <p
      role="status"
      className="flex items-start gap-2 rounded-md bg-sunken px-3.5 py-3 text-body-m text-fg"
    >
      <Icon name="check" size={20} className="mt-0.5 shrink-0 text-ok" />
      <span>{shown}</span>
    </p>
  )
}

/** The new Sessão with the film as its Parecido (of shows, for a show). */
const similarPath = (film: string, kind: Kind) =>
  `/sessoes/nova?parecido=${encodeURIComponent(film)}${kind === 'show' ? '&tipo=serie' : ''}`

const diaryPath = (film: string) => `/diario?filme=${encodeURIComponent(film)}`

/** The page's first button (#970): what fits a film she saw, one she
 * wants, one she has not met. */
type Lead = 'diary' | 'want' | 'similar'

const leadOf = (viewer: FilmPageViewer): Lead =>
  viewer.seen || viewer.rating ? 'diary' : viewer.watchlist ? 'similar' : 'want'

/** Her Lista do filmes, not an import's: the page can take the film off
 * it (the engine's Fonte "filmes", or "filmes, por <slug>"). */
const onOwnList = (viewer: FilmPageViewer) =>
  viewer.watchlist !== null && /^filmes(?:,|$)/.test(viewer.watchlist.source)

/** Where the Veto with its reason is, the quiet "Nunca mais" goes. */
export const FILM_VETO_ID = 'vetar'

/** A one-tap action: a form that is only its button, or a link. */
type Tap = {
  key: string
  label: string
  icon?: IconName
} & (
  | { href: string; kind?: never; fields?: never }
  | { kind: string; fields?: Record<string, string>; href?: never }
)

/** A compact outline button of the row: its own width, never the
 * screen's. */
const TAP_FACE = buttonClass({ variant: 'secondary', className: 'px-3.5' })

function TapAction({ tap, action }: { tap: Tap; action: string }) {
  const face = (
    <>
      {tap.icon && <Icon name={tap.icon} size={20} className="shrink-0" />}
      <span>{tap.label}</span>
    </>
  )
  if (tap.href !== undefined)
    return (
      <a href={tap.href} className={TAP_FACE}>
        {face}
      </a>
    )
  return (
    <PostForm action={action} className="flex">
      {(busy) => (
        <>
          <input type="hidden" name="acao" value={tap.kind} />
          {Object.entries(tap.fields ?? {}).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          <button type="submit" disabled={busy} className={TAP_FACE}>
            {face}
          </button>
        </>
      )}
    </PostForm>
  )
}

/** The first button: the screen's one velvet, at the others' height. */
function LeadAction({
  film,
  kind,
  lead,
  action,
}: {
  film: string
  kind: Kind
  lead: Lead
  action: string
}) {
  const primary = buttonClass({ className: 'w-full' })
  if (lead === 'want')
    return (
      <PostForm action={action} className="flex">
        {(busy) => (
          <>
            <input type="hidden" name="acao" value="quero-ver" />
            <button type="submit" disabled={busy} className={primary}>
              <Icon name="bookmark" size={20} />
              {FILM_ACTIONS.want}
            </button>
          </>
        )}
      </PostForm>
    )
  return lead === 'diary' ? (
    <a href={diaryPath(film)} className={primary}>
      <Icon name="plus" size={20} />
      {FILM_ACTIONS.logDiary}
    </a>
  ) : (
    <a href={similarPath(film, kind)} className={primary}>
      {FILM_ACTIONS.similar[kind]}
    </a>
  )
}

/** Whether she already said she saw it and would see it again. */
const rewatched = (viewer: FilmPageViewer) =>
  viewer.statements.some((s) => s.text === REWATCH_STATEMENT)

/** The one-tap actions under the first one, by what she already did. The
 * ways to say she saw it are not here but under the Nota, together
 * (#1239). */
function tapsOf(film: string, kind: Kind, viewer: FilmPageViewer): Tap[] {
  const lead = leadOf(viewer)
  return [
    ...(lead === 'diary'
      ? []
      : [
          {
            key: 'diary',
            href: diaryPath(film),
            label: FILM_ACTIONS.logDiary,
            icon: 'plus',
          } as const,
        ]),
    ...(onOwnList(viewer)
      ? [
          {
            key: 'unwant',
            kind: 'tirar-da-lista',
            label: FILM_ACTIONS.unwant,
            icon: 'bookmark',
          } as const,
        ]
      : []),
    ...vetoTaps(viewer),
    ...(lead === 'similar'
      ? []
      : [
          {
            key: 'similar',
            href: similarPath(film, kind),
            label: FILM_ACTIONS.similar[kind],
          } as const,
        ]),
  ]
}

/** One "tirar o Veto" for each Veto on the film itself; vetoing is the
 * form further down. */
function vetoTaps(viewer: FilmPageViewer): Tap[] {
  return viewer.vetoes
    .filter((v) => v.onFilm)
    .map((veto) => ({
      key: veto.id,
      kind: 'remover-veto',
      fields: { id: veto.id },
      label: FILM_ACTIONS.unveto(veto.text),
    }))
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
            label={
              rating
                ? FILM_ACTIONS.ratingNow(rating.text, shortDate(rating.date))
                : FILM_ACTIONS.yourRating
            }
            submit="nota"
            value={rating?.value ?? null}
            disabled={busy}
            hint={FILM_ACTIONS.rateHint}
          />
        </>
      )}
    </PostForm>
  )
}

/** One more answer to the Nota, a quiet button under the scale: Já vi
 * with no Nota (#1043) and Já vi, mas reveria (#1239), the ways to say
 * she saw it in one place, never buttons of their own above. */
function SeenAnswer({
  action,
  kind,
  label,
  icon,
}: {
  action: string
  kind: 'visto' | 'reveria'
  label: string
  icon?: IconName
}) {
  return (
    <PostForm action={action} className="flex">
      {(busy) => (
        <>
          <input type="hidden" name="acao" value={kind} />
          <button
            type="submit"
            disabled={busy}
            className={buttonClass({ variant: 'quiet', className: 'px-0' })}
          >
            {icon && <Icon name={icon} size={20} className="shrink-0" />}
            {label}
          </button>
        </>
      )}
    </PostForm>
  )
}

type FilmActionsProps = {
  film: string
  viewer: FilmPageViewer
  kind?: Kind
  /** What the last form did, under the buttons that did it. */
  status?: ReactNode
}

/** What she does most with film (or show) `film`, for her: the first
 * button, the one-tap actions and her Nota. */
export function FilmActions({
  film,
  viewer,
  kind = 'film',
  status,
}: FilmActionsProps) {
  const action = filmActionPath(film)
  const taps = tapsOf(film, kind, viewer)
  return (
    <section
      aria-label={FILM_ACTIONS.title[kind]}
      className="flex flex-col gap-3"
    >
      <LeadAction
        film={film}
        kind={kind}
        lead={leadOf(viewer)}
        action={action}
      />
      {taps.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {taps.map((tap) => (
            <TapAction key={tap.key} tap={tap} action={action} />
          ))}
        </div>
      )}
      {status}
      <div id={FILM_RATING_ID} className="flex scroll-mt-4 flex-col gap-1 pt-2">
        <RatingForm action={action} rating={viewer.rating} />
        <div className="flex flex-wrap gap-x-5">
          {!viewer.seen && (
            <SeenAnswer
              action={action}
              kind="visto"
              label={FILM_ACTIONS.seen}
              icon="eye"
            />
          )}
          {!rewatched(viewer) && (
            <SeenAnswer
              action={action}
              kind="reveria"
              label={FILM_ACTIONS.rewatch}
            />
          )}
          {!viewer.vetoes.some((v) => v.onFilm) && (
            <a
              href={`#${FILM_VETO_ID}`}
              className={buttonClass({ variant: 'quiet', className: 'px-0' })}
            >
              <Icon name="exclude" size={20} className="shrink-0" />
              {FILM_ACTIONS.veto}
            </a>
          )}
        </div>
      </div>
    </section>
  )
}

/** What takes typing: a Declarado about the film, for or against it, and
 * a Veto with its reason while none is on the film itself. */
export function FilmTaste({
  film,
  viewer,
  kind = 'film',
}: {
  film: string
  viewer: FilmPageViewer
  kind?: Kind
}) {
  const heading = useId()
  const action = filmActionPath(film)
  const vetoed = viewer.vetoes.some((v) => v.onFilm)
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-5">
      <h2 id={heading} className="text-title-m">
        {FILM_ACTIONS.tasteTitle}
      </h2>
      <StatementForm action={action} kind={kind} />
      {!vetoed && (
        // A rule and room between the two forms: "Gravar no meu gosto"
        // ran into the Veto's "Por quê?" (#1297).
        <div
          id={FILM_VETO_ID}
          className="scroll-mt-4 border-t border-line pt-5"
        >
          <PostForm action={action} className="flex flex-col gap-3">
            {(busy) => (
              <>
                <input type="hidden" name="acao" value="vetar" />
                <TextField
                  name="texto"
                  maxLength={200}
                  label={FILM_ACTIONS.vetoText}
                  hint={FILM_ACTIONS.vetoHint[kind]}
                />
                <button
                  type="submit"
                  disabled={busy}
                  className={buttonClass({
                    variant: 'danger',
                    className: 'self-start',
                  })}
                >
                  <Icon name="exclude" size={20} />
                  {FILM_ACTIONS.vetoWithReason}
                </button>
              </>
            )}
          </PostForm>
        </div>
      )}
    </section>
  )
}

/** A Declarado about the film: what she thinks, and whether it counts for
 * or against it. */
function StatementForm({ action, kind }: { action: string; kind: Kind }) {
  const side = useId()
  return (
    <PostForm action={action} className="flex flex-col gap-3">
      {(busy) => (
        <>
          <input type="hidden" name="acao" value="declarar" />
          <TextArea
            name="texto"
            required
            rows={2}
            label={FILM_ACTIONS.statement[kind]}
            hint={FILM_ACTIONS.statementHint}
          />
          <div
            role="radiogroup"
            aria-labelledby={side}
            className="flex flex-wrap items-center gap-2"
          >
            <span id={side} className="text-caption text-fg-2">
              {FILM_ACTIONS.side}
            </span>
            <Side value="a-favor" defaultChecked>
              {FILM_ACTIONS.inFavour}
            </Side>
            <Side value="contra">{FILM_ACTIONS.against}</Side>
          </div>
          <button
            type="submit"
            disabled={busy}
            className={buttonClass({
              variant: 'secondary',
              className: 'self-start',
            })}
          >
            {FILM_ACTIONS.state}
          </button>
        </>
      )}
    </PostForm>
  )
}

/** For or against: a radio whose box is the whole 44px pill, the chosen
 * one in bold and with the check, never the colour alone, in the one chosen
 * look (`ds/chosen.ts`), "a favor" too while it is only where the form
 * starts (#1423). */
function Side({
  value,
  defaultChecked,
  children,
}: {
  value: string
  defaultChecked?: boolean
  children: string
}) {
  return (
    <label
      className={`group/side inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md border-(length:--border-width-stroke) border-line-strong bg-raised px-3.5 text-control-s text-fg ${CHOSEN_CHECKED} has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-ink`}
    >
      <input
        type="radio"
        name="lado"
        value={value}
        defaultChecked={defaultChecked}
        className="sr-only"
      />
      <Icon
        name="check"
        size={16}
        className="hidden group-has-checked/side:block"
      />
      {children}
    </label>
  )
}

/** The film elsewhere: its trailer, the IMDb and, for a film, Letterboxd. */
export function FilmLinks({
  film,
  kind = 'film',
  trailer = null,
}: {
  film: string
  kind?: Kind
  trailer?: string | null
}) {
  const id = encodeURIComponent(film)
  const links = [
    ...(trailer ? [[FILM_ACTIONS.trailer, trailer] as const] : []),
    [FILM_ACTIONS.imdb, `https://www.imdb.com/title/${id}/`] as const,
    ...(kind === 'film'
      ? [
          [
            FILM_ACTIONS.letterboxd,
            `https://letterboxd.com/imdb/${id}/`,
          ] as const,
        ]
      : []),
  ]
  return (
    <ul
      aria-label={FILM_ACTIONS.elsewhere}
      className="-mx-2 flex flex-wrap gap-x-2"
    >
      {links.map(([label, href]) => (
        <li key={href}>
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClass({ variant: 'quiet' })}
          >
            {label}
            <span className="sr-only"> {FILM_ACTIONS.newTab}</span>
          </a>
        </li>
      ))}
    </ul>
  )
}
