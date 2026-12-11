import { useEffect, useState, type ReactNode } from 'react'
import type { BillboardReaction } from '@filmes/engine'
import { importsPath, RATINGS_PATH } from '#/content/paths'
import { IMPORT_SOURCES, sourcePath } from '#/content/imports-search'
import { RATING_MODE_PATH } from '#/content/gallery-rating'
import { feedbackPath, sessionPath } from '#/content/session-paths'
import type { LatestSession, SetupView } from '#/platform/setup-guide'
import { buttonClass, PAGE_ACTION } from './ds/button-class'
import { Icon as DsIcon } from './ds/icons'
import { HOME } from './home.copy'
import { CHOSEN } from './billboard-chosen.copy'
import { PostForm } from './kit/post-form'
import { useHydrated } from './kit/fetch-form'
import {
  guideSteps,
  homeSteps,
  isSkipped,
  stateOf,
  type GuideStep,
} from './setup-steps'
import { KitIcon as Icon } from './kit/icon'
import { buttonVariants } from './session-actions'
import { TmdbImage } from './kit/tmdb-image'
import { BusyLabel } from './kit/busy-label'

// The home's parts in the Sala de cinema (DESIGN.md, #991): the question
// and the screen's one velvet button, "Pedir filme"; the latest Sessão as
// a short list of its films, or once counted, a card with what they saw
// and how it went (#1459); and the setup guide while a step is pending.
// The guide is never in the way of asking for a film.

// --- the request ---------------------------------------------------------------

/** The page's title, what a request gives back, and "Pedir filme", the
 * one velvet button, full width under the thumb, the one way in: the
 * Dica's link went with the step-by-step flow (#1480). With tonight's Sessão above (#1417), the velvet is its way
 * back, and this one is an outline "Pedir outra lista". */
export function Ask({ another = false }: { another?: boolean }) {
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
      <a
        href={NEW_SESSION}
        className={buttonClass({
          variant: another ? 'secondary' : 'primary',
          size: 'lg',
          className: PAGE_ACTION,
        })}
      >
        <DsIcon name="plus" size={20} />
        {another ? HOME.requestAnother : HOME.request}
      </a>
    </section>
  )
}

const NEW_SESSION = '/sessoes/nova'

/** Nova Sessão filled as Sessão `id` was asked. */
const repeatPath = (id: string) =>
  `${NEW_SESSION}?${new URLSearchParams({ repetir: id })}`

/** Before the first Sessão: where it will show. */
export function NoSession() {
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
export function TonightSession({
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
      <a
        href={sessionPath(s.id)}
        className={buttonClass({ size: 'lg', className: PAGE_ACTION })}
      >
        {latest.back}
      </a>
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
      <a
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
      </a>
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
export function Latest({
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
      <a
        href={sessionPath(s.id)}
        className="flex min-h-11 flex-col justify-center rounded-sm text-fg no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
      >
        <h2 id="ultima-sessao" className="text-title-m">
          {tonight ? latest.tonight : latest.title}
        </h2>
        <span className="text-caption text-fg-2">
          {latest.when(s.date, today, who)}
        </span>
      </a>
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
      <a
        href={sessionPath(s.id)}
        className={buttonClass({
          variant: 'secondary',
          className: 'self-start',
        })}
      >
        {latest.see}
      </a>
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
          {CHOSEN.reactionLine(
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
      <a
        href={sessionPath(s.id)}
        className={buttonClass({
          variant: 'secondary',
          className: 'self-start',
        })}
      >
        {latest.back}
      </a>
    )
  return (
    <div className="flex flex-col items-start gap-2 rounded-md border border-line bg-raised p-4">
      <p className="text-title-s">{latest.open}</p>
      <p className="text-body-m text-pretty text-fg-2">{latest.openText}</p>
      <a
        href={feedbackPath(s.id)}
        className={buttonClass({ variant: 'secondary', className: 'mt-1' })}
      >
        {latest.feedback}
      </a>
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
    <a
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
    </a>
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
      {state === 'done' ? <Icon name="check" className="size-4" /> : n}
    </span>
  )
}

function Skip({ step }: { step: GuideStep['step'] }) {
  const { guide } = HOME
  return (
    <PostForm action="/inicio/pular">
      {(skipping) => (
        <>
          <input type="hidden" name="passo" value={step} />
          <button
            type="submit"
            aria-label={
              skipping ? undefined : guide.skipLabel(guide.steps[step].name)
            }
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
    </PostForm>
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
        <Icon name={state === 'copied' ? 'check' : 'copy'} className="size-4" />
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

/** Where her Notas get done: below the ruler's minimum, the Galeria's
 * rating mode (#571); else the rating screen. `lead`: the page's one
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
    <a
      href={fewRatings ? RATING_MODE_PATH : RATINGS_PATH}
      className={
        lead
          ? buttonClass({ size: 'lg', className: PAGE_ACTION })
          : buttonVariants({ variant: 'option' })
      }
    >
      {fewRatings ? taste.ratingMode : taste.rate}
    </a>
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
      <a
        href={importsPath(person, true)}
        className={buttonVariants({ variant: 'option' })}
      >
        {taste.import}
      </a>
    </>
  )
}

/** The first visit's "Traga o seu gosto" (#1512): every source the
 * import reads as its own card, each opening its row of the import page,
 * then, for whoever uses none, the rating mode. */
function BringTaste({ person }: { person: string }) {
  const { bring } = HOME.guide.steps.taste
  const imports = importsPath(person, true)
  return (
    <>
      <ul
        aria-label={bring.sourcesLabel}
        className="grid grid-cols-2 gap-xs min-[560px]:grid-cols-3"
      >
        {IMPORT_SOURCES.map((source) => {
          const { name, hint } = bring.sources[source]
          return (
            <li key={source} className="flex">
              <a
                href={sourcePath(imports, source)}
                className="flex min-h-14 w-full flex-col justify-center gap-2xs rounded-md border border-line px-md py-sm text-fg no-underline transition-[background-color] duration-(--duration-state) hover:bg-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
              >
                <span className="text-title-s">{name}</span>
                <span className="text-caption text-pretty text-fg-2">
                  {hint}
                </span>
              </a>
            </li>
          )
        })}
      </ul>
      <p className="text-body-m text-pretty text-fg-2">{bring.orRate}</p>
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
      <BringTaste person={person} />
      <div className="flex flex-wrap items-center gap-xs">
        <RateLink fewRatings={fewRatings} lead />
        {skip && <Skip step="taste" />}
      </div>
    </>
  ) : step.step === 'taste' ? (
    <>
      <Counter ratings={ratings} needed={needed} />
      <div className="flex flex-wrap items-center gap-xs">
        <TasteActions person={person} fewRatings={fewRatings} />
        {skip && <Skip step="taste" />}
      </div>
    </>
  ) : (
    <>
      {mcpUrl && <ConnectorBody url={mcpUrl} />}
      <div className="flex flex-wrap items-center gap-xs">
        {mcpUrl && <CopyAddress url={mcpUrl} label={HOME.guide.copyAddress} />}
        {skip && <Skip step="connector" />}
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
export function Guide({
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
    : homeSteps(setup).filter((s) => stateOf(s) === 'pending')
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
