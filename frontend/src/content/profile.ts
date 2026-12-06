import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, pathSlug, requireOwner } from './owner'
import { within } from './form-fields'

// The Perfil (#594): `/u/<handle>`, open to anyone, and Meu gosto's switch.
// Shared by the pages and the server, so nothing here imports the engine
// outside a handler.

/** What the switch's POST says back, in `?perfil=`. */
const PROFILE_NOTICES = ['aberto', 'fechado', 'falha'] as const

export type ProfileNotice = (typeof PROFILE_NOTICES)[number]

/** `?perfil=` when it is one the page knows. */
export const profileNotice = (value: unknown): ProfileNotice | undefined =>
  within(PROFILE_NOTICES)(value) ? value : undefined

/** `?pagina=` of `/u/<handle>`: a whole number from 1, else the first. */
export const profilePageNumber = (value: unknown): number => {
  const page = Number(value)
  return Number.isInteger(page) && page >= 1 ? page : 1
}

/** The Perfil's page asks the search engines to keep it out. */
export const PROFILE_HEADERS = { 'X-Robots-Tag': 'noindex' }

/** What `/u/<handle>` shows, as the logged-in Pessoa (or nobody) sees it. */
export const readProfilePage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: unknown) => {
    const { handle, page } = (data ?? {}) as {
      handle?: unknown
      page?: unknown
    }
    return { handle: pathSlug(handle), page: profilePageNumber(page) }
  })
  .handler(async ({ context, data }) => {
    const { appProfilePage } = await import('#/platform/profile')
    return appProfilePage(data.handle, context.owner?.person ?? null, data.page)
  })

/** Meu gosto's switch: whether her Perfil is open; null without a Conta. */
export const readProfileSwitch = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appProfileSwitch } = await import('#/platform/profile')
    return appProfileSwitch(context.owner)
  })
