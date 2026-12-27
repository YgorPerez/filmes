import { MY_DATA_PAGE } from './paths'
import { animeNumbers, isGzip, MAX_UPLOAD_BYTES } from './import-form'
import { createServerFn } from '@tanstack/react-start'
import { getRequest, setResponseHeader } from '@tanstack/react-start/server'
import { input, type Command, submit, segment, upload } from './form-fields'
import { ownerMiddleware, requireOwner } from './owner'
import {
  requestContext,
  context,
  parameter,
  multipart,
} from '#/platform/form-post'

// The forms of Importar, Restaurar and the queue, and what those screens read. A file of its own, in the `reads`
// chunk (`vite.config.ts`): `operations.ts` is in the entry, which every page loads.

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

/** Meu gosto's "Avisos neste aparelho" (#582): the logged-in Dono's
 * browsers. Null when the engine cannot run. */
export const readPushSettings = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appPushSettings } = await import('#/platform/push')
    return appPushSettings(context.owner)
  })

/** What `/trakt` shows. */
export const readTraktPage = createServerFn({ method: 'GET' }).handler(
  async () => {
    const { traktPage } = await import('#/platform/imports')
    setResponseHeader('Cache-Control', 'private, no-store')
    return traktPage(getRequest())
  },
)

/** What `/simkl` shows. */
export const readSimklPage = createServerFn({ method: 'GET' }).handler(
  async () => {
    const { simklPage } = await import('#/platform/service-pages')
    setResponseHeader('Cache-Control', 'private, no-store')
    return simklPage(getRequest())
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
export const quickReactionImportSubmit = protectLists(
  submit(quickReactionImportMutation, (form, url) => {
    form.set('_session', segment(url, 2))
    form.set('_person', segment(url, 3))
    return upload(form, url)
  }),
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

export const animeListMutation = createServerFn({ method: 'POST' })
  .validator(multipart)
  .handler(async ({ data }) => {
    const { serveAnimeList } = await import('#/platform/imports')
    return serveAnimeList(
      context(data.fields, data.search),
      parameter(data.fields.get('_person')),
    )
  })

const importActionMutation = createServerFn({ method: 'POST' })
  .validator(multipart)
  .handler(async ({ data }) => {
    const { serveImportAction } = await import('#/platform/imports')
    return serveImportAction(
      context(data.fields, data.search),
      parameter(data.fields.get('_person')),
    )
  })
// A GDPR download picked under another service must not upload the account.
function protectLists<R>(
  post: (
    address: string,
    form: FormData,
    options?: { signal?: AbortSignal; fetch?: typeof fetch },
  ) => Promise<R>,
) {
  return async (
    address: string,
    form: FormData,
    options?: { signal?: AbortSignal; fetch?: typeof fetch },
  ) => {
    const file = form.get('arquivo')
    if (file && typeof file !== 'string') {
      const large = file.size > MAX_UPLOAD_BYTES
      if (
        large ||
        isGzip(new Uint8Array(await file.slice(0, 2).arrayBuffer())) ||
        animeNumbers(await file.text()) !== null
      ) {
        const query = new URL(address, window.location.href).searchParams
        query.set('erro', large ? 'grande' : 'origem')
        return { to: window.location.pathname + '?' + query.toString() }
      }
    }
    return post(address, form, options)
  }
}
export const importActionSubmit = protectLists(
  submit(importActionMutation, (form, url) => {
    form.set('_person', segment(url, 2))
    return upload(form, url)
  }),
)

const restoreMutation = createServerFn({ method: 'POST' })
  .validator(multipart)
  .handler(async ({ data }) => {
    const { serveRestore } = await import('#/platform/push')
    return serveRestore(context(data.fields, data.search))
  })
const restore = submit(restoreMutation, upload)
export async function restoreSubmit(...args: Parameters<typeof restore>) {
  const file = args[1].get('pacote')
  if (
    file &&
    typeof file !== 'string' &&
    file.size &&
    (await file.slice(0, 2).text()) !== 'PK'
  )
    return { to: MY_DATA_PAGE + '?restauro-erro=nao-e-pacote#meus-dados' }
  return restore(...args)
}

const guestImportMutation = createServerFn({ method: 'POST' })
  .validator(multipart)
  .handler(async ({ data }) => {
    const { serveGuestImport } = await import('#/platform/imports')
    return serveGuestImport(context(data.fields, data.search))
  })
export const guestImportSubmit = protectLists(
  submit(guestImportMutation, upload),
)
