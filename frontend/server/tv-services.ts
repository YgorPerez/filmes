import {
  askTvCode,
  dropTvCode,
  shownCode,
  startTvCode,
  tvServices,
  type TvCode,
} from '#/platform/finder-services'
import type { ServiceId } from '@filmes/engine/service-ids'
import type {
  TvCodeState,
  TvServices,
} from '@filmes/finder/service-connections'
import type { AppVisitor } from '#/platform/connected-service'

// The connected services on the TV (#4231). A TV is nobody's (ADR 0021), so it does nothing here by the profile it has open:
// she confirms it on her own Conta, on the site, as for the Link da Casa, and that approval alone opens these steps. It says
// what is connected and shows the code of a service that gives one. No password, no undo and no name of a title passes here.

/** A code on the screen. She types it elsewhere, which may take longer than an approval lasts, so it has an end and a grant of
 * its own. They open its questions and nothing else. */
type CodeWait = {
  code: TvCode
  until: number
  live?: Live | undefined
  /** The question on its way, which a TV that gave up on it asks again; then
   * her yes, which the TV may have lost, until the code's end. */
  asked?: Promise<TvCodeState> | undefined
}
type Live = AppVisitor['live']

/** What an approval keeps of them. */
export type ServiceSteps = { serviceCode?: CodeWait | undefined }

const STEPS = ['servico-lista', 'servico-codigo', 'servico-espera'] as const
export type ServiceStep = (typeof STEPS)[number]
export const isServiceStep = (action: unknown): action is ServiceStep =>
  (STEPS as readonly unknown[]).includes(action)

/** Whether `action` is of a code that still waits: its question, or her
 * leaving, which ends it. */
export const isOfCode = (
  { serviceCode }: ServiceSteps,
  action: unknown,
  now: number,
) =>
  (action === 'servico-espera' || action === 'exit') &&
  serviceCode !== undefined &&
  serviceCode.until > now

/** The answer to one step; null for what the approval does not open. The code
 * itself never leaves without her approval still standing (`live`). `grant`:
 * her approval once more, for as long as `active` says. */
export async function serviceStep(
  entry: ServiceSteps & { fresh?: () => boolean },
  visitor: AppVisitor,
  body: Readonly<Record<string, unknown>>,
  now: () => number,
  grant: (active: () => boolean) => Promise<Live | null>,
): Promise<object | null> {
  if (body.action === 'servico-espera') return codeStep(entry, visitor, now)
  if (!entry.fresh?.() || !(await visitor.live())) return null
  if (body.action === 'servico-lista') {
    const page = await tvServices(visitor)
    return (await visitor.live()) ? page : null
  }
  endCode(entry, visitor)
  const code = await startTvCode(visitor, body.service, now())
  if (!code) return (await visitor.live()) ? { code: null } : null
  const shown = shownCode(code, code.every)
  const wait: CodeWait = { code, until: now() + shown.left }
  entry.serviceCode = wait
  wait.live =
    (await grant(() => entry.serviceCode === wait && wait.until > now())) ??
    undefined
  if (wait.live && (await visitor.live())) return { code: shown }
  dropTvCode(visitor, code)
  if (entry.serviceCode === wait) entry.serviceCode = undefined
  return null
}

/** Whether she said yes to the code. The yes brings the list as it is then:
 * by that time the approval may be too old to ask for it. */
async function codeStep(
  entry: ServiceSteps,
  { person, email }: AppVisitor,
  now: () => number,
) {
  const wait = entry.serviceCode
  const live = wait?.live
  if (!wait || !live || !(await live())) return null
  const visitor = { person, email, live }
  const said = await askOnce(wait, visitor, now())
  const page = said === 'connected' && (await tvServices(visitor))
  // She may have disconnected on the site since her yes.
  const gone = page && !isConnected(page, wait.code.service)
  const state = gone ? 'over' : said
  const holds = await live()
  if (state === 'over' && entry.serviceCode === wait)
    entry.serviceCode = undefined
  return holds
    ? { state, every: wait.code.every, ...(page && !gone && { page }) }
    : null
}

const isConnected = ({ services }: TvServices, service: ServiceId) =>
  services.some((view) => view.service === service && view.connected)

/** The service says yes to a code only once. */
async function askOnce(wait: CodeWait, visitor: AppVisitor, now: number) {
  const asked = (wait.asked ??= askTvCode(visitor, wait.code, now))
  let state: TvCodeState | undefined
  try {
    state = await asked
    return state
  } finally {
    if (state !== 'connected' && wait.asked === asked) wait.asked = undefined
  }
}

/** She left: a yes that comes later connects nothing. */
export function endCode(
  entry: ServiceSteps,
  identity: Pick<AppVisitor, 'person' | 'email'>,
) {
  if (entry.serviceCode) dropTvCode(identity, entry.serviceCode.code)
  entry.serviceCode = undefined
}
