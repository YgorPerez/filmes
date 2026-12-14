import type {
  BillboardLine,
  BillboardPerson,
  BillboardPrediction,
  FilmPageViewer,
  FilmPage,
  WatchProviders,
  FriendsWatched as FriendsWatchedData,
  RelatedFilm,
} from '@filmes/engine'
import { lineLink, type LineLink } from '@filmes/engine/line-link'
import { useId, type ReactNode, useState, useContext } from 'react'
import { BILLBOARD } from './billboard-lines'
import { InlineIcon, Icon, type IconName } from './ds/icons'
import {
  AgainstMark,
  EvidenceDetails,
  EvidenceText,
  StrengthMark,
  EvidenceKey,
  EvidenceLine,
} from './ds/evidence-line'
import { Hint } from './ds/hint'
import { noteWithConfidence } from './ds/nota'
import {
  ExplainedPredicted,
  usePredictionBreakdownLoader,
} from './prediction-breakdown'
import { sessionSourceText, ownSourceText } from './people-labels'
import { FIELD } from './ds/field-class'
import { AppLink } from './ds/button'
import { filmActionSubmit } from '#/content/catalog-mutations'
import {
  declaredOf,
  FILM_ACTIONS,
  FILM_PAGE,
  SECTION_IDS,
  type FilmSection,
  SECTION_SCROLL,
  fichaOf,
  sectionsOf,
} from './film-declared'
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
import { Sheet } from './ds/sheet'
import { CHOSEN_CHECKED } from './ds/chosen'
import { useHydrated, ValidatedForm, PostAnswers } from './post-form'
import { RatingScale } from './rating-scale'
import { shortDate, dayAndMonth } from './dates'
import { QueryClientContext, useQuery } from '@tanstack/react-query'
import type { FilmSocial as FilmSocialData } from '#/platform/film-page'
import { type ShowDone } from '#/content/show-progress'
import { signInPath, titlePath } from '#/content/paths'
import { ServiceLogo } from './watch-providers'
import { WATCH, providerGroups, type ProviderGroup } from './service-ids'
import { FactsAgeRating, FilmViewDetails } from './film-details'
import { FilmHeader, FilmHeaderSkeleton } from './ds/film-header'
import { Skeleton, SkeletonText } from './ds/skeleton'
import { FilmSocial, FriendsWatched } from './film-social'
import { ShowSeasons } from './show-progress'
import { useRouter } from '@tanstack/react-router'
import { EmptyState } from './ds/empty-state'
import { stampPoster } from './gallery-query'
import { nameClicks } from './film-sheet-back'
import { type FilmViewData, filmViewQuery, answerOf } from './film-view-query'

// The pieces of "Por que" that the Cartaz card and the film's sheet both
// show: one line of Evidência and the Nota prevista line. Their own module,
// so the card and the sheet do not import each other.

/** Their names as the Cartaz says them: the Dono who looks is "Você"
 * (#277). */
const namesOf = (people: readonly BillboardPerson[]) => BILLBOARD.names(people)

/** One line of "Por que": the Força, then whose it is and the engine's
 * text, with the Fonte below. A line against the film (a Já visto) says
 * "pesa contra" after it, never read as a reason to like it (#272). */
export function BillboardEvidence({
  line,
  people,
}: {
  line: BillboardLine
  people: ReadonlyMap<string, BillboardPerson>
}) {
  const who = line.people.flatMap((slug) => people.get(slug) ?? [])
  return (
    <li className="grid grid-cols-[28px_1fr] gap-xs text-body-m">
      <span className="flex h-lh items-center">
        <StrengthMark strength={line.strength} against={line.against} />
      </span>
      <span>
        {who.length > 0 && (
          <>
            <span className="font-semibold">{namesOf(who)}:</span>{' '}
          </>
        )}
        <EvidenceText text={line.text} />
        {line.against && (
          <>
            {' '}
            <AgainstMark />
          </>
        )}
        {line.source && (
          <span className="block text-caption text-fg-2">
            {sessionSourceText(line.source)}
          </span>
        )}
        {line.details && line.details.length > 0 && (
          <EvidenceDetails
            details={line.details}
            sourceText={sessionSourceText}
          />
        )}
      </span>
    </li>
  )
}

type PredictedProps = {
  ratings: readonly BillboardPrediction[]
  people: readonly BillboardPerson[]
  /** The film's id, for the breakdown. */
  film?: string
  /** The names open "Como chegamos nisso" where the page gives a loader;
   * the Cartaz card's line is plain, its sheet explains (#1644). */
  explain?: boolean
}

/** Each Presente's Nota prevista, in the people's order, under the title
 * of "Por que": "previsto · Ana 8,3 (84%) · Iara 7,1 (60%)", the numbers
 * in the aisle light's ink, each with how sure it is when the version kept
 * its spread (#1702). Her name carries the hint of how many taste neighbours back
 * it, when the version kept it; where the page gives a loader (#651), it
 * opens "Como chegamos nisso" instead, unless `explain` is off (the
 * Cartaz card, #1644). A Presente with no Nota prevista is
 * left out of the line (#263), and with nobody to name there is no line
 * (#1349): "ninguém de gosto parecido viu ainda" on every card said
 * nothing. */
export function Predicted({
  ratings,
  people,
  film,
  explain = true,
}: PredictedProps) {
  const { card } = BILLBOARD
  const load = usePredictionBreakdownLoader()
  const predicted = new Map(ratings.map((p) => [p.person, p]))
  const shown = people.flatMap((person) => {
    const rating = predicted.get(person.slug)
    return rating ? [{ person, rating }] : []
  })
  if (shown.length === 0) return null
  if (explain && load !== null && film !== undefined)
    return (
      <ExplainedPredicted
        title={card.predicted}
        entries={shown.map(({ person, rating }) => ({
          slug: person.slug,
          label: person.label,
          text: rating.text,
          ...(rating.confidence !== undefined && {
            confidence: rating.confidence,
          }),
        }))}
        film={film}
        load={load}
      />
    )
  return (
    <p className="text-caption text-fg-2 tabular-nums">
      {card.predicted}
      {shown.map(({ person, rating }) => {
        const hint =
          rating.raters === undefined ? null : card.predictedHint(rating.raters)
        return (
          <span key={person.slug}>
            {' · '}
            {hint === null ? (
              person.label
            ) : (
              <Hint label={card.predictedLabel(person.label, hint)} hint={hint}>
                {person.label}
              </Hint>
            )}{' '}
            <span className="font-semibold text-mark-ink">
              {noteWithConfidence(rating.text, rating.confidence)}
            </span>
          </span>
        )
      })}
    </p>
  )
}

/** How many lines through no elo show before their fold. */
const LOOSE_SHOWN = 3

/** How many lines of an elo show before its fold. */
const ELO_SHOWN = 2

type EloLine = {
  readonly text: string
  readonly details?: ReadonlyArray<{ readonly text: string }>
}

/** The lines through no elo first, in their order, then one group per
 * elo, in the order of its strongest line (#1591). */
function byElo<L extends EloLine>(lines: readonly L[]) {
  const loose: L[] = []
  const groups = new Map<LineLink, L[]>()
  for (const line of lines) {
    const link = lineLink(line)
    if (link === null) loose.push(line)
    else groups.set(link, [...(groups.get(link) ?? []), line])
  }
  return { loose, groups: [...groups] }
}

/** A fold of lines past the first ones: "Mais 2 em elenco". */
function MoreLines({
  label,
  children,
}: {
  label: string
  children: ReactNode
}) {
  return (
    <details className="group/more flex flex-col">
      <summary className="flex min-h-touch cursor-pointer list-none items-center gap-sm text-control-s text-fg select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink [&::-webkit-details-marker]:hidden">
        <InlineIcon
          name="chevron"
          className="size-4 shrink-0 text-fg-2 transition-[rotate] group-open/more:rotate-180 motion-reduce:transition-none"
        />
        {label}
      </summary>
      <ul aria-label={label} className="mt-xs flex flex-col gap-2.25">
        {children}
      </ul>
    </details>
  )
}

/** A film's lines grouped by elo (#1591): the lines through no elo (the
 * neighbours, a Declarado, a Já visto) first, the strongest few with the
 * rest folded, then one group per elo, "Elenco · 2", each folding past its
 * first two. `render` draws a line as an `<li>`; `after` goes last in the
 * loose list (who has no Fato). */
export function EloGroups<L extends EloLine>({
  lines,
  label,
  render,
  after,
}: {
  lines: readonly L[]
  /** The list's name for a screen reader. */
  label: string
  render: (line: L) => ReactNode
  after?: ReactNode
}) {
  const { loose, groups } = byElo(lines)
  const base = useId()
  return (
    <div className="flex flex-col gap-md">
      {(loose.length > 0 || after) && (
        <div className="flex flex-col">
          <ul aria-label={label} className="flex flex-col gap-2.25">
            {loose.slice(0, LOOSE_SHOWN).map(render)}
            {after}
          </ul>
          {loose.length > LOOSE_SHOWN && (
            <MoreLines label={BILLBOARD.more(loose.length - LOOSE_SHOWN)}>
              {loose.slice(LOOSE_SHOWN).map(render)}
            </MoreLines>
          )}
        </div>
      )}
      {groups.map(([link, its]) => {
        const name = BILLBOARD.elo[link]
        const id = `${base}-${link}`
        return (
          <div key={link} className="flex flex-col gap-xs">
            <p id={id} className="text-control-s font-semibold text-fg-2">
              {BILLBOARD.eloCount(name, its.length)}
            </p>
            <ul aria-labelledby={id} className="flex flex-col gap-2.25">
              {its.slice(0, ELO_SHOWN).map(render)}
            </ul>
            {its.length > ELO_SHOWN && (
              <MoreLines
                label={BILLBOARD.eloMore(its.length - ELO_SHOWN, name)}
              >
                {its.slice(ELO_SHOWN).map(render)}
              </MoreLines>
            )}
          </div>
        )
      })}
    </div>
  )
}

const SHARE = {
  label: 'Compartilhar',
  copied: 'Copiado',
  manual: 'Selecione o link abaixo para copiar.',
} as const

// Compartilhar (#655): the system share sheet where the browser has one
// (a phone, Safari), else the text and the link on the clipboard, with the
// same "Copiado" a copy button gives; where the clipboard refuses too, the
// link to select by hand. Dismissing the sheet says nothing.

type State = 'ready' | 'copied' | 'manual'

/** Shares, or copies when the browser has no sheet or the page may not
 * open one (an iframe without `web-share`); what to say after. */
async function shareOrCopy(data: {
  title: string
  text: string
  url: string
}): Promise<State> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share(data)
      return 'ready'
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError')
        return 'ready'
    }
  }
  try {
    await navigator.clipboard.writeText(`${data.text} ${data.url}`)
    return 'copied'
  } catch {
    return 'manual'
  }
}

type ShareButtonProps = {
  url: string
  /** The share sheet's title. */
  title: string
  /** The message before the link: "Vem escolher o filme de hoje:". */
  text: string
  /** Drawn before the word, as a menu row does. */
  icon?: ReactNode
  className?: string
}

export function ShareButton({
  url,
  title,
  text,
  icon,
  className,
}: ShareButtonProps) {
  const [state, setState] = useState<State>('ready')
  const copied = state === 'copied'
  // "Copiado" takes the word's place on the button, in a cell as wide as
  // the wider of the two, so the row around it does not move (#1238); the
  // status says it for the screen reader.
  return (
    <div className="flex flex-col gap-xs">
      <button
        type="button"
        aria-label={SHARE.label}
        className={className}
        onClick={async () => setState(await shareOrCopy({ title, text, url }))}
      >
        {copied ? <InlineIcon name="check" className="size-4" /> : icon}
        <span className="grid">
          <span
            className={copied ? 'invisible [grid-area:1/1]' : '[grid-area:1/1]'}
          >
            {SHARE.label}
          </span>
          <span
            aria-hidden
            className={copied ? '[grid-area:1/1]' : 'invisible [grid-area:1/1]'}
          >
            {SHARE.copied}
          </span>
        </span>
      </button>
      <p
        role="status"
        className={state === 'manual' ? 'px-md text-meta' : 'sr-only'}
      >
        {copied && SHARE.copied}
        {state === 'manual' && SHARE.manual}
      </p>
      {state === 'manual' && (
        <input
          aria-label={SHARE.label}
          readOnly
          value={url}
          onFocus={(event) => event.currentTarget.select()}
          className={FIELD}
        />
      )}
    </div>
  )
}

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
// (`leadOf`): on one she saw, "Registrar no diário"; on one she has not,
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
// thinks and Nunca mais at once, under "Registrar no diário" still the
// velvet. Now "Quer dizer por quê?" comes alone, and "Nunca mais quer
// ver?" only once she answered it or said "Agora não"; a rated film has no
// velvet first button, the Diário is one of the compact ones. Without the
// JavaScript nothing can be dismissed, so the page shows both, as before.
//
// Back to the vote (#1648): opened from a vote's card, the velvet is
// "Voltar à votação", not "Nova Sessão parecida com este", which would
// pull her out of the vote; what would have been first joins the row.

type Kind = 'film' | 'show'

/** What the last form did, or why not, under the actions. */
function FilmActionStatus({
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
 * wants, one she has not met; none once she rated it (#1592), where the
 * Nota and what she says of it lead. */
type Lead = 'diary' | 'want' | 'similar' | null

const leadOf = (viewer: FilmPageViewer): Lead =>
  viewer.rating
    ? null
    : viewer.seen
      ? 'diary'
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
  return lead === 'diary' ? (
    <AppLink href={diaryPath(film)} className={primary}>
      <Icon name="plus" size={20} />
      {FILM_ACTIONS.logDiary}
    </AppLink>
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
function FilmActions({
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
function FilmLinks({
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

// What the film's page has that the Galeria's sheet does not (#1175):
// under the title, the shortcuts to its sections and the share button;
// and, for whoever opens it without a Conta, the way in where her own part
// would be. All of it works without the JavaScript: the shortcuts are
// anchors, the share button is then a field with the link, and each action
// is a link to `/entrar`, which comes back to the page.

const SHORTCUT =
  'inline-flex min-h-11 items-center rounded-sm px-2 text-control-s text-brand-ink no-underline underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink'

/** The link to select by hand, while there is no JavaScript to share or
 * copy it. */
function ShareField({ url }: { url: string }) {
  return (
    <label className="flex basis-full flex-col gap-1 text-caption text-fg-2">
      {FILM_PAGE.shareField}
      <input
        readOnly
        value={url}
        className="min-h-11 w-full rounded-md border border-line-strong bg-raised px-3 text-body-m text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
      />
    </label>
  )
}

/** Under the title: a shortcut to each section the page has, and
 * Compartilhar with the page's address (the system's sheet, or the copy
 * where the browser has none). */
function FilmShortcuts({
  sections,
  url,
  title,
}: {
  sections: readonly FilmSection[]
  /** The page's whole address. */
  url: string
  /** The film's title, which the share sheet says. */
  title: string
}) {
  const hydrated = useHydrated()
  return (
    <div className="-mt-4 flex flex-wrap items-start gap-x-2 gap-y-1">
      {sections.length > 0 && (
        <nav aria-label={FILM_PAGE.shortcuts}>
          <ul className="-ml-2 flex flex-wrap">
            {sections.map((section) => (
              <li key={section}>
                <AppLink href={`#${SECTION_IDS[section]}`} className={SHORTCUT}>
                  {FILM_PAGE.sections[section]}
                </AppLink>
              </li>
            ))}
          </ul>
        </nav>
      )}
      {hydrated ? (
        <div className="ml-auto">
          <ShareButton
            url={url}
            title={title}
            text={title}
            className={buttonClass({ variant: 'secondary' })}
          />
        </div>
      ) : (
        <ShareField url={url} />
      )}
    </div>
  )
}

/** Where her own part would be, for whoever has no Conta: Entrar, and
 * each thing an account does with the film, saying what it does; every one
 * leads to `/entrar` and back to this page (`back`, its path). */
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

// "Onde assistir" on the film page (#990), in the design system: the
// services that offer the film in Brazil (#482, TMDB's watch providers,
// JustWatch's data), the kinds of offer side by side, each service by its logo
// with its name under it, so nobody has to know a logo; the link out to
// TMDB's watch page and "dados: JustWatch", which its terms ask for. TMDB
// knows the film with no offer in Brazil: one line says so. Beside the
// attribution, the day TMDB gave the offers (#1175), the cache's. No value
// (TMDB off or does not know it): nothing.

function FilmViewWatch({
  providers,
}: {
  /** null or absent: TMDB did not answer or does not know the film. */
  providers: WatchProviders | null | undefined
}) {
  const heading = useId()
  if (providers == null) return null
  const groups = providerGroups(providers)
  return (
    <section
      id={SECTION_IDS.watch}
      aria-labelledby={heading}
      className={`flex flex-col gap-3 ${SECTION_SCROLL}`}
    >
      <h2 id={heading} className="text-title-m">
        {WATCH.title}
      </h2>
      {groups.length === 0 ? (
        <p className="text-body-m text-fg-2">{WATCH.none}</p>
      ) : (
        <div className="flex flex-wrap gap-x-6 gap-y-3">
          {groups.map((group) => (
            <Offers key={group.key} group={group} />
          ))}
        </div>
      )}
      <p className="flex flex-wrap items-center gap-x-3 text-caption text-fg-2">
        {groups.length > 0 && providers.link !== null && (
          <AppLink
            href={providers.link}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center text-control-s text-brand-ink underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
          >
            {WATCH.more}
            <span className="sr-only"> {WATCH.newTab}</span>
          </AppLink>
        )}
        <span>{WATCH.attribution}</span>
        <span>{WATCH.checked(dayAndMonth(providers.checkedOn))}</span>
      </p>
    </section>
  )
}

function Offers({ group }: { group: ProviderGroup }) {
  const label = useId()
  return (
    <div className="flex flex-col gap-1.5">
      <p id={label} className="text-caption text-fg-2">
        {group.label}
      </p>
      <ul aria-labelledby={label} className="flex flex-wrap gap-3">
        {group.offers.map((offer) => (
          <li
            key={offer.id}
            className="flex w-16 shrink-0 flex-col items-center gap-1 text-center"
          >
            <ServiceLogo
              name={offer.name}
              logo={offer.logo}
              className="size-12 rounded-md"
            />
            <span className="line-clamp-2 text-caption text-fg">
              {offer.name}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

// A film's (or a Série de TV's) whole page (#990), one component for
// `/filme/<id>`, `/serie/<id>` and the Galeria's sheet. Mobile first, in
// the design system, in the order the phone reads it:
//
// 1. the head: the backdrop fading into the room, the poster, the title
//    (the Brazilian one, the original under it), the facts that matter
//    (year, duration, genres, the ClassInd seal) and the two Notas;
// 2. her part, right under it and so in the thumb's reach: the first
//    button (#970), the one-tap actions, her 1 to 10 Nota, what the last
//    one did, and what the app knows she did with the film;
// 3. Onde assistir, the synopsis, and "Por que" with every line of her
//    Evidência (#472);
// 4. then the rest: the seasons of a show (#529), Amigos que viram (#600),
//    the Listas it is in and whose Favoritos (#1174),
//    what she thinks in words, the film series, the prizes and lists, the
//    critics, the Ficha técnica (#570), and the film elsewhere.
//
// Nothing here needs the JavaScript: every action is a form that posts and
// comes back to the page (#473), every link a link.

export type FilmViewProps = {
  page: FilmPage
  /** Amigos que viram; null when not read or the read failed. */
  friends?: FriendsWatchedData | null
  /** Onde assistir; null when TMDB did not answer. */
  providers?: WatchProviders | null
  /** The Listas it is in and whose Favoritos (#1174); null when not read. */
  social?: FilmSocialData | null
  /** What the last action did, or why not. */
  notice?: FilmNotice
  refusal?: FilmRefusal
  /** What a show's last marking did (#529). */
  done?: ShowDone
  /** The title's heading: `h1` on the page, `h2` in the sheet. */
  heading?: 'h1' | 'h2'
  /** The page's whole address (#1175): with it, the shortcuts to the
   * sections and the share button under the title. The sheet has none. */
  address?: string
  /** Nobody is logged in (#1175): the way in where her part would be. */
  visitor?: boolean
  /** Opened from a Session (#1534): the night's actions (`top`), right
   * under the head, and each Presente's Evidência (`people`), after "Por
   * que". */
  session?: { top?: ReactNode; people?: ReactNode }
  /** Opened from a vote's card (#1648): its address, her first button. */
  vote?: string | null
}

const factsOf = (page: FilmPage) =>
  [
    ...(page.year
      ? [
          page.kind === 'show'
            ? FILM_PAGE.years(page.year, page.endYear)
            : String(page.year),
        ]
      : []),
    ...(page.duration
      ? [
          page.kind === 'show'
            ? FILM_PAGE.episodeLength(page.duration)
            : page.duration,
        ]
      : []),
    ...(page.genres.length > 0 ? [page.genres.join(', ')] : []),
  ].join(' · ')

/** What the page's header shows of the film. */
const headerFilm = (page: FilmViewProps['page']) => ({
  title: page.title,
  originalTitle: page.originalTitle,
  facts: factsOf(page),
  posterUrl: page.poster,
  backdropUrl: page.details.backdrop,
  imdb: page.imdbRating,
  imdbVotes: FILM_PAGE.votes(page.votesText),
  imdbHref: page.imdbUrl,
  // Once she rated the film, her Nota says it; the prediction goes (#1422).
  predicted: page.viewer?.rating
    ? null
    : (page.viewer?.predicted?.value ?? null),
  predictedConfidence: page.viewer?.predicted?.confidence ?? null,
})

// From a 56rem column (the page from 900px, never the Galeria's sheet,
// #1360), two columns under the head: her part and Onde assistir at the
// left, in a 20rem column, so every button of hers is in one grid of that
// width; the synopsis, "Por que", the Ficha and the rest at the right.
// Under it, the two wrappers are `contents`: the phone reads the same one
// column, in the same order.
const COLUMNS =
  'contents @min-[56rem]:grid @min-[56rem]:grid-cols-[20rem_minmax(0,1fr)] @min-[56rem]:items-start @min-[56rem]:gap-x-10'

const SIDE =
  'contents @min-[56rem]:flex @min-[56rem]:flex-col @min-[56rem]:gap-8'

const READ =
  'contents @min-[56rem]:flex @min-[56rem]:min-w-0 @min-[56rem]:flex-col @min-[56rem]:gap-8'

export function FilmView({
  page,
  friends = null,
  providers = null,
  social = null,
  notice,
  refusal,
  done,
  heading = 'h1',
  address,
  visitor = false,
  session,
  vote = null,
}: FilmViewProps) {
  const { viewer } = page
  return (
    <article className="@container flex flex-col gap-8 font-ui text-fg">
      <FilmHeader
        as={heading}
        bleed
        film={headerFilm(page)}
        badge={<FactsAgeRating details={page.details} />}
      />
      {address && (
        <FilmShortcuts
          sections={sectionsOf(page, providers)}
          url={address}
          title={page.title}
        />
      )}
      {session?.top}
      <div className={COLUMNS}>
        <div className={SIDE}>
          <OwnPart
            page={page}
            notice={notice}
            refusal={refusal}
            visitor={visitor}
            vote={vote}
          />
          <FilmViewWatch providers={providers} />
        </div>
        <div className={READ}>
          {page.synopsis && (
            <p
              id={SECTION_IDS.synopsis}
              lang={page.synopsisLanguage === 'en' ? 'en' : undefined}
              className={`max-w-[65ch] text-body-l text-pretty ${SECTION_SCROLL}`}
            >
              {page.synopsis}
            </p>
          )}
          {viewer && <WhyLines viewer={viewer} />}
          {session?.people}
          {page.kind === 'show' && <ShowSeasons page={page} done={done} />}
          {friends && <FriendsWatched friends={friends} kind={page.kind} />}
          {social && <FilmSocial social={social} kind={page.kind} />}
          {page.series.map((series) => (
            <RelatedFilms
              key={series.id}
              heading={FILM_PAGE.series(series.name)}
              films={series.films}
            />
          ))}
          {page.tmdbCollection && (
            <RelatedFilms
              heading={FILM_PAGE.tmdbCollection(page.tmdbCollection.name)}
              films={page.tmdbCollection.films}
            />
          )}
          <Lines
            heading={FILM_PAGE.distinctions}
            lines={[...page.awards, ...page.curatedLists]}
          />
          <Lines heading={FILM_PAGE.critics} lines={page.critics} />
          <FilmViewDetails details={fichaOf(page)} />
          <FilmLinks film={page.id} kind={page.kind} trailer={page.trailer} />
        </div>
      </div>
    </article>
  )
}

/** Under the head: her part; for a visitor, the way in (#1175); and with
 * no viewer otherwise (the sheet of a read that had none), only what the
 * last action said. */
function OwnPart({
  page,
  notice,
  refusal,
  visitor,
  vote,
}: Pick<FilmViewProps, 'page' | 'notice' | 'refusal'> & {
  visitor: boolean
  vote: string | null
}) {
  if (page.viewer)
    return (
      <ViewerPart
        page={page}
        viewer={page.viewer}
        notice={notice}
        refusal={refusal}
        vote={vote}
      />
    )
  if (visitor)
    return <FilmSignIn back={titlePath(page.id, page.kind)} kind={page.kind} />
  return <FilmActionStatus notice={notice} refusal={refusal} kind={page.kind} />
}

/** Her part: what she does most with the film, then what the app knows
 * she did with it. */
function ViewerPart({
  page,
  viewer,
  notice,
  refusal,
  vote,
}: {
  page: FilmPage
  viewer: FilmPageViewer
  notice?: FilmNotice
  refusal?: FilmRefusal
  vote: string | null
}) {
  // On a show, her progress says what she watched, beside the seasons.
  const facts = viewerFacts(
    page.kind === 'show' ? { ...viewer, seen: null } : viewer,
  )
  return (
    <section
      aria-label={page.kind === 'show' ? FILM_PAGE.youShow : FILM_PAGE.you}
      className="flex flex-col gap-5"
    >
      <FilmActions
        film={page.id}
        viewer={viewer}
        kind={page.kind}
        notice={notice}
        vote={vote}
        status={
          <FilmActionStatus
            notice={notice}
            refusal={refusal}
            kind={page.kind}
          />
        }
      />
      {facts.length > 0 && (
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
      )}
      <Reviews statements={viewer.statements} />
    </section>
  )
}

/** Her Já visto (her Nota is over the scale), watchlist, Vetos, Declarados and Letterboxd
 * tags, as lines; her reviews are `Reviews`. */
function viewerFacts(viewer: FilmPageViewer): string[] {
  // The Declarado under her Nota is said there, with Editar (#1542).
  const under = viewer.rating ? declaredOf(viewer) : null
  const tags = viewer.statements
    .filter((s) => s.kind === 'tag')
    .map((s) => s.text)
  // Her Nota and its day are the scale's name, over it (#1087).
  const seen = viewer.rating
    ? []
    : viewer.seen
      ? [FILM_PAGE.seen(shortDate(viewer.seen.date))]
      : []
  return [
    ...seen,
    ...(viewer.watchlist
      ? [
          FILM_PAGE.watchlist(
            ownSourceText(viewer.watchlist.source) ?? viewer.watchlist.source,
          ),
        ]
      : []),
    ...viewer.vetoes.map((v) => FILM_PAGE.veto(v.text, v.target)),
    ...viewer.statements
      .filter((s) => s.kind === 'said' && s.id !== under?.id)
      .map((s) => FILM_PAGE.statement(s.text)),
    ...(tags.length > 0 ? [FILM_PAGE.tags([...new Set(tags)])] : []),
  ]
}

/** Her reviews from the Letterboxd, each as her own text, without quotes
 * around it (#930). */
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

/** "Por que pode ser para você" only while it reads as that, on a film she
 * has not seen and whose lines are all for it (#930): over a line that
 * weighs against, it is "O que o filmes sabe" (#1348). */
const whyTitle = (viewer: FilmPageViewer) =>
  viewer.seen || viewer.rating || viewer.lines.some((line) => line.against)
    ? FILM_PAGE.whyNeutral
    : FILM_PAGE.why

function Line({ line }: { line: FilmPageViewer['lines'][number] }) {
  return (
    <EvidenceLine
      strength={line.strength}
      against={line.against}
      source={ownSourceText(line.source)}
      details={line.details}
      sourceText={ownSourceText}
    >
      {line.text}
    </EvidenceLine>
  )
}

const lineKey = (line: FilmPageViewer['lines'][number]) =>
  `${line.text}:${line.source ?? ''}`

/** "Por que": her Nota prevista with how many back it, and every
 * Evidência line, or "sem fato", grouped by elo (#1591): the lines through
 * no elo first, then "Elenco · 2" and the others, each folding its rest in
 * a `<details>` that opens without JavaScript (#1086): every line is still
 * there, as "Página do filme" (#472) asks. */
function WhyLines({ viewer }: { viewer: FilmPageViewer }) {
  const id = useId()
  const { lines } = viewer
  const title = whyTitle(viewer)
  return (
    <section
      id={SECTION_IDS.why}
      aria-labelledby={id}
      className={`flex flex-col gap-3 ${SECTION_SCROLL}`}
    >
      <div className="flex flex-col gap-1">
        <h2 id={id} className="text-title-m">
          {title}
        </h2>
        {viewer.predicted && (
          <p className="text-caption text-fg-2">
            {FILM_PAGE.predicted(
              viewer.predicted.text,
              viewer.predicted.raters,
              viewer.predicted.confidence,
            )}
          </p>
        )}
      </div>
      {lines.length === 0 ? (
        <p className="text-body-m text-fg-2">{FILM_PAGE.withoutFact}</p>
      ) : (
        <>
          <EvidenceKey />
          <EloGroups
            lines={lines}
            label={title}
            render={(line) => <Line key={lineKey(line)} line={line} />}
          />
        </>
      )}
    </section>
  )
}

/** The films of a series or a TMDB collection, in release order. */
function RelatedFilms({
  heading,
  films,
}: {
  heading: string
  films: ReadonlyArray<RelatedFilm & { readonly current?: boolean }>
}) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="text-title-m">
        {heading}
      </h2>
      <ol className="flex flex-col">
        {films.map((film, n) => {
          const label = `${film.title}${film.year ? ` (${film.year})` : ''}`
          return (
            <li
              key={film.id}
              className="flex min-h-11 items-center gap-3 border-b border-line last:border-b-0"
            >
              <span className="w-5 shrink-0 text-caption text-fg-2 tabular-nums">
                {n + 1}
              </span>
              {film.current ? (
                <span aria-current="page" className="text-control-m">
                  {label}
                </span>
              ) : (
                <AppLink
                  href={titlePath(film.id, 'film')}
                  className="flex min-h-11 flex-1 items-center text-body-m text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
                >
                  {label}
                </AppLink>
              )}
            </li>
          )
        })}
      </ol>
    </section>
  )
}

/** Awards and curated lists, or the critics' score; nothing when the film
 * has none. */
function Lines({
  heading,
  lines,
}: {
  heading: string
  lines: readonly string[]
}) {
  const id = useId()
  if (lines.length === 0) return null
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="text-title-m">
        {heading}
      </h2>
      <ul className="flex flex-col gap-1 text-body-m">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </section>
  )
}

/** The page while it loads (#990): its head, the first button, the
 * one-tap actions' rows, the Nota's ten cells and a section, in their
 * sizes, so nothing jumps when the film lands. */
export function FilmViewSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-8 font-ui">
      <p className="sr-only" role="status">
        {FILM_PAGE.loading}
      </p>
      <FilmHeaderSkeleton />
      <div aria-hidden="true" className="@container flex flex-col gap-3">
        <Skeleton className="h-11 rounded-md" />
        <Skeleton className="h-11 rounded-md" />
        <Skeleton className="h-11 rounded-md" />
        <SkeletonText width="5rem" className="mt-2 text-title-s" />
        <div className="grid grid-cols-5 gap-1.5 @min-[32rem]:grid-cols-10">
          {Array.from({ length: 10 }, (_, n) => (
            <Skeleton key={n} className="h-11 rounded-md" />
          ))}
        </div>
      </div>
      <div aria-hidden="true">
        <SkeletonText width="40%" className="text-title-m" />
        <SkeletonText width="100%" className="mt-3 text-body-m" />
        <SkeletonText width="85%" className="text-body-m" />
      </div>
    </div>
  )
}

// The Galeria's film sheet (#990): a tap on a poster opens the film's page
// over the grid, the same `FilmView` as `/filme/<id>`, in the design
// system's `tall` sheet (85% of a phone's screen; a panel on the right
// from 900px, the grid in view; #1342). While it reads, the page's skeleton. Its actions post
// as on the page, and an answer that comes back to the film's page stays
// in the sheet: the sheet reads the film again and says what was done.
// An answer that goes elsewhere (the Diário, a new Sessão) goes there.
// The film's own page, read ahead when "Abrir página" came into view
// (`client-links.ts`), is read again after each answer, so it opens with
// what the sheet just did (#1039).
// A name in it leads to `/nome/<QID>`, and Back opens the sheet again on
// the same film (#1534, `film-sheet-back.ts`).
// Without the JavaScript the poster is a link to the page.

type After = Pick<FilmViewProps, 'notice' | 'refusal' | 'done'>

type FilmSheetState =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; data: FilmViewData }

/** The sheet over the Galeria, as `state` has the film. */
function FilmViewSheet({
  id,
  kind = 'film',
  open,
  onClose,
  state,
  after = {},
}: {
  id: string
  kind?: 'film' | 'show'
  open: boolean
  onClose: () => void
  state: FilmSheetState
  /** What the last action did. */
  after?: After
}) {
  const page = state.status === 'ready' ? state.data.page : null
  const shown = page !== null && page !== 'unknown' ? page.kind : kind
  return (
    <Sheet
      open={open}
      onClose={onClose}
      size="tall"
      title={FILM_PAGE.sheetTitle[shown]}
      action={
        <AppLink
          href={titlePath(id, shown)}
          className={buttonClass({ variant: 'quiet', className: 'mr-1' })}
        >
          {FILM_PAGE.openPage}
        </AppLink>
      }
    >
      <div ref={nameClicks(() => ({ film: id }))}>
        <SheetContent state={state} after={after} />
      </div>
    </Sheet>
  )
}

/** What the sheet holds: the film, the skeleton while it comes, or why
 * there is none. */
function SheetContent({
  state,
  after,
}: {
  state: FilmSheetState
  after: After
}) {
  if (state.status === 'loading') return <FilmViewSkeleton />
  const page = state.status === 'ready' ? state.data.page : null
  if (page === null || page === 'unknown' || state.status !== 'ready')
    return <NoFilm unknown={page === 'unknown'} />
  return (
    <FilmView
      page={page}
      friends={state.data.friends}
      providers={state.data.providers}
      social={state.data.social}
      heading="h2"
      {...after}
    />
  )
}

/** The film the Catálogo does not know, or that could not be read. */
export function NoFilm({ unknown }: { unknown: boolean }) {
  return (
    <EmptyState
      icon={unknown ? 'film' : 'alert'}
      title={unknown ? FILM_PAGE.unknown.title : FILM_PAGE.unavailableTitle}
    >
      {unknown ? FILM_PAGE.unknown.lead : FILM_PAGE.unavailable}
    </EmptyState>
  )
}

/** The routes of a title's own page, whose read-ahead an action in the
 * sheet makes old. */
const TITLE_ROUTES: ReadonlySet<string> = new Set(['/filme/$id/', '/serie/$id'])

/** What an action in a film's sheet does with its answer: one that comes
 * back to the film stays in the sheet (`after`), which reads the film
 * again, and so does the film's own page when it opens next; the poster
 * under the sheet says what she just did (#1695). */
export function useFilmAnswer(id: string) {
  // Neither in a story or a test that renders the sheet alone.
  const client = useContext(QueryClientContext)
  // None in a story or a test that renders the sheet alone.
  const router = useRouter({ warn: false }) as
    | ReturnType<typeof useRouter>
    | undefined
  const [after, setAfter] = useState<After>({})
  const onAnswer = (to: string) => {
    const answer = answerOf(to, id)
    if (answer === null) return false
    setAfter(answer)
    void client?.invalidateQueries({ queryKey: filmViewQuery(id).queryKey })
    if (client) void stampPoster(client, id)
    void router?.invalidate({
      filter: (match) =>
        TITLE_ROUTES.has(match.routeId) &&
        (match.params as { id?: string }).id === id,
    })
    return true
  }
  return { after, onAnswer }
}

/** The sheet of film `id`, read by its query; an action's answer that
 * comes back to the film stays here. */
export function GalleryFilmSheet({
  id,
  kind,
  onClose,
}: {
  id: string
  kind?: 'film' | 'show'
  onClose: () => void
}) {
  const query = useQuery(filmViewQuery(id))
  const { after, onAnswer } = useFilmAnswer(id)
  const state: FilmSheetState = query.isPending
    ? { status: 'loading' }
    : query.isError
      ? { status: 'failed' }
      : { status: 'ready', data: query.data }
  return (
    <PostAnswers onAnswer={onAnswer}>
      <FilmViewSheet
        id={id}
        kind={kind}
        open
        onClose={onClose}
        state={state}
        after={after}
      />
    </PostAnswers>
  )
}
