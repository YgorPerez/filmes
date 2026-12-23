import type { Failure, KeptReport } from '@filmes/engine'
import { createServerFn } from '@tanstack/react-start'
import {
  within,
  input,
  type Command,
  submit,
  segment,
  upload,
} from './form-fields'
import { ownerMiddleware, requireOwner, requireAdmin } from './owner'
import { getRequest, setResponseHeader } from '@tanstack/react-start/server'
import {
  requestContext,
  context,
  parameter,
  multipart,
} from '#/platform/form-post'

/** What the package uploaded under `token` would bring, for her Conta;
 * null once it is gone. */
export const readRestorePreview = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((token: unknown) => (typeof token === 'string' ? token : ''))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appRestorePreview } = await import('#/platform/push')
    return appRestorePreview(data)
  })

/** What a form did. */
const OPERATIONS_NOTICES = [
  'avaliando',
  'repetindo',
  'enviado',
  // A Casa let play, or stopped (#2610).
  'liberada',
  'bloqueada',
] as const
export type OperationsNotice = (typeof OPERATIONS_NOTICES)[number]
export const isOperationsNotice = within(OPERATIONS_NOTICES)

/** Why a form did nothing. */
const OPERATIONS_REFUSALS = [
  'em-andamento',
  'sem-pasta',
  'pedido',
  'indisponivel',
  // The engine failed in a way waiting does not fix (#258).
  'falha',
] as const
export type OperationsRefusal = (typeof OPERATIONS_REFUSALS)[number]
export const isOperationsRefusal = within(OPERATIONS_REFUSALS)

/** The SQL a query asks the console for: the text, or undefined when there
 * is none. */
export const consultSql = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value : undefined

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

/** The push banner of the Dono pages: the status while pushes keep failing,
 * for an admin; null for anyone else. */
export const readPushAlert = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appPushAlert } = await import('#/platform/operations')
    return appPushAlert(context.owner)
  })

/** Cached push alert query for `_owner` and `/filme/$id` so navigations
 * reuse the banner state for 60s without re-fetching. */
export const pushAlertQuery = {
  queryKey: ['push-alert'] as const,
  queryFn: () => readPushAlert(),
  staleTime: 60_000,
  revalidateIfStale: true,
}

/** Where Meu gosto's "Avisos neste aparelho" posts its changes (#582). */
export const PUSH_PATH = '/avisos/inscricao'

/** Where the Session link's "Quer um lembrete" posts (#583). */
export const LINK_PUSH_PATH = '/participar/avisos'

/** Where the browser reads the VAPID public key (#577). */
export const PUSH_KEY_PATH = '/avisos/chave'

/** Meu gosto's "Avisos neste aparelho" (#582): the logged-in Dono's
 * browsers. Null when the engine cannot run. */
export const readPushSettings = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appPushSettings } = await import('#/platform/push')
    return appPushSettings(context.owner)
  })

export const readTraktPage = createServerFn({ method: 'GET' }).handler(
  async () => {
    const { traktPage } = await import('#/platform/imports')
    setResponseHeader('Cache-Control', 'private, no-store')
    return traktPage(getRequest())
  },
)

export const queueActionInput = input({
  action: 'acao',
  file: 'arquivo',
  film: 'filme',
  id: 'id',
  reason: 'motivo',
  from: 'de',
})
export type QueueActionCommand = Command<
  ReturnType<typeof queueActionInput.read>
>

const quickReactionImportMutation = createServerFn({ method: 'POST' })
  .validator(multipart)
  .handler(async ({ data }) => {
    const { serveQuickReactionImport } = await import('#/platform/imports')
    return serveQuickReactionImport(
      context(data.fields, data.search),
      parameter(data.fields.get('_session')),
      parameter(data.fields.get('_person')),
    )
  })
export const quickReactionImportSubmit = submit(
  quickReactionImportMutation,
  (form, url) => {
    form.set('_session', segment(url, 2))
    form.set('_person', segment(url, 3))
    return upload(form, url)
  },
)

const queueActionMutation = createServerFn({ method: 'POST' })
  .validator(queueActionInput.decode)
  .handler(async ({ data }) => {
    const { serveQueueAction } = await import('#/platform/imports')
    return serveQueueAction({ ...requestContext(), data })
  })
export const queueActionSubmit = submit(
  queueActionMutation,
  queueActionInput.read,
)

const importActionMutation = createServerFn({ method: 'POST' })
  .validator(multipart)
  .handler(async ({ data }) => {
    const { serveImportAction } = await import('#/platform/imports')
    return serveImportAction(
      context(data.fields, data.search),
      parameter(data.fields.get('_person')),
    )
  })
export const importActionSubmit = submit(importActionMutation, (form, url) => {
  form.set('_person', segment(url, 2))
  return upload(form, url)
})

const restoreMutation = createServerFn({ method: 'POST' })
  .validator(multipart)
  .handler(async ({ data }) => {
    const { serveRestore } = await import('#/platform/push')
    return serveRestore(context(data.fields, data.search))
  })
export const restoreSubmit = submit(restoreMutation, upload)

const guestImportMutation = createServerFn({ method: 'POST' })
  .validator(multipart)
  .handler(async ({ data }) => {
    const { serveGuestImport } = await import('#/platform/imports')
    return serveGuestImport(context(data.fields, data.search))
  })
export const guestImportSubmit = submit(guestImportMutation, upload)
