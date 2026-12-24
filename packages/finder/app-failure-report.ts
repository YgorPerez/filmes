import type { AppPlace } from './app-errors.ts'
import { errorFacts } from './error-facts.ts'
import type { Failure, FailureReceiver, PageFailure } from './failure-report.ts'
import { routePlace } from './routes.ts'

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
    ) as { automatic?: unknown }
  const leaves = async (watchers: Watchers) =>
    (await ask(watchers)).automatic === true
  return {
    leaves,
    // The device asks whether it may, and keeps one that did not arrive.
    send: (failure, watchers) =>
      void ask(watchers, failure).catch(() => undefined),
  } satisfies FailureReceiver
}

/** "Relatar problema" (#2931) of the page she is on. The sheet is the
 * device's own (ReportSheet.kt), the same the player opens, so it can take a
 * picture of the page under it. `child`: one only the page knows, on a Link
 * da Sessão. `secret`: the page shows the Casa's password or its link
 * (#3206), or is not the one she reports, so the sheet takes no picture of
 * it. */
export function reportPage(
  call: Call,
  { route, film, watchers, guest }: AppPlace,
  said: { title?: string; child?: boolean; secret?: boolean } = {},
) {
  const report: Failure = { operation: 'page', code: 'reported', route, film }
  void call(
    'relatar',
    JSON.stringify({ guest, watchers, report, ...said }),
  ).catch(() => undefined)
}

/** Você and every page under it, the Downloads she opens there included. */
const UNDER_YOU = /^\/(?:voce|downloads)(?:\/|$)/

/** On the TV "Relatar problema" is a row of Você (#3424), so what she reports
 * from there is the page she was on before: the report says that one, and
 * takes no picture of Você. `owner` is the profile in use, whose pages these
 * are; none outside one, where a report is about the page she is on. */
export function pageBeforeYou() {
  let before: { owner: string; path: string; title?: string } | undefined
  return {
    /** The page on the screen; no `path` while one is on its way. */
    see(owner: string | undefined, path?: string, title?: string) {
      if (owner !== before?.owner) before = undefined
      if (owner && path && !UNDER_YOU.test(path))
        before = { owner, path, title }
    },
    /** What a report sent from `place` says. */
    reported(owner: string | undefined, place: AppPlace, title?: string) {
      if (!owner || !UNDER_YOU.test(place.route ?? '')) return { place, title }
      const left = before?.owner === owner ? before : undefined
      return {
        place: left ? { ...place, ...routePlace(left.path) } : place,
        title: left?.title,
        secret: true,
      }
    },
  }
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
