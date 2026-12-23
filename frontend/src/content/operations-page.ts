import type { Failure, KeptReport } from '@filmes/engine'
import { createServerFn } from '@tanstack/react-start'
import { consultSql } from './operations'
import { requestContext } from '#/platform/form-post'
import { submit } from './form-fields'
import { ownerMiddleware, requireAdmin } from './owner'

// What the pages of Operações read. Their routes load this file in the loader: it goes in the `operations-pages`
// chunk (`vite.config.ts`), off the entry that every page loads. `operations.ts` is in the entry.

/** What `/operacoes` shows (`operationsPage`), with the console's answer
 * when the query has `sql`. Only an admin: the page gate does not protect
 * a server function. */
export const readOperationsPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: unknown) => {
    const query = data as { sql?: unknown } | undefined
    return { sql: consultSql(query?.sql) }
  })
  .handler(async ({ context, data }) => {
    requireAdmin(context.owner)
    const { appOperationsPage } = await import('#/platform/operations')
    return appOperationsPage(data.sql)
  })

/** The evaluation's progress, which the page reads again while it runs. */
export const readEvaluationPanel = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireAdmin(context.owner)
    const { appEvaluationPanel } = await import('#/platform/operations')
    return appEvaluationPanel()
  })

/** The replay of the Sessions (#553), which the page reads again while
 * it runs in the admin worker (#1032). */
export const readReplayJob = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireAdmin(context.owner)
    const { appReplayJob } = await import('#/platform/operations')
    return appReplayJob()
  })

/** Every Casa and whether it plays (#2610); null for anyone but an admin. */
export const readPlaybackHouseholds = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireAdmin(context.owner)
    const { appPlaybackHouseholds } = await import('#/platform/operations')
    return appPlaybackHouseholds()
  })

/** The open Denúncias; only an admin. */
export const readFlagsQueue = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireAdmin(context.owner)
    const { appFlagsQueue } = await import('#/platform/lists')
    return appFlagsQueue()
  })

/** The Falhas (#2927); null when they did not load. Only an admin: the
 * engine refuses anyone else on its own too. */
export const readFailures = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireAdmin(context.owner)
    const { appFailures } = await import('#/platform/operations')
    return appFailures()
  })

/** A number from an address; 0, which nothing has, for anything else. */
const numbered = (text: unknown) =>
  typeof text === 'string' && /^\d{1,15}$/.test(text) ? Number(text) : 0

/** One Falha with its reports, by its number; null when there is none. */
export const readFailure = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(numbered)
  .handler(async ({ context, data }) => {
    requireAdmin(context.owner)
    const { appFailure } = await import('#/platform/operations')
    return appFailure(data)
  })

/** One Relatório de falha by its number; null when there is none. */
export const readFailureReport = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(numbered)
  .handler(async ({ context, data }) => {
    requireAdmin(context.owner)
    const { appFailureReport } = await import('#/platform/operations')
    return appFailureReport(data)
  })

export const FAILURE_CLIENTS = { site: 'Site', phone: 'Celular', tv: 'TV' }

/** Where a Falha stands. */
export const failureState = ({ state, fixedIn }: Failure) =>
  ({
    new: 'Nova',
    investigating: 'Em análise',
    fixed: `Corrigida na versão ${fixedIn}`,
    not_repeated: 'Não deu para repetir',
    ignored: 'Ignorada',
    returned: `Voltou depois da versão ${fixedIn}`,
  })[state]

export const failureTimes = (n: number) => (n === 1 ? '1 vez' : `${n} vezes`)

/** Contas among the reports still kept. */
export const failureAccounts = (n: number) =>
  n === 1 ? '1 Conta em 30 dias' : `${n} Contas em 30 dias`

/** The first and the last version it was seen in. */
export const failureVersions = ({ firstVersion, lastVersion }: Failure) =>
  firstVersion === lastVersion
    ? firstVersion && `Versão ${firstVersion}`
    : `Da versão ${firstVersion} à ${lastVersion}`

/** Whose report it is when it is nobody's. */
export const NO_ACCOUNT = 'Sem Conta'

/** The title a report is about, with its episode: "Cidade de Vidro T1E2". */
export function failureTitle({ title, report }: KeptReport) {
  const { film, season, episode } = report
  const name = title?.title ?? film ?? 'Título desconhecido'
  return season === undefined || episode === undefined
    ? name
    : `${name} T${season}E${episode}`
}

type PlaybackToggle = { household: string; enabled: boolean } | null

/** The switch's fields: `casa` and `liberar` (`sim` or `nao`). */
function playbackToggleOf(form: FormData): PlaybackToggle {
  const household = form.get('casa')
  const enabled = form.get('liberar')
  return typeof household === 'string' &&
    (enabled === 'sim' || enabled === 'nao')
    ? { household, enabled: enabled === 'sim' }
    : null
}

const playbackToggleMutation = createServerFn({ method: 'POST' })
  .validator((data: PlaybackToggle) =>
    data &&
    typeof data.household === 'string' &&
    typeof data.enabled === 'boolean'
      ? { household: data.household, enabled: data.enabled }
      : null,
  )
  .handler(async ({ data }) => {
    const { servePlaybackToggle } = await import('#/platform/operations')
    return servePlaybackToggle({ ...requestContext(), toggle: data })
  })

/** Where Operações' switch of a Casa's playback posts (#2610). */
export const PLAYBACK_TOGGLE_PATH = '/operacoes/reproducao'
export const playbackToggleSubmit = submit(
  playbackToggleMutation,
  playbackToggleOf,
)
