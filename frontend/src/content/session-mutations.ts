import { createServerFn } from '@tanstack/react-start'
import { input } from './mutation-input'
import { submit, segment } from './mutation-call'
import { context, parameter } from './mutation-context'

const attendeeEditInput = input({ told: 'contada' }, { attendees: 'presentes' })
const attendeeEditMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: {
      session: string
      input: ReturnType<typeof attendeeEditInput.read>
    }) => ({
      session: data.session,
      fields: attendeeEditInput.validate(data.input),
    }),
  )
  .handler(async ({ data }) => {
    const { serveAttendeeEdit } = await import('#/platform/edit-attendees')
    return serveAttendeeEdit(context(data.fields), parameter(data.session))
  })
export const attendeeEditSubmit = submit(attendeeEditMutation, (form, url) => ({
  session: segment(url, 2),
  input: attendeeEditInput.read(form),
}))

const sessionDeletionInput = input({ mode: 'modo', back: 'voltar' })
const sessionDeletionMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: {
      session: string
      input: ReturnType<typeof sessionDeletionInput.read>
    }) => ({
      session: data.session,
      fields: sessionDeletionInput.validate(data.input),
    }),
  )
  .handler(async ({ data }) => {
    const { serveSessionDeletion } = await import('#/platform/session-delete')
    return serveSessionDeletion(context(data.fields), parameter(data.session))
  })
export const sessionDeletionSubmit = submit(
  sessionDeletionMutation,
  (form, url) => ({
    session: segment(url, 2),
    input: sessionDeletionInput.read(form),
  }),
)

const requestInput = input(
  { request: 'pedido', household: 'casa', rule: 'regra' },
  { attendees: 'presentes', moods: 'climas' },
  'filters',
)
const sessionEditCountMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: {
      session: string
      input: ReturnType<typeof requestInput.read>
    }) => ({
      session: data.session,
      fields: requestInput.validate(data.input),
    }),
  )
  .handler(async ({ data }) => {
    const { serveSessionEditCount } =
      await import('#/platform/session-edit-count')
    return serveSessionEditCount(context(data.fields), parameter(data.session))
  })
export const sessionEditCountSubmit = submit(
  sessionEditCountMutation,
  (form, url) => ({
    session: segment(url, 2),
    input: requestInput.read(form),
  }),
)

const sessionEditMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: {
      session: string
      input: ReturnType<typeof requestInput.read>
    }) => ({
      session: data.session,
      fields: requestInput.validate(data.input),
    }),
  )
  .handler(async ({ data }) => {
    const { serveSessionEdit } = await import('#/platform/sessions')
    return serveSessionEdit(context(data.fields), parameter(data.session))
  })
export const sessionEditSubmit = submit(sessionEditMutation, (form, url) => ({
  session: segment(url, 2),
  input: requestInput.read(form),
}))

const reopenInput = input({})
const reopenMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: {
      session: string
      input: ReturnType<typeof reopenInput.read>
    }) => ({ session: data.session, fields: reopenInput.validate(data.input) }),
  )
  .handler(async ({ data }) => {
    const { serveReopen } = await import('#/platform/tonight')
    return serveReopen(context(data.fields), parameter(data.session))
  })
export const reopenSubmit = submit(reopenMutation, (form, url) => ({
  session: segment(url, 2),
  input: reopenInput.read(form),
}))

const sessionCountMutation = createServerFn({ method: 'POST' })
  .validator(requestInput.validate)
  .handler(async ({ data }) => {
    const { serveSessionCount } = await import('#/platform/session-count')
    return serveSessionCount(context(data))
  })
export const sessionCountSubmit = submit(
  sessionCountMutation,
  requestInput.read,
)

const sessionRequestMutation = createServerFn({ method: 'POST' })
  .validator(requestInput.validate)
  .handler(async ({ data }) => {
    const { serveSessionRequest } = await import('#/platform/sessions')
    return serveSessionRequest(context(data))
  })
export const sessionRequestSubmit = submit(
  sessionRequestMutation,
  requestInput.read,
)

const sessionPrepareMutation = createServerFn({ method: 'POST' })
  .validator(requestInput.validate)
  .handler(async ({ data }) => {
    const { serveSessionPrepare } = await import('#/platform/sessions')
    return serveSessionPrepare(context(data))
  })
export const sessionPrepareSubmit = submit(
  sessionPrepareMutation,
  requestInput.read,
)
