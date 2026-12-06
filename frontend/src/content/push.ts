import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, requireOwner } from './owner'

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
    return appPushSettings(context.owner.person)
  })
