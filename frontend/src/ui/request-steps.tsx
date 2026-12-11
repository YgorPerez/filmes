import { useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { buttonClass } from './ds/button-class'
import { cx } from './ds/cx'
import { Icon } from './ds/icons'
import { useHydrated } from './kit/fetch-form'
import { REQUEST_STEPS } from './request-steps.copy'
import {
  STEPS,
  nextOf,
  previousOf,
  type Step,
  type StepScreenId,
} from './request-step-lines'

// The screens of Pedir filme step by step (#1480, map #1209): a question
// per screen with "Passo N de 7", the summary after the last, and the way
// between them. The screen lives in the address (`?passo=`), so the
// browser's back goes back one step; in a story or a test, with no router,
// it lives in the page. It needs the JavaScript: before it, the screen the
// page came on is all there is (a deliberate exception, AGENTS.md).

const order = (screen: StepScreenId) =>
  screen === 'resumo' ? STEPS.length : STEPS.indexOf(screen)

/** Where the flow is, and the way to another screen. `asked` is the
 * address's screen (null with none), `start` the one the page opens on. */
export function useStepFlow(asked: StepScreenId | null, start: StepScreenId) {
  const router = useRouter({ warn: false }) as
    | ReturnType<typeof useRouter>
    | undefined
  const [local, setLocal] = useState(asked ?? start)
  const screen = router ? (asked ?? start) : local
  const [seen, setSeen] = useState(screen)
  const [direction, setDirection] = useState<'forward' | 'back' | null>(null)
  if (seen !== screen) {
    setDirection(order(screen) < order(seen) ? 'back' : 'forward')
    setSeen(screen)
  }
  const go = (to: StepScreenId) => {
    if (to === screen) return
    setLocal(to)
    if (!router) return
    const params = new URLSearchParams(window.location.search)
    params.set('passo', to)
    void router.navigate({
      href: `${window.location.pathname}?${params.toString()}`,
      resetScroll: true,
    })
  }
  useFocusOnMove(screen)
  return {
    screen,
    direction,
    go,
    next: () => {
      const to = nextOf(screen)
      if (to) go(to)
    },
    back: () => {
      const to = previousOf(screen)
      if (to) go(to)
    },
  }
}

export type StepFlow = ReturnType<typeof useStepFlow>

/** A screen's question takes the focus once she moves to it, so the
 * screen reader starts there; never on the page's first screen. */
function useFocusOnMove(screen: StepScreenId) {
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    document.getElementById(titleId(screen))?.focus({ preventScroll: true })
  }, [screen])
}

const titleId = (screen: StepScreenId) => `passo-${screen}-titulo`

/** Where Pedir filme's Resumo posts its form as it opens (#1583). */
export const PREPARE_PATH = '/sessoes/nova/preparar'

/** Each time the Resumo opens, its form goes to the server, which computes
 * the Recomendação its Recomendar would open and writes nothing (#1583):
 * Recomendar then takes that list instead of waiting for one. A step she
 * changed is another request, which the Resumo asks again on its way back.
 * Nothing waits on the answer, and a failure only leaves Recomendar to
 * compute, as before. */
export function usePrepareOnSummary(screen: StepScreenId) {
  useEffect(() => {
    if (screen !== 'resumo') return
    const form = document.getElementById('passo-resumo')?.closest('form')
    if (!form) return
    fetch(PREPARE_PATH, { method: 'POST', body: new FormData(form) }).catch(
      () => undefined,
    )
  }, [screen])
}

/** The place of a screen: seven marks, those done in velvet. */
function Progress({ n }: { n: number }) {
  return (
    <div aria-hidden="true" className="flex gap-1">
      {STEPS.map((step, index) => (
        <span
          key={step}
          className={cx(
            'h-1 flex-1 rounded-pill',
            index < n ? 'bg-brand' : 'bg-line',
          )}
        />
      ))}
    </div>
  )
}

/** A screen's head: its place, the question and the line under it. */
function StepHead({
  screen,
  title,
  lead,
}: {
  screen: StepScreenId
  title: string
  lead?: string
}) {
  const n = screen === 'resumo' ? STEPS.length : STEPS.indexOf(screen) + 1
  return (
    <header className="flex flex-col gap-sm">
      <p className="text-overline text-fg-2">
        {screen === 'resumo'
          ? REQUEST_STEPS.summaryPlace
          : REQUEST_STEPS.place(n, STEPS.length)}
      </p>
      <Progress n={n} />
      <h1
        id={titleId(screen)}
        tabIndex={-1}
        className="mt-xs text-display text-balance font-stretch-condensed focus:outline-none"
      >
        {title}
      </h1>
      {lead && <p className="text-body-m text-pretty text-fg-2">{lead}</p>}
    </header>
  )
}

/** Empties what a step holds, as a tap would: each box unchecked (but
 * one on by default, inside `data-step-on`, which is checked), each
 * group of choices on its empty one (or its first), each field cleared,
 * and the step's own "tanto faz" pressed. */
function clearIn(box: HTMLElement) {
  for (const any of box.querySelectorAll<HTMLElement>('[data-step-any]'))
    any.click()
  const groups = new Map<string, HTMLInputElement[]>()
  for (const input of box.querySelectorAll('input')) {
    if (input.type === 'hidden') continue
    if (input.type === 'checkbox') {
      const on = input.closest('[data-step-on]') !== null
      if (input.checked !== on) input.click()
    } else if (input.type === 'radio') {
      groups.set(input.name, [...(groups.get(input.name) ?? []), input])
    } else if (input.value !== '') {
      setValue(input, '')
    }
  }
  for (const radios of groups.values()) {
    const empty = radios.find((r) => r.value === '') ?? radios[0]
    if (empty && !empty.checked) empty.click()
  }
  for (const select of box.querySelectorAll('select')) {
    if (select.value === '') continue
    select.value = ''
    select.dispatchEvent(new Event('change', { bubbles: true }))
  }
}

/** Writes a field's value as a typing would, for React and the form. */
function setValue(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value',
  )?.set?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

/** One step's screen: the head, its fields, and "Tanto faz", which empties
 * them and goes on. Every screen is in the form at once, the others
 * hidden, so each field posts wherever she is; the one shown comes in
 * with the step's move (`.step-screen`, reduced motion: none). */
export function StepScreen({
  id,
  flow,
  title,
  lead,
  onAny,
  any = true,
  children,
}: {
  id: StepScreenId
  flow: Pick<StepFlow, 'screen' | 'direction' | 'next'>
  title: string
  lead?: string
  /** What "Tanto faz" empties besides the fields (the films taken). */
  onAny?: () => void
  /** Whether the step has "Tanto faz": not Quem (#1504), nor a step she
   * cannot change (Editar o pedido's kind, #1481). */
  any?: boolean
  children: ReactNode
}) {
  const box = useRef<HTMLElement>(null)
  return (
    <section
      ref={box}
      id={`passo-${id}`}
      hidden={flow.screen !== id}
      aria-labelledby={titleId(id)}
      data-direction={flow.direction ?? undefined}
      className="step-screen flex flex-col gap-xl"
    >
      <StepHead screen={id} title={title} lead={lead} />
      {children}
      {id !== 'resumo' && any && (
        <button
          type="button"
          onClick={() => {
            if (box.current) clearIn(box.current)
            onAny?.()
            flow.next()
          }}
          className={buttonClass({
            variant: 'secondary',
            className: 'self-start',
          })}
        >
          {REQUEST_STEPS.any}
        </button>
      )}
    </section>
  )
}

/** The summary: a line per step, what she asked or "tanto faz", each a
 * button back to its step. */
export function StepSummary({
  lines,
  onGo,
}: {
  lines: Readonly<Record<Step, string | null>>
  onGo: (step: Step) => void
}) {
  const { steps, summary, any } = REQUEST_STEPS
  return (
    <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-md border border-line bg-raised">
      {STEPS.map((step) => {
        const value = lines[step]
        return (
          <li key={step}>
            <button
              type="button"
              onClick={() => onGo(step)}
              aria-label={summary.change(steps[step].line, value ?? any)}
              className="flex min-h-13 w-full cursor-pointer items-center gap-md px-4 py-3 text-left hover:bg-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink"
            >
              <span className="w-20 shrink-0 text-meta text-fg-2">
                {steps[step].line}
              </span>
              <span
                className={cx(
                  'min-w-0 flex-1 text-pretty',
                  value === null ? 'text-fg-2' : 'font-semibold text-fg',
                )}
              >
                {value ?? any.toLowerCase()}
              </span>
              <Icon
                name="chevronRight"
                size={20}
                className="shrink-0 text-fg-2"
              />
            </button>
          </li>
        )
      })}
    </ul>
  )
}

/** The bar's ways on a step: Recomendar já (the form's submit, as the
 * summary's Recomendar: one way to open the Session) and Continuar, which
 * waits for the JavaScript that moves the steps. */
export function StepNav({
  flow,
  now,
}: {
  flow: Pick<StepFlow, 'screen' | 'next'>
  /** Recomendar já, the form's submit button. */
  now: ReactNode
}) {
  const hydrated = useHydrated()
  return (
    <div className="flex flex-wrap items-center justify-end gap-sm">
      {now}
      <button
        type="button"
        disabled={!hydrated}
        onClick={flow.next}
        className={buttonClass({ variant: 'primary' })}
      >
        {flow.screen === STEPS[STEPS.length - 1]
          ? REQUEST_STEPS.toSummary
          : REQUEST_STEPS.next}
      </button>
    </div>
  )
}

/** The way back of a step's screen, where the page's back link is. */
export function StepBack({ flow }: { flow: Pick<StepFlow, 'back'> }) {
  return (
    <button
      type="button"
      onClick={flow.back}
      className="-ml-2 inline-flex min-h-11 cursor-pointer items-center gap-1 self-start rounded-sm px-2 text-control-m text-brand-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
    >
      <Icon name="back" size={20} />
      {REQUEST_STEPS.back}
    </button>
  )
}
