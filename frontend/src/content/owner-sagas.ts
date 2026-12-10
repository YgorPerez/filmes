import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, requireOwner } from './owner'
import { isSagaId } from './sagas'

export const readOwnerSagaCards = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: { query: string | null }) => {
    const { query } = data
    if (query !== null && typeof query !== 'string')
      throw new Error('saga search required')
    return { query }
  })
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appEngine } = await import('#/platform/engine')
    const { sagaCards } = await import('#/platform/sagas')
    return sagaCards(appEngine(), data.query)
  })

export const readOwnerSagaFilms = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: { saga: string; person?: string }) => {
    if (
      !isSagaId(data.saga) ||
      (data.person !== undefined && typeof data.person !== 'string')
    )
      throw new Error('saga choice required')
    return data
  })
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appEngine } = await import('#/platform/engine')
    const { ownerSagaChoice } = await import('#/platform/owner-sagas')
    return ownerSagaChoice(appEngine(), context.owner, data.saga, data.person)
  })
