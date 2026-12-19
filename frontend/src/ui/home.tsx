import { AppLink } from './ds/button'
import { setupSkipSubmit } from '#/content/people-mutations'
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
  useCallback,
  Suspense,
  lazy,
  use,
} from 'react'
import type { BillboardReaction } from '@filmes/engine'
import {
  importsPath,
  SHELVES_NOW_PATH,
  feedbackPath,
  sessionPath,
} from '#/content/paths'
import { RATING_MODE_PATH } from '#/content/gallery-search'
import type {
  LatestSession,
  SetupView,
  HomeData,
  HomeShelves,
  ShelfFilm,
  ShelfPageView,
  ShelfView,
} from '#/platform/sessions'
import { buttonClass, PAGE_ACTION } from './ds/button-class'
import {
  HOME,
  BRING_TASTE,
  guideSteps,
  homeSteps,
  isSkipped,
  setupState,
  type GuideStep,
  SHELVES,
  hasNotas,
  isFirstVisit,
  buttonVariants,
} from './session-actions'
import { reactionLine } from './session-actions'
import { ValidatedForm, useHydrated } from './post-form'
import { InlineIcon, Icon as DsIcon } from './ds/icons'
import { TmdbImage } from './ds/tmdb-image'
import { BusyLabel } from './ds/button'
import { filmPath, titlePath } from '#/content/paths'
import { ROW_MAX, shelfPath } from '#/content/paths'
import { PosterCard, PosterCardSkeleton, ShelfRowSkeleton } from './ds/poster'
import type { ShowDone } from '#/content/person-action'
import type { ShowsView } from '#/platform/film-page'
import type { HomeFilm } from './ds/finder-home'
import { cardInfo, homeRows } from '@filmes/finder/home'
import { seenStamp } from '@filmes/finder/title-card'
import { removeFromContinue } from '#/content/continue-watching'
import { REMOVE_CONTINUE } from './social-labels'
import { LinkList } from './ds/fold-row'
import { TAB_LANDINGS } from './dates'
import { useInstallPath } from './page-pending'

// Keep the no-script shelf synchronous on the server. In the browser only a real row needs the carousel, never the
// skeleton or the rating goal.
const { ShelfRow, ShelfItem } = import.meta.env.SSR
  ? await import('./ds/shelf-row')
  : {
      ShelfRow: lazy(async () => ({
        default: (await import('./ds/shelf-row')).ShelfRow,
      })),
      ShelfItem: lazy(async () => ({
        default: (await import('./ds/shelf-row')).ShelfItem,
      })),
    }

const ContinueRow = import.meta.env.SSR
  ? (await import('./ds/continue-row')).ContinueRow
  : lazy(async () => ({
      default: (await import('./ds/continue-row')).ContinueRow,
    }))

const InstallInvite = lazy(async () => ({
  default: (await import('./install-sheet')).InstallInvite,
}))

const StaleSessions = import.meta.env.SSR
  ? (await import('./stale-sessions')).StaleSessions
  : lazy(async () => ({
      default: (await import('./stale-sessions')).StaleSessions,
    }))

const ShowProgress = import.meta.env.SSR
  ? (await import('./stale-sessions')).ShowProgress
  : lazy(async () => ({
      default: (await import('./stale-sessions')).ShowProgress,
    }))

const BringTasteSources = import.meta.env.SSR
  ? (await import('./install-sheet')).BringTasteSources
  : lazy(async () => ({
      default: (await import('./install-sheet')).BringTasteSources,
    }))

// The home's parts in the Sala de cinema (DESIGN.md, #991): the question and the screen's one velvet button, "Pedir
// filme"; the latest Sessão as a short list of its films, or once counted, a card with what they saw and how it went
// (#1459); and the setup guide while a step is pending. The guide is never in the way of asking for a film.

// --- the request ---------------------------------------------------------------

/** The page's title, what a request gives back, and "Pedir filme", the
 * one velvet button, full width under the thumb, the one way in: the
 * Dica's link went with the step-by-step flow (#1480). With tonight's Sessão above (#1417), the velvet is its way
 * back, and this one is an outline "Pedir outra lista". */
function Ask({ another = false }: { another?: boolean }) {
  const { ask } = HOME
  return (
    <section aria-labelledby="pedir" className="flex flex-col gap-4">
      <h1
        id="pedir"
        className="text-display text-balance font-stretch-condensed min-[900px]:text-display-wide"
      >
        {ask.title}
      </h1>
      <p className="text-body-m text-pretty text-fg-2">{ask.lead}</p>
      <AppLink
        href={NEW_SESSION}
        className={buttonClass({
          variant: another ? 'secondary' : 'primary',
          size: 'lg',
          className: PAGE_ACTION,
        })}
      >
        <DsIcon name="plus" size={20} />
        {another ? HOME.requestAnother : HOME.request}
      </AppLink>
    </section>
  )
}

const NEW_SESSION = '/sessoes/nova'

/** Nova Sessão filled as Sessão `id` was asked. */
const repeatPath = (id: string) =>
  `${NEW_SESSION}?${new URLSearchParams({ repetir: id })}`

/** Before the first Sessão: where it will show. */
function NoSession() {
  return (
    <p className="rounded-md border border-line-strong px-4 py-6 text-center text-body-m text-fg-2">
      {HOME.latest.none}
    </p>
  )
}

/** Who was there, the Dono first and as "Você". */
const attendeesOf = (s: LatestSession, person: string) => {
  const others = s.attendees.filter((a) => a.person !== person)
  const names = others.map((a) => a.name)
  return others.length < s.attendees.length
    ? [HOME.latest.you, ...names]
    : names
}

// --- tonight's Sessão -----------------------------------------------------------

/** How many of tonight's titles the card names. */
const TONIGHT_TITLES = 3

/** Tonight's open Sessão she is in (#1417), first on the page: the day,
 * who is in it, its first titles and the way back, the screen's one
 * velvet button. A Dono who opened it an hour ago comes back to it, not
 * to a second request. */
function TonightSession({
  session: s,
  person,
  today,
}: {
  session: LatestSession
  person: string
  today: string
}) {
  const { latest } = HOME
  const titles = s.recommendation.slice(0, TONIGHT_TITLES)
  return (
    <section
      aria-labelledby="sessao-de-hoje"
      className="flex flex-col gap-3 rounded-md border border-line bg-raised p-4"
    >
      <div className="flex flex-col">
        <h2 id="sessao-de-hoje" className="text-title-m">
          {latest.tonight}
        </h2>
        <span className="text-caption text-fg-2">
          {latest.when(s.date, today, attendeesOf(s, person))}
        </span>
      </div>
      {titles.length > 0 && (
        <ol
          aria-label={latest.films}
          className="flex flex-col gap-1 text-body-m"
        >
          {titles.map((film, i) => (
            <li key={film.id} className="flex min-w-0 gap-2">
              <span className="w-4 shrink-0 text-fg-2 tabular-nums">
                {i + 1}
              </span>
              <span className="min-w-0 truncate">{film.title}</span>
            </li>
          ))}
        </ol>
      )}
      <AppLink
        href={sessionPath(s.id)}
        className={buttonClass({ size: 'lg', className: PAGE_ACTION })}
      >
        {latest.back}
      </AppLink>
    </section>
  )
}

// --- the latest Sessão -----------------------------------------------------------

/** The film's cover slot, the same size in every row so the titles line
 * up: the poster, or the sunken tone when there is none or it fails to
 * load (never the broken-image glyph). An image that failed before the
 * page hydrated is caught when it mounts. */
function RowCover({
  src,
  large = false,
}: {
  src: string | null
  /** The counted Sessão's one film (#1459): 56px, not a row's 36px. */
  large?: boolean
}) {
  const [failed, setFailed] = useState<string | null>(null)
  return (
    <span
      aria-hidden="true"
      className={`aspect-[2/3] shrink-0 overflow-hidden rounded-xs bg-sunken ${large ? 'w-14' : 'w-9'}`}
    >
      {src !== null && failed !== src && (
        <TmdbImage
          src={src}
          kind="poster"
          sizes={large ? '56px' : '36px'}
          load="lazy"
          alt=""
          onError={() => setFailed(src)}
          ref={(img) => {
            if (img?.complete && img.naturalWidth === 0) setFailed(src)
          }}
          className="size-full object-cover"
        />
      )}
    </span>
  )
}

/** One film of the Sessão: its cover, its number and title, leading to
 * its card in the Cartaz. */
function SessionFilm({
  film,
  n,
  session,
  cover,
}: {
  film: LatestSession['recommendation'][number]
  n: number
  session: string
  cover: string | null
}) {
  return (
    <li className="not-first:border-t not-first:border-line">
      <AppLink
        href={`${sessionPath(session)}#filme-${film.id}`}
        className="flex min-h-14 items-center gap-3 px-3 py-1.5 text-fg no-underline transition-[background-color] duration-(--duration-state) hover:bg-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink"
      >
        <RowCover src={cover} />
        <span className="w-5 shrink-0 text-center text-control-s text-fg-2 tabular-nums">
          {n}
        </span>
        <span className="min-w-0 flex-1 truncate text-title-s font-stretch-semi-condensed">
          {film.title}
        </span>
        <DsIcon name="chevronRight" size={20} className="shrink-0 text-fg-2" />
      </AppLink>
    </li>
  )
}

type LatestProps = {
  session: LatestSession
  person: string
  today?: string | null
  covers?: Readonly<Record<string, string | null>>
  /** "Como foi?" already asks for its Feedback above (#546). */
  asked?: boolean
  /** The counted Sessão's chosen film, each Presente's Nota prevista
   * beside what she gave (#1459). */
  reactions?: readonly BillboardReaction[]
}

/** The latest Sessão: its day and who was there (a link to the Sessão),
 * the request, its films, each a link to its card. On the night it was
 * made, the Cartaz and the Feedback; from the next day, while the
 * Feedback is open, a box asking for it. Once counted, the card of
 * tonight's with what they saw and how it went (#1459). Last, the same
 * request again. */
function Latest({
  session: s,
  person,
  today = null,
  covers = {},
  asked = false,
  reactions = [],
}: LatestProps) {
  const { latest } = HOME
  const who = attendeesOf(s, person)
  if (!s.open)
    return (
      <section aria-labelledby="ultima-sessao" className="flex flex-col gap-3">
        <ToldSession
          session={s}
          person={person}
          today={today}
          cover={s.chosen ? (covers[s.chosen.id] ?? null) : null}
          reactions={reactions}
        />
        <LatestAgain session={s} who={who} />
      </section>
    )
  const tonight = today !== null && s.date === today
  return (
    <section aria-labelledby="ultima-sessao" className="flex flex-col gap-3">
      <AppLink
        href={sessionPath(s.id)}
        className="flex min-h-11 flex-col justify-center rounded-sm text-fg no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
      >
        <h2 id="ultima-sessao" className="text-title-m">
          {tonight ? latest.tonight : latest.title}
        </h2>
        <span className="text-caption text-fg-2">
          {latest.when(s.date, today, who)}
        </span>
      </AppLink>
      {s.request && (
        <p className="text-body-m text-pretty text-fg-2">{s.request}</p>
      )}
      {s.recommendation.length > 0 && (
        <ol
          aria-label={latest.films}
          className="overflow-hidden rounded-md border border-line bg-raised"
        >
          {s.recommendation.map((film, i) => (
            <SessionFilm
              key={film.id}
              film={film}
              n={i + 1}
              session={s.id}
              cover={covers[film.id] ?? null}
            />
          ))}
        </ol>
      )}
      {!asked && <LatestNext session={s} tonight={tonight} />}
      <LatestAgain session={s} who={who} />
    </section>
  )
}

/** A counted Sessão in the card of tonight's (#1417, #1459): the day and
 * who, the film they saw with its cover, each Presente's line ("Você:
 * previsto 8,3 · deu 6 de 10", as the Cartaz says it) and the way to the
 * Sessão, an outline: the screen's velvet is "Pedir filme". */
function ToldSession({
  session: s,
  person,
  today,
  cover,
  reactions,
}: {
  session: LatestSession
  person: string
  today: string | null
  cover: string | null
  reactions: readonly BillboardReaction[]
}) {
  const { latest } = HOME
  return (
    <div className="flex flex-col gap-3 rounded-md border border-line bg-raised p-4">
      <div className="flex flex-col">
        <h2 id="ultima-sessao" className="text-title-m">
          {latest.title}
        </h2>
        <span className="text-caption text-fg-2">
          {latest.when(s.date, today, attendeesOf(s, person))}
        </span>
      </div>
      {s.chosen ? (
        <div className="flex items-start gap-3">
          <RowCover src={cover} large />
          <div className="flex min-w-0 flex-col gap-1">
            <p className="text-title-s text-pretty font-stretch-semi-condensed">
              {latest.chosen(s.chosen.title)}
            </p>
            <ReactionLines session={s} person={person} reactions={reactions} />
          </div>
        </div>
      ) : (
        <p className="text-body-m text-fg-2">{latest.nothing}</p>
      )}
      <AppLink
        href={sessionPath(s.id)}
        className={buttonClass({
          variant: 'secondary',
          className: 'self-start',
        })}
      >
        {latest.see}
      </AppLink>
    </div>
  )
}

/** Each Presente's line on the chosen film, the viewer as "Você". */
function ReactionLines({
  session: s,
  person,
  reactions,
}: {
  session: LatestSession
  person: string
  reactions: readonly BillboardReaction[]
}) {
  if (reactions.length === 0) return null
  const names = new Map(s.attendees.map((a) => [a.person, a.name]))
  return (
    <ul
      aria-label={HOME.latest.reactions}
      className="flex flex-col gap-0.5 text-body-m text-pretty text-fg-2 tabular-nums"
    >
      {reactions.map((r) => (
        <li key={r.person}>
          {reactionLine(
            r.person === person
              ? HOME.latest.you
              : (names.get(r.person) ?? r.person),
            r,
          )}
        </li>
      ))}
    </ul>
  )
}

/** What comes next for the open latest Sessão: on its night, the way
 * back to it, with no Feedback yet ("para contar" starts the next day,
 * #936; #1365); from the next day, a box asking for the Feedback. */
function LatestNext({
  session: s,
  tonight,
}: {
  session: LatestSession
  tonight: boolean
}) {
  const { latest } = HOME
  if (tonight)
    return (
      <AppLink
        href={sessionPath(s.id)}
        className={buttonClass({
          variant: 'secondary',
          className: 'self-start',
        })}
      >
        {latest.back}
      </AppLink>
    )
  return (
    <div className="flex flex-col items-start gap-2 rounded-md border border-line bg-raised p-4">
      <p className="text-title-s">{latest.open}</p>
      <p className="text-body-m text-pretty text-fg-2">{latest.openText}</p>
      <AppLink
        href={feedbackPath(s.id)}
        className={buttonClass({ variant: 'secondary', className: 'mt-1' })}
      >
        {latest.feedback}
      </AppLink>
    </div>
  )
}

/** The same request again. */
function LatestAgain({
  session: s,
  who,
}: {
  session: LatestSession
  who: ReturnType<typeof attendeesOf>
}) {
  const { latest } = HOME
  return (
    <AppLink
      href={repeatPath(s.id)}
      className="flex min-h-11 items-center gap-2 rounded-sm text-body-m text-fg no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
    >
      <span className="min-w-0 flex-1">
        <span className="text-control-m text-brand-ink">{latest.again}</span>{' '}
        <span className="text-fg-2">
          {latest.againWhat(who, s.constraints)}
        </span>
      </span>
      <DsIcon name="chevronRight" size={20} className="shrink-0 text-fg-2" />
    </AppLink>
  )
}

// --- the guide -------------------------------------------------------------------

/** The step's mark: its number in a ring while pending, a violet check
 * when done, its number in a faint ring when skipped. */
type StepState = keyof typeof HOME.guide.state

function Mark({ state, n }: { state: StepState; n: number }) {
  return (
    <span
      aria-hidden="true"
      className={`grid size-7 shrink-0 place-items-center rounded-full text-control-s ${
        state === 'done'
          ? 'border-2 border-ok text-ok'
          : state === 'skipped'
            ? 'border border-line-strong text-fg-2'
            : 'border border-fg text-fg'
      }`}
    >
      {state === 'done' ? <InlineIcon name="check" className="size-4" /> : n}
    </span>
  )
}

/** Pular, named for the step it skips by the title the step shows (#1560). */
function Skip({ step, name }: { step: GuideStep['step']; name: string }) {
  const { guide } = HOME
  return (
    <ValidatedForm
      submit={setupSkipSubmit}
      values={{ passo: step }}
      action="/inicio/pular"
    >
      {(skipping) => (
        <>
          <button
            type="submit"
            aria-label={skipping ? undefined : guide.skipLabel(name)}
            disabled={skipping}
            className={buttonVariants({ variant: 'link', className: 'px-sm' })}
          >
            <BusyLabel
              busy={skipping}
              label={guide.skip}
              pending={guide.skipping}
            />
          </button>
        </>
      )}
    </ValidatedForm>
  )
}

/** How long "Copiado" stays on the button. */
const COPIED_FOR_MS = 3000

type CopyAddressProps = {
  url: string
  label: string
  pasted?: string
}

/** Puts the address on the clipboard and says where to paste it
 * (`pasted`, the connector's by default); when the browser refuses, says
 * how to copy it by hand. Meu gosto's connector section and Contar como
 * foi's Como foi links (#581) have it too. Before the page hydrates it
 * copies nothing, so it waits disabled: a tap then would be lost (#984). */
export function CopyAddress({
  url,
  label,
  pasted = HOME.guide.pasteIt,
}: CopyAddressProps) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const live = useHydrated()
  useEffect(() => {
    if (state !== 'copied') return
    const back = setTimeout(() => setState('idle'), COPIED_FOR_MS)
    return () => clearTimeout(back)
  }, [state])
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setState('copied')
    } catch {
      setState('failed')
    }
  }
  return (
    <>
      <button
        type="button"
        onClick={copy}
        disabled={!live}
        className={buttonVariants({ variant: 'option', className: 'shrink-0' })}
      >
        <InlineIcon
          name={state === 'copied' ? 'check' : 'copy'}
          className="size-4"
        />
        {/* Both words in one cell, as wide as the wider, so "Copiado" does
            not move the row (#1238). */}
        <span className="grid">
          <span
            aria-hidden={state === 'copied'}
            className={
              state === 'copied'
                ? 'invisible [grid-area:1/1]'
                : '[grid-area:1/1]'
            }
          >
            {label}
          </span>
          <span
            aria-hidden={state !== 'copied'}
            className={
              state === 'copied'
                ? '[grid-area:1/1]'
                : 'invisible [grid-area:1/1]'
            }
          >
            {HOME.guide.copied}
          </span>
        </span>
      </button>
      {/* Where to paste goes to the screen reader; the button already says
          Copiado. Only the refusal takes a line (#1238). */}
      <span
        role="status"
        className={state === 'failed' ? 'basis-full text-caption' : 'sr-only'}
      >
        {state === 'copied'
          ? pasted
          : state === 'failed'
            ? HOME.guide.copyFailed
            : ''}
      </span>
    </>
  )
}

/** The connector's address on the case's black, then, until the Claude
 * app has connected (`done`), how to add it in Claude and the note that
 * the step marks itself. Meu gosto shows it too. */
export function ConnectorBody({
  url,
  done = false,
}: {
  url: string
  done?: boolean
}) {
  return (
    <>
      <code className="block rounded-md bg-raised px-lg py-md font-mono text-caption break-all text-fg">
        {url}
      </code>
      {!done && <ConnectorHow />}
    </>
  )
}

/** How to add the connector in Claude. The steps wrap plainly: `pretty`
 * broke the first one early at 1280 while the others ran the full measure
 * (#345). */
function ConnectorHow() {
  const { guide } = HOME
  return (
    <>
      <ol className="flex list-decimal flex-col gap-2xs pl-3xl text-body-m">
        {guide.how.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ol>
      <p className="text-caption text-pretty text-fg-2">{guide.auto}</p>
    </>
  )
}

/** Her Notas toward the goal of Meu gosto (`[rating_percentile]
 * min_ratings`, the one goal every screen says, #923): a bar that fills,
 * and "8 de 20"; at zero, how long it takes instead of an empty bar. */
function Counter({ ratings, needed }: { ratings: number; needed: number }) {
  if (ratings === 0)
    return <p className="text-caption text-fg-2">{HOME.guide.quick}</p>
  const share = Math.min(1, ratings / Math.max(1, needed))
  return (
    <div
      role="img"
      aria-label={HOME.guide.counterLabel(ratings, needed)}
      className="flex items-center gap-sm"
    >
      <span className="h-3.5 w-full max-w-[200px] overflow-hidden rounded-full border border-line-strong">
        <span
          className="block h-full bg-ok"
          style={{ width: `${share * 100}%` }}
        />
      </span>
      <span className="text-control-s whitespace-nowrap text-fg-2 tabular-nums">
        {HOME.guide.counter(ratings, needed)}
      </span>
    </div>
  )
}

/** Where her Notas get done: the Galeria's rating mode, Dar notas
 * (#571, #1508); the words say whether she is below the minimum. `lead`: the page's one
 * velvet button, on the first visit (#1109). */
function RateLink({
  fewRatings,
  lead = false,
}: {
  fewRatings: boolean
  lead?: boolean
}) {
  const { taste } = HOME.guide.steps
  return (
    <AppLink
      href={RATING_MODE_PATH}
      className={
        lead
          ? buttonClass({ size: 'lg', className: PAGE_ACTION })
          : buttonVariants({ variant: 'option' })
      }
    >
      {fewRatings ? taste.ratingMode : taste.rate}
    </AppLink>
  )
}

/** Where Meu gosto gets done past the first visit: her Notas, or an
 * import of her history. The first visit has "Traga o seu gosto" (#1512). */
function TasteActions({
  person,
  fewRatings,
}: {
  person: string
  fewRatings: boolean
}) {
  const { taste } = HOME.guide.steps
  return (
    <>
      <RateLink fewRatings={fewRatings} />
      <AppLink
        href={importsPath(person, true)}
        className={buttonVariants({ variant: 'option' })}
      >
        {taste.import}
      </AppLink>
    </>
  )
}

type StepProps = {
  step: GuideStep
  n: number
  person: string
  mcpUrl: string | null
  ratings: number
  /** `[rating_percentile] min_ratings`: the goal of the counter (#923). */
  needed: number
  /** Below the ruler's minimum: the rating mode (#571). */
  fewRatings: boolean
  /** The home's first visit: Meu gosto holds its one call (#1109). */
  lead: boolean
}

/** What the step holds beyond its line: the counter of Meu gosto, the
 * connector's address and how to add it, with its copy button. */
function StepContent({
  step,
  person,
  mcpUrl,
  ratings,
  needed,
  fewRatings,
  lead,
  skip,
}: Pick<
  StepProps,
  'step' | 'person' | 'mcpUrl' | 'ratings' | 'needed' | 'fewRatings' | 'lead'
> & {
  skip: boolean
}) {
  return step.step === 'taste' && lead ? (
    <>
      <Suspense fallback={null}>
        <BringTasteSources person={person} self orRate={BRING_TASTE.orRate} />
      </Suspense>
      <div className="flex flex-wrap items-center gap-xs">
        <RateLink fewRatings={fewRatings} lead />
        {skip && (
          <Skip step="taste" name={HOME.guide.steps.taste.bring.title} />
        )}
      </div>
    </>
  ) : step.step === 'taste' ? (
    <>
      <Counter ratings={ratings} needed={needed} />
      <div className="flex flex-wrap items-center gap-xs">
        <TasteActions person={person} fewRatings={fewRatings} />
        {skip && <Skip step="taste" name={HOME.guide.steps.taste.name} />}
      </div>
    </>
  ) : (
    <>
      {mcpUrl && <ConnectorBody url={mcpUrl} />}
      <div className="flex flex-wrap items-center gap-xs">
        {mcpUrl && <CopyAddress url={mcpUrl} label={HOME.guide.copyAddress} />}
        {skip && (
          <Skip step="connector" name={HOME.guide.steps.connector.name} />
        )}
      </div>
    </>
  )
}

/** A pending step: its line, then its content. */
function Pending({
  step,
  n,
  person,
  mcpUrl,
  ratings,
  needed,
  fewRatings,
  lead,
}: StepProps) {
  const { guide } = HOME
  // The first visit's Meu gosto is "Traga o seu gosto" (#1512).
  const copy =
    step.step === 'taste' && lead
      ? guide.steps.taste.bring
      : guide.steps[step.step]
  return (
    <StepFrame state="pending" n={n}>
      <h3 className="flex min-h-7 items-center text-title-s">
        {copy.title}
        <span className="sr-only">, {guide.state.pending}</span>
      </h3>
      <p className="text-body-m text-pretty text-fg-2">{copy.text}</p>
      <StepContent
        step={step}
        person={person}
        mcpUrl={mcpUrl}
        ratings={ratings}
        needed={needed}
        fewRatings={fewRatings}
        lead={lead}
        skip
      />
    </StepFrame>
  )
}

/** A skipped step: its title with "pulado · Retomar" on one line, the
 * whole line opening it again; open, "Retomar" reads "Fechar". */
function Skipped({
  step,
  n,
  person,
  mcpUrl,
  ratings,
  needed,
  fewRatings,
}: StepProps) {
  const { guide } = HOME
  const copy = guide.steps[step.step]
  return (
    <StepFrame state="skipped" n={n}>
      <details className="group">
        <summary className="relative flex min-h-7 cursor-pointer list-none flex-wrap items-center gap-x-sm after:absolute after:inset-x-0 after:-inset-y-2 [&::-webkit-details-marker]:hidden">
          <h3 className="text-title-s">{copy.name}</h3>
          <span className="text-caption text-fg-2">
            {guide.state.skipped} ·{' '}
            <span className="text-body-m underline underline-offset-3 group-open:hidden">
              {guide.resume}
            </span>
            <span className="hidden text-body-m underline underline-offset-3 group-open:inline">
              {guide.close}
            </span>
          </span>
        </summary>
        <div className="mt-sm flex flex-col items-start gap-sm">
          <p className="text-body-m text-pretty text-fg-2">{copy.text}</p>
          <StepContent
            step={step}
            person={person}
            mcpUrl={mcpUrl}
            ratings={ratings}
            needed={needed}
            fewRatings={fewRatings}
            lead={false}
            skip={false}
          />
        </div>
      </details>
    </StepFrame>
  )
}

function StepFrame({
  state,
  n,
  children,
}: {
  state: StepState
  n: number
  children: ReactNode
}) {
  return (
    <li className="flex gap-md py-lg first:pt-0 last:pb-0 [&+li]:border-t [&+li]:border-line">
      <Mark state={state} n={n} />
      <div className="flex min-w-0 flex-1 flex-col gap-sm">{children}</div>
    </li>
  )
}

function Step(props: StepProps) {
  return isSkipped(props.step) ? <Skipped {...props} /> : <Pending {...props} />
}

/** The setup guide, the whole home before her first Nota (#1109): what
 * Meu gosto buys her, her name (#926), then the step, with its one call.
 * From her first Nota the home has no guide (#1223). */
function Guide({
  setup,
  person,
  mcpUrl,
  name,
}: {
  setup: SetupView
  person: string
  mcpUrl: string | null
  /** Her name, asked first (#926): the one Google gave, to keep or
   * change; with what the last post of it did. */
  name?: ReactNode
}) {
  return (
    <section
      aria-labelledby="guia"
      className="flex flex-col gap-lg rounded-md border border-line bg-raised p-xl"
    >
      <div className="flex flex-col gap-xs">
        <h2 id="guia" className="text-title-m">
          {HOME.guide.title}
        </h2>
        <p className="text-body-m text-pretty text-fg-2">
          {HOME.guide.firstPayoff}
        </p>
      </div>
      {name}
      <StepList setup={setup} person={person} mcpUrl={mcpUrl} lead />
    </section>
  )
}

/** The guide's steps, numbered in order: those still pending of the ones
 * the home shows (the connector waits for her Notas, #1109), or, for Meu
 * gosto, only the skipped ones (`skippedOnly`), each with its "Retomar". */
export function StepList({
  setup,
  person,
  mcpUrl,
  skippedOnly = false,
  lead = false,
}: {
  setup: SetupView
  person: string
  mcpUrl: string | null
  skippedOnly?: boolean
  /** The home's first visit (#1109). */
  lead?: boolean
}) {
  const steps = skippedOnly
    ? guideSteps(setup).filter(isSkipped)
    : homeSteps(setup).filter((s) => setupState(s) === 'pending')
  return (
    <ol className="flex flex-col">
      {steps.map((step, i) => (
        <Step
          key={step.step}
          step={step}
          n={i + 1}
          person={person}
          mcpUrl={mcpUrl}
          ratings={setup.ratings}
          needed={setup.needed}
          fewRatings={setup.fewRatings}
          lead={lead}
        />
      ))}
    </ol>
  )
}

// The Prateleiras (#654): one titled row of poster cards per shelf of the engine (#653), each card a link to the
// film's page (#472). A row scrolls sideways (a swipe, the wheel, or Tab through its links); it holds the 12 films
// the engine gives, never more. Redrawn on the design system's shelf row in #992. Each card says her Nota prevista,
// when there is one, and a row opens on films no row above it showed (#1228): the engine ranks each shelf on its own,
// so "Da sua lista" could open on the films "Para você" opens on, and the page moves those to the end of the later
// row. While the engine ranks them, two shelves' skeletons; below the Notas minimum no skeleton, since no row will
// come (#1365). A Dono with few Notas reads why she has none and goes to Dar notas; with no shelf, she reads that
// they did not come (#1042: before, nothing, and she could not find them).
//
// Each shelf keeps up to 100 films (#1479): a row whose shelf has more than its first page has "Ver todos" beside its
// arrows, to the shelf's own page. Near its end the row brings 12 more by itself (`load`), up to `ROW_MAX`, and then
// ends in a "Ver todos" card; the same on a phone and a desktop. Without the script, or a page that did not come, the
// row ends in the card where it stops. The films a later page brings that the row already shows are left out.

/** Each row with the films a row above it already showed moved to its
 * end, in their order: no two rows open on the same films, and every row
 * keeps all of the engine's films. */
function staggerOpenings(
  rows: ReadonlyArray<ShelfView>,
): ReadonlyArray<ShelfView> {
  const shown = new Set<string>()
  return rows.map((row) => {
    const fresh = row.films.filter((f) => !shown.has(f.id))
    const repeated = row.films.filter((f) => shown.has(f.id))
    for (const f of fresh) shown.add(f.id)
    return { ...row, films: [...fresh, ...repeated] }
  })
}

/** Where she stands toward the shelves: her Notas and the goal. */
type ShelvesGoal = { ratings: number; needed: number }

/** Why there is no shelf, in the place the rows would be. */
function NoShelf({
  goal,
  hidden,
}: {
  goal: ShelvesGoal | null
  hidden: boolean
}) {
  if (!hidden) return <p className="text-body-m text-fg-2">{SHELVES.none}</p>
  return (
    <section
      aria-labelledby="prateleiras-titulo"
      className="flex flex-col items-start gap-3 rounded-md border border-line bg-raised p-4 font-ui text-fg"
    >
      <h2 id="prateleiras-titulo" className="text-title-s">
        {SHELVES.fewTitle}
      </h2>
      <p className="text-body-m text-pretty text-fg-2">
        {SHELVES.few(goal?.ratings ?? null, goal?.needed ?? null)}
      </p>
      <AppLink
        href={RATING_MODE_PATH}
        className={buttonClass({ variant: 'secondary' })}
      >
        {SHELVES.rate}
      </AppLink>
    </section>
  )
}

/** Reads a page of the shelf `slug` from `cursor`: 'unknown' or null
 * when it did not come. */
type ShelfLoader = (
  slug: string,
  cursor: number,
) => Promise<ShelfPageView | 'unknown' | null>

/** Her shelves, one row each; why there is none when hidden or empty. A
 * visitor's Hoje (#2063) draws its Catálogo rows with them too. */
export function Shelves({
  shelves,
  goal = null,
  load,
}: {
  shelves: HomeShelves
  /** Her Notas and the goal, for the line of a Dono with few. */
  goal?: ShelvesGoal | null
  /** Brings more films to a row near its end; without it, each row
   * holds its first page. */
  load?: ShelfLoader
}) {
  if (shelves.hidden || shelves.shelves.length === 0)
    return <NoShelf goal={goal} hidden={shelves.hidden} />
  const rows = staggerOpenings(shelves.shelves)
  return (
    <div className="flex flex-col gap-8 font-ui text-fg">
      {rows.map((shelf, n) => (
        <GrowingRow
          key={`${shelf.key}-${shelf.title}`}
          shelf={shelf}
          load={load}
          first={n === 0}
        />
      ))}
    </div>
  )
}

/** Calls `onSight` when the element the ref is on comes on screen: inside
 * the row, whose overflow clips it, so only once scrolled to. */
function useOnSight(onSight: () => void) {
  const [node, setNode] = useState<Element | null>(null)
  useEffect(() => {
    if (!node || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) onSight()
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [node, onSight])
  return setNode
}

/** Where a row stands: its films, how many the engine served, and whether
 * it brings no more by itself. */
type RowState = {
  readonly films: ReadonlyArray<ShelfFilm>
  readonly served: number
  readonly busy: boolean
  readonly done: boolean
}

/** The row's films, and the page that comes when its end is near. */
function useGrowingFilms(shelf: ShelfView, load: ShelfLoader | undefined) {
  const served = shelf.films.length
  const [row, setRow] = useState<RowState>({
    films: shelf.films,
    served,
    busy: false,
    done: load === undefined || served >= Math.min(shelf.total, ROW_MAX),
  })
  const more = useCallback(() => {
    if (row.busy || row.done || load === undefined) return
    setRow((current) => ({ ...current, busy: true }))
    void load(shelf.slug, row.served).then(
      (page) => setRow((current) => grown(current, page)),
      () => setRow((current) => ({ ...current, busy: false, done: true })),
    )
  }, [row, load, shelf.slug])
  return { row, more }
}

/** The row after a page: its new films at the end; done on the last page,
 * at `ROW_MAX`, or when the page did not come. */
function grown(
  row: RowState,
  page: ShelfPageView | 'unknown' | null,
): RowState {
  if (page === null || page === 'unknown')
    return { ...row, busy: false, done: true }
  const shown = new Set(row.films.map((f) => f.id))
  const films = page.films.slice(0, Math.max(ROW_MAX - row.served, 0))
  const served = row.served + films.length
  return {
    films: [...row.films, ...films.filter((f) => !shown.has(f.id))],
    served,
    busy: false,
    done: page.next === null || served >= ROW_MAX,
  }
}

/** One shelf's row: its films, more near its end, and "Ver todos". */
function GrowingRow({
  shelf,
  load,
  first,
}: {
  shelf: ShelfView
  load: ShelfLoader | undefined
  /** The page's first row: its first posters load first. */
  first: boolean
}) {
  const { row, more } = useGrowingFilms(shelf, load)
  const nearEnd = useOnSight(more)
  const hasMore = shelf.total > shelf.films.length
  const trigger = Math.max(row.films.length - 3, 0)
  return (
    <ShelfRow
      title={shelf.title}
      aside={
        hasMore && (
          <AppLink
            href={shelf.href ?? shelfPath(shelf.slug)}
            aria-label={SHELVES.seeAllLabel(shelf.title)}
            className="inline-flex min-h-11 items-center px-2 text-control-s text-fg-2 underline underline-offset-4 hover:text-fg"
          >
            {SHELVES.seeAll}
          </AppLink>
        )
      }
    >
      {row.films.map((film, i) => (
        <ShelfItem key={film.id}>
          {i === trigger && !row.done && (
            <span
              ref={nearEnd}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
            />
          )}
          <FilmCard film={film} priority={first && i < 3} />
        </ShelfItem>
      ))}
      {row.busy && (
        <ShelfItem>
          <PosterCardSkeleton />
          <span role="status" className="sr-only">
            {SHELVES.loadingMore}
          </span>
        </ShelfItem>
      )}
      {row.done && shelf.total > row.served && (
        <ShelfItem>
          <SeeAllCard shelf={shelf} />
        </ShelfItem>
      )}
    </ShelfRow>
  )
}

const PlaybackFractions = createContext<Record<string, number>>({})

export function FilmCard({
  film,
  priority,
}: {
  film: ShelfFilm
  priority: boolean
}) {
  return (
    <PosterCard
      href={filmPath(film.id)}
      film={{
        fraction: useContext(PlaybackFractions)[film.id] ?? film.progress,
        title: film.title,
        year: film.year,
        posterUrl: film.poster,
        predicted: film.predicted?.value,
        confidence: film.predicted?.confidence,
      }}
      // The card view model's IMDb and Já vi, as Explorar and the app
      // show them (#2151); her previsto takes the IMDb's place.
      facts={film.predicted ? undefined : cardInfo(film).detail || undefined}
      seal={film.seen == null ? undefined : seenStamp(film.seen)}
      priority={priority}
    />
  )
}

/** The card a row ends in: the way to every film of the shelf. */
function SeeAllCard({ shelf }: { shelf: ShelfView }) {
  return (
    <AppLink
      href={shelf.href ?? shelfPath(shelf.slug)}
      aria-label={SHELVES.seeAllLabel(shelf.title)}
      className="group flex aspect-[2/3] flex-col items-center justify-center gap-1 rounded-md border border-line bg-raised p-3 text-center font-ui text-fg no-underline hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-ink"
    >
      <span className="text-title-s underline underline-offset-4">
        {SHELVES.seeAll}
      </span>
      <span className="text-caption text-fg-2 tabular-nums">
        {SHELVES.seeAllCount(shelf.total)}
      </span>
    </AppLink>
  )
}

/** While the engine ranks them: the shelves' shape, and a line for the
 * screen reader. Without the script the rows never stream in (#1280): no
 * shape then, but the way to the home with them drawn by the server. */
function ShelvesLoading() {
  return (
    <>
      <div
        aria-busy="true"
        className="hidden flex-col gap-8 font-ui scripting:flex"
      >
        <p role="status" className="sr-only">
          {SHELVES.loading}
        </p>
        <ShelfRowSkeleton />
        <ShelfRowSkeleton />
      </div>
      <noscript>
        <p className="flex flex-col items-start gap-3 font-ui text-body-m text-fg-2">
          {SHELVES.noScript}
          <AppLink
            href={SHELVES_NOW_PATH}
            className={buttonClass({ variant: 'secondary' })}
          >
            {SHELVES.noScriptLink}
          </AppLink>
        </p>
      </noscript>
    </>
  )
}

// The home, Hoje's landing, in the Sala de cinema (DESIGN.md, #991): the question and "Pedir filme", her Prateleiras
// under it (#654), the latest Sessão she was in with its pending Feedback (or, with none, where it will show) and her
// shows in progress (Continuar assistindo, #520). Before all, "Como foi?" for each open Sessão from before today
// (#546); then, when she is in tonight's open Sessão, its card with the way back, above the question, and no latest
// Sessão further down (#1417). It ends with the list of what lives under Hoje (`TodayMore`, #987).
//
// Before her first Nota, and before any Sessão, the home is the setup guide alone, with one call to action; the rest
// and "Para contar" wait for her Notas (#1109). What she already has still shows under it: "Como foi?" above,
// Continuar assistindo below (#1128). At the end, once, the invite to install the app on a
// phone's browser (#1302). From her first Nota or Sessão the home has no guide: the shelves' line says how many Notas
// are left, and the connector and the skipped steps wait in Meu gosto (#1223; before, the guide came back with the
// connector, and the home had five calls).

const FEW: HomeShelves = { hidden: true, shelves: [] }

/** The shelves once the engine has ranked them. */
function LoadedShelves({
  shelves,
  goal,
  load,
}: {
  shelves: Promise<HomeShelves>
  goal: ShelvesGoal | null
  load?: ShelfLoader
}) {
  return <Shelves shelves={use(shelves)} goal={goal} load={load} />
}

/** Her shelves: streamed in while the engine ranks them, or drawn at
 * once when the server already has them (#1280, the page without the
 * script). */
function HomeShelvesRows({
  shelves,
  goal,
  few,
  load,
}: {
  shelves: Promise<HomeShelves> | HomeShelves
  goal: ShelvesGoal | null
  /** Fewer Notas than the minimum, as the guide counts them (#923). */
  few: boolean
  load?: ShelfLoader
}) {
  // Below the Notas minimum the engine gives no row: say so at once,
  // with no skeleton promising rows (#1365).
  if (few) return <Shelves shelves={FEW} goal={goal} />
  if (!(shelves instanceof Promise))
    return <Shelves shelves={shelves} goal={goal} load={load} />
  return (
    <Suspense fallback={<ShelvesLoading />}>
      <LoadedShelves shelves={shelves} goal={goal} load={load} />
    </Suspense>
  )
}

function HomeStaleSessions({ home }: { home: HomeData }) {
  if (home.stale.length === 0) return null
  return (
    <Suspense fallback={null}>
      <StaleSessions sessions={home.stale} today={home.today} back="/" />
    </Suspense>
  )
}

/** Before her first Nota (#1109): only the guide, and what has content
 * under it (#1128). */
function FirstVisit({
  home,
  setup,
  name,
  children,
}: {
  home: HomeData
  setup: NonNullable<HomeData['setup']>
  name?: ReactNode
  children: ReactNode
}) {
  return (
    <main className="mx-auto flex w-full max-w-page min-w-0 flex-col overflow-x-clip gap-8 bg-canvas px-4 pt-6 pb-10 font-ui text-fg min-[900px]:max-w-wide min-[900px]:pt-10">
      <HomeStaleSessions home={home} />
      <Guide
        setup={setup}
        person={home.person}
        mcpUrl={home.mcpUrl}
        name={name}
      />
      {children}
    </main>
  )
}

/** Tonight's open Sessão when she is among its Presentes (#1417). */
const tonightOf = ({ latest: s, person, today }: HomeData) =>
  s !== null &&
  s.open &&
  today !== null &&
  s.date === today &&
  s.attendees.some((a) => a.person === person)
    ? { session: s, today }
    : null

/** Her last Sessão; with none, where it will show. */
function LatestOrNone({ home }: { home: HomeData }) {
  const latest = home.latest
  if (!latest) return <NoSession />
  return (
    <Latest
      session={latest}
      person={home.person}
      today={home.today}
      covers={home.covers}
      asked={home.stale.some((s) => s.id === latest.id)}
      reactions={home.reactions}
    />
  )
}

type HomeProps = {
  /** Her titles in progress, as the Finder lists them (#2027). */
  unfinished?: readonly HomeFilm[]
  home: HomeData
  fractions?: Record<string, number>
  shelves?: Promise<HomeShelves> | HomeShelves
  /** Brings more films to a shelf's row near its end (#1479). */
  loadShelf?: ShelfLoader
  /** Her shows; null when the engine cannot say. */
  shows?: ShowsView | null
  /** What the last marking did. */
  showDone?: ShowDone
  /** The guide's question of her name (#926), on the first visit. */
  name?: ReactNode
  /** The Sessões waiting for their Como foi; without it, no "Mais em
   * Hoje" at the end. */
  toTell?: string
}

/** The home's list of her shows under the Finder's row of the Continuar
 * assistindo name (#2027): one heading per name on the page. */
const OWN_SHOWS = 'Suas séries'

function HomeShows({
  shows,
  showDone,
  unfinished = [],
}: {
  shows: ShowsView | null
  showDone?: ShowDone
  /** With the Finder's Continuar assistindo above, the list takes a name
   * of its own. */
  unfinished?: HomeProps['unfinished']
}) {
  const under = homeRows({ shelves: [], unfinished }).length > 0
  if (!shows || (shows.watching.length === 0 && !showDone)) return null
  return (
    <Suspense fallback={null}>
      <ShowProgress
        shows={shows}
        where="inicio"
        done={showDone}
        title={under ? OWN_SHOWS : undefined}
      />
    </Suspense>
  )
}

function HomeInstallInvite() {
  if (useInstallPath() === 'none') return null
  return (
    <Suspense fallback={null}>
      <InstallInvite />
    </Suspense>
  )
}

/** A card's page: a series' at the episode to watch. */
const continueHref = (film: HomeFilm) =>
  film.kind === 'show'
    ? titlePath(film.id, 'show') +
      (film.episode?.episode ? '#' + film.episode.episode : '')
    : filmPath(film.id)

/** Continuar assistindo, the Finder's row (#2027). */
function ContinueWatching({ unfinished = [] }: Pick<HomeProps, 'unfinished'>) {
  if (!unfinished.length) return null
  return (
    <Suspense fallback={null}>
      <ContinueRow
        unfinished={unfinished}
        href={continueHref}
        labels={REMOVE_CONTINUE}
        onRemove={(film) => removeFromContinue({ ...film, film: film.id })}
      />
    </Suspense>
  )
}

/** The home page, for the Dono who is logged in. `shelves` come later
 * than the rest, or with it when the server waited for them; without
 * them, no row. */
export function Home({
  fractions = {},
  home,
  shelves,
  loadShelf,
  shows = null,
  unfinished,
  showDone,
  name,
  toTell,
}: HomeProps) {
  const setup = home.setup
  const continuing = <ContinueWatching unfinished={unfinished} />
  const showRow = (
    <HomeShows shows={shows} showDone={showDone} unfinished={unfinished} />
  )
  // A Dono with a Sessão is past the start: the guide is for a new account.
  if (setup !== null && home.latest === null && isFirstVisit(setup))
    return (
      <FirstVisit home={home} setup={setup} name={name}>
        {continuing}
        {showRow}
      </FirstVisit>
    )
  const told = setup === null || hasNotas(setup)
  const tonight = tonightOf(home)
  return (
    <>
      <main className="mx-auto flex w-full max-w-page min-w-0 flex-col overflow-x-clip gap-8 bg-canvas px-4 pt-6 pb-2 font-ui text-fg min-[900px]:max-w-wide min-[900px]:pt-10">
        <HomeStaleSessions home={home} />
        {tonight && (
          <TonightSession
            session={tonight.session}
            person={home.person}
            today={tonight.today}
          />
        )}
        <Ask another={tonight !== null} />
        {continuing}
        {shelves && (
          <PlaybackFractions value={fractions}>
            <HomeShelvesRows
              shelves={shelves}
              goal={setup && { ratings: setup.ratings, needed: setup.needed }}
              few={setup?.fewRatings ?? false}
              load={loadShelf}
            />
          </PlaybackFractions>
        )}
        {/* Tonight's card above already shows it (#1417). */}
        {!tonight && <LatestOrNone home={home} />}
        {showRow}
        <HomeInstallInvite />
      </main>
      {toTell !== undefined && <TodayMore toTell={told ? toTell : null} />}
    </>
  )
}

const { today } = TAB_LANDINGS
/** The end of Hoje (the home): the Sessões no card there leads to. */
function TodayMore({
  toTell,
}: {
  /** The Sessões waiting for their Como foi; null leaves "Para contar"
   * out, for a Dono with no Nota yet (#1109). */
  toTell: string | null
}) {
  return (
    <div className="bg-canvas font-ui">
      <div className="mx-auto max-w-page px-4 py-6">
        <LinkList
          title={today.title}
          items={[
            { href: '/sessoes', ...today.sessions },
            ...(toTell === null ? [] : [{ href: toTell, ...today.toTell }]),
          ]}
        />
      </div>
    </div>
  )
}
