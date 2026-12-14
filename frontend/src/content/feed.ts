import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, requireOwner } from './owner'
import { diaryPage } from './diary-form'

// The Chegou page (#1176): `/chegou`, and the next page as it scrolls.
// Shared by the page and the server, so nothing here imports the engine
// outside a handler.

export const ARRIVALS_PATH = '/chegou'

/** The `next` of the page before, as the engine gave it; anything else is
 * the first page. */
const arrivalsBefore = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' && value.length <= 200
    ? value
    : undefined

/** A page of what arrived on the Serviços of the logged-in Dono's Casas. */
export const readArrivalsPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: unknown) => ({
    before: arrivalsBefore((data as { before?: unknown } | null)?.before),
  }))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appArrivalsPage } = await import('#/platform/catalog-search')
    return appArrivalsPage(context.owner.person, data.before)
  })

/** What the Diário page (`DIARY_PATH`) lists: the logged-in Dono's
 * entries on one page, newest first (`myDiaryPage`), or null when the
 * engine cannot run. A request with no Dono is refused: the page gate does
 * not protect a server function. */
export const readMyDiary = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => {
    const { page } = (value ?? {}) as Record<string, unknown>
    return { page: diaryPage(page) ?? 1 }
  })
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appMyDiary } = await import('#/platform/feed')
    return appMyDiary(context.owner, data.page)
  })

// The Feed (#599): `/feed`, and "Carregar mais" asking for the next page.
// Shared by the page and the server, so nothing here imports the engine
// outside a handler.

/** `?antes=` of `/feed`: the `next` of the page before, as the engine gave
 * it; anything else is the first page. */
export const feedBefore = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined

/** A page of the logged-in Pessoa's Feed. */
export const readFeedPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: unknown) => ({
    before: feedBefore((data as { before?: unknown } | null)?.before),
  }))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appFeedPage } = await import('#/platform/feed')
    return appFeedPage(context.owner.person, data.before)
  })

/** The first rows of the logged-in Pessoa's "Também viram" (#1681). */
export const readFeedWatched = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appWatchedRows } = await import('#/platform/feed')
    return appWatchedRows(context.owner.person)
  })

// The Resenhas tab of Amigos (#1680): its first page and each page after,
// as the list scrolls. Shared by the page and the server, so nothing here
// imports the engine outside a handler.

/** The `next` of the page before, as the engine gave it; anything else is
 * the first page. */
const cursorOf = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined

/** A page of the Resenhas the logged-in Pessoa sees. */
export const readWriteupsPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: unknown) => ({
    cursor: cursorOf((data as { cursor?: unknown } | null)?.cursor),
  }))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appWriteupsPage } = await import('#/platform/feed')
    return appWriteupsPage(context.owner.person, data.cursor)
  })
