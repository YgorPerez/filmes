import { within } from './form-fields'
import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, requireAdmin, requireOwner } from './owner'

/** What a form did. */
const OPERATIONS_NOTICES = ['avaliando', 'repetindo', 'enviado'] as const
export type OperationsNotice = (typeof OPERATIONS_NOTICES)[number]
export const isOperationsNotice = within(OPERATIONS_NOTICES)

/** Why a form did nothing. */
export const OPERATIONS_REFUSALS = [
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
