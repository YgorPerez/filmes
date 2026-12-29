import { bundleStack, type AppPlace } from './app-errors.ts'
import { isOnline } from './connection.ts'
import { errorFacts } from './error-facts.ts'
import {
  reportFailure,
  type Failure,
  type FailureReceiver,
  type PageFailure,
} from './failure-report.ts'
import { routePlace } from './routes.ts'

// The app's screens and their Relatórios de falha (#2930), the site's web-failure-report.ts. The native `falha`
// (FailureReports.kt) has the login and says what the device is; it always answers, so a report never signs her out.

type Call = (action: string, body: string) => Promise<string>
type Watchers = readonly string[]
type Request = (
  action: string,
  body: Record<string, unknown>,
) => Promise<unknown>

/** What leaves of `failure`: an error says its kind and its lines in
 * `bundle`, never its message (#2929). The name it was given goes over that
 * kind (#5282). */
function told(failure: Failure | PageFailure, bundle: string) {
  if (!('error' in failure)) return failure
  const { error, ...said } = failure
  const facts = errorFacts(error, (from) => bundleStack(from, bundle))
  return { ...said, ...facts, code: said.code ?? facts.code }
}

const IMPORT_REFUSALS = [
  'picker',
  'file',
  'anime_json',
  'anime_gzip',
  'anime_xml',
  'anime_large',
] as const

// Picker exceptions can quote private file contents. Only native refusal codes leave.
export function reportImportFailure(error: unknown) {
  const code = error instanceof Object && 'code' in error ? error.code : null
  const known = IMPORT_REFUSALS.find((refusal) => refusal === code)
  if (known) reportFailure({ operation: 'action', code: known })
  return known
}

/** The JS side's one sender. `guest` says whether a Link da Sessão is open:
 * who opened it has no name. `bundle` names the JavaScript running, and
 * `hidden` says whether the app is behind another or behind its player. */
export function appFailures(
  call: Call,
  guest: () => boolean,
  bundle: string,
  hidden: () => boolean = () => false,
) {
  const ask = async (watchers: Watchers, report?: Failure | PageFailure) =>
    JSON.parse(
      await call(
        'falha',
        JSON.stringify({
          guest: guest(),
          watchers,
          report: report && told(report, bundle),
        }),
      ),
    ) as { automatic?: unknown }
  const leaves = async (watchers: Watchers) =>
    (await ask(watchers)).automatic === true
  return {
    leaves,
    // The device asks whether it may, and keeps one that did not arrive.
    send: (failure, watchers) => {
      const how =
        failure.operation === 'playback'
          ? undefined
          : { hidden: hidden(), offline: !isOnline() }
      void ask(watchers, { ...failure, ...how }).catch(() => undefined)
    },
  } satisfies FailureReceiver
}

/** Only fixed device codes may cross the bridge. Other errors can put
 * private text in their code as well as their message. */
export function deviceReason(error: unknown, operation: 'page' | 'action') {
  const { code } = (error ?? {}) as { code?: unknown }
  if (code === 'timeout' || code === 'offline' || code === 'refused')
    return code
  if (
    operation === 'action' &&
    (code === 'pair' || code === 'locked' || code === 'missing')
  )
    return code
  return 'unknown'
}

/** Reports what failed where no page says it. `step` is what was being done;
 * the device rejects with a code of its own, such as `timeout`, which goes
 * with it. */
export function actionFailed(step: string, error: unknown, watchers: Watchers) {
  const reason = deviceReason(error, 'action')
  reportFailure(
    { operation: 'action', error, steps: [{ step, ago: 0, reason }] },
    watchers,
  )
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
  request: Request,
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

/** The Faixa da Política was on her screen: only then may her reports leave.
 * Says whether the site kept it. */
export const failureNoticeShown = (request: Request, person: string) =>
  failureReports(request, person, { notice: 'shown' }).then(
    () => true,
    // Why is not told: until the site keeps this, no report of hers may
    // leave. The strip is still new, and says so again the next time.
    () => false,
  )

/** "Entendi", or on her way to the switch. Not closed on the site, the strip
 * is back on the next reading. */
export const closeFailureNotice = (request: Request, person: string) =>
  void failureReports(request, person, { notice: 'closed' }).catch((error) => {
    // With no connection there is nothing wrong to report.
    if (isOnline()) actionFailed('close_failure_notice', error, [person])
  })
