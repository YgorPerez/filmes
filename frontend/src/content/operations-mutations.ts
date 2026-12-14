import { createServerFn } from '@tanstack/react-start'
import { submit } from './mutation-call'
import { requestContext } from './mutation-context'

type Operation =
  | { kind: 'evaluate'; grid: boolean }
  | { kind: 'push' }
  | { kind: 'replay' }

export function operationOf(form: FormData): Operation | null {
  switch (form.get('acao')) {
    case 'avaliar':
      return { kind: 'evaluate', grid: form.get('grade') === 'sim' }
    case 'enviar':
      return { kind: 'push' }
    case 'repetir':
      return { kind: 'replay' }
    default:
      return null
  }
}

export function operation(data: Operation | null): Operation | null {
  if (data?.kind === 'evaluate' && typeof data.grid === 'boolean')
    return { kind: 'evaluate', grid: data.grid }
  if (data?.kind === 'push' || data?.kind === 'replay')
    return { kind: data.kind }
  return null
}

const operationsActionMutation = createServerFn({ method: 'POST' })
  .validator(operation)
  .handler(async ({ data }) => {
    const { serveOperationsAction } = await import('#/platform/operations')
    return serveOperationsAction({ ...requestContext(), action: data })
  })
export const operationsActionSubmit = submit(
  operationsActionMutation,
  operationOf,
)
