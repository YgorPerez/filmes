import {
  askTvCode,
  dropTvCode,
  shownCode,
  startTvCode,
  tvServices,
  type TvCode,
} from '#/platform/finder-services'
import type { AppVisitor } from '#/platform/connected-service'

// The connected services on the TV (#4231). A TV is nobody's (ADR 0021), so it does nothing here by the profile it has open:
// she confirms it on her own Conta, on the site, as for the Link da Casa, and that approval alone opens these steps. It says
// what is connected and shows the code of a service that gives one. No password, no undo and no name of a title passes here.

/** What an approval keeps of them. */
export type ServiceSteps = { serviceCode?: TvCode | undefined }

const STEPS = ['servico-lista', 'servico-codigo', 'servico-espera'] as const
export type ServiceStep = (typeof STEPS)[number]
export const isServiceStep = (action: unknown): action is ServiceStep =>
  (STEPS as readonly unknown[]).includes(action)

/** How long the approval lasts while a code waits for her. */
const SPARE_MS = 30_000

/** The answer to one step; null for what the approval does not open. The code
 * itself never leaves without her approval still standing (`live`). */
export async function serviceStep(
  entry: ServiceSteps & { expires: number; fresh?: () => boolean },
  visitor: AppVisitor,
  body: Readonly<Record<string, unknown>>,
  now: () => number,
): Promise<object | null> {
  if (body.action === 'servico-espera') {
    const code = entry.serviceCode
    if (!code) return null
    const state = await askTvCode(visitor, code, now())
    if (state !== 'waiting' && entry.serviceCode === code)
      entry.serviceCode = undefined
    return (await visitor.live()) ? { state, every: code.every } : null
  }
  if (!entry.fresh?.()) return null
  if (body.action === 'servico-lista') {
    const page = await tvServices(visitor)
    return (await visitor.live()) ? page : null
  }
  endCode(entry, visitor)
  const code = await startTvCode(visitor, body.service, now())
  if (!(await visitor.live())) {
    if (code) dropTvCode(visitor, code)
    return null
  }
  if (!code) return { code: null }
  entry.serviceCode = code
  const shown = shownCode(code, code.every)
  entry.expires = Math.max(entry.expires, now() + shown.left + SPARE_MS)
  return { code: shown }
}

/** She left: a yes that comes later connects nothing. */
export function endCode(
  entry: ServiceSteps,
  identity: Pick<AppVisitor, 'person' | 'email'>,
) {
  if (entry.serviceCode) dropTvCode(identity, entry.serviceCode)
  entry.serviceCode = undefined
}
