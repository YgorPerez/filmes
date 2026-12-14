import { createServerFn } from '@tanstack/react-start'
import {
  attendeeEditInput,
  sessionDeletionInput,
  requestInput,
  reopenInput,
} from './session-input'
import { routeInput, submit, segment } from './mutation-call'
import { requestContext, parameter } from './mutation-context'

const attendeeEditMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('session', attendeeEditInput))
  .handler(async ({ data }) => {
    const { serveAttendeeEdit } = await import('#/platform/edit-attendees')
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
    const { serveSessionDeletion } = await import('#/platform/session-delete')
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
    const { serveSessionEditCount } =
      await import('#/platform/session-edit-count')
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
    const { serveReopen } = await import('#/platform/tonight')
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
    const { serveSessionCount } = await import('#/platform/session-count')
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
