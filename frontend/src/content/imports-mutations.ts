import { input, type Command, submit, segment, upload } from './mutation-call'
import { createServerFn } from '@tanstack/react-start'
import {
  requestContext,
  context,
  parameter,
  multipart,
} from './mutation-context'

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
    const { serveQuickReactionImport } =
      await import('#/platform/quick-reaction')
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
    const { serveRestore } = await import('#/platform/account-delete')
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
