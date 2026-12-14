import { createServerFn } from '@tanstack/react-start'
import {
  submit,
  input,
  type Command,
  routeInput,
  segment,
} from './mutation-call'
import { requestContext, parameter } from './mutation-context'

type Operation =
  | { kind: 'evaluate'; grid: boolean }
  | { kind: 'push' }
  | { kind: 'replay' }

function operationOf(form: FormData): Operation | null {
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

const attendeeEditInput = input({ told: 'contada' }, { attendees: 'presentes' })
export type AttendeeEditCommand = Command<
  ReturnType<typeof attendeeEditInput.read>
>

const sessionDeletionInput = input({ mode: 'modo', back: 'voltar' })
export type SessionDeletionCommand = Command<
  ReturnType<typeof sessionDeletionInput.read>
>

export const requestInput = input(
  {
    request: 'pedido',
    household: 'casa',
    rule: 'regra',
    step: 'passo',
    readSentence: 'pedido-lido',
    note: 'nota',
    search: 'buscar',
    searchCatalog: 'buscar-catalogo',
    searched: 'buscado',
    key: 'tecla',
    addPerson: 'acrescentar-pessoa',
    newPerson: 'pessoa-nova',
    read: 'ler',
    preset: 'programa',
    useHousehold: 'usar-casa',
    continueIn: 'continuar',
    saveProgram: 'salvar-programa',
    programName: 'programa-nome',
  },
  { attendees: 'presentes', moods: 'climas' },
  'filters',
)
export type RequestCommand = Command<ReturnType<typeof requestInput.read>>

const reopenInput = input({})
export type ReopenCommand = Command<ReturnType<typeof reopenInput.read>>

const attendeeEditMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('session', attendeeEditInput))
  .handler(async ({ data }) => {
    const { serveAttendeeEdit } = await import('#/platform/sessions')
    return serveAttendeeEdit(
      { ...requestContext(), data: data.input },
      parameter(data.id),
    )
  })
export const attendeeEditSubmit = submit(attendeeEditMutation, (form, url) => ({
  session: segment(url, 2),
  input: attendeeEditInput.read(form),
}))

const sessionDeletionMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('session', sessionDeletionInput))
  .handler(async ({ data }) => {
    const { serveSessionDeletion } = await import('#/platform/sessions')
    return serveSessionDeletion(
      { ...requestContext(), data: data.input },
      parameter(data.id),
    )
  })
export const sessionDeletionSubmit = submit(
  sessionDeletionMutation,
  (form, url) => ({
    session: segment(url, 2),
    input: sessionDeletionInput.read(form),
  }),
)

const sessionEditCountMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('session', requestInput))
  .handler(async ({ data }) => {
    const { serveSessionEditCount } = await import('#/platform/sessions')
    return serveSessionEditCount(
      { ...requestContext(), data: data.input },
      parameter(data.id),
    )
  })
export const sessionEditCountSubmit = submit(
  sessionEditCountMutation,
  (form, url) => ({
    session: segment(url, 2),
    input: requestInput.read(form),
  }),
)

const sessionEditMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('session', requestInput))
  .handler(async ({ data }) => {
    const { serveSessionEdit } = await import('#/platform/sessions')
    return serveSessionEdit(
      { ...requestContext(), data: data.input },
      parameter(data.id),
    )
  })
export const sessionEditSubmit = submit(sessionEditMutation, (form, url) => ({
  session: segment(url, 2),
  input: requestInput.read(form),
}))

const reopenMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('session', reopenInput))
  .handler(async ({ data }) => {
    const { serveReopen } = await import('#/platform/sessions')
    return serveReopen(
      { ...requestContext(), data: data.input },
      parameter(data.id),
    )
  })
export const reopenSubmit = submit(reopenMutation, (form, url) => ({
  session: segment(url, 2),
  input: reopenInput.read(form),
}))

const sessionCountMutation = createServerFn({ method: 'POST' })
  .validator(requestInput.decode)
  .handler(async ({ data }) => {
    const { serveSessionCount } = await import('#/platform/sessions')
    return serveSessionCount({ ...requestContext(), data })
  })
export const sessionCountSubmit = submit(
  sessionCountMutation,
  requestInput.read,
)

const sessionRequestMutation = createServerFn({ method: 'POST' })
  .validator(requestInput.decode)
  .handler(async ({ data }) => {
    const { serveSessionRequest } = await import('#/platform/sessions')
    return serveSessionRequest({ ...requestContext(), data })
  })
export const sessionRequestSubmit = submit(
  sessionRequestMutation,
  requestInput.read,
)

const sessionPrepareMutation = createServerFn({ method: 'POST' })
  .validator(requestInput.decode)
  .handler(async ({ data }) => {
    const { serveSessionPrepare } = await import('#/platform/sessions')
    return serveSessionPrepare({ ...requestContext(), data })
  })
export const sessionPrepareSubmit = submit(
  sessionPrepareMutation,
  requestInput.read,
)
