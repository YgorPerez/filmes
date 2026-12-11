import type { RequestCount } from '#/content/request-count'
import { cx } from './ds/cx'
import { Icon } from './ds/icons'
import { listSizeOf } from './discovery-steps'
import { LIVE_COUNT, nounOf } from './live-count.copy'
import type { StepScreenId } from './request-step-lines'
import { REQUEST_STEPS } from './request-steps.copy'
import { useLiveCount } from './use-live-count'

// Pedir filme's live count (#1634, map #1503): under each step that
// narrows the list, and on the Resumo, how many films pass with what is
// set so far, and the warning when few do, with the steps to loosen. It
// came back from the Ajustar sheet (#1424) that the steps (#1531) took
// away. No spinner: the last count stays, in italics, while the next comes.
// Without the JavaScript there is no count.

/** Under this many, the list is short whatever it asks: the count is a
 * bound (the Restrições it cannot read take more out). */
export const FEW_FLOOR = 20

/** The screens that show the count: the steps that narrow, the Resumo. */
const COUNTED_SCREENS: readonly StepScreenId[] = [
  'clima',
  'parecido',
  'tempo',
  'onde',
  'limites',
  'genero',
  'origem',
  'tags',
  'resumo',
]

/** The warning of few: how many, and the steps set to loosen. */
function Few({
  count,
  total,
  asked,
  show,
}: {
  count: RequestCount
  total: number
  asked: number
  show: boolean
}) {
  const steps = count.narrowing.map((step) => REQUEST_STEPS.steps[step].line)
  return (
    <p className="flex items-start gap-2.5 rounded-md border border-error bg-raised px-3.5 py-3 text-body-m text-pretty text-fg">
      <Icon name="alert" size={20} className="mt-px shrink-0 text-error" />
      <span className="min-w-0">
        {LIVE_COUNT.few(total, asked, nounOf(show))}
        {LIVE_COUNT.loosen(steps)}
      </span>
    </p>
  )
}

/** The count's line: "312 filmes passam, sem contar a duração", the
 * warning under it when few pass, or that it could not count. Nothing
 * before the first answer. */
export function LiveCount({
  count,
  stale,
  asked,
  show,
}: {
  /** The last answer; null before the first. */
  count: RequestCount | null
  /** The form changed since that answer: the line goes italic. */
  stale: boolean
  /** How many films the list asks. */
  asked: number
  /** Séries de TV: the line counts series. */
  show: boolean
}) {
  const total = count?.total ?? null
  return (
    <div
      aria-live="polite"
      aria-busy={stale}
      className={cx(
        'flex flex-col gap-sm',
        // In italics, not faded: faded text fails the contrast check.
        stale && 'italic',
      )}
    >
      {count !== null && (
        <p className="text-meta text-fg-2">
          {total === null
            ? LIVE_COUNT.unknown
            : `${LIVE_COUNT.passing(total, nounOf(show))}${LIVE_COUNT.without(count.uncounted)}.`}
        </p>
      )}
      {count !== null &&
        total !== null &&
        (total < asked || total < FEW_FLOOR) && (
          <Few count={count} total={total} asked={asked} show={show} />
        )}
    </div>
  )
}

/** The count of the form as `data` holds it, on the screens that show it.
 * Editar o pedido (#1640) asks its own `path` and says the Session's kind
 * (`show`), which its form does not post. */
export function StepCount({
  screen,
  data,
  path,
  show,
}: {
  screen: StepScreenId
  data: FormData | null
  path?: string
  show?: boolean
}) {
  const on = COUNTED_SCREENS.includes(screen)
  const { count, stale } = useLiveCount(data, on, path)
  if (!on) return null
  return (
    <LiveCount
      count={count}
      stale={stale}
      asked={listSizeOf(data)}
      show={show ?? data?.get('tipo') === 'serie'}
    />
  )
}
