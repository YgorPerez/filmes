import { AppLink } from './ds/button'
import { setupSkipSubmit } from '#/content/people-mutations'
import { useEffect, useState, type ReactNode, Suspense, lazy } from 'react'

import { importsPath } from '#/content/paths'
import { RATING_MODE_PATH } from '#/content/gallery-search'
import type { GuideSetup } from './home'
import { buttonClass, PAGE_ACTION } from './ds/button-class'
import {
  HOME,
  BRING_TASTE,
  guideSteps,
  homeSteps,
  isSkipped,
  setupState,
  type GuideStep,
  buttonVariants,
} from './session-actions'

import { ValidatedForm, useHydrated } from './post-form'
import { InlineIcon } from './ds/icons'

import { BusyLabel } from './ds/button'

const BringTasteSources = import.meta.env.SSR
  ? (await import('./install-sheet')).BringTasteSources
  : lazy(async () => ({
      default: (await import('./install-sheet')).BringTasteSources,
    }))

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
export function Guide({
  setup,
  person,
  mcpUrl,
  name,
}: {
  setup: GuideSetup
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
  setup: GuideSetup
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
