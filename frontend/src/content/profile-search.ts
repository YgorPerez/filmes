import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, requireOwner } from './owner'

// Finding Perfis to follow (#929, map #919): the people search of `/feed`
// (`?pessoa=`, a GET form that works without the JavaScript) and the
// Perfis of the Pessoas she shared a Sessão or a Casa with. Shared by the
// page and the server, so nothing here imports the engine outside a
// handler.

/** The longest search kept. */
const MAX_QUERY = 60

/** `?pessoa=` of `/feed`: the text, trimmed; '' for none. */
export const profileQueryText = (value: unknown): string =>
  typeof value === 'string' ? value.trim().slice(0, MAX_QUERY) : ''

// Only fetch missing first pages. A search must preserve scrolled lists.
export const readFriendsLanding = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => {
    const data = (value ?? {}) as Record<string, unknown>
    return {
      query: profileQueryText(data.query),
      feed: data.feed === true,
      watched: data.watched === true,
      writeups: data.writeups === true,
    }
  })
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const viewer = context.owner.person
    const [
      { appProfileSearch },
      { appFeedPage, appWatchedRows },
      { appWriteupsPage },
    ] = await Promise.all([
      import('#/platform/profile-search'),
      import('#/platform/feed'),
      import('#/platform/public-writeups'),
    ])
    const [people, feed, watched, writeups] = await Promise.all([
      appProfileSearch(viewer, data.query),
      data.feed ? appFeedPage(viewer) : undefined,
      data.watched ? appWatchedRows(viewer) : undefined,
      data.writeups ? appWriteupsPage(viewer) : undefined,
    ])
    return { people, feed, watched, writeups }
  })
