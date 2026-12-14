import { AppLink } from './ds/button'
import { filmActionSubmit } from '#/content/catalog-mutations'
import { useId, useState, type ReactNode } from 'react'
import { declaredOf, FILM_ACTIONS } from './film-declared'
import type { FilmPageViewer } from '@filmes/engine'
import {
  filmActionPath,
  sideOfRating,
  sideOfReaction,
  STATEMENT_SIDES,
  VETO_OFFER_MAX,
  type FilmNotice,
  type FilmRefusal,
  type StatementSide,
} from '#/content/film-action'
import { FILM_RATING_ID } from '#/content/releases-address'
import { buttonClass } from './ds/button-class'
import { TextArea, TextField } from './ds/field'
import { Icon, type IconName } from './ds/icons'
import { Sheet } from './ds/sheet'
import { CHOSEN_CHECKED } from './ds/chosen'
import { useHydrated } from './mutation-submit'
import { ValidatedForm } from './post-form'
import { RatingScale } from './rating-scale'
import { FilmWatchForm } from './film-watch'
import { FILM_PAGE } from './film-sections'
import { shortDate } from './dates'

// The film page's actions (#473): the logged-in Dono gives or changes her
// Nota, says why (a Declarado for, against or misto, #1542), vetoes the
// film after a Nota from 1 to 3 or takes the Veto out, opens a new Sessão
// of films like it, or the film on
// IMDb and Letterboxd. A Série de TV's page (#529) has the same actions
// in a series' words, without Letterboxd, which has no TV (#930). Each
// form posts to `/filme/<id>/acao`, which runs the `pessoa` action the
// engine already has and comes back to the page; with the JavaScript it
// posts by `fetch` (`ValidatedForm`), and the Galeria's sheet keeps the answer
// in place (#990).
//
// The critique (#970): the first button fits where she is with the film
// (`leadOf`): on one she saw, "Registrar que vi"; on one she has not,
// "Quero ver" (her Lista do filmes, #564), and once it is on a list of
// hers, "Nova Sessão parecida com este". The Nota is one tap.
//
// The redesign (#990): what she does most sits together under the head,
// within the thumb's reach on a phone: the first button, the one velvet of
// the screen, across the width; the other one-tap actions in one row of
// compact outline buttons under it (#1454). The 1 to 10 scale under them.
//
// Seen only in the swipe (#1542): "Vi, sem nota", "Já vi, mas reveria"
// and "Nunca mais" left the page, so seeing a film is saying a Nota. A
// tap on a number records it and opens "Quer dizer por quê?": the
// Declarado, its side preset from the Nota, and with a Nota from 1 to 3
// the Veto of the film. The same field sits under the Nota, open, while
// she has a Nota and no Declarado; with one, it shows it with Editar.
//
// One ask at a time (#1592): after a low Nota the page asked why, what she
// thinks and Nunca mais at once, under "Registrar que vi" still the
// velvet. Now "Quer dizer por quê?" comes alone, and "Nunca mais quer
// ver?" only once she answered it or said "Agora não"; a rated film has no
// velvet first button, "Registrar que vi" is one of the compact ones. Without the
// JavaScript nothing can be dismissed, so the page shows both, as before.
//
// Back to the vote (#1648): opened from a vote's card, the velvet is
// "Voltar à votação", not "Nova Sessão parecida com este", which would
// pull her out of the vote; what would have been first joins the row.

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

// The Diário gave way to the Histórico (#1743): logging a watch is the
// Nota with its day, just below: "Registrar que vi" (#1744).
const WATCH_HREF = `#${FILM_RATING_ID}`

/** The page's first button (#970): what fits a film she saw, one she
 * wants, one she has not met; none once she rated it (#1592), where the
 * Nota and what she says of it lead. */
type Lead = 'watch' | 'want' | 'similar' | null

const leadOf = (viewer: FilmPageViewer): Lead =>
  viewer.rating
    ? null
    : viewer.seen
      ? 'watch'
      : viewer.watchlist
        ? 'similar'
        : 'want'

/** Her Lista do filmes, not an import's: the page can take the film off
 * it (the engine's Fonte "filmes", or "filmes, por <slug>"). */
const onOwnList = (viewer: FilmPageViewer) =>
  viewer.watchlist !== null && /^filmes(?:,|$)/.test(viewer.watchlist.source)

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
      <AppLink href={tap.href} className={TAP_FACE}>
        {face}
      </AppLink>
    )
  return (
    <ValidatedForm
      submit={filmActionSubmit}
      values={{ ...tap.fields, acao: tap.kind }}
      action={action}
      className="flex"
    >
      {(busy) => (
        <>
          <button type="submit" disabled={busy} className={TAP_FACE}>
            {face}
          </button>
        </>
      )}
    </ValidatedForm>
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
  lead: NonNullable<Lead>
  action: string
}) {
  const primary = buttonClass({ className: 'w-full' })
  if (lead === 'want')
    return (
      <ValidatedForm
        submit={filmActionSubmit}
        values={{ acao: 'quero-ver' }}
        action={action}
        className="flex"
      >
        {(busy) => (
          <>
            <button type="submit" disabled={busy} className={primary}>
              <Icon name="bookmark" size={20} />
              {FILM_ACTIONS.want}
            </button>
          </>
        )}
      </ValidatedForm>
    )
  return lead === 'watch' ? (
    <a href={WATCH_HREF} className={primary}>
      <Icon name="plus" size={20} />
      {FILM_ACTIONS.logWatch}
    </a>
  ) : (
    <AppLink href={similarPath(film, kind)} className={primary}>
      {FILM_ACTIONS.similar[kind]}
    </AppLink>
  )
}

/** "Quero ver" as one of the row's buttons, when the vote takes the
 * first place (#1648). */
const WANT_TAP: Tap = {
  key: 'want',
  kind: 'quero-ver',
  label: FILM_ACTIONS.want,
  icon: 'bookmark',
}

/** The one-tap actions under the first one, by what she already did;
 * `lead` is the first button's, null when it is none of hers. */
function tapsOf(
  film: string,
  kind: Kind,
  viewer: FilmPageViewer,
  lead: Lead,
): Tap[] {
  return [
    ...(lead === null && leadOf(viewer) === 'want' ? [WANT_TAP] : []),
    ...(lead === 'watch'
      ? []
      : [
          {
            key: 'watch',
            href: WATCH_HREF,
            label: FILM_ACTIONS.logWatch,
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

/** One "tirar o Veto" for each Veto on the film itself; vetoing comes
 * with a low Nota (#1542). */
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
    <ValidatedForm
      submit={filmActionSubmit}
      values={{ acao: 'nota', substitui: rating ? rating.id : undefined }}
      action={action}
    >
      {(busy) => (
        <>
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
    </ValidatedForm>
  )
}

type FilmActionsProps = {
  film: string
  viewer: FilmPageViewer
  kind?: Kind
  /** What the last form did, under the buttons that did it. */
  status?: ReactNode
  /** What the last form did: after a Nota, "Quer dizer por quê?" opens
   * (#1542). */
  notice?: FilmNotice
  /** Opened from a vote's card (#1648): its address, the first button. */
  vote?: string | null
}

/** What she does most with film (or show) `film`, for her: the first
 * button, the one-tap actions and her Nota, with what she says of it
 * under the Nota (#1542). Já vi with no Nota, Já vi mas reveria and
 * Nunca mais are not here: seen is said with a Nota, and the Veto comes
 * with a low one. */
export function FilmActions({
  film,
  viewer,
  kind = 'film',
  status,
  notice,
  vote = null,
}: FilmActionsProps) {
  const action = filmActionPath(film)
  const lead = vote === null ? leadOf(viewer) : null
  const taps = tapsOf(film, kind, viewer, lead)
  return (
    <section
      aria-label={FILM_ACTIONS.title[kind]}
      className="flex flex-col gap-3"
    >
      {vote !== null && (
        <AppLink href={vote} className={buttonClass({ className: 'w-full' })}>
          {FILM_PAGE.backToVote}
        </AppLink>
      )}
      {lead && (
        <LeadAction film={film} kind={kind} lead={lead} action={action} />
      )}
      {taps.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {taps.map((tap) => (
            <TapAction key={tap.key} tap={tap} action={action} />
          ))}
        </div>
      )}
      {status}
      <div id={FILM_RATING_ID} className="flex scroll-mt-4 flex-col gap-3 pt-2">
        <RatingForm action={action} rating={viewer.rating} />
        {viewer.rating && (
          <FilmWhy
            action={action}
            kind={kind}
            viewer={viewer}
            rating={viewer.rating.value}
            notice={notice}
          />
        )}
        {viewer.rating?.watch && (
          <FilmWatchForm
            action={action}
            id={viewer.rating.id}
            watch={viewer.rating.watch}
          />
        )}
      </div>
    </section>
  )
}

/** Under her Nota (#1542): the Declarado she wrote, with Editar, or the
 * field to write one, open; and right after a Nota, the same in the sheet
 * "Quer dizer por quê?", which closing skips. With a Nota from 1 to 3,
 * "Nunca mais quer ver?" comes after the why, answered or skipped, never
 * beside it (#1592). */
function FilmWhy({
  action,
  kind,
  viewer,
  rating,
  notice,
}: {
  action: string
  kind: Kind
  viewer: FilmPageViewer
  rating: number
  notice?: FilmNotice
}) {
  const live = useHydrated()
  const declared = declaredOf(viewer)
  const vetoPending =
    rating <= VETO_OFFER_MAX && !viewer.vetoes.some((v) => v.onFilm)
  const { asked, setAsked, skipped, skipWhy } = useWhyAsk(
    notice,
    rating,
    declared,
    vetoPending,
  )
  // Without the JavaScript, "Agora não" does nothing: both stay.
  const showVeto = vetoPending && (declared !== null || skipped || !live)
  const side = sideOfRating(rating)
  return (
    <>
      {declared ? (
        <Declared action={action} kind={kind} declared={declared} />
      ) : (
        (!skipped || !vetoPending) && (
          <div className="flex flex-col gap-3">
            <h3 className="text-title-s">{FILM_ACTIONS.why}</h3>
            <StatementForm
              action={action}
              kind={kind}
              side={side}
              onSkip={live && vetoPending ? skipWhy : undefined}
            />
          </div>
        )
      )}
      {/* While the sheet asks, the page's Veto would be the same form twice. */}
      {showVeto && asked === null && <VetoOffer action={action} kind={kind} />}
      {/* Only while asked: closed, its forms would be the page's twice. */}
      {asked && (
        <WhyAskSheet
          asked={asked}
          action={action}
          kind={kind}
          side={side}
          skipWhy={skipWhy}
          close={() => setAsked(null)}
        />
      )}
    </>
  )
}

/** Each new Nota opens the sheet once; the answer that comes back from it
 * (a Declarado, a Veto) is another notice, which closes it. Set while
 * rendering, when what the page says changes, not in an effect. */
function useWhyAsk(
  notice: FilmNotice | undefined,
  rating: number,
  declared: ReturnType<typeof declaredOf>,
  vetoPending: boolean,
) {
  const shouldAsk = notice === 'nota' && declared === null
  const key = `${notice ?? ''}|${rating}|${declared?.id ?? ''}`
  const [asked, setAsked] = useState<'why' | 'veto' | null>(
    shouldAsk ? 'why' : null,
  )
  const [skipped, setSkipped] = useState(false)
  const [askedFor, setAskedFor] = useState(key)
  if (askedFor !== key) {
    setAskedFor(key)
    setAsked(shouldAsk ? 'why' : null)
    setSkipped(false)
  }
  /** "Agora não" on the why: the Veto's turn, if there is one. */
  const skipWhy = () => {
    setSkipped(true)
    setAsked((now) => (now === 'why' && vetoPending ? 'veto' : null))
  }
  return { asked, setAsked, skipped, skipWhy }
}

/** The sheet after a Nota: "Quer dizer por quê?", then the Veto's turn. */
function WhyAskSheet({
  asked,
  action,
  kind,
  side,
  skipWhy,
  close,
}: {
  asked: 'why' | 'veto'
  action: string
  kind: Kind
  side: ReturnType<typeof sideOfRating>
  skipWhy: () => void
  close: () => void
}) {
  const why = asked === 'why'
  return (
    <Sheet
      open
      onClose={why ? skipWhy : close}
      title={why ? FILM_ACTIONS.why : FILM_ACTIONS.vetoAsk[kind]}
      description={why ? FILM_ACTIONS.whyHint : undefined}
    >
      <div className="flex flex-col gap-5">
        {why ? (
          <StatementForm
            action={action}
            kind={kind}
            side={side}
            onSkip={skipWhy}
          />
        ) : (
          <VetoOffer action={action} kind={kind} onSkip={close} />
        )}
      </div>
    </Sheet>
  )
}

/** The Declarado she wrote, how it counts, and Editar, which opens the
 * form with it. */
function Declared({
  action,
  kind,
  declared,
}: {
  action: string
  kind: Kind
  declared: NonNullable<ReturnType<typeof declaredOf>>
}) {
  const side = sideOfReaction(declared.reaction)
  return (
    <div className="flex flex-col gap-2">
      <p className="text-body-m">
        {FILM_ACTIONS.declared(declared.text)}{' '}
        <span className="text-fg-2">{FILM_ACTIONS.counts[side]}</span>
      </p>
      <details className="group">
        <summary
          className={buttonClass({
            variant: 'quiet',
            className: 'w-fit min-w-11 cursor-pointer list-none px-0',
          })}
        >
          {FILM_ACTIONS.edit}
        </summary>
        <div className="pt-2">
          <StatementForm
            action={action}
            kind={kind}
            side={side}
            text={declared.text}
            replaces={declared.id}
          />
        </div>
      </details>
    </div>
  )
}

/** "Nunca mais quer ver?", after a Nota from 1 to 3: the Veto of the
 * film, with its reason, as the Nunca mais was (#400). In the sheet
 * (`onSkip`), the sheet's title asks it, and "Agora não" closes. */
function VetoOffer({
  action,
  kind,
  onSkip,
}: {
  action: string
  kind: Kind
  onSkip?: () => void
}) {
  return (
    <ValidatedForm
      submit={filmActionSubmit}
      values={{ acao: 'vetar' }}
      action={action}
      className={`flex flex-col gap-3${onSkip ? '' : ' border-t border-line pt-4'}`}
    >
      {(busy) => (
        <>
          {!onSkip && (
            <p className="text-title-s">{FILM_ACTIONS.vetoAsk[kind]}</p>
          )}
          <TextField
            name="texto"
            maxLength={200}
            label={FILM_ACTIONS.vetoText}
            hint={FILM_ACTIONS.vetoHint[kind]}
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={busy}
              className={buttonClass({ variant: 'danger' })}
            >
              <Icon name="exclude" size={20} />
              {FILM_ACTIONS.veto}
            </button>
            {onSkip && (
              <button
                type="button"
                onClick={onSkip}
                className={buttonClass({ variant: 'quiet' })}
              >
                {FILM_ACTIONS.skip}
              </button>
            )}
          </div>
        </>
      )}
    </ValidatedForm>
  )
}

/** A Declarado about the film: what she thinks, and whether it counts for
 * it, against it or neither (misto). `replaces` edits one she wrote. */
function StatementForm({
  action,
  kind,
  side,
  text,
  replaces,
  onSkip,
}: {
  action: string
  kind: Kind
  side: StatementSide
  text?: string
  replaces?: string
  onSkip?: () => void
}) {
  const sideId = useId()
  return (
    <ValidatedForm
      submit={filmActionSubmit}
      values={{ acao: 'declarar', substitui: replaces ? replaces : undefined }}
      action={action}
      className="flex flex-col gap-3"
    >
      {(busy) => (
        <>
          <TextArea
            name="texto"
            required
            rows={2}
            defaultValue={text}
            label={FILM_ACTIONS.statement[kind]}
            hint={FILM_ACTIONS.statementHint}
          />
          <div
            role="radiogroup"
            aria-labelledby={sideId}
            className="flex flex-wrap items-center gap-2"
          >
            <span id={sideId} className="text-caption text-fg-2">
              {FILM_ACTIONS.side}
            </span>
            {STATEMENT_SIDES.map((value) => (
              <Side key={value} value={value} defaultChecked={value === side}>
                {FILM_ACTIONS.sides[value]}
              </Side>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={busy}
              className={buttonClass({ variant: 'secondary' })}
            >
              {FILM_ACTIONS.state}
            </button>
            {onSkip && (
              <button
                type="button"
                onClick={onSkip}
                className={buttonClass({ variant: 'quiet' })}
              >
                {FILM_ACTIONS.skip}
              </button>
            )}
          </div>
        </>
      )}
    </ValidatedForm>
  )
}

/** For, misto or against: a radio whose box is the whole 44px pill, the
 * chosen one in bold and with the check, never the colour alone, in the
 * one chosen look (`ds/chosen.ts`, #1423). */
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
          <AppLink
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClass({ variant: 'quiet' })}
          >
            {label}
            <span className="sr-only"> {FILM_ACTIONS.newTab}</span>
          </AppLink>
        </li>
      ))}
    </ul>
  )
}
