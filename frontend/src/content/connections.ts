import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, requireOwner } from './owner'
import { input, submit, type Command } from './form-fields'
import { requestContext } from '#/platform/form-post'

// Meu gosto's "Aparelhos e apps conectados" (#2112): the read of her OAuth grants and the "Desconectar" form. The
// imports of the server are inside the handlers. Client-safe.

const disconnectInput = input({ grant: 'conexao' })
export type DisconnectCommand = Command<ReturnType<typeof disconnectInput.read>>

/** Her phones and connectors; null when the site cannot list them. */
export const readConnections = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appConnections } = await import('#/platform/connections')
    return appConnections(context.owner)
  })

const disconnectMutation = createServerFn({ method: 'POST' })
  .validator(disconnectInput.decode)
  .handler(async ({ data }) => {
    const { serveDisconnect } = await import('#/platform/connections')
    return serveDisconnect({ ...requestContext(), data })
  })
export const disconnectSubmit = submit(disconnectMutation, disconnectInput.read)
