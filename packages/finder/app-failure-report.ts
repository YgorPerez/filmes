import { errorFacts } from './error-facts.ts'
import type { Failure, FailureReceiver, PageFailure } from './failure-report.ts'

// The app's screens and their Relatórios de falha (#2930), the site's web-failure-report.ts. The native `falha`
// (FailureReports.kt) has the login and says what the device is; it always answers, so a report never signs her out.

type Call = (action: string, body: string) => Promise<string>
type Watchers = readonly string[]

/** What leaves of `failure`: an error says its kind and place, never its
 * message (#2929). */
function told(failure: Failure | PageFailure) {
  if (!('error' in failure)) return failure
  const { error, ...said } = failure
  return { ...said, ...errorFacts(error) }
}

/** The JS side's one sender. `guest` says whether a Link da Sessão is open:
 * who opened it has no name. */
export function appFailures(call: Call, guest: () => boolean) {
  const ask = async (watchers: Watchers, report?: Failure | PageFailure) =>
    JSON.parse(
      await call(
        'falha',
        JSON.stringify({
          guest: guest(),
          watchers,
          report: report && told(report),
        }),
      ),
    ) as { automatic?: unknown; sent?: 'sent' | 'refused' | 'later' }
  const leaves = async (watchers: Watchers) =>
    (await ask(watchers)).automatic === true
  /** What she asked to send, whatever her switch says; `later` when it did
   * not reach the server. */
  const sendNow = async (failure: Failure | PageFailure, watchers: Watchers) =>
    (await ask(watchers, failure)).sent ?? 'later'
  const send = async (failure: Failure | PageFailure, watchers: Watchers) => {
    if (await leaves(watchers)) await sendNow(failure, watchers)
  }
  return {
    leaves,
    sendNow,
    send: (failure, watchers) =>
      void send(failure, watchers).catch(() => undefined),
  } satisfies FailureReceiver & Record<string, unknown>
}

/** How the reports of a Conta stand (#2925): sent on their own or not, and
 * the strip about the policy she still has to see or to close. */
export type FailureReports = { automatic: boolean; notice?: 'new' | 'shown' }

/** Reads them for the profile in use, or changes them first; null for a
 * profile without a Conta, which has no switch. */
export async function failureReports(
  request: (action: string, body: Record<string, unknown>) => Promise<unknown>,
  person: string,
  change: { automatic?: boolean; notice?: 'shown' | 'closed' } = {},
) {
  const { reports } = (await request('relatorios', { person, ...change })) as {
    reports: { automatic: boolean; notice?: unknown } | null
  }
  if (!reports) return null
  const { automatic, notice } = reports
  return {
    automatic,
    notice: notice === 'new' || notice === 'shown' ? notice : undefined,
  } satisfies FailureReports
}
